import b4a from 'b4a'
import { bytes, changed, field, number, varint } from './raw.ts'
import { LORA_FAST } from './radio-words.ts'
import type { ChannelKey } from './channel-link.ts'
import type ChannelWriter from './channel-writer.ts'
import type RadioAdmin from './radio-admin.ts'

// How a radio is set up, as far as ekho goes: numbers as Meshtastic has them
// (lib/radio-words.ts).
export interface RadioSettings {
  // 0 while none is chosen: until then the radio sends nothing.
  region: number
  // Null for one set by hand, not one of Meshtastic's.
  preset: number | null
  hops: number
  // The frequency slot, 0 for the usual one.
  slot: number
  // Listens harder, for a little more battery.
  boost: boolean
  // Others may pass its public messages on to the internet.
  online: boolean
  role: number
  // Whose messages it passes on.
  passes: number
  // How often it says who it is, in seconds.
  introduces: number
  longName: string
  shortName: string
  // Someone reads what's sent to it. One that only passes messages on says no.
  reads: boolean
  // How exactly it says where it is, in bits: 0 not at all, 32 exactly.
  position: number
}

// What to change of them, and channels to put beside those it has.
export interface RadioChange extends Partial<RadioSettings> {
  channels?: ChannelKey[]
  // Meshtastic's own public channel first, and what was there after it.
  standard?: boolean
}

export type Setting = keyof RadioSettings

// Field numbers in Meshtastic's FromRadio, NodeInfo and Config.
const NODE_INFO = 4
const NODE_NUM = 1
const NODE_USER = 2
const CONFIG = 5
const CHANNEL = 10
export const DEVICE = 1
export const LORA = 6
// In its DeviceConfig and LoRaConfig.
const DEVICE_FIELDS = { role: 1, passes: 6, introduces: 7 }
const LORA_FIELDS = { preset: 2, region: 7, hops: 8, slot: 11, boost: 13, online: 105 }
const BY_PRESET = 1
const SENDS = 9
const FREQUENCY = 14
// In its User.
const NAMES = { longName: 2, shortName: 3 }
const READS_NONE = 9
// In its Channel, ChannelSettings and ModuleSettings.
const INDEX = 1
const SETTINGS = 2
const ROLE = 3
const MODULE = 7
const PRECISION = 1
// In its AdminMessage.
const GET_CHANNEL = 1
const CHANNEL_IS = 2
const GET_OWNER = 3
const OWNER_IS = 4
const GET_CONFIG = 5
const CONFIG_IS = 6
const SET_OWNER = 32
const SET_CHANNEL = 33
const SET_CONFIG = 34
const BEGIN = 64
const COMMIT = 65

// Each kind of setting's number in a request is one less than in its answer.
const KINDS = [DEVICE, LORA]

// The longest names a radio keeps, in bytes.
export const LONG_NAME = 39
export const SHORT_NAME = 4

const NONE = new Uint8Array(0)

// What a radio says of its settings as it syncs, by kind, put together.
export class SettingsReader {
  configs: Map<number, Uint8Array>
  owner: Uint8Array

  constructor() {
    this.configs = new Map()
    this.owner = NONE
  }

  // How exactly each channel is told where the radio is, by index, goes in
  // `precisions`.
  read(data: Uint8Array, own: number, precisions: Map<number, number>): void {
    const config = field(data, CONFIG)
    if (config !== null) this.keep(config)
    const node = field(data, NODE_INFO)
    if (node !== null && number(node, NODE_NUM) === own) this.owner = field(node, NODE_USER) ?? NONE
    const channel = field(data, CHANNEL)
    if (channel === null) return
    precisions.set(number(channel, INDEX) ?? 0, precisionOf(channel))
  }

  keep(config: Uint8Array): void {
    for (const kind of KINDS) {
      const said = field(config, kind)
      if (said !== null) this.configs.set(kind, said)
    }
  }

  // Null until it said them.
  settings(precisions: Map<number, number>): RadioSettings | null {
    const lora = this.configs.get(LORA)
    if (lora === undefined) return null
    return {
      ...loraSettings(lora),
      ...deviceSettings(this.configs.get(DEVICE) ?? NONE),
      ...ownSettings(this.owner),
      position: precisions.get(tellsWhere(precisions)!) ?? 0
    }
  }
}

