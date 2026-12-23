import EventEmitter from 'bare-events'
import b4a from 'b4a'
import crypto from 'hypercore-crypto'
import Protomux from 'protomux'
import c from 'compact-encoding'
import { describes, parse } from './describes.ts'
import type { Description } from './describes.ts'
import { PROTOCOL, RECORD, messages } from './fleet-codec.ts'
import type { Fields } from './fleet-codec.ts'

// Where the DHT comes from (lib/devices.ts), as for direct connections.
interface Net {
  dht: any
  need(why: 'controls'): void
  done(why: 'controls'): void
}

// How one run of a command stands. `unknown`: no answer came, so it may
// have run or not, and it's never run again by itself.
export interface Run {
  state: 'running' | 'done' | 'failed' | 'unknown'
  why: string
}

// Something in a fleet: what it says of itself, and how it stands.
export interface Thing {
  key: string
  online: boolean
  // Approved by an admin: until then nothing it says is taken.
  adopted: boolean
  about: Description
  state: Record<string, any>
  // The last run of each command.
  runs: Map<string, Run>
}

// Something that happened in a room.
export interface Happened {
  text: string
  // What comes after starts afresh.
  change: boolean
  // When, by the room's clock, or null for just now.
  at: number | null
}

// How far into a Master Control's record we are.
export interface Place {
  epoch: string
  since: number
}

// What a Master Control lets us do, or null while there's no connection.
export type Role = 'admin' | 'user' | 'pending'

interface Fleet {
  key: string
  role: Role | null
  things: Map<string, Thing>
  conn: any
  dialing: boolean
  send: ((m: Fields) => void) | null
  // Asks for its record, where it keeps one: what happens is then said there,
  // by whom, and what was missed too.
  follow: ((m: object) => void) | null
  // By thing, the command an event has just been said to be by: its own line,
  // which comes once it's over, would say it twice.
  told: Map<string, string>
  tries: number
  // When it last let us in, to tell a connection that lasts from one that
  // comes and goes.
  since: number
  // Each thing's events said lately, by when.
  said: Map<string, number[]>
  timer: ReturnType<typeof setTimeout> | null
  pending: Map<number, { thing: Thing; name: string; timer: ReturnType<typeof setTimeout> }>
}

export interface FleetsOptions {
  now?: () => number
  // How long a command has to be answered, in ms.
  timeout?: number
  // How long to wait before each next try, in ms.
  waits?: number[]
}

const MOST_THINGS = 100
// Events said in the chat for one thing in a minute: past it, it's broken.
const MOST_EVENTS = 30
// How long a connection has to last before the next try is soon again, in ms.
const LASTING = 30_000

// The rooms this device controls: a client of each one's Master Control
// (github.com/subsystemio/master-control), which decides what we may do, and
// passes on what every subsystem in its fleet says. Reached by its key over
// the DHT ekho has, while ekho is on screen; nothing is searched for.
//
// We're known there by an identity of our own, made with the first room and
// kept as its words: the key for each connection is new and that identity
// vouches for it.
//
// Events: change (key); happened (key, what) when something in it says so, or
// someone ran something; place once more of its record was had; ran (key,
// thing, name) once it answered, or didn't; identity once there is one to
// save; warning (err).
export default class Fleets extends EventEmitter {
  words: string | null
  // By Master Control.
  places: Record<string, Place>
  // How we're known to every Master Control, hex, once made.
  identity: string | null
  // Why nothing can be controlled from here, or null.
  error: string | null

  _net: Net
  _fleets: Map<string, Fleet>
  _timeout: number
  _waits: number[]
  _screen: boolean
  _nextId: number
  _now: () => number
  _proving: Promise<{ keyPair: any; proof: Uint8Array }> | null

  constructor(
    net: Net,
    saved: { words: string; places?: Record<string, Place> } | null,
    opts: FleetsOptions = {}
  ) {
    super()
    this.words = saved?.words ?? null
    this.places = saved?.places ?? {}
    this.identity = null
    this.error = null

    this._net = net
    this._fleets = new Map()
    this._timeout = opts.timeout ?? 10_000
    this._waits = opts.waits ?? [1_000, 5_000, 15_000, 60_000]
    this._screen = true
    this._nextId = 1
    this._now = opts.now ?? Date.now
    this._proving = null
  }

