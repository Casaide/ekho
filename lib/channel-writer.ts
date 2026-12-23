import b4a from 'b4a'
import meshtastic from 'bare-meshtastic'
import { bytes, varint } from './raw.ts'
import { same, settings } from './channel-link.ts'
import type { ChannelKey } from './channel-link.ts'
import type { Timers } from './link.ts'

const { packet, PORT_ADMIN, CHANNEL_DISABLED } = meshtastic
// One beside the radio's first.
const CHANNEL_SECONDARY = 2

// A slot, as bare-meshtastic reads it.
interface Slot {
  index: number
  name: string | null
  psk: Uint8Array | null
  role: number
}

// Field numbers in Meshtastic's AdminMessage and Channel.
const SET_CHANNEL = 33
const PASSKEY = 101
const INDEX = 1
const SETTINGS = 2
const ROLE = 3

// How long the radio has to say what's in a slot, in ms.
const ANSWER = 10_000

// Puts channels on the radio we're connected to, and takes them off. It takes
// that from whoever is connected to it, saves it itself and doesn't restart;
// one its owner locked ignores it without a word. So each slot is read before
// it's written, as another app may have changed it, and read again after.
//
// The radio's first channel is never touched: which radios hear each other
// can hang on it. bare-meshtastic's `setChannel` can't be used, as it only
// ever writes a channel that's off.
//
// `client` emits `channels` whenever what it has changed. Fails with FULL,
// NO_ANSWER, GONE (the radio went), REFUSED or CHANGED (another app put
// something else there).
export default class ChannelWriter {
  client: any
  write: (data: Uint8Array) => unknown
  timers: Timers

  // What the radio last gave to echo in a change.
  _passkey: Uint8Array | null
  // One change after another.
  _tail: Promise<unknown>

  constructor(client: any, write: (data: Uint8Array) => unknown, timers: Timers) {
    this.client = client
    this.write = write
    this.timers = timers
    this._passkey = null
    this._tail = Promise.resolve()
  }

  // The slot it's in: the first free one, or where it already was.
  add(channel: ChannelKey): Promise<number> {
    return this._next(() => this._add(channel))
  }

  drop(index: number): Promise<void> {
    return this._next(() => this._drop(index))
  }

  _next<T>(change: () => Promise<T>): Promise<T> {
    const done = this._tail.then(change)
    this._tail = done.catch(noop)
    return done
  }

  async _add(channel: ChannelKey): Promise<number> {
    const { channels } = this.client
    const slots = [...channels.values()].sort((a: Slot, b: Slot) => a.index - b.index) as Slot[]
    const held = slots.find((slot) => slot.role !== CHANNEL_DISABLED && same(slot, channel))
    if (held !== undefined) return held.index
    for (const { index, role } of slots) {
      if (index === 0 || role !== CHANNEL_DISABLED) continue
      const now = await this._read(index)
      if (now.role !== CHANNEL_DISABLED) {
        if (same(now, channel)) return index
        continue
      }
      this._set(index, settings(channel), CHANNEL_SECONDARY)
      const after = await this._read(index)
      if (after.role !== CHANNEL_SECONDARY || !same(after, channel)) throw new Error('REFUSED')
      return index
    }
    throw new Error('FULL')
  }

  async _drop(index: number): Promise<void> {
    const known = this.client.channels.get(index)
    const now = await this._read(index)
    if (now.role === CHANNEL_DISABLED) return
    if (now.role !== CHANNEL_SECONDARY || !same(now, known)) throw new Error('CHANGED')
    this._set(index, new Uint8Array(0), CHANNEL_DISABLED)
    if ((await this._read(index)).role !== CHANNEL_DISABLED) throw new Error('REFUSED')
  }

  _set(index: number, what: Uint8Array, role: number): void {
    const channel = b4a.concat([varint(INDEX, index), bytes(SETTINGS, what), varint(ROLE, role)])
    const to = this.client.nodeNum
    const change = b4a.concat([
      bytes(SET_CHANNEL, channel),
      ...(this._passkey === null ? [] : [bytes(PASSKEY, this._passkey)])
    ])
    this.write(packet(PORT_ADMIN, change, { to, hopLimit: 0 }))
  }

  // What's in a slot now, as the radio says.
  _read(index: number): Promise<Slot> {
    const { client, timers } = this
    return new Promise((resolve, reject) => {
      const done = () => {
        timers.clearTimeout(timer)
        client.off('admin', onadmin)
        client.off('close', onclose)
      }
      const onadmin = (said: { channel: Slot | null; passkey: Uint8Array | null }) => {
        const { channel } = said
        if (channel?.index !== index) return
        done()
        this._passkey = said.passkey
        const was = client.channels.get(index)
        client.channels.set(index, channel)
        if (was?.role !== channel.role || !same(was, channel)) client.emit('channels')
        resolve(channel)
      }
      const onclose = () => {
        done()
        reject(new Error('GONE'))
      }
      const timer = timers.setTimeout(() => {
        done()
        reject(new Error('NO_ANSWER'))
      }, ANSWER)
      client.on('admin', onadmin)
      client.on('close', onclose)
      client.getChannel(index)
    })
  }
}

function noop(): void {}
