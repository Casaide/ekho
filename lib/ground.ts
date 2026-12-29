import b4a from 'b4a'
import { toEarth, toScreen } from './map.ts'
import type { Look, Size } from './map.ts'
import { BUILT, LAKE, LANE, RIVER, ROAD, STREAM, reader } from './details.ts'
import type Details from './details.ts'
import type { Detail } from './details.ts'

// The map's background as a picture: land, water, borders, roads, and where
// people live. Drawn here from outlines inside the app
// (`scripts/outlines.cjs`, `scripts/details.cjs`), because thousands of short lines are more than
// views can carry, and because nothing may be fetched.

export interface Paints {
  // The sea, lakes and rivers.
  water: string
  land: string
  border: string
  coast: string
  // Where people live, laid thinly over the land.
  town: string
  road: string
}

// Where people live: where, and how far out from it in degrees.
export interface Patch {
  lat: number
  lon: number
  about: number
}

interface Line {
  border: boolean
  // Longitude and latitude, in turn.
  points: Float32Array
  west: number
  east: number
  south: number
  north: number
}

// Closer than this, in pixels a degree, the fine outlines.
const FINE = 24
// Closer than this, borders between countries.
const BORDERS = 6
// Closer than this rivers, lakes, towns and main roads: about a country across.
const NEAR = 90
// And closer than this, a province, small roads and rivers.
const CLOSE = 420
// Each pixel is a byte: whether it's land, what's over it, and how much of
// that covers it. The file's palette has the colour of each.
const LAND = 128
const COAST = 16
const BORDER = 32
const TOWN = 48
const WATER = 64
const WAY = 80
// Added to those two where people live, so they go over the tint there too.
const LIVED = 32
const COVER = 15
const OVER = 112
// How much a town tints the land, at most.
const TINT = 0.12
// A border's dash, and as much again between two.
const DASH = 4
// The outlines run past the date line on either side, and so can the screen.
const TURNS = [-1080, -720, -360, 0, 360, 720, 1080]
const HEADER = 54 + 256 * 4

export default class Ground {
  _data: Uint8Array
  // Far, then near. Read the first time it's drawn.
  _levels: Line[][] | null
  _details: Details | null

  constructor(data: Uint8Array, details: Details | null = null) {
    this._data = data
    this._details = details
    this._levels = null
  }

  // What `look` shows on a screen of `size`, and half a screen more on every
  // side to drag in, as a BMP with `sharp` pixels to one of the screen's.
  draw(
    look: Look,
    size: Size,
    paints: Paints,
    opts: { sharp?: number; towns?: Patch[] } = {}
  ): { image: Uint8Array; width: number; height: number } {
    const { sharp = 1, towns = [] } = opts
    // Rows are padded to four bytes, so the width is kept to that.
    const width = Math.ceil((size.width * 2 * sharp) / 4) * 4
    const height = Math.ceil(size.height * 2 * sharp)
    const image = bitmap(width, height, paints)
    const pixels = image.subarray(HEADER)

    const levels = (this._levels ??= read(this._data))
    const lines = levels[look.scale < FINE ? 0 : 1]
    // Flat, so two points give the rest.
    const zero = toScreen(look, size, look)
    const one = toScreen(look, size, { lat: look.lat + 1, lon: look.lon + 1 })
    const [across, down] = [(one.x - zero.x) * sharp, (one.y - zero.y) * sharp]
    const left = (zero.x + size.width / 2) * sharp - look.lon * across
    const top = (zero.y + size.height / 2) * sharp - look.lat * down

    // Round the world, so what's over the date line is next door.
    const shown: { line: Line; left: number }[] = []
    for (const turn of TURNS) {
      const from = left + turn * across
      for (const line of lines) {
        // Off to the right it covers nothing here; off to the left it still
        // says where land begins.
        if (line.west * across + from > width) continue
        if (line.north * down + top > height || line.south * down + top < 0) continue
        shown.push({ line, left: from })
      }
    }
    fill(pixels, width, height, shown, across, down, top)
    const place = { left, top, across, down }
    const details = this._around(look, size)
    for (const { parts } of details.filter(({ kind }) => kind === BUILT)) {
      area(pixels, width, height, parts, place, (at, count) => {
        for (let i = at; i < at + count; i++) {
          if (pixels[i] === LAND) pixels[i] = LAND | TOWN | COVER
        }
      })
    }
    for (const { parts } of details.filter(({ kind }) => kind === LAKE)) {
      area(pixels, width, height, parts, place, (at, count) => pixels.fill(0, at, at + count))
    }
    // The rest, where nothing says how they lie: as wide as how many live there.
    for (const { lat, lon, about } of towns) {
      const x = left + lon * across
      const y = top + lat * down
      const at = Math.floor(y) * width + Math.floor(x)
      const inside = x >= 0 && x < width && y >= 0 && y < height
      if (inside && (pixels[at] & OVER) === TOWN) continue
      disc(pixels, width, height, x, y, Math.max(1.5 * sharp, about * -down))
    }
    for (const { kinds, over, thick } of WAYS) {
      for (const { parts } of details.filter(({ kind }) => kinds === kind)) {
        // Thicker as it's closer, as they are.
        const half = (thick * sharp * Math.min(2.2, Math.max(1, look.scale / 1500))) / 2
        for (const points of parts) trail(pixels, width, height, points, place, over, half)
      }
    }
    for (const border of look.scale < BORDERS ? [false] : [true, false]) {
      for (const { line, left } of shown) {
        if (line.border !== border || line.east * across + left < 0) continue
        stroke(pixels, width, height, line, left, top, across, down, sharp)
      }
    }
    return { image, width, height }
  }