  // Every room there is, by the key of its Master Control: new ones are
  // connected to, and those gone let go of.
  use(keys: string[]): void {
    for (const [key, fleet] of this._fleets) {
      if (keys.includes(key)) continue
      this._fleets.delete(key)
      delete this.places[key]
      this._drop(fleet)
    }
    for (const key of keys) {
      if (this._fleets.has(key)) continue
      this._fleets.set(key, {
        key,
        role: null,
        things: new Map(),
        conn: null,
        dialing: false,
        send: null,
        follow: null,
        told: new Map(),
        tries: 0,
        since: 0,
        said: new Map(),
        timer: null,
        pending: new Map()
      })
    }
    this._check()
  }

  // Off screen nothing is held open.
  onScreen(on: boolean): void {
    if (this._screen === on) return
    this._screen = on
    for (const fleet of this._fleets.values()) {
      fleet.tries = 0
      if (!on) this._drop(fleet)
    }
    this._check()
  }

  role(key: string): Role | null {
    return this._fleets.get(key)?.role ?? null
  }

  // Those approved, in the order it named them.
  things(key: string): Thing[] {
    return [...(this._fleets.get(key)?.things.values() ?? [])].filter((t) => t.adopted)
  }

  // Runs it once. False when it can't be asked for now: nothing waits to be
  // run later, when it may no longer be wanted.
  run(key: string, thing: string, name: string, args: Record<string, unknown>): boolean {
    const fleet = this._fleets.get(key)
    const on = fleet?.things.get(thing)
    if (fleet === undefined || on === undefined || !on.online || !on.adopted) return false
    if (fleet.send === null || fleet.role === null || fleet.role === 'pending') return false
    if (on.runs.get(name)?.state === 'running') return false
    const id = this._nextId++
    const timer = setTimeout(() => {
      fleet.pending.delete(id)
      this._ended(fleet, on, name, { state: 'unknown', why: 'no answer. it may have run.' })
    }, this._timeout)
    fleet.pending.set(id, { thing: on, name, timer })
    on.runs.set(name, { state: 'running', why: '' })
    fleet.send({ id, key: b4a.from(thing, 'hex'), name, args: JSON.stringify(args) })
    this.emit('change', key)
    return true
  }

  // Whether a room says itself what was run in it, and by whom.
  records(key: string): boolean {
    return (this._fleets.get(key)?.follow ?? null) !== null
  }

  toJSON(): { words: string; places: Record<string, Place> } | null {
    return this.words === null ? null : { words: this.words, places: this.places }
  }

  close(): void {
    this._screen = false
    for (const fleet of this._fleets.values()) this._drop(fleet)
    this._fleets.clear()
    this._net.done('controls')
  }

  _check(): void {
    if (this._fleets.size === 0 || !this._screen) return this._net.done('controls')
    this._net.need('controls')
    for (const fleet of this._fleets.values()) {
      if (fleet.conn === null && fleet.timer === null && !fleet.dialing) this._dial(fleet)
    }
  }

  async _dial(fleet: Fleet): Promise<void> {
    fleet.dialing = true
    let mine
    try {
      mine = await this._proof()
    } catch (err) {
      // Nothing to show who we are with: trying again won't change that.
      this.error = (err as Error).message
      this.emit('warning', err)
      this.emit('change', fleet.key)
      return
    }
    const { keyPair, proof } = mine
    fleet.dialing = false
    // Let go of, or off screen, meanwhile.
    if (this._fleets.get(fleet.key) !== fleet || !this._screen) return
    // Waking after ekho was off screen: in a moment.
    if (this._net.dht.suspended) return this._again(fleet)
    const conn = this._net.dht.connect(b4a.from(fleet.key, 'hex'), { keyPair })
    fleet.conn = conn
    conn.on('error', () => {})
    conn.on('close', () => {
      if (fleet.conn !== conn) return
      this._lost(fleet)
      this._again(fleet)
    })

    const channel = Protomux.from(conn).createChannel({ protocol: PROTOCOL })
    const on: Record<string, (m: Fields) => void> = {
      hello: (m) => this._onhello(fleet, m),
      subsystem: (m) => this._onsubsystem(fleet, m),
      state: (m) => this._onstate(fleet, m),
      event: (m) => this._onevent(fleet, m),
      result: (m) => this._onresult(fleet, m)
    }
    const send: Record<string, (m: Fields) => void> = {}
    for (const [name, encoding] of messages) {
      const type = channel.addMessage({
        encoding,
        onmessage: (m: Fields) => {
          if (fleet.conn === conn) on[name]?.(m)
        }
      })
      send[name] = (m) => type.send(m)
    }
    channel.open()
    // Opened before saying who we are, so it knows which way to say things.
    const record = Protomux.from(conn).createChannel({
      protocol: RECORD,
      onopen: () => {
        if (fleet.conn !== conn) return
        fleet.follow = (m) => said.send(JSON.stringify(m))
        this._follow(fleet)
      }
    })
    const said = record.addMessage({
      encoding: c.string,
      onmessage: (json: string) => {
        if (fleet.conn === conn) this._onrecord(fleet, parse(json))
      }
    })
    record.open()
    // Before anything else: it says nothing until it knows who we are.
    send.attestation({ proof })
    fleet.send = send.invoke
  }

