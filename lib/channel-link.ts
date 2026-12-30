import b4a from 'b4a'
import crypto from 'hypercore-crypto'
import { bytes, each, field, whole } from './raw.ts'
import { base64, name as shown, unbase64 } from './radio-link.ts'
import { isPrivate } from './psk.ts'
import { links, parts } from './links.ts'

// A radio channel as people hand it on: its name, and the key everyone in it
// has.
export interface ChannelKey {
  name: string
  psk: Uint8Array
}

// Field numbers in Meshtastic's ChannelSet and ChannelSettings.
const SETTINGS = 1
const PSK = 2
const NAME = 3

// The longest name a radio keeps, in bytes: it refuses all of a longer one.
export const LONGEST = 11
const KEY = 32
// None, a published key by its number, and keys of the owner's own.
const SIZES = [0, 1, 16, 32]

// What radios do something of their own with. Whoever is in a channel called
// admin can change the settings of every radio in it.
const RESERVED = ['admin', 'gpio', 'serial', 'mqtt']

export function isReserved(name: string): boolean {
  return RESERVED.includes(name.toLowerCase())
}

const LINK = /^https?:\/\/(?:www\.)?meshtastic\.org\/e\/?(?:\?[^#]*)?#([\w-]+)=*(?:\?.*)?$/i

// Any such link, whatever a message has stuck to its end.
const START = /^https?:\/\/(?:www\.)?meshtastic\.org\/e\/?(?:\?[^#]*)?#([\w-]+)/i

// A channel nobody else is in yet.
export function newChannel(name: string): ChannelKey {
  return { name, psk: crypto.randomBytes(KEY) }
}

// A channel's own link, for Meshtastic's apps and ekho alike. It carries the
// key, so whoever has it is in. `add`: beside the channels they have, where
// the apps would otherwise replace them all.
export function channelLink(channel: ChannelKey): string {
  return 'https://meshtastic.org/e/?add=true#' + base64(bytes(SETTINGS, settings(channel)))
}

// The channels in such a link, or null for any other link, or one that's
// damaged or has a channel no radio would take. One with no name is left out,
// as most often it's the standard one every radio has; and so is one with a
// name radios act on by themselves.
export function parseChannels(link: string): ChannelKey[] | null {
  const match = LINK.exec(link.trim())
  if (match === null) return null
  const data = unbase64(match[1])
  if (data === null || !whole(data)) return null
  const found: ChannelKey[] = []
  for (const setting of each(data, SETTINGS)) {
    if (!whole(setting)) return null
    const raw = field(setting, NAME)
    const psk = field(setting, PSK) ?? new Uint8Array(0)
    if (!SIZES.includes(psk.length)) return null
    if (raw === null || raw.length === 0) continue
    const name = shown(raw)
    if (isReserved(b4a.toString(raw))) continue
    // As it is or not at all: another name would be another channel.
    if (raw.length > LONGEST || name === null || !b4a.equals(b4a.from(name), raw)) return null
    if (!found.some((c) => same(c, { name, psk }))) found.push({ name, psk: b4a.from(psk) })
  }
  return found.length === 0 ? null : found
}

// A channel in such a link as it is, whatever its name or key.
export function readChannel(setting: Uint8Array): ChannelKey {
  const name = field(setting, NAME) ?? NONE
  return { name: b4a.toString(name), psk: field(setting, PSK) ?? NONE }
}

// The line that hands a channel to someone, which reads sensibly without
// ekho.
export function invite(channel: ChannelKey): string {
  const kind = isPrivate(channel.psk) ? 'private ' : ''
  return 'join my ' + kind + 'radio channel ' + channel.name + ': ' + channelLink(channel)
}

// A message without its channels' links, where one is read rather than
// opened: they're long, and hold the key. The Android listener does the same
// (Told.java).
export function withoutKeys(text: string): string {
  const rest = parts(text).filter((p) => p.url === null || !START.test(p.url))
  const said = rest.map((p) => p.text).join('')
  if (said === text) return text
  return said.trim().replace(/:$/, '') || 'a radio channel'
}

// Whether a message lets whoever reads it into a private channel, one we'd
// leave out included: a link we can't read may too.
export function holdsKey(text: string): boolean {
  return links(text).some((url) => {
    const match = START.exec(url)
    if (match === null) return false
    const data = unbase64(match[1])
    if (data === null || !whole(data)) return true
    return each(data, SETTINGS).some((s) => !whole(s) || isPrivate(field(s, PSK)))
  })
}

// What the radio keeps of a channel, in its own words (ChannelSettings).
export function settings({ name, psk }: ChannelKey): Uint8Array {
  return b4a.concat([bytes(PSK, psk), bytes(NAME, b4a.from(name))])
}

// The public channel every radio starts with. It has no name: apps call it by
// the preset's.
export const STANDARD: ChannelKey = { name: '', psk: b4a.from([1]) }

export function isStandard({ name, psk }: { name: string | null; psk: Uint8Array | null }) {
  return !name && psk !== null && (b4a.equals(psk, STANDARD.psk) || b4a.equals(psk, WHOLE))
}

export function same(
  a: { name: string | null; psk: Uint8Array | null },
  b: { name: string | null; psk: Uint8Array | null }
): boolean {
  return (a.name ?? '') === (b.name ?? '') && b4a.equals(a.psk ?? NONE, b.psk ?? NONE)
}

const NONE = new Uint8Array(0)
// Its key written out in full.
const WHOLE = b4a.from('d4f1bb3a20290759f0bcffabcf4e6901', 'hex')