  // What there is over all that's drawn, by how close it is.
  _around(look: Look, size: Size): Detail[] {
    if (this._details === null || look.scale < NEAR) return []
    const from = toEarth(look, size, -size.width / 2, size.height * 1.5)
    const to = toEarth(look, size, size.width * 1.5, -size.height / 2)
    const east = to.lon < from.lon ? to.lon + 360 : to.lon
    // Drawn from where it's looked at, as the outlines are.
    const by = from.lon > look.lon ? -360 : 0
    const found = this._details.within(
      { lat: from.lat, lon: from.lon + by },
      { lat: to.lat, lon: east + by }
    )
    if (look.scale >= CLOSE) return found
    return found.filter(({ kind }) => kind !== STREAM && kind !== LANE)
  }
}

// Where a degree falls, in pixels.
interface Place {
  left: number
  top: number
  across: number
  down: number
}

// Lines, in the order they're drawn: roads go over rivers.
const WAYS = [
  { kinds: STREAM, over: WATER, thick: 1.1 },
  { kinds: RIVER, over: WATER, thick: 2.4 },
  { kinds: LANE, over: WAY, thick: 1 },
  { kinds: ROAD, over: WAY, thick: 1.8 }
]

function trail(
  pixels: Uint8Array,
  width: number,
  height: number,
  points: Float32Array,
  { left, top, across, down }: Place,
  kind: number,
  half: number
): void {
  let ax = points[0] * across + left
  let ay = points[1] * down + top
  for (let i = 2; i < points.length; i += 2) {
    const bx = points[i] * across + left
    const by = points[i + 1] * down + top
    segment(pixels, width, height, ax, ay, bx, by, kind, half, 0, Infinity)
    ax = bx
    ay = by
  }
}

// Every run of pixels inside an area, a row at a time.
function area(
  pixels: Uint8Array,
  width: number,
  height: number,
  parts: Float32Array[],
  { left, top, across, down }: Place,
  paint: (at: number, count: number) => void
): void {
  const rows = new Map<number, number[]>()
  for (const points of parts) {
    const last = points.length - 2
    for (let i = 0; i <= last; i += 2) {
      const j = i === 0 ? last : i - 2
      const [ax, ay] = [points[j] * across + left, points[j + 1] * down + top]
      const [bx, by] = [points[i] * across + left, points[i + 1] * down + top]
      const from = Math.max(0, Math.ceil(Math.min(ay, by) - 0.5))
      const to = Math.min(height - 1, Math.ceil(Math.max(ay, by) - 0.5) - 1)
      const slope = (bx - ax) / (by - ay)
      for (let y = from; y <= to; y++) {
        const x = ax + (y + 0.5 - ay) * slope
        const cuts = rows.get(y)
        if (cuts === undefined) rows.set(y, [x])
        else cuts.push(x)
      }
    }
  }
  for (const [y, cuts] of rows) {
    cuts.sort((a, b) => a - b)
    for (let i = 1; i < cuts.length; i += 2) {
      const from = Math.max(0, Math.round(cuts[i - 1]))
      const to = Math.min(width, Math.round(cuts[i]))
      if (to > from) paint(y * width + from, to - from)
    }
  }
}

