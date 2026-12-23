import meshtastic from 'bare-meshtastic'
import { batteryOf } from './battery.ts'
import type { Battery } from './battery.ts'
import { spotOf } from './where.ts'
import { answer, extraOf } from './answers.ts'
import type { Extra } from './answers.ts'
import { giving, heardUser, nodeNum } from './radio-link.ts'
import type { NodeUser } from './radio-link.ts'
import ChannelWriter from './channel-writer.ts'
import type { ChannelKey } from './channel-link.ts'
import type { Timers } from './link.ts'

const { Client } = meshtastic

// bare-meshtastic's Client gives the whole sync one limit, 15 seconds, however
// long the radio's node list. The wait is measured here instead, from the last
// thing received, so its own is put off for good (the longest a timer takes).
const NEVER = 2 ** 31 - 1

// Quiet for this long part way, the radio is asked again; for `LIMIT`, it has
// stopped.
const QUIET = 5_000
const LIMIT = 30_000

// The count is said at most this often: a radio sends some 16 nodes a second.
const COUNT = 1_000

export interface Sync {
  client: any
  // No longer watching: call it when hanging up.
  stop(): void
}

// A Client on a stream from a radio, watched while the radio sends its node
// list: however long the list, it finishes as long as something keeps coming.
// The caller starts it (`client.sync()`).
//
// - `onstatus` hears the count as it goes, and what to do when it stops.
// - `ask` asks the radio for its next message again: one read that went
//   unanswered would otherwise end it.
// - `onstall` hears why, once, when the radio stopped, never answered within
//   `first`, or isn't the one wanted (`node`), said as soon as it says who it
//   is, however long its list.
//
// The client also has `battery` (Battery, null until the radio says), and
// emits it as `battery` each time; and `spots`, where each radio in the list
// says it is, emitting `spot` (id, spot) for those and each heard after.
// `users` has each radio's names, key and whether it takes messages, by id,
// and `give(user)` hands the radio one to keep, `given` saying which.
// `addChannel(channel)` and `dropChannel(index)` change its channels
// (lib/channel-writer.ts), `channels` said each time they did.
// Its messages carry what bare-meshtastic leaves out (lib/answers.ts), and
// `send` takes a `reply`.
export default function sync(
  stream: any,
  opts: {
    onstatus: (status: string) => void
    onstall: (err: Error) => void
    first: { ms: number; reason: string }
    ask?: () => void
    // The only radio wanted, by node ID, or null for any.
    node?: string | null
    timers?: Timers
  }
): Sync {
  const timers = opts.timers ?? {
    setTimeout: (fn: () => void, ms: number) => setTimeout(fn, ms),
    clearTimeout: (timer: unknown) => clearTimeout(timer as ReturnType<typeof setTimeout>)
  }
  // Read before the client's own listener, for its `message` to carry.
  let extra: Extra | null = null
  stream.on('data', (data: Uint8Array) => {
    try {
      extra = extraOf(data)
    } catch {
      extra = null
    }
  })
  const client = new Client(stream, { syncTimeout: NEVER })
  client.on('message', (message: object) => Object.assign(message, extra))
  const plain = client.send.bind(client)
  client.send = (text: string, opts: any = {}) =>
    opts.reply === undefined ? plain(text, opts) : stream.write(answer(text, opts))
  client.battery = null
  client.spots = new Map()
  client.users = new Map()
  client.given = new Map()
  client.give = (user: NodeUser) => {
    stream.write(giving(user, client.nodeNum))
    client.given.set(user.id, user.key)
    // It can be written to from now on. What the radio really kept, it says
    // the next time it sends its list.
    const num = nodeNum(user.id)
    const { id, longName, shortName } = user
    const known = client.nodes.get(num) ?? { num, snr: 0, hopsAway: null, user: null }
    client.nodes.set(num, { ...known, user: known.user ?? { id, longName, shortName } })
  }
  const writer = new ChannelWriter(client, stream, timers)
  Object.assign(client, {
    addChannel: (channel: ChannelKey) => writer.add(channel),
    dropChannel: (index: number) => writer.drop(index)
  })
  let watching = true
  let nodes = 0
  let quiet = 0
  let timer: unknown = null
  let counting: unknown = null

  const stop = () => {
    watching = false
    if (timer !== null) timers.clearTimeout(timer)
    timer = null
    if (counting !== null) timers.clearTimeout(counting)
    counting = null
  }
  // The first at once, then the latest each second while there are more.
  const count = () => {
    const said = nodes
    opts.onstatus('getting its list of radios: ' + said + ' so far')
    counting = timers.setTimeout(() => {
      counting = null
      if (nodes > said) count()
    }, COUNT)
  }
  const stall = (reason: string) => {
    stop()
    opts.onstall(new Error(reason))
  }
  const wait = () => {
    if (timer !== null) timers.clearTimeout(timer)
    timer = timers.setTimeout(() => {
      timer = null
      quiet += QUIET
      if (quiet >= LIMIT) {
        return stall('the radio stopped answering: keep it close, or turn it off and on')
      }
      opts.onstatus('waiting for the radio, ' + nodes + ' in its list so far: keep it close')
      opts.ask?.()
      // Asking can end it (the radio gone).
      if (watching) wait()
    }, QUIET)
  }

  timer = timers.setTimeout(() => stall(opts.first.reason), opts.first.ms)
  // After the client's own listener, so it knows its own number by now.
  stream.on('data', (data: Uint8Array) => {
    if (watching && opts.node && client.nodeNum !== 0 && client.id !== opts.node) {
      return stall('another radio, ' + client.id)
    }
    if (watching) {
      quiet = 0
      wait()
    }
    let battery: Battery | null
    let placed: ReturnType<typeof spotOf>
    let user: NodeUser | null
    try {
      user = heardUser(data)
      battery = batteryOf(data, client.nodeNum, Date.now())
      placed = spotOf(data, Date.now())
    } catch {
      // Not a message that can be read: the client says so itself.
      return
    }
    if (user !== null) {
      // The radio never takes another key for one it holds, whoever sends it.
      const held = client.users.get(user.id)
      client.users.set(user.id, { ...user, key: held?.key ?? user.key })
    }
    if (battery !== null) {
      client.battery = battery
      client.emit('battery', battery)
    }
    if (placed !== null) {
      client.spots.set(placed.id, placed.spot)
      client.emit('spot', placed.id, placed.spot)
    }
  })
  client.on('node', () => {
    if (!watching) return
    nodes++
    if (counting === null) count()
  })
  client.once('ready', stop)
  client.on('close', stop)

  return { client, stop }
}
