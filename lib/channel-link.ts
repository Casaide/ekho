import b4a from 'b4a'
import crypto from 'hypercore-crypto'
import { bytes, each, field, whole } from './raw.ts'
import { base64, name as shown, unbase64 } from './radio-link.ts'
import { isPrivate } from './psk.ts'
import { parts } from './links.ts'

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

const LINK = /^https?:\/\/(?:www\.)?meshtastic\.org\/e\/?(?:\?[^#]*)?#([\w-]+)=*(?:\?.*)?$/i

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
// damaged or has a channel no radio would take. One with no name is left out:
// that's the standard one every radio has.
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
    // As it is or not at all: another name would be another channel.
    if (raw.length > LONGEST || name === null || !b4a.equals(b4a.from(name), raw)) return null
    if (!found.some((c) => same(c, { name, psk }))) found.push({ name, psk: b4a.from(psk) })
  }
  return found.length === 0 ? null : found
}

// The line that hands a channel to someone, which reads sensibly without
// ekho.
export function invite(channel: ChannelKey): string {
  const kind = isPrivate(channel.psk) ? 'private ' : ''
  return 'join my ' + kind + 'radio channel ' + channel.name + ': ' + channelLink(channel)
}

// A message without its channels' links, where one is read rather than
// opened: they're long, and hold the key.
export function withoutKeys(text: string): string {
  const rest = parts(text).filter((p) => p.url === null || parseChannels(p.url) === null)
  const said = rest.map((p) => p.text).join('')
  if (said === text) return text
  return said.trim().replace(/:$/, '') || 'a radio channel'
}

// What the radio keeps of a channel, in its own words (ChannelSettings).
export function settings({ name, psk }: ChannelKey): Uint8Array {
  return b4a.concat([bytes(PSK, psk), bytes(NAME, b4a.from(name))])
}

export function same(
  a: { name: string | null; psk: Uint8Array | null },
  b: { name: string | null; psk: Uint8Array | null }
): boolean {
  return (a.name ?? '') === (b.name ?? '') && b4a.equals(a.psk ?? NONE, b.psk ?? NONE)
}

const NONE = new Uint8Array(0)