// Land, a row at a time: every coast crossed goes from sea to land or back.
function fill(
  pixels: Uint8Array,
  width: number,
  height: number,
  shown: { line: Line; left: number }[],
  across: number,
  down: number,
  top: number
): void {
  const rows: number[][] = Array.from({ length: height }, () => [])
  const edge = (ax: number, ay: number, bx: number, by: number) => {
    // Rows are crossed at their middles.
    const from = Math.max(0, Math.ceil(Math.min(ay, by) - 0.5))
    const to = Math.min(height - 1, Math.ceil(Math.max(ay, by) - 0.5) - 1)
    const slope = (bx - ax) / (by - ay)
    for (let y = from; y <= to; y++) rows[y].push(ax + (y + 0.5 - ay) * slope)
  }
  for (const { line, left } of shown) {
    if (line.border) continue
    const { points } = line
    const last = points.length - 2
    // All off to the left, only where it starts and ends matters.
    const step = line.east * across + left < 0 ? last : 2
    if (step === 0) continue
    for (let i = step; i <= last; i += step) {
      edge(
        points[i - step] * across + left,
        points[i - step + 1] * down + top,
        points[i] * across + left,
        points[i + 1] * down + top
      )
    }
  }
  rows.forEach((cuts, y) => {
    cuts.sort((a, b) => a - b)
    // Land to the right edge and beyond.
    if (cuts.length % 2 !== 0) cuts.push(width)
    for (let i = 1; i < cuts.length; i += 2) {
      const from = Math.max(0, Math.round(cuts[i - 1]))
      const to = Math.min(width, Math.round(cuts[i]))
      if (to > from) pixels.fill(LAND, y * width + from, y * width + to)
    }
  })
}

function stroke(
  pixels: Uint8Array,
  width: number,
  height: number,
  line: Line,
  left: number,
  top: number,
  across: number,
  down: number,
  sharp: number
): void {
  const { points, border } = line
  const kind = border ? BORDER : COAST
  const half = ((border ? 1 : 1.2) * sharp) / 2
  const dash = border ? DASH * sharp : Infinity
  let gone = 0
  let ax = points[0] * across + left
  let ay = points[1] * down + top
  for (let i = 2; i < points.length; i += 2) {
    const bx = points[i] * across + left
    const by = points[i + 1] * down + top
    const long = Math.hypot(bx - ax, by - ay)
    // Points nearer than half a pixel are one, or the world is a blur.
    if (long < 0.5 && i < points.length - 2) continue
    // Where the outlines were cut to lie flat isn't coast.
    if (!cut(points, i)) {
      segment(pixels, width, height, ax, ay, bx, by, kind, half, gone, dash)
    }
    gone += long
    ax = bx
    ay = by
  }
}

function cut(points: Float32Array, i: number): boolean {
  const edge = (at: number) => Math.abs(points[at]) === 180 || points[at + 1] < -89
  return edge(i) && edge(i - 2)
}

// One straight line, stepped along its longer way, each step covering the
// few pixels across it in part, so it's smooth.
function segment(
  pixels: Uint8Array,
  width: number,
  height: number,
  ax: number,
  ay: number,
  bx: number,
  by: number,
  kind: number,
  half: number,
  gone: number,
  dash: number
): void {
  const flat = Math.abs(bx - ax) >= Math.abs(by - ay)
  if (flat ? ax > bx : ay > by) {
    // The same line the other way, its dashes counted back from the end.
    const long = Math.hypot(bx - ax, by - ay)
    segment(pixels, width, height, bx, by, ax, ay, kind, half, -gone - long, dash)
    return
  }
  // `m` is along it, `c` across.
  const [am, ac, bm, bc] = flat ? [ax, ay, bx, by] : [ay, ax, by, bx]
  const [mEnd, cEnd] = flat ? [width, height] : [height, width]
  if (bm === am) return
  const slope = (bc - ac) / (bm - am)
  const stretch = Math.sqrt(1 + slope * slope)
  const reach = half * stretch
  const from = Math.max(0, Math.round(am - 0.5))
  const to = Math.min(mEnd - 1, Math.round(bm - 0.5))
  for (let m = from; m <= to; m++) {
    const along = gone + (m + 0.5 - am) * stretch
    if (Math.floor(along / dash) % 2 !== 0) continue
    const c = ac + (m + 0.5 - am) * slope
    const last = Math.min(cEnd - 1, Math.floor(c + reach + 0.5))
    for (let n = Math.max(0, Math.floor(c - reach - 0.5)); n <= last; n++) {
      const cover = Math.min(1, reach + 0.5 - Math.abs(n + 0.5 - c))
      if (cover > 0) put(pixels, flat ? m + n * width : n + m * width, kind, cover)
    }
  }
}