  _again(fleet: Fleet): void {
    if (this._fleets.get(fleet.key) !== fleet || !this._screen) return
    const wait = this._waits[Math.min(fleet.tries++, this._waits.length - 1)]
    fleet.timer = setTimeout(() => {
      fleet.timer = null
      this._check()
    }, wait)
  }

  _drop(fleet: Fleet): void {
    if (fleet.timer !== null) clearTimeout(fleet.timer)
    fleet.timer = null
    const { conn } = fleet
    this._lost(fleet)
    conn?.destroy()
  }

  // Not connected: what we knew may be so no longer, so none of it is shown.
  _lost(fleet: Fleet): void {
    fleet.conn = null
    fleet.send = null
    fleet.follow = null
    fleet.told.clear()
    fleet.role = null
    // One that ends as soon as it starts, as when another device of ours takes
    // its place, isn't tried at once each time.
    if (fleet.since > 0 && this._now() - fleet.since >= LASTING) fleet.tries = 0
    fleet.since = 0
    for (const thing of fleet.things.values()) {
      thing.online = false
      thing.state = {}
    }
    const cut = [...fleet.pending.values()]
    fleet.pending.clear()
    for (const { thing, name, timer } of cut) {
      clearTimeout(timer)
      this._ended(fleet, thing, name, { state: 'unknown', why: 'no answer. it may have run.' })
    }
    this.emit('change', fleet.key)
  }

  _onhello(fleet: Fleet, { role }: Fields): void {
    fleet.role = role === 'admin' || role === 'user' ? role : 'pending'
    fleet.since ||= this._now()
    if (fleet.role === 'pending') {
      // One that keeps a record says nothing to those it hasn't let in.
      if (fleet.follow !== null) fleet.things.clear()
    } else this._follow(fleet)
    this.emit('change', fleet.key)
  }

  _onsubsystem(fleet: Fleet, m: Fields): void {
    const key = b4a.toString(m.key, 'hex')
    const known = fleet.things.get(key)
    if (known === undefined && fleet.things.size >= MOST_THINGS) return
    fleet.things.set(key, {
      key,
      online: m.online,
      adopted: m.adopted,
      about: describes(m.caps, m.appId),
      state: m.online ? (known?.state ?? {}) : {},
      runs: known?.runs ?? new Map()
    })
    this.emit('change', fleet.key)
  }

  _onstate(fleet: Fleet, m: Fields): void {
    const thing = fleet.things.get(b4a.toString(m.key, 'hex'))
    if (thing === undefined) return
    thing.state = parse(m.state)
    this.emit('change', fleet.key)
  }

  _onevent(fleet: Fleet, m: Fields): void {
    const thing = fleet.things.get(b4a.toString(m.key, 'hex'))
    const event = thing?.about.events.get(m.name)
    if (thing === undefined || event === undefined || !thing.adopted) return
    this._say(fleet, thing, { text: event.label, change: event.change, at: null })
  }

  _say(fleet: Fleet, thing: Thing, what: Happened): void {
    const now = what.at ?? this._now()
    const said = (fleet.said.get(thing.key) ?? []).filter((at) => now - at < 60_000)
    fleet.said.set(thing.key, said)
    if (said.length >= MOST_EVENTS) return
    said.push(now)
    this.emit('happened', fleet.key, what)
  }

