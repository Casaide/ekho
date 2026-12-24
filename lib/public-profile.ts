import b4a from 'b4a'
import { base64 } from './radio-link.ts'
import { ABOUT, NAME, isPicture } from './profiles.ts'

// A profile anyone may read, as Nostr has them (kind 0): a name, a line and a
// picture, and the nicks its owner goes by on IRC. The picture is in it, not
// linked to, so no web server learns who looks at it.
export interface PublicProfile {
  name: string
  about: string
  picture: Uint8Array | null
  // `nick@server` each, lowercase (`ircAddress`).
  irc: string[]
}

const JPEG = 'data:image/jpeg;base64,'
// Longer than any of ours, and not worth reading: other apps' can be.
const CONTENT = 48 * 1024
// The most nicks read from one.
const NICKS = 8

// What we don't write ourselves, as another app may have put it there.
function fields(content: string): Record<string, any> {
  try {
    const value = JSON.parse(content)
    return typeof value === 'object' && value !== null && !Array.isArray(value) ? value : {}
  } catch {
    return {}
  }
}

// The content of an event saying this, keeping what else `before` said.
export function write(profile: PublicProfile, before = ''): string {
  const kept = fields(before)
  // Shown by some apps in place of the name.
  delete kept.display_name
  if (profile.picture !== null) kept.picture = JPEG + b4a.toString(profile.picture, 'base64')
  else if (isOurs(kept.picture)) delete kept.picture
  return JSON.stringify({
    ...kept,
    name: profile.name,
    about: profile.about,
    ekho: { irc: profile.irc }
  })
}

// The same with ours taken out: nothing left unless another app wrote some.
export function erase(before: string): string {
  const kept = fields(before)
  if (kept.ekho === undefined) return before
  delete kept.ekho
  delete kept.name
  delete kept.about
  if (isOurs(kept.picture)) delete kept.picture
  return JSON.stringify(kept)
}

// Whether ekho wrote it, and it hasn't been taken down.
export function isWritten(content: string): boolean {
  return fields(content).ekho !== undefined
}

// Anyone's, made fit to show, or null when it says nothing. Text is cut, not
// refused, as other apps allow more; a picture that's a link is passed over,
// since fetching it would tell its server our address.
export function read(content: string): PublicProfile | null {
  if (content.length > CONTENT) return null
  const said = fields(content)
  const name = cut(line(said.name), (s) => b4a.byteLength(s) <= NAME)
  const about = cut(line(said.about), (s) => [...s].length <= ABOUT)
  const picture = isOurs(said.picture) ? decode(said.picture) : null
  if (name === '' && about === '' && picture === null) return null
  const irc = Array.isArray(said.ekho?.irc) ? said.ekho.irc.slice(0, NICKS) : []
  return { name, about, picture, irc: irc.filter((s: unknown) => typeof s === 'string') }
}

export function ircAddress(lowered: string, server: string): string {
  return lowered + '@' + server.toLowerCase()
}

// Our Nostr key as our IRC real name, which a whois shows. Some servers cut it
// at 50 characters, so it's not an npub, which is 63.
const REAL = /^ekho:([A-Za-z0-9_-]{43})$/

export function realname(key: string): string {
  return 'ekho:' + base64(b4a.from(key, 'hex'))
}

// The Nostr key a real name gives, or null for any other.
export function keyIn(real: string): string | null {
  const found = REAL.exec(real)
  if (found === null) return null
  const key = bytes(found[1].replace(/-/g, '+').replace(/_/g, '/') + '=')
  return key === null ? null : b4a.toString(key, 'hex')
}

function isOurs(picture: unknown): picture is string {
  return typeof picture === 'string' && picture.startsWith(JPEG)
}

function decode(picture: string): Uint8Array | null {
  const data = bytes(picture.slice(JPEG.length))
  return data !== null && isPicture(data) ? data : null
}

// Anyone's base64, or null: what isn't any throws.
function bytes(value: string): Uint8Array | null {
  try {
    return b4a.from(value, 'base64')
  } catch {
    return null
  }
}

// One line, with no characters that don't show or that turn text around.
function line(value: unknown): string {
  if (typeof value !== 'string') return ''
  return value
    .replace(/[\u0000-\u001f\u007f-\u009f\u200e\u200f\u2028-\u202e\u2066-\u2069]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

function cut(value: string, fits: (s: string) => boolean): string {
  if (fits(value)) return value
  const letters = [...value].slice(0, ABOUT)
  while (!fits(letters.join('') + '…')) letters.pop()
  return letters.join('') + '…'
}
