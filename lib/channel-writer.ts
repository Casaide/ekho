import b4a from 'b4a'
import meshtastic from 'bare-meshtastic'
import { bytes, field, varint } from './raw.ts'
import { precisionOf } from './radio-settings.ts'
import { STANDARD, isStandard, same, settings } from './channel-link.ts'
import type { ChannelKey } from './channel-link.ts'
import type RadioAdmin from './radio-admin.ts'

const { decodeAdmin, CHANNEL_DISABLED } = meshtastic
const CHANNEL_PRIMARY = 1
// One beside the radio's first.
const CHANNEL_SECONDARY = 2

// A slot, as bare-meshtastic reads it.
interface Slot {
  index: number
  name: string | null
  psk: Uint8Array | null
  role: number
}

// Field numbers in Meshtastic's AdminMessage.
const GET_CHANNEL = 1
const CHANNEL = 2
const SET_CHANNEL = 33
// In its Channel.
const INDEX = 1
const SETTINGS = 2
const ROLE = 3
// In its ChannelSettings.
const MODULE = 7

const NONE = new Uint8Array(0)

// Puts channels on the radio we're connected to, and takes them off. It takes
// that from whoever is connected to it, saves it itself and doesn't restart.
// Each slot is read before it's written, as another app may have changed it,
// and read again after, as one set up for licensed use drops the key. One its
// owner locked answers nothing at all.
//
// The radio's first channel is touched only by `standardise`: a radio says who
// it is on that one, and in some regions its name picks the frequency.
// bare-meshtastic's `setChannel` can't be used, as it only ever writes a
// channel that's off.
//
// `client` emits `channels` whenever what it has changed. Fails with FULL,
// NAMED (another channel there goes by that name: its chat would be the new
// one's), LICENSED, NO_ANSWER, GONE (the radio went), REFUSED or CHANGED
// (another app put something else there).
export default class ChannelWriter {
  client: any
  admin: RadioAdmin

  constructor(client: any, admin: RadioAdmin) {
    this.client = client
    this.admin = admin
  }

  // The slot it's in: the first free one, or where it already was.
  add(channel: ChannelKey): Promise<number> {
    return this.admin.next(() => this._add(channel))
  }

  drop(index: number): Promise<void> {
    return this.admin.next(() => this._drop(index))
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

  // Fails as adding them would, for a name or for room, with nothing changed.
  check(wanted: ChannelKey[], standard: boolean): void {
    const slots = [...this.client.channels.values()] as Slot[]
    const used = slots.filter((slot) => slot.role !== CHANNEL_DISABLED)
    const isNew = (channel: ChannelKey) => !used.some((slot) => same(slot, channel))
    const added = wanted.filter(isNew)
    if (added.some((channel) => slots.some((slot) => named(slot, channel)))) {
      throw new Error('NAMED')
    }
    const first = used.find((slot) => slot.index === 0)
    const moves =
      standard &&
      first !== undefined &&
      !isStandard(first) &&
      !used.some((slot) => slot.index !== 0 && same(slot, first))
    if (added.length + (moves ? 1 : 0) > slots.length - used.length) throw new Error('FULL')
  }

  // Puts Meshtastic's own public channel first, where radios say who they are,
  // and what was there in a slot after it, whole. Where the radio is, is never
  // told there because the other was told.
  standardise(): Promise<void> {
    return this.admin.next(() => this._standardise())
  }

  async _standardise(): Promise<void> {
    const { client } = this
    const { channels } = client
    const first = await this._ask(0)
    // One that doesn't say whether it's told where the radio is, is told
    // exactly by some radios (firmware before 2.7.26): said outright.
    const was = field(first, SETTINGS) ?? NONE
    const said = field(was, MODULE) !== null
    const standard = isStandard(decoded(first))
    if (standard && said) return
    const wanted = b4a.concat([standard ? was : settings(STANDARD), bytes(MODULE, NONE)])
    if (!standard) {
      let free: number | null = null
      for (const index of [...channels.keys()].sort((a: number, b: number) => a - b)) {
        if (index === 0) continue
        const slot = decoded(await this._ask(index))
        // One already moved, before it got no further.
        const moved = slot.role !== CHANNEL_DISABLED && same(slot, decoded(first))
        if (moved) free = index
        else if (slot.role === CHANNEL_DISABLED) free ??= index
        if (moved) break
      }
      if (free === null) throw new Error('FULL')
      this._set(free, was, CHANNEL_SECONDARY)
      const moved = await this._ask(free)
      if (!same(decoded(moved), decoded(first))) throw new Error('REFUSED')
      // Said before it's so: what's written meanwhile in the chat of the one
      // that was first goes where it is now, never to everyone.
      this._keep(moved)
      this._keep(slotOf(0, wanted, CHANNEL_PRIMARY))
      client.emit('channels')
    }
    try {
      this._set(0, wanted, CHANNEL_PRIMARY)
      const now = await this._ask(0)
      this._keep(now)
      if (!isStandard(decoded(now))) throw new Error('REFUSED')
    } catch (err) {
      // Which one is first isn't known: connecting again asks.
      client.destroy()
      throw err
    }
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
    this.admin.tell(bytes(SET_CHANNEL, slotOf(index, what, role)))
  }

  // What's in a slot now, as the radio says.
  async _read(index: number): Promise<Slot> {
    const was = this.client.channels.get(index)
    const slot = this._keep(await this._ask(index))
    if (was?.role !== slot.role || !same(was, slot)) this.client.emit('channels')
    return slot
  }

  _ask(index: number): Promise<Uint8Array> {
    return this.admin.ask(varint(GET_CHANNEL, index + 1), CHANNEL)
  }

  _keep(answer: Uint8Array): Slot {
    const slot = decoded(answer)
    this.client.channels.set(slot.index, slot)
    this.client.precisions.set(slot.index, precisionOf(answer))
    return slot
  }
}

function slotOf(index: number, what: Uint8Array, role: number): Uint8Array {
  return b4a.concat([varint(INDEX, index), bytes(SETTINGS, what), varint(ROLE, role)])
}

function decoded(channel: Uint8Array): Slot {
  return decodeAdmin(bytes(CHANNEL, channel)).channel!
}

// Has the same chat, by name or, with none, by its slot (lib/radio-rooms.ts),
// and isn't it.
function named(slot: Slot, channel: ChannelKey): boolean {
  const name = slot.name || String(slot.index)
  const alike = name.toLowerCase() === channel.name.toLowerCase()
  return slot.role !== CHANNEL_DISABLED && alike && !same(slot, channel)
}