// Changes the settings of the radio we're connected to. Each is read before
// it's written, and written back whole with what ekho doesn't know of kept.
// Channels are kept at once; the rest goes together, and the radio restarts
// for it: what it kept is known only once it's back (lib/radio-setup.ts).
//
// Fails as RadioAdmin and ChannelWriter do, with nothing but channels changed.
export default class SettingsWriter {
  client: any
  admin: RadioAdmin
  channels: ChannelWriter
  reader: SettingsReader

  constructor(client: any, admin: RadioAdmin, channels: ChannelWriter, reader: SettingsReader) {
    this.client = client
    this.admin = admin
    this.channels = channels
    this.reader = reader
  }

  // Whether the radio restarts for it. The connection ends then.
  async change({ channels = [], standard = false, ...change }: RadioChange): Promise<boolean> {
    this.channels.check(channels, standard)
    if (standard) await this.channels.standardise()
    for (const channel of channels) await this.channels.add(channel)
    return this.admin.next(() => this._change(change))
  }

  // Fails when nobody's at the other end any more.
  async asks(): Promise<void> {
    await this.admin.next(() => this.admin.ask(varint(GET_OWNER, 1), OWNER_IS))
  }

  // One left halfway when the connection went: the radio has it, and keeps it
  // only once told to.
  finish(): Promise<void> {
    return this.admin.next(() => this._commit())
  }

  async _change(change: RadioChange): Promise<boolean> {
    if (change.position !== undefined) await this._share(change.position)
    const edits = []
    const owner = ownerWith(await this.admin.ask(varint(GET_OWNER, 1), OWNER_IS), change)
    if (owner !== null) edits.push(bytes(SET_OWNER, owner))
    const device = deviceWith(await this._read(DEVICE), change)
    if (device !== null) edits.push(bytes(SET_CONFIG, bytes(DEVICE, device)))
    const lora = loraWith(await this._read(LORA), change)
    if (lora !== null) edits.push(bytes(SET_CONFIG, bytes(LORA, lora)))
    if (edits.length === 0) return false
    // With nothing waited for in between: a connection that goes halfway
    // leaves the radio with settings it uses and never saves.
    this.admin.tell(varint(BEGIN, 1))
    for (const edit of edits) this.admin.tell(edit)
    await this._commit()
    return true
  }

  // Kept for good, once the radio has it. It restarts a few seconds later, so
  // the connection ends here: one over USB can stay open through that, with
  // nobody at the other end.
  //
  // `client.kept`: whether it was surely told. Over Bluetooth it can be the
  // radio that goes, as it was, or the connection just before.
  async _commit(): Promise<void> {
    const { client, admin } = this
    client.kept = false
    admin.tell(varint(COMMIT, 1)).then((heard) => (client.kept ||= heard))
    try {
      await this._read(LORA)
      client.kept = true
    } catch {
      // Its Bluetooth goes at once.
    }
    client.destroy()
  }

  // Said on the radio's first channel, and nowhere finer than there.
  async _share(position: number): Promise<void> {
    const { client, admin } = this
    // Left unsaid on the first, some radios answer whoever asks with exactly
    // where they are (firmware before 2.7.26).
    for (const { index, role } of [...client.channels.values()]) {
      if (role === 0) continue
      const channel = await admin.ask(varint(GET_CHANNEL, index + 1), CHANNEL_IS)
      const settings = field(channel, SETTINGS) ?? NONE
      const now = precisionIn(settings)
      const next = index === 0 ? position : Math.min(now, position)
      const said = index !== 0 || field(settings, MODULE) !== null
      if (next === now && said) continue
      const module = changed(field(settings, MODULE) ?? NONE, { [PRECISION]: next })
      const wanted = changed(settings, { [MODULE]: module })
      admin.tell(
        bytes(
          SET_CHANNEL,
          b4a.concat([
            varint(INDEX, index),
            bytes(SETTINGS, wanted),
            varint(ROLE, number(channel, ROLE) ?? 0)
          ])
        )
      )
      const after = await admin.ask(varint(GET_CHANNEL, index + 1), CHANNEL_IS)
      const kept = precisionOf(after)
      client.precisions.set(index, kept)
      client.emit('settings')
      if (kept !== next) throw new Error('REFUSED')
    }
  }

  async _read(kind: number): Promise<Uint8Array> {
    this.reader.keep(await this.admin.ask(varint(GET_CONFIG, kind - 1), CONFIG_IS))
    return this.reader.configs.get(kind) ?? NONE
  }
}

