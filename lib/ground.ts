import b4a from 'b4a'
import { center } from 'anypath/geohash'
import { tall, toScreen, wide } from './map.ts'
import type { Grid, Look, Size } from './map.ts'

// The map's background as a picture: land, coastlines, borders, and where
// people live. Drawn here from outlines inside the app
// (`scripts/outlines.cjs`), because thousands of short lines are more than
// views can carry, and because nothing may be fetched.

export interface Paints {
  ground: string
  land: string
  border: string
  coast: string
  // Where people live, laid thinly over the land.
  town: string
  // The lines between areas, fainter still.
  grid: string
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
// Each pixel is a byte: whether it's land, what's over it, and how much of
// that covers it. The file's palette has the colour of each.
const LAND = 128
const COAST = 16
const BORDER = 32
const TOWN = 48
const GRID = 64
const EDGE = 80
// Added to those two where people live, so they go over the tint there too.
const LIVED = 32
const COVER = 15
const OVER = 112
// How much a town tints the land, at most.
const TINT = 0.2
// And a grid line what's under it: there to be found, not to be read.
const FAINT = 0.1
// Around them all it's to be seen.
const CLEAR = 0.55
const TINTS = new Map([
  [TOWN, TINT],
  [GRID, FAINT],
  [EDGE, CLEAR]
])
// A border's dash, and as much again between two.
const DASH = 4
// The outlines run past the date line on either side, and so can the screen.
const TURNS = [-1080, -720, -360, 0, 360, 720, 1080]
const HEADER = 54 + 256 * 4

export default class Ground {
  _data: Uint8Array
  // Far, then near. Read the first time it's drawn.
  _levels: Line[][] | null

  constructor(data: Uint8Array) {
    this._data = data
    this._levels = null
  }

  // What `look` shows on a screen of `size`, and half a screen more on every
  // side to drag in, as a BMP with `sharp` pixels to one of the screen's.
  // `grid` is the areas to mark off.
  draw(
    look: Look,
    size: Size,
    paints: Paints,
    opts: { sharp?: number; towns?: Patch[]; grid?: Grid | null } = {}
  ): { image: Uint8Array; width: number; height: number } {
    const { sharp = 1, towns = [], grid = null } = opts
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
    for (const { lat, lon, about } of towns) {
      const x = left + lon * across
      disc(pixels, width, height, x, top + lat * down, Math.max(1.5 * sharp, about * -down))
    }
    // Under the outlines, so no coast or border is cut by it.
    if (grid !== null) rule(pixels, width, height, grid, left, top, across, down, sharp)
    for (const border of look.scale < BORDERS ? [false] : [true, false]) {
      for (const { line, left } of shown) {
        if (line.border !== border || line.east * across + left < 0) continue
        stroke(pixels, width, height, line, left, top, across, down, sharp)
      }
    }
    return { image, width, height }
  }
}

// The lines between the areas inside a bigger one, and a clearer one around
// it: outside there are none, so it's plain where it ends.
function rule(
  pixels: Uint8Array,
  width: number,
  height: number,
  { length, within }: Grid,
  left: number,
  top: number,
  across: number,
  down: number,
  sharp: number
): void {
  const middle = within === null ? { lat: 0, lon: 0 } : center(within)
  const wider = within === null ? 360 : wide(within.length)
  const taller = within === null ? 180 : tall(within.length)
  const [columns, rows] = [Math.round(wider / wide(length)), Math.round(taller / tall(length))]
  const north = top + (middle.lat + taller / 2) * down
  const high = -taller * down
  const broad = wider * across
  for (const turn of TURNS) {
    const west = left + (middle.lon - wider / 2 + turn) * across
    if (west > width || west + broad < 0) continue
    const line = (ax: number, ay: number, bx: number, by: number, edge: boolean) => {
      const [kind, half] = edge ? [EDGE, sharp * 0.75] : [GRID, sharp / 2]
      segment(pixels, width, height, ax, ay, bx, by, kind, half, 0, Infinity)
    }
    const column = (i: number, edge = false) => {
      const x = west + (i / columns) * broad
      line(x, north, x, north + high, edge)
    }
    const row = (i: number, edge = false) => {
      const y = north + (i / rows) * high
      line(west, y, west + broad, y, edge)
    }
    for (let i = 0; i <= columns; i++) column(i)
    for (let i = 0; i <= rows; i++) row(i)
    if (within === null) continue
    for (const i of [0, columns]) column(i, true)
    for (const i of [0, rows]) row(i, true)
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
  const marks = kind === GRID || kind === EDGE
  if (marks && ((was & OVER) === TOWN || (was & OVER) >= GRID + LIVED)) kind += LIVED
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
  const [ground, land] = [rgb(paints.ground), rgb(paints.land)]
  const over = new Map([
    [COAST, rgb(paints.coast)],
    [BORDER, rgb(paints.border)],
    [TOWN, rgb(paints.town)],
    [GRID, rgb(paints.grid)],
    [EDGE, rgb(paints.grid)]
  ])
  for (let i = 0; i < 256; i++) {
    const lived = (i & OVER) >= GRID + LIVED
    const kind = (i & OVER) - (lived ? LIVED : 0)
    const bare = i & LAND ? land : ground
    const under = lived ? mixed(bare, over.get(TOWN)!, TINT) : bare
    const paint = over.get(kind) ?? under
    const color = mixed(under, paint, ((i & COVER) / COVER) * (TINTS.get(kind) ?? 1))
    // Blue, green, red.
    for (let c = 0; c < 3; c++) image[54 + i * 4 + c] = Math.round(color[2 - c])
  }
  return image
}

function mixed(under: number[], paint: number[], much: number): number[] {
  return under.map((c, i) => c + (paint[i] - c) * much)
}

function read(data: Uint8Array): Line[][] {
  let at = 0
  const varint = () => {
    let value = 0
    let shift = 0
    while (data[at] > 127) {
      value |= (data[at++] & 127) << shift
      shift += 7
    }
    return value | (data[at++] << shift)
  }
  const signed = () => {
    const n = varint()
    return n & 1 ? -(n + 1) / 2 : n / 2
  }
  const levels: Line[][] = []
  while (at < data.length) {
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
