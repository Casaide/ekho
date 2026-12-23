import { links, parts } from './links.ts'

// A position someone sent: a point, and how far off it may be, in metres,
// when they made it rough; 0 when it's as exact as they had it.
export interface Position {
  lat: number
  lon: number
  about: number
}

// A degree of latitude, in metres.
const DEGREE = 111_320
// Decimals of a degree: about a metre, and about a kilometre. How many there
// are says how exact it is, to ekho and to anyone reading it.
const FINE = 5
const COARSE = 2
// From this many on it's a point, not an area.
const POINT = 4

const NUMBER = '(-?\\d{1,3}(?:\\.\\d+)?)'
const PAIR = NUMBER + '(?:,|%2C)(?:\\+|%20)?' + NUMBER + '(?![\\d.])'
const OSM = /^https?:\/\/(?:www\.)?(?:openstreetmap|osm)\.org\/?[^?#]*\?/i
const LAT = new RegExp('[?&]mlat=' + NUMBER + '(?![\\d.])', 'i')
const LON = new RegExp('[?&]mlon=' + NUMBER + '(?![\\d.])', 'i')
// The other maps people send a point from. Not Google's /maps/@, which is only
// where someone was looking, or a street's picture.
const OTHERS = [
  new RegExp('^https?://maps\\.google\\.[a-z.]+/(?:maps/?)?\\?(?:[^#]*&)?q=(?:loc:)?' + PAIR, 'i'),
  new RegExp(
    '^https?://(?:www\\.)?google\\.[a-z.]+/maps[^?#]*\\?(?:[^#]*&)?(?:q|query)=(?:loc:)?' + PAIR,
    'i'
  ),
  new RegExp('^https?://maps\\.apple\\.com/[^?#]*\\?(?:[^#]*&)?(?:ll|q|coordinate)=' + PAIR, 'i'),
  new RegExp('^https?://(?:www\\.)?google\\.[a-z.]+/maps/(?:place/|search/)' + PAIR, 'i')
]
// What goes before one.
export const PIN = '📍'
// What the Meshtastic app for iPhone writes as it shares a position. The
// position itself goes in a packet of its own, on the radio alone.
const SHARED =
  /^📍 .+ has shared their position (?:with you|and requested a response with your position)\.?$/su

// The point a link to a map marks, or null for any other link.
export function parsePosition(url: string): Position | null {
  if (OSM.test(url)) return read(LAT.exec(url)?.[1], LON.exec(url)?.[1])
  for (const kind of OTHERS) {
    const match = kind.exec(url)
    if (match !== null) return read(match[1], match[2])
  }
  return null
}

// The same position to about a kilometre, or to as near as it's known where
// that's less, as it's read once sent.
export function rough({ lat, lon, about }: Position): Position {
  const digits = about > 0 ? Math.min(COARSE, Math.floor(digitsOf(about) + 0.01)) : COARSE
  const cut = (n: number) => Number(n.toFixed(Math.max(0, digits)))
  return { lat: cut(lat), lon: cut(lon), about: off(Math.max(0, digits)) }
}

// A link that opens on any phone, with ekho or without.
export function positionLink({ lat, lon, about }: Position): string {
  const digits = about > 0 ? Math.max(0, Math.round(digitsOf(about))) : FINE
  return (
    'https://www.openstreetmap.org/?mlat=' + lat.toFixed(digits) + '&mlon=' + lon.toFixed(digits)
  )
}

export function positionText(position: Position): string {
  return PIN + ' ' + positionLink(position)
}

// A message with its positions said in words, for where it's read rather than
// opened.
export function withoutPositions(text: string): string {
  if (!links(text).some((url) => parsePosition(url) !== null)) return text
  return parts(text)
    .map((p) => (p.url !== null && parsePosition(p.url) !== null ? 'a position' : p.text))
    .join('')
}

// Whether a message is an iPhone's saying a position went out beside it.
export function saysShared(text: string): boolean {
  return SHARED.test(text.trim())
}

function read(lat: string | undefined, lon: string | undefined): Position | null {
  if (lat === undefined || lon === undefined) return null
  const at = { lat: Number(lat), lon: Number(lon) }
  if (Math.abs(at.lat) > 90 || Math.abs(at.lon) > 180) return null
  // What a phone with no fix sends.
  if (at.lat === 0 && at.lon === 0) return null
  // One of the two may have lost a zero at its end.
  const digits = Math.max(decimals(lat), decimals(lon))
  return { ...at, about: digits >= POINT ? 0 : off(digits) }
}

function decimals(value: string): number {
  return value.split('.')[1]?.length ?? 0
}

// How far off something cut to this many decimals may be.
function off(digits: number): number {
  return Math.round((DEGREE / 2) * 10 ** -digits)
}

// How many decimals leave it that far off: the way back.
function digitsOf(about: number): number {
  return -Math.log10((2 * about) / DEGREE)
}