function disc(
  pixels: Uint8Array,
  width: number,
  height: number,
  x: number,
  y: number,
  radius: number
): void {
  const [inside, outside] = [(radius - 0.5) ** 2, (radius + 0.5) ** 2]
  const bottom = Math.min(height - 1, Math.ceil(y + radius))
  for (let py = Math.max(0, Math.floor(y - radius)); py <= bottom; py++) {
    const off = (py + 0.5 - y) ** 2
    if (off >= outside) continue
    // Close in one covers the screen, so only its edge is worked out by the
    // pixel.
    const wide = Math.sqrt(outside - off)
    const full = off < inside ? Math.sqrt(inside - off) : -1
    const row = py * width
    const right = Math.min(width - 1, Math.ceil(x + wide))
    for (let px = Math.max(0, Math.floor(x - wide)); px <= right; px++) {
      // Nobody lives in the sea.
      const at = row + px
      if ((pixels[at] & LAND) === 0) continue
      const from = Math.abs(px + 0.5 - x)
      if (from <= full) {
        pixels[at] = LAND | TOWN | COVER
        continue
      }
      const cover = Math.min(1, radius + 0.5 - Math.sqrt(from * from + off))
      if (cover > 0) put(pixels, at, TOWN, cover)
    }
  }
}

// Over what's there, unless that's the same and covers more.
function put(pixels: Uint8Array, at: number, kind: number, cover: number): void {
  const was = pixels[at]
  const amount = Math.round(cover * COVER)
  const line = kind === WATER || kind === WAY
  // No road or river shows over the sea or a lake.
  if (line && (was & LAND) === 0) return
  if (line && ((was & OVER) === TOWN || (was & OVER) >= WATER + LIVED)) kind += LIVED
  if ((was & OVER) === kind && (was & COVER) >= amount) return
  pixels[at] = (was & LAND) | kind | amount
}

// An empty BMP, a byte a pixel, with the colour of every byte there can be.
function bitmap(width: number, height: number, paints: Paints): Uint8Array {
  const image = b4a.alloc(HEADER + width * height)
  const data = new DataView(image.buffer, image.byteOffset, image.byteLength)
  image[0] = 0x42
  image[1] = 0x4d
  data.setUint32(2, image.byteLength, true)
  data.setUint32(10, HEADER, true)
  data.setUint32(14, 40, true)
  data.setInt32(18, width, true)
  // Negative: the top row first.
  data.setInt32(22, -height, true)
  data.setUint16(26, 1, true)
  data.setUint16(28, 8, true)
  data.setUint32(34, width * height, true)
  data.setUint32(46, 256, true)
  const [ground, land] = [rgb(paints.water), rgb(paints.land)]
  const over = new Map([
    [COAST, rgb(paints.coast)],
    [BORDER, rgb(paints.border)],
    [TOWN, rgb(paints.town)],
    [WATER, ground],
    [WAY, rgb(paints.road)]
  ])
  for (let i = 0; i < 256; i++) {
    const lived = (i & OVER) >= WATER + LIVED
    const kind = (i & OVER) - (lived ? LIVED : 0)
    const bare = i & LAND ? land : ground
    const under = lived ? mixed(bare, over.get(TOWN)!, TINT) : bare
    const paint = over.get(kind) ?? under
    const color = mixed(under, paint, ((i & COVER) / COVER) * (kind === TOWN ? TINT : 1))
    // Blue, green, red.
    for (let c = 0; c < 3; c++) image[54 + i * 4 + c] = Math.round(color[2 - c])
  }
  return image
}

function mixed(under: number[], paint: number[], much: number): number[] {
  return under.map((c, i) => c + (paint[i] - c) * much)
}

function read(data: Uint8Array): Line[][] {
  const from = reader(data, 0)
  const { varint, signed } = from
  const levels: Line[][] = []
  while (from.at < data.length) {
    const unit = varint()
    const lines = Array.from({ length: varint() }, () => {
      const head = varint()
      const points = new Float32Array((head >> 1) * 2)
      const line = {
        border: (head & 1) === 1,
        points,
        west: Infinity,
        east: -Infinity,
        south: Infinity,
        north: -Infinity
      }
      let [x, y] = [0, 0]
      for (let i = 0; i < points.length; i += 2) {
        points[i] = (x += signed()) / unit
        points[i + 1] = (y += signed()) / unit
        line.west = Math.min(line.west, points[i])
        line.east = Math.max(line.east, points[i])
        line.south = Math.min(line.south, points[i + 1])
        line.north = Math.max(line.north, points[i + 1])
      }
      return line
    })
    levels.push(lines)
  }
  return levels
}

function rgb(color: string): number[] {
  return [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16))
}
