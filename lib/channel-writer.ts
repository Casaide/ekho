import b4a from 'b4a'
import meshtastic from 'bare-meshtastic'
import { bytes, field, fixed, number, varint } from './raw.ts'
import { same, settings } from './channel-link.ts'
import type { ChannelKey } from './channel-link.ts'
import type { Timers } from './link.ts'

const { packet, randomId, decodeAdmin, PORT_ADMIN, CHANNEL_DISABLED } = meshtastic
// One beside the radio's first.
const CHANNEL_SECONDARY = 2

// A slot, as bare-meshtastic reads it.
interface Slot {
  index: number
  name: string | null
  psk: Uint8Array | null
  role: number
}

interface Answer {
  slot: Slot
  passkey: Uint8Array | null
}

// Field numbers in Meshtastic's FromRadio, MeshPacket and Data.
const PACKET = 2
const DATA = 4
const PORT = 1
const PAYLOAD = 2
const REQUEST = 6
// In its AdminMessage.
const GET_CHANNEL = 1
const SET_CHANNEL = 33
const PASSKEY = 101
// In its Channel.
const INDEX = 1
const SETTINGS = 2
const ROLE = 3

// How long the radio has to say what's in a slot, in ms.
const ANSWER = 10_000

// Puts channels on the radio we're connected to, and takes them off. It takes
// that from whoever is connected to it, saves it itself and doesn't restart.
// Each slot is read before it's written, as another app may have changed it,
// and read again after, as one set up for licensed use drops the key. One its
// owner locked answers nothing at all.
//
// The radio's first channel is never touched: which radios hear each other
// can hang on it. bare-meshtastic's `setChannel` can't be used, as it only
// ever writes a channel that's off.
//
// `client` emits `channels` whenever what it has changed. Fails with FULL,
// NAMED (another channel there goes by that name: its chat would be the new
// one's), LICENSED, NO_ANSWER, GONE (the radio went), REFUSED or CHANGED
// (another app put something else there).
export default class ChannelWriter {
  client: any
  stream: any
  timers: Timers

  // What the radio last gave to echo in a change.
  _passkey: Uint8Array | null
  // One change after another.
  _tail: Promise<unknown>

  constructor(client: any, stream: any, timers: Timers) {
    this.client = client
    this.stream = stream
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
    if (slots.some((slot) => named(slot, channel))) throw new Error('NAMED')
    for (const { index, role } of slots) {
      if (index === 0 || role !== CHANNEL_DISABLED) continue
      const now = await this._read(index)
      if (now.role !== CHANNEL_DISABLED) {
        if (same(now, channel)) return index
        if (named(now, channel)) throw new Error('NAMED')
        continue
      }
      this._set(index, settings(channel), CHANNEL_SECONDARY)
      const after = await this._read(index)
      if (after.role === CHANNEL_SECONDARY && same(after, channel)) return index
      // Kept without its key, it would be open to everyone: not left there.
      if (!same(after, { name: channel.name, psk: null })) throw new Error('REFUSED')
      await this._drop(index)
      throw new Error('LICENSED')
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
    this.stream.write(packet(PORT_ADMIN, change, { to, hopLimit: 0 }))
  }

  // What's in a slot now, as the radio says. Only the answer to this very
  // question counts: one to an earlier try can come late.
  _read(index: number): Promise<Slot> {
    const { client, stream, timers } = this
    const id = randomId()
    return new Promise((resolve, reject) => {
      const done = () => {
        timers.clearTimeout(timer)
        stream.off('data', ondata)
        client.off('close', onclose)
      }
      const ondata = (data: Uint8Array) => {
        const said = answerTo(data, id)
        if (said === null) return
        done()
        this._passkey = said.passkey
        const { slot } = said
        const was = client.channels.get(index)
        client.channels.set(index, slot)
        resolve(slot)
        if (was?.role !== slot.role || !same(was, slot)) client.emit('channels')
      }
      const onclose = () => {
        done()
        reject(new Error('GONE'))
      }
      const timer = timers.setTimeout(() => {
        done()
        reject(new Error('NO_ANSWER'))
      }, ANSWER)
      stream.on('data', ondata)
      client.on('close', onclose)
      const ask = varint(GET_CHANNEL, index + 1)
      const opts = { to: client.nodeNum, id, wantResponse: true, hopLimit: 0 }
      stream.write(packet(PORT_ADMIN, ask, opts))
    })
  }
}

// Has the same chat, by name or, with none, by its slot (lib/radio-rooms.ts),
// and isn't it.
function named(slot: Slot, channel: ChannelKey): boolean {
  const name = slot.name || String(slot.index)
  const alike = name.toLowerCase() === channel.name.toLowerCase()
  return slot.role !== CHANNEL_DISABLED && alike && !same(slot, channel)
}

// The radio's answer to a question, by the question's id.
function answerTo(message: Uint8Array, id: number): Answer | null {
  const heard = field(message, PACKET)
  const data = heard === null ? null : field(heard, DATA)
  if (data === null || number(data, PORT) !== PORT_ADMIN || fixed(data, REQUEST) !== id) return null
  const { channel, passkey } = decodeAdmin(field(data, PAYLOAD) ?? new Uint8Array(0))
  return channel === null ? null : { slot: channel, passkey }
}

function noop(): void {}
