import EventEmitter from 'bare-events'
import b4a from 'b4a'
import meshtastic from 'bare-meshtastic'
import { field, fixed, number, signed } from './raw.ts'

const { decode, nodeId, PORT_POSITION } = meshtastic

// Where a radio last said it was.
export interface Spot {
  lat: number
  lon: number
  // How far off it may be, in metres, when its owner has it rounded on
  // purpose; 0 when it's as exact as the radio knows.
  about: number
  // When it said so; 0 when the radio in between didn't keep that.
  at: number
  // What its owner calls it, when its place came with that.
  name?: string
}

// Field numbers in Meshtastic's FromRadio, NodeInfo and Position.
const NODE_INFO = 4
const NODE_NUM = 1
const NODE_USER = 2
const NODE_POSITION = 3
const NODE_HEARD = 5
const LONG_NAME = 2
const LATITUDE = 1
const LONGITUDE = 2
const TIME = 4
const PRECISION = 23
// A position keeps this many bits when nothing is rounded.
const EXACT = 32
// A degree of latitude, in metres.
const DEGREE = 111_320

// Where a message from the radio says some radio is, or null: a position
// just heard, or one in the radio's own list, which bare-meshtastic's Client
// drops (`data`).
export function spotOf(data: Uint8Array, now: number): { id: string; spot: Spot } | null {
  const node = field(data, NODE_INFO)
  if (node !== null) {
    const position = field(node, NODE_POSITION)
    if (position === null) return null
    const said = (fixed(position, TIME) || fixed(node, NODE_HEARD) || 0) * 1000
    const spot = read(position, Math.min(said, now))
    if (spot === null) return null
    const user = field(node, NODE_USER)
    const name = user === null ? null : field(user, LONG_NAME)
    if (name !== null) spot.name = b4a.toString(name)
    return { id: nodeId(number(node, NODE_NUM) ?? 0), spot }
  }
  const { packet } = decode(data)
  if (!packet || packet.data?.portnum !== PORT_POSITION || !packet.data.payload) return null
  const spot = read(packet.data.payload, now)
  return spot === null ? null : { id: nodeId(packet.from), spot }
}

function read(position: Uint8Array, at: number): Spot | null {
  const lat = (signed(position, LATITUDE) ?? 0) / 1e7
  const lon = (signed(position, LONGITUDE) ?? 0) / 1e7
  // Zero, zero is a radio with no fix yet, not one in the Gulf of Guinea.
  if ((lat === 0 && lon === 0) || !onEarth(lat, lon)) return null
  const bits = number(position, PRECISION) ?? 0
  // Rounded to the middle of a square this many bits leave: half its side.
  const about = bits > 0 && bits < EXACT ? Math.round((2 ** (31 - bits) / 1e7) * DEGREE) : 0
  return { lat, lon, about, at }
}

function onEarth(lat: number, lon: number): boolean {
  return Math.abs(lat) <= 90 && Math.abs(lon) <= 180
}

// Radios remembered; past that, the one placed longest ago goes.
const MOST = 500
// As a linked device gets them, newest first.
const SHARED = 100

// Where every radio heard last said it was, kept between runs.
//
// Events: change.
export default class Where extends EventEmitter {
  spots: Map<string, Spot>
  // The user's own radio, known while it's away too.
  own: string | null

  constructor(saved: { own?: string | null; spots?: Record<string, Spot> } = {}) {
    super()
    this.own = saved.own ?? null
    this.spots = kept(saved.spots ?? {})
  }

  // An older one than what's known says nothing new: the radio's list comes
  // again each time it connects. A place heard on its own keeps the name.
  set(id: string, spot: Spot): void {
    const known = this.spots.get(id)
    if (known !== undefined && known.at > spot.at) return
    this.spots.delete(id)
    this.spots.set(id, known?.name === undefined ? spot : { name: known.name, ...spot })
    if (this.spots.size > MOST) this.spots.delete(this._oldest())
    this.emit('change')
  }

  // The newest, for a linked device: to four decimals, about ten metres, so
  // a radio that wobbles in place isn't news.
  shared(): Record<string, Spot> {
    const newest = [...this.spots].sort((a, b) => b[1].at - a[1].at).slice(0, SHARED)
    // In an order that doesn't change as they're heard.
    newest.sort((a, b) => (a[0] < b[0] ? -1 : 1))
    const short = (n: number) => Math.round(n * 1e4) / 1e4
    return Object.fromEntries(
      newest.map(([id, s]) => [
        id,
        { lat: short(s.lat), lon: short(s.lon), about: s.about, at: s.at - (s.at % 3_600_000) }
      ])
    )
  }

  // Everything from another device's `shared`, in place of what was known.
  load(spots: Record<string, Spot>): void {
    this.spots = kept(spots)
    this.emit('change')
  }

  toJSON(): { own: string | null; spots: Record<string, Spot> } {
    return { own: this.own, spots: Object.fromEntries(this.spots) }
  }

  _oldest(): string {
    let oldest = ''
    let at = Infinity
    for (const [id, spot] of this.spots) {
      if (spot.at < at) {
        oldest = id
        at = spot.at
      }
    }
    return oldest
  }
}

// Only the ones that make sense.
function kept(spots: Record<string, Spot>): Map<string, Spot> {
  return new Map(Object.entries(spots).filter(([, spot]) => sound(spot)))
}

function sound(spot: Spot): boolean {
  return (
    typeof spot === 'object' &&
    spot !== null &&
    [spot.lat, spot.lon, spot.about, spot.at].every(Number.isFinite) &&
    onEarth(spot.lat, spot.lon) &&
    (spot.name === undefined || typeof spot.name === 'string')
  )
}
