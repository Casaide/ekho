import b4a from 'b4a'
import { isPrivate } from './psk.ts'
import { bytes, each, field, whole } from './raw.ts'
import { STANDARD, isStandard, readChannel, same, settings as written } from './channel-link.ts'
import type { ChannelKey } from './channel-link.ts'
import { base64, unbase64 } from './radio-link.ts'
import { left, loraConfig, loraSettings } from './radio-settings.ts'
import type { RadioChange, RadioSettings, Setting } from './radio-settings.ts'
import {
  COUNTRIES,
  LORA_FAST,
  REGIONS,
  PRESETS,
  SHORT_FAST,
  presetsIn,
  slotFor,
  slotsIn
} from './radio-words.ts'

// What to change on a radio for it to hear those around it: for a country, or
// as a link says.

// One way people use a radio.
export interface Use {
  name: string
  says: string
  change: RadioChange
}

// What the people of a country agreed on. A new one is only an entry here.
interface Community {
  change: RadioChange
  uses: Use[]
}

// Numbers as Meshtastic has them.
const CLIENT_MUTE = 1
const ROUTER_LATE = 11
const CLIENT_BASE = 12
const OUR_CHANNELS_ONLY = 2
const HOUR = 3600

const COMMUNITIES: Record<string, Community> = {
  Bulgaria: {
    change: {
      preset: SHORT_FAST,
      hops: 3,
      boost: true,
      online: true,
      passes: OUR_CHANNELS_ONLY,
      channels: [{ name: 'Bulgaria', psk: STANDARD.psk }]
    },
    uses: [
      {
        name: 'I carry it',
        says: 'with you, or by you at home',
        change: { role: CLIENT_MUTE, introduces: 6 * HOUR, reads: true }
      },
      {
        name: 'it stays at home',
        says: 'by a window or on the roof',
        change: { role: CLIENT_BASE, introduces: 72 * HOUR, reads: true }
      },
      {
        name: 'solar relay',
        says: 'up high, on its own',
        change: { role: ROUTER_LATE, introduces: 72 * HOUR, hops: 1, reads: false }
      }
    ]
  }
}

// How the radio's used, where the country has settings of its own for that.
export function usesIn(country: string): Use[] {
  return COMMUNITIES[country]?.uses ?? []
}

// Everything for a country: `use` one of its uses, `region` one of its
// regions, and `preset` another than the usual there.
export function forCountry(
  name: string,
  { use = null, region, preset }: { use?: Use | null; region?: number; preset?: number } = {}
): RadioChange {
  const { regions } = COUNTRIES.find((c) => c.name === name)!
  const own = COMMUNITIES[name]?.change ?? { preset: LORA_FAST }
  return {
    ...own,
    ...use?.change,
    ...forRegion(region ?? regions[0], preset ?? own.preset!)
  }
}

export function forRegion(region: number, preset: number): RadioChange {
  return { region, preset, slot: 0, standard: true }
}

export type Slots = { name: string | null; psk: Uint8Array | null; role: number; index: number }[]

// What of a change isn't so yet: settings, whether the first channel makes
// way, and channels to add.
export function news(
  settings: RadioSettings,
  slots: Slots,
  change: RadioChange
): { settings: Setting[]; first: string | null; channels: ChannelKey[] } {
  const used = slots.filter((slot) => slot.role !== 0)
  const first = used.find((slot) => slot.index === 0)
  const moves = change.standard === true && first !== undefined && !isStandard(first)
  return {
    settings: left(settings, change),
    first: moves ? first.name || 'your first channel' : null,
    channels: (change.channels ?? []).filter((c) => !used.some((slot) => same(slot, c)))
  }
}

export function isNothing({ settings, first, channels }: ReturnType<typeof news>): boolean {
  return settings.length === 0 && first === null && channels.length === 0
}

const LINK = /^https?:\/\/(?:www\.)?meshtastic\.org\/e\/?(?:\?[^#]*)?#([\w-]+)=*(?:\?.*)?$/i
// In Meshtastic's ChannelSet.
const CHANNELS = 1
const LORA = 2

// The radio settings in a Meshtastic link, or null when it has none, or none
// ekho can set: a speed of its own, or a region it doesn't know. Its channels
// beside the first are left out: each is offered on its own.
export function parseSettings(link: string): RadioChange | null {
  const match = LINK.exec(link.trim())
  const data = match === null ? null : unbase64(match[1])
  if (data === null || !whole(data)) return null
  const lora = field(data, LORA)
  if (lora === null || !whole(lora)) return null
  const { region, preset, hops, slot, online } = loraSettings(lora)
  if (!REGIONS.some((r) => r.code === region)) return null
  if (preset === null || !presetsIn(region).some((p) => p.code === preset)) return null
  // One past those there are is nowhere.
  if (slot > slotsIn(region, preset)) return null
  const first = readChannel(each(data, CHANNELS)[0] ?? new Uint8Array(0))
  const standard = isStandard(first)
  return {
    region,
    preset,
    // None at all reaches nobody past the next radio; more than 7 can't be.
    ...(hops >= 1 && hops <= 7 ? { hops } : {}),
    // Theirs may hang on the name of their first channel, which isn't ours.
    slot: slot !== 0 || standard ? slot : slotFor(region, preset, first.name),
    online,
    ...(standard ? { standard } : {})
  }
}

// Whether they can be said to others: a speed set by hand can't, nor one, or a
// region, that ekho doesn't know.
export function isShareable({ region, preset }: RadioSettings): boolean {
  return REGIONS.some((r) => r.code === region) && PRESETS.some((p) => p.code === preset)
}

// Our own radio's settings and public channels, for others. A private one is
// never in it: that goes to people one by one (lib/channel-link.ts).
export function settingsLink(settings: RadioSettings, slots: Slots): string {
  const used = slots.filter((slot) => slot.role !== 0).sort((a, b) => a.index - b.index)
  const first = used.find((slot) => slot.index === 0)
  const open = used.filter((s) => !isStandard(s) && !isPrivate(s.psk))
  const channels = [
    STANDARD,
    ...open.map(({ name, psk }) => ({ name: name ?? '', psk: psk ?? new Uint8Array(0) }))
  ]
  const { region, preset, slot } = settings
  const own = first !== undefined && !isStandard(first) && slot === 0
  const lora = own ? { ...settings, slot: slotFor(region, preset!, first.name ?? '') } : settings
  return (
    'https://meshtastic.org/e/#' +
    base64(
      b4a.concat([
        ...channels.map((channel) => bytes(CHANNELS, written(channel))),
        bytes(LORA, loraConfig(lora))
      ])
    )
  )
}

export function passesOn(role: number): boolean {
  return role !== CLIENT_MUTE
}