  // Once it lets us in and the record is there, whichever comes last.
  _follow(fleet: Fleet): void {
    if (fleet.follow === null || fleet.role === null || fleet.role === 'pending') return
    fleet.follow({ type: 'follow', ...(this.places[fleet.key] ?? { epoch: '', since: 0 }) })
  }

  _onrecord(fleet: Fleet, m: Record<string, any>): void {
    if (m.type === 'followed') {
      if (typeof m.epoch !== 'string' || m.epoch.length > 100 || !Number.isInteger(m.last)) return
      const at = this.places[fleet.key]
      if (at?.epoch === m.epoch && m.last >= at.since) return
      this.places[fleet.key] = { epoch: m.epoch, since: 0 }
      this.emit('place')
      return
    }
    const place = this.places[fleet.key]
    if (m.type !== 'happened' || place === undefined) return
    if (!Number.isInteger(m.seq) || m.seq <= place.since) return
    place.since = m.seq
    this.emit('place')
    const thing = fleet.things.get(m.key)
    if (thing === undefined || !thing.adopted) return
    const at = Number.isInteger(m.ts) ? Math.min(m.ts * 1000, this._now()) : this._now()
    if (m.kind === 'event') {
      const event = thing.about.events.get(m.name)
      if (event === undefined) return
      // A command running as it came may be why, or not: only by its own name.
      const who = m.during?.name === m.name ? this._who(m.during.by) : null
      if (who !== null) fleet.told.set(m.key, m.name)
      const text = event.label + (who === null ? '' : ' · ' + who)
      return this._say(fleet, thing, { text, change: event.change, at })
    }
    if (m.kind !== 'run') return
    const told = fleet.told.get(m.key)
    fleet.told.delete(m.key)
    const ok = m.payload?.ok
    if (told === m.name && ok === true) return
    const who = this._who(m.by)
    const command = thing.about.commands.find((one) => one.name === m.name)
    if (command === undefined) return
    const end = ok === true ? '' : ok === false ? " · didn't run" : ' · no answer'
    const text = (who ?? 'someone') + ': ' + command.label + end
    this._say(fleet, thing, { text, change: false, at })
  }

  // Someone in a room as its Master Control names them: us, by what we're
  // known as there, or whoever is at its own console.
  _who(by: any): string | null {
    if (typeof by !== 'object' || by === null) return null
    if (by.key === this.identity) return 'you'
    if (typeof by.name === 'string' && by.name.trim() !== '') {
      return by.name.replace(/\s+/g, ' ').trim().slice(0, 40)
    }
    return typeof by.key === 'string' ? by.key.slice(0, 12) : 'its console'
  }

  _onresult(fleet: Fleet, { id, ok, result }: Fields): void {
    const asked = fleet.pending.get(id)
    if (asked === undefined) return
    clearTimeout(asked.timer)
    fleet.pending.delete(id)
    this._ended(
      fleet,
      asked.thing,
      asked.name,
      ok ? { state: 'done', why: '' } : { state: 'failed', why: "didn't run: " + refusal(result) }
    )
  }

  // By key: it may have been described again since it was asked.
  _ended(fleet: Fleet, thing: Thing, name: string, run: Run): void {
    thing.runs.set(name, run)
    this.emit('change', fleet.key)
    this.emit('ran', fleet.key, fleet.things.get(thing.key) ?? thing, name)
  }

  _proof(): Promise<{ keyPair: any; proof: Uint8Array }> {
    this._proving ??= this._prove()
    return this._proving
  }

  async _prove() {
    // Loaded with the first room, so nothing without one depends on it.
    const { default: IdentityKey } = await import('keet-identity-key')
    this.words ??= IdentityKey.generateMnemonic() as string
    const keyPair = crypto.keyPair()
    const id = await IdentityKey.from({ mnemonic: this.words })
    try {
      this.identity = b4a.toString(id.identityPublicKey, 'hex')
      return { keyPair, proof: await id.bootstrap(keyPair.publicKey) }
    } finally {
      id.clear()
      this.emit('identity')
    }
  }
}

// Why it wouldn't, as Master Control or the subsystem says it.
function refusal(result: string): string {
  let said: unknown = result
  try {
    said = JSON.parse(result)
  } catch {}
  if (typeof said === 'object' && said !== null) said = (said as { error?: unknown }).error
  if (said === 'not authorised') return "you aren't allowed to here."
  return typeof said === 'string' && said !== '' ? said.slice(0, 200) : 'it said no more.'
}
