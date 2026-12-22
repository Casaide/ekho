import { center, encode } from 'anypath/geohash'
import type Towns from './towns.ts'
import { LAND, TOWNS } from './world.ts'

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

// From the whole world to a few streets.
const LEAST = 1
const MOST = 60_000
// What's shown around a single point: about 15 km across on a phone.
const NEAR = 4_000
// A degree of latitude, in metres.
const DEGREE = 111_320
const RADIANS = Math.PI / 180
// Closer than this, a few countries across, longitude narrows as it does on
// the ground; from further out it does so less and less, so the world isn't
// squeezed as it's dragged north.
const FLAT = 40
// The squares land is drawn in, in degrees, and how close they're still a
// shape rather than blocks.
const SQUARE = 360 / 256
const BLOCKS = 25

export function toScreen(look: Look, size: Size, point: Point): { x: number; y: number } {
  return {
    x: size.width / 2 + turn(point.lon - look.lon) * narrow(look) * look.scale,
    y: size.height / 2 + (look.lat - point.lat) * look.scale
  }
}

export function toEarth(look: Look, size: Size, x: number, y: number): Point {
  return {
    lat: clamp(look.lat - (y - size.height / 2) / look.scale, -85, 85),
    lon: turn(look.lon + (x - size.width / 2) / (narrow(look) * look.scale))
  }
}

// Dragged by this many pixels: what was under the finger still is.
export function moved(look: Look, size: Size, dx: number, dy: number): Look {
  return { ...toEarth(look, size, size.width / 2 - dx, size.height / 2 - dy), scale: look.scale }
}

export function zoomed(look: Look, by: number): Look {
  return { ...look, scale: clamp(look.scale * by, LEAST, MOST) }
}

// Closer or further out, with what's at that point of the screen kept there.
export function zoomedAt(look: Look, size: Size, x: number, y: number, by: number): Look {
  const at = toEarth(look, size, x, y)
  const { scale } = zoomed(look, by)
  const lat = clamp(at.lat + (y - size.height / 2) / scale, -85, 85)
  const lon = turn(at.lon - (x - size.width / 2) / (narrow({ lat, lon: 0, scale }) * scale))
  return { lat, lon, scale }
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
  const wide = (narrowed: number) =>
    Math.min(
      NEAR,
      (size.width * 0.6) / Math.max(1e-9, (east - west) * narrowed),
      (tall * 0.7) / Math.max(1e-9, north - south)
    )
  const close = wide(Math.cos(middle * RADIANS))
  const scale = close < FLAT ? wide(1) : close
  const look = { lat: middle, lon: turn((west + east) / 2), scale: clamp(scale, LEAST, MOST) }
  // Up a little, out from behind what's below.
  return { ...look, lat: clamp(look.lat - (opts.below ?? 0) / 2 / look.scale, -85, 85) }
}

// The whole world, as wide as the screen, above what covers the bottom.
export function world(size: Size, opts: { below?: number } = {}): Look {
  const below = opts.below ?? 0
  const scale = clamp(Math.min(size.width / 360, (size.height - below) / 150), LEAST, MOST)
  // Most people live north of the equator.
  return { lat: clamp(15 - below / 2 / scale, -85, 85), lon: 10, scale }
}

// Land, from far out: strips to fill, a row of squares each, those in or
// around what's shown. None from close by, where squares say nothing.
export function landIn(look: Look, size: Size): Rect[] {
  if (look.scale >= BLOCKS) return []
  // From furthest out two squares a side are one, so there's less to draw.
  const step = look.scale < 3 ? 2 : 1
  const side = SQUARE * step
  const across = side * narrow(look) * look.scale
  const strips: Rect[] = []
  for (let row = 0; row < LAND.length; row += step) {
    const { y } = toScreen(look, size, { lat: 90 - row * SQUARE, lon: look.lon })
    const height = side * look.scale
    if (y + height < -size.height / 2 || y > size.height * 1.5) continue
    const on = (column: number) => {
      for (let r = row; r < row + step; r++) {
        for (let c = column; c < column + step; c++) if (isLand(r, c)) return true
      }
      return false
    }
    // From the far side of the world round to it again.
    const from = Math.floor(look.lon / side) * step
    const columns = LAND[0].length * 4
    let start = -1
    for (let i = 0; i <= columns; i += step) {
      const lit = i < columns && on(mod(from + i, columns))
      if (lit && start === -1) start = i
      if (lit || start === -1) continue
      const lon = (from + start) * SQUARE - 180
      const x = size.width / 2 + (lon - look.lon) * narrow(look) * look.scale
      const width = ((i - start) / step) * across
      start = -1
      if (x + width < -size.width / 2 || x > size.width * 1.5) continue
      strips.push({ x, y, width, height: Math.max(1, height - (height > 3 ? 1 : 0)) })
    }
  }
  return strips
}

function isLand(row: number, column: number): boolean {
  return ((parseInt(LAND[row][column >> 2], 16) >> (3 - (column & 3))) & 1) === 1
}

// A geohash cell's edges on screen.
export function cellRect(look: Look, size: Size, cell: string): Rect {
  const { lat, lon } = center(cell)
  const bits = cell.length * 5
  const width = (360 / 2 ** Math.ceil(bits / 2)) * narrow(look) * look.scale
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
  const across = size.width / (narrow(look) * look.scale)
  const down = size.height / look.scale
  // The shortest cells that still split what's shown a few ways.
  let length = 2
  const wide = (n: number) => 360 / 2 ** Math.ceil((n * 5) / 2)
  const tall = (n: number) => 180 / 2 ** Math.floor((n * 5) / 2)
  while (length < 6 && (wide(length) > across / 2 || tall(length) > down / 3)) length++
  // From far out a part of the world has tens of thousands: its biggest is
  // known already.
  if (length === 2) {
    return TOWNS.map(([cell, , name]) => ({ name, cell, at: center(cell) })).filter(({ at }) => {
      const { x, y } = toScreen(look, size, at)
      return (
        x > -size.width / 2 && x < size.width * 1.5 && y > -size.height / 2 && y < size.height * 1.5
      )
    })
  }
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
function narrow({ lat, scale }: Look): number {
  const close = clamp(Math.log(scale) / Math.log(FLAT), 0, 1)
  return 1 - close * (1 - Math.cos(lat * RADIANS))
}

function mod(value: number, by: number): number {
  return ((value % by) + by) % by
}

function clamp(value: number, low: number, high: number): number {
  return Math.min(high, Math.max(low, value))
}