// The channel a radio says where it is on: the first that's told at all, by
// index, or null for none.
export function tellsWhere(precisions: Map<number, number>): number | null {
  const told = [...precisions].filter(([, bits]) => bits > 0).map(([index]) => index)
  return told.length === 0 ? null : Math.min(...told)
}

// What of a change a radio doesn't have yet, channels aside.
export function left(settings: RadioSettings, change: RadioChange): Setting[] {
  return (Object.keys(settings) as Setting[]).filter(
    (key) => change[key] !== undefined && change[key] !== settings[key]
  )
}

// What Meshtastic's own LoRaConfig says, as a channel link carries it too.
export function loraSettings(lora: Uint8Array) {
  const { preset, region, hops, slot, boost, online } = LORA_FIELDS
  return {
    region: number(lora, region) ?? 0,
    preset: number(lora, BY_PRESET) === 1 ? (number(lora, preset) ?? LORA_FAST) : null,
    hops: number(lora, hops) ?? 0,
    slot: number(lora, slot) ?? 0,
    boost: number(lora, boost) === 1,
    online: number(lora, online) === 1
  }
}

// The same, written for others: only what theirs need to hear ours.
export function loraConfig(settings: RadioSettings): Uint8Array {
  const { region, preset, hops, slot, online } = settings
  return changed(NONE, {
    [BY_PRESET]: true,
    [LORA_FIELDS.preset]: preset,
    [LORA_FIELDS.region]: region,
    [LORA_FIELDS.hops]: hops,
    [SENDS]: true,
    [LORA_FIELDS.slot]: slot,
    [LORA_FIELDS.online]: online
  })
}

// One that's off tells nobody.
export function precisionOf(channel: Uint8Array): number {
  return number(channel, ROLE) ? precisionIn(field(channel, SETTINGS)) : 0
}

function precisionIn(settings: Uint8Array | null): number {
  const module = settings === null ? null : field(settings, MODULE)
  return module === null ? 0 : (number(module, PRECISION) ?? 0)
}

function deviceSettings(device: Uint8Array) {
  return {
    role: number(device, DEVICE_FIELDS.role) ?? 0,
    passes: number(device, DEVICE_FIELDS.passes) ?? 0,
    introduces: number(device, DEVICE_FIELDS.introduces) ?? 0
  }
}

function ownSettings(owner: Uint8Array) {
  return {
    longName: b4a.toString(field(owner, NAMES.longName) ?? NONE),
    shortName: b4a.toString(field(owner, NAMES.shortName) ?? NONE),
    reads: number(owner, READS_NONE) !== 1
  }
}

// Null when it's so already, as below.
function ownerWith(owner: Uint8Array, change: RadioChange): Uint8Array | null {
  const now = ownSettings(owner)
  const { longName = now.longName, shortName = now.shortName, reads = now.reads } = change
  const alike = longName === now.longName && shortName === now.shortName && reads === now.reads
  if (alike) return null
  const kept = changed(owner, {
    [NAMES.longName]: b4a.from(longName),
    [NAMES.shortName]: b4a.from(shortName),
    [READS_NONE]: null
  })
  // Said either way: left out, the radio keeps what it had.
  return b4a.concat([kept, varint(READS_NONE, reads ? 0 : 1)])
}

function loraWith(lora: Uint8Array, change: RadioChange): Uint8Array | null {
  const now = loraSettings(lora)
  const values = edits(now, LORA_FIELDS, change)
  if (values === null) return null
  const { region, preset } = change
  return changed(lora, {
    ...values,
    // One of Meshtastic's, on its own frequency, and sending.
    ...(preset === undefined ? {} : { [BY_PRESET]: true }),
    ...(preset === undefined && region === undefined ? {} : { [FREQUENCY]: null, [SENDS]: true })
  })
}

function deviceWith(device: Uint8Array, change: RadioChange): Uint8Array | null {
  const values = edits(deviceSettings(device), DEVICE_FIELDS, change)
  return values === null ? null : changed(device, values)
}

function edits(now: Record<string, unknown>, fields: Record<string, number>, change: RadioChange) {
  const values: Record<number, number | boolean> = {}
  for (const [key, num] of Object.entries(fields)) {
    const wanted = change[key as Setting]
    if (wanted !== undefined && wanted !== now[key]) values[num] = wanted as number | boolean
  }
  return Object.keys(values).length === 0 ? null : values
}
