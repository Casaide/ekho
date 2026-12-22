import { center, encode } from 'anypath/geohash'
import type Towns from './towns.ts'

// The map's sums, apart from drawing it: where on screen a position falls,
// what to show at first, and which places and town names fit.

export interface Point {
  lat: number
  lon: number
}

// What the map shows: its middle, and how many pixels a degree of latitude
// takes. Near enough flat for the distances a radio reaches.
export interface Look extends Point {
  scale: number
}

export interface Size {
  width: number
  height: number
}

export interface Rect extends Size {
  x: number
  y: number
}

// From about a country across to a few streets.
const LEAST = 40
const MOST = 60_000
// What's shown around a single point: about 15 km across on a phone.
const NEAR = 4_000
// A degree of latitude, in metres.
const DEGREE = 111_320
const RADIANS = Math.PI / 180

export function toScreen(look: Look, size: Size, point: Point): { x: number; y: number } {
  return {
    x: size.width / 2 + turn(point.lon - look.lon) * narrow(look.lat) * look.scale,
    y: size.height / 2 + (look.lat - point.lat) * look.scale
  }
}

export function toEarth(look: Look, size: Size, x: number, y: number): Point {
  return {
    lat: clamp(look.lat - (y - size.height / 2) / look.scale, -85, 85),
    lon: turn(look.lon + (x - size.width / 2) / (narrow(look.lat) * look.scale))
  }
}

// Dragged by this many pixels: what was under the finger still is.
export function moved(look: Look, size: Size, dx: number, dy: number): Look {
  return { ...toEarth(look, size, size.width / 2 - dx, size.height / 2 - dy), scale: look.scale }
}

export function zoomed(look: Look, by: number): Look {
  return { ...look, scale: clamp(look.scale * by, LEAST, MOST) }
}

// Everything in `points` at once, with room around it, leaving `below` free
// for what covers the bottom.
export function fit(points: Point[], size: Size, opts: { below?: number } = {}): Look {
  const lat = points.map((p) => p.lat)
  const lons = points.map((p) => points[0].lon + turn(p.lon - points[0].lon))
  const [south, north] = [Math.min(...lat), Math.max(...lat)]
  const [west, east] = [Math.min(...lons), Math.max(...lons)]
  const middle = (south + north) / 2
  const tall = size.height - (opts.below ?? 0)
  const scale = Math.min(
    NEAR,
    (size.width * 0.6) / Math.max(1e-9, (east - west) * narrow(middle)),
    (tall * 0.7) / Math.max(1e-9, north - south)
  )
  const look = { lat: middle, lon: turn((west + east) / 2), scale: clamp(scale, LEAST, MOST) }
  // Up a little, out from behind what's below.
  return { ...look, lat: clamp(look.lat - (opts.below ?? 0) / 2 / look.scale, -85, 85) }
}

// A geohash cell's edges on screen.
export function cellRect(look: Look, size: Size, cell: string): Rect {
  const { lat, lon } = center(cell)
  const bits = cell.length * 5
  const width = (360 / 2 ** Math.ceil(bits / 2)) * narrow(look.lat) * look.scale
  const height = (180 / 2 ** Math.floor(bits / 2)) * look.scale
  const middle = toScreen(look, size, { lat, lon })
  return { x: middle.x - width / 2, y: middle.y - height / 2, width, height }
}

// The biggest town of each part of what's shown, biggest first: whatever the
// zoom, a few names spread over it rather than a crowd round a city.
export function townsIn(
  look: Look,
  size: Size,
  towns: Towns
): { name: string; cell: string; at: Point }[] {
  const across = size.width / (narrow(look.lat) * look.scale)
  const down = size.height / look.scale
  // The shortest cells that still split what's shown a few ways.
  let length = 2
  const wide = (n: number) => 360 / 2 ** Math.ceil((n * 5) / 2)
  const tall = (n: number) => 180 / 2 ** Math.floor((n * 5) / 2)
  while (length < 6 && (wide(length) > across / 2 || tall(length) > down / 3)) length++
  const cells = new Set<string>()
  const top = toEarth(look, size, 0, 0)
  for (let y = 0; y <= down + tall(length); y += tall(length)) {
    for (let x = 0; x <= across + wide(length); x += wide(length)) {
      const lat = clamp(top.lat - y, -89.9, 89.9)
      cells.add(encode(lat, turn(top.lon + x), length))
    }
  }
  return [...cells]
    .map((cell) => towns.biggest(cell))
    .filter((town) => town !== null)
    .sort((a, b) => b.population - a.population)
    .map((town) => ({ name: town.name, cell: town.cell, at: center(town.cell) }))
}

export function overlaps(a: Rect, b: Rect): boolean {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height
}

// Metres between two positions.
export function apart(a: Point, b: Point): number {
  const [from, to] = [a.lat * RADIANS, b.lat * RADIANS]
  const half =
    Math.sin((to - from) / 2) ** 2 +
    Math.cos(from) * Math.cos(to) * Math.sin(((b.lon - a.lon) * RADIANS) / 2) ** 2
  return 2 * DEGREE * (180 / Math.PI) * Math.asin(Math.min(1, Math.sqrt(half)))
}

// `400 m`, `2.4 km`, `31 km`.
export function far(metres: number): string {
  if (metres < 1000) return Math.max(10, Math.round(metres / 10) * 10) + ' m'
  const km = metres / 1000
  return (km < 10 ? Math.round(km * 10) / 10 : Math.round(km)) + ' km'
}

// Longitude the short way round.
function turn(lon: number): number {
  return ((((lon + 180) % 360) + 360) % 360) - 180
}

// Degrees of longitude are narrower away from the equator.
function narrow(lat: number): number {
  return Math.cos(lat * RADIANS)
}

function clamp(value: number, low: number, high: number): number {
  return Math.min(high, Math.max(low, value))
}
