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
    precisions.set(number(channel, INDEX) ?? 0, precisionIn(field(channel, SETTINGS)))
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
// it's written, and written back whole with what ekho doesn't know of kept,
// then read again. Names and channels are kept at once; the rest is kept
// together, and the radio restarts for it.
//
// Fails as RadioAdmin and ChannelWriter do, and with REFUSED when the radio
// kept something else.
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
    if (standard) await this.channels.standardise()
    for (const channel of channels) await this.channels.add(channel)
    return this.admin.next(() => this._change(change))
  }

  async _change(change: RadioChange): Promise<boolean> {
    await this._own(change)
    if (change.position !== undefined) await this._share(change.position)
    const edits = []
    for (const kind of KINDS) {
      const before = await this._read(kind)
      const after = kind === LORA ? loraWith(before, change) : deviceWith(before, change)
      if (after !== null) edits.push({ kind, before, after })
    }
    if (edits.length === 0) return false
    this.admin.tell(varint(BEGIN, 1))
    try {
      for (const { kind, after } of edits) this._write(kind, after)
      for (const { kind } of edits) await this._read(kind)
      if (left(this.client.settings, change).length > 0) throw new Error('REFUSED')
    } catch (err) {
      // As it was, rather than half of it.
      for (const { kind, before } of edits) this._write(kind, before)
      await this._commit()
      throw err
    }
    await this._commit()
    return true
  }

  // Kept for good, once the radio has it. It restarts a few seconds later, so
  // the connection ends here: one over USB can stay open through that, with
  // nobody at the other end.
  async _commit(): Promise<void> {
    this.admin.tell(varint(COMMIT, 1))
    try {
      await this._read(LORA)
    } catch {
      // Its Bluetooth goes at once.
    }
    this.client.destroy()
  }

  // What it says of itself to others.
  async _own({ longName, shortName, reads }: RadioChange): Promise<void> {
    if (longName === undefined && shortName === undefined && reads === undefined) return
    const owner = await this.admin.ask(varint(GET_OWNER, 1), OWNER_IS)
    const wanted = { longName, shortName, reads }
    if (left({ ...this.client.settings, ...ownSettings(owner) }, wanted).length === 0) return
    const kept = changed(owner, {
      ...(longName === undefined ? {} : { [NAMES.longName]: b4a.from(longName) }),
      ...(shortName === undefined ? {} : { [NAMES.shortName]: b4a.from(shortName) }),
      ...(reads === undefined ? {} : { [READS_NONE]: null })
    })
    // Said either way: left out, the radio keeps what it had.
    const said = reads === undefined ? NONE : varint(READS_NONE, reads ? 0 : 1)
    this.admin.tell(bytes(SET_OWNER, b4a.concat([kept, said])))
    this.reader.owner = await this.admin.ask(varint(GET_OWNER, 1), OWNER_IS)
    this.client.emit('settings')
    if (left(this.client.settings, wanted).length > 0) throw new Error('REFUSED')
  }

  // Said on the radio's first channel, and nowhere finer than there.
  async _share(position: number): Promise<void> {
    const { client, admin } = this
    for (const { index, role } of [...client.channels.values()]) {
      if (role === 0) continue
      const channel = await admin.ask(varint(GET_CHANNEL, index + 1), CHANNEL_IS)
      const settings = field(channel, SETTINGS) ?? NONE
      const now = precisionIn(settings)
      const next = index === 0 ? position : Math.min(now, position)
      if (next === now) continue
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
      const kept = precisionIn(field(after, SETTINGS))
      client.precisions.set(index, kept)
      client.emit('settings')
      if (kept !== next) throw new Error('REFUSED')
    }
  }

  _write(kind: number, config: Uint8Array): void {
    this.admin.tell(bytes(SET_CONFIG, bytes(kind, config)))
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

export function precisionIn(settings: Uint8Array | null): number {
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

// Null when it's so already.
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
