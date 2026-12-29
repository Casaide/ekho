import { toEarth, toScreen } from './map.ts'
import type { Look, Size } from './map.ts'
import { BUILT, LAKE, LANE, RIVER, ROAD, STREAM, reader } from './details.ts'
import type Details from './details.ts'
import type { Detail } from './details.ts'
import Raster, * as over from './raster.ts'
import type { Paints, Place } from './raster.ts'
import { edges } from './streets.ts'
import type { Spread } from './streets.ts'
import * as tiles from './tile.ts'
import type { Shape } from './tile.ts'

// The map's background as a picture: land, water, borders, roads, and where
// people live. From far out, drawn from outlines inside the app
// (`scripts/outlines.cjs`, `scripts/details.cjs`); closer, from OpenStreetMap's
// tiles where they're here (lib/streets.ts). Drawn here because thousands of
// short lines are more than views can carry.

export type { Paints }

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
// Woods and wide roads come in little by little between these.
const FADED = 140
const FULL = 1500
// A border's dash, and as much again between two.
const DASH = 4
// The outlines run past the date line on either side, and so can the screen.
const TURNS = [-1080, -720, -360, 0, 360, 720, 1080]
// A degree of latitude, in metres.
const DEGREE = 111_320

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
    opts: { sharp?: number; towns?: Patch[]; streets?: Spread[] } = {}
  ): { image: Uint8Array; width: number; height: number } {
    const { sharp = 1, towns = [], streets = [] } = opts
    // Rows are padded to four bytes, so the width is kept to that.
    const width = Math.ceil((size.width * 2 * sharp) / 4) * 4
    const height = Math.ceil(size.height * 2 * sharp)
    const raster = new Raster(width, height, { ...paints, woods: nearness(look) })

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
    land(raster, shown, across, down, top)
    const place = { left, top, across, down }
    const details = this._around(look, size)
    for (const { kind, parts } of details) {
      if (kind === BUILT) raster.area(parts, place, over.TOWN, { only: over.LAND })
    }
    for (const { kind, parts } of details) if (kind === LAKE) raster.area(parts, place, over.SEA)
    // The rest, where nothing says how they lie: as wide as how many live there.
    for (const { lat, lon, about } of towns) {
      const x = left + lon * across
      const y = top + lat * down
      if (raster.under(x, y) === over.TOWN) continue
      raster.disc(x, y, Math.max(1.5 * sharp, about * -down), over.TOWN)
    }
    for (const { kinds, paint, thick } of WAYS) {
      // Thicker as it's closer, as they are.
      const half = (thick * sharp * Math.min(2.2, Math.max(1, look.scale / 1500))) / 2
      for (const { kind, parts } of details) {
        if (kinds === kind) for (const points of parts) raster.trail(points, place, paint, half)
      }
    }
    for (const border of look.scale < BORDERS ? [false] : [true, false]) {
      for (const { line, left } of shown) {
        if (line.border !== border || line.east * across + left < 0) continue
        stroke(raster, line, { left, top, across, down }, sharp)
      }
    }
    for (const spread of streets) this._close(raster, spread, look, place, sharp)
    return { image: raster.image, width, height }
  }

  // One tile of streets, over all that was there.
  _close(raster: Raster, spread: Spread, look: Look, on: Place, sharp: number): void {
    const { tile } = spread
    const { west, east, north, south } = edges(spread)
    // The short way round from where it's looked at.
    const turn = Math.round((look.lon - west) / 360) * 360
    const left = on.left + (west + turn) * on.across
    const right = on.left + (east + turn) * on.across
    const top = on.top + north * on.down
    const bottom = on.top + south * on.down
    if (!raster.within(left, top, right, bottom)) return
    raster.clear(over.LAND)
    const [across, down] = [(right - left) / tile.side, (bottom - top) / tile.side]
    const place = { left, top, across, down }
    // Those on the picture.
    const from = { x: -left / across, y: -top / down }
    const to = { x: (raster.width - left) / across, y: (raster.height - top) / down }
    const metre = (look.scale / DEGREE) * sharp
    const thin = 0.5 + nearness(look) / 2
    for (const shape of tile.shapes) {
      if (shape.west > to.x || shape.east < from.x) continue
      if (shape.north > to.y || shape.south < from.y) continue
      drawShape(raster, shape, place, metre, sharp, tile.side, thin)
    }
    raster.within(0, 0, raster.width, raster.height)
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

// Lines, in the order they're drawn: roads go over rivers.
const WAYS = [
  { kinds: STREAM, paint: over.WATER, thick: 1.1 },
  { kinds: RIVER, paint: over.WATER, thick: 2.4 },
  { kinds: LANE, paint: over.WAY, thick: 1 },
  { kinds: ROAD, paint: over.WAY, thick: 1.8 }
]

// A close look's lines: how wide on the ground, in metres, how thin and thick
// they may be on screen, and from how many pixels a metre they're there.
const CLOSER: Record<
  number,
  { paint: number; metres: number; least: number; most: number; from?: number; dash?: number }
> = {
  [tiles.STREAM]: { paint: over.WATER, metres: 3, least: 1, most: 5, from: 0.02 },
  [tiles.RIVER]: { paint: over.WATER, metres: 12, least: 2, most: 14 },
  [tiles.PATH]: { paint: over.STREET, metres: 1.5, least: 0.9, most: 2.5, from: 0.25, dash: 4 },
  [tiles.RAIL]: { paint: over.BORDER, metres: 2, least: 1, most: 2.5, dash: 7 },
  [tiles.STREET]: { paint: over.STREET, metres: 6, least: 0.8, most: 13, from: 0.03 },
  [tiles.LANE]: { paint: over.WAY, metres: 8, least: 1.1, most: 15 },
  [tiles.ROAD]: { paint: over.WAY, metres: 12, least: 2, most: 18 },
  [tiles.FRONTIER]: { paint: over.BORDER, metres: 0, least: 1.2, most: 1.2, dash: DASH }
}
// Houses one by one, from this many pixels a metre.
const HOUSES = 0.24

const AREAS: Record<number, number> = {
  [tiles.WOOD]: over.WOOD,
  [tiles.BUILT]: over.TOWN,
  [tiles.LAKE]: over.SEA,
  [tiles.HOUSE]: over.HOUSE
}

function drawShape(
  raster: Raster,
  { kind, parts }: Shape,
  place: Place,
  metre: number,
  sharp: number,
  side: number,
  thin: number
): void {
  if (kind === tiles.HOUSE && metre / sharp < HOUSES) return
  const under = AREAS[kind]
  if (under !== undefined) {
    raster.area(parts, place, under)
    if (kind === tiles.LAKE) for (const edge of parts) shore(raster, edge, place, sharp, side)
    return
  }
  const { paint, metres, most, from = 0, dash = Infinity } = CLOSER[kind]
  const least = CLOSER[kind].least * thin
  if (metre / sharp < from) return
  const half = Math.min(most * sharp, Math.max(least * sharp, metres * metre)) / 2
  for (const points of parts) raster.trail(points, place, paint, half, { dash: dash * sharp })
}

// From nothing far out to all of it close in, evenly as it's zoomed.
function nearness({ scale }: Look): number {
  const at = Math.log(scale / FADED) / Math.log(FULL / FADED)
  return Math.max(0, Math.min(1, at))
}

// A thin line where water ends, but not where only the tile does.
function shore(
  raster: Raster,
  points: Float32Array,
  place: Place,
  sharp: number,
  side: number
): void {
  const out = (i: number) =>
    points[i] <= 0 || points[i] >= side || points[i + 1] <= 0 || points[i + 1] >= side
  const count = points.length
  for (let i = 0; i < count; i += 2) {
    const j = (i + 2) % count
    if (out(i) && out(j)) continue
    const edge = Float32Array.of(points[i], points[i + 1], points[j], points[j + 1])
    raster.trail(edge, place, over.COAST, 0.5 * sharp)
  }
}

// Every coast crossed goes from sea to land or back.
function land(
  raster: Raster,
  shown: { line: Line; left: number }[],
  across: number,
  down: number,
  top: number
): void {
  const rows = new over.Rows(0, raster.height)
  for (const { line, left } of shown) {
    if (line.border) continue
    const { points } = line
    const last = points.length - 2
    // All off to the left, only where it starts and ends matters.
    const step = line.east * across + left < 0 ? last : 2
    if (step === 0) continue
    for (let i = step; i <= last; i += step) {
      rows.cross(
        points[i - step] * across + left,
        points[i - step + 1] * down + top,
        points[i] * across + left,
        points[i + 1] * down + top
      )
    }
  }
  raster.fill(rows, over.LAND)
}

function stroke(raster: Raster, line: Line, place: Place, sharp: number): void {
  const { points, border } = line
  const paint = border ? over.BORDER : over.COAST
  const half = ((border ? 1 : 1.2) * sharp) / 2
  const opts = border ? { dash: DASH * sharp } : {}
  // Where the outlines were cut to lie flat isn't coast.
  let from = 0
  for (let i = 2; i < points.length; i += 2) {
    if (!cut(points, i)) continue
    if (i - from > 2) raster.trail(points.subarray(from, i), place, paint, half, opts)
    from = i
  }
  if (points.length - from > 2) raster.trail(points.subarray(from), place, paint, half, opts)
}

function cut(points: Float32Array, i: number): boolean {
  const edge = (at: number) => Math.abs(points[at]) === 180 || points[at + 1] < -89
  return edge(i) && edge(i - 2)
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
