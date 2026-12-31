import { center, encode } from 'anypath/geohash'
import type Towns from './towns.ts'
import { TOWNS } from './world.ts'
import { COUNTRIES } from './countries.ts'
import type { Patch } from './ground.ts'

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

// A point on screen.
export interface At {
  x: number
  y: number
}

export interface Rect extends Size {
  x: number
  y: number
}

// From the whole world to a few houses, for the smallest areas to show.
const LEAST = 1
const MOST = 400_000
// The letters of the areas Bitchat has a chat for: region, province, city,
// neighborhood, block and building. It has none of 1 or 3.
const LEVELS = [8, 7, 6, 5, 4, 2]
// How wide an area has to be to show areas that size: any narrower and
// they'd be a mesh. A region or a province
// shows sooner, as the next one up is far bigger.
const ROOM = 60
const PROVINCE = 40
const REGION = 44
// What's shown around a single point: about 15 km across on a phone.
const NEAR = 4_000
// A degree of latitude, in metres.
const DEGREE = 111_320
const RADIANS = Math.PI / 180
// Closer than this, a few countries across, longitude narrows as it does on
// the ground; from further out it does so less and less, so the world isn't
// squeezed as it's dragged north.
const FLAT = 40
// Closer than this, about a province across, where people live shows.
const LIVED = 300
// How far out from a town's middle people live, in degrees, by the root of
// how many.
const SPREAD = 1 / 36_000
// How long the scale is on screen, at most.
const RULE = 90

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
  return pinched(look, size, { x, y }, { x, y }, by)
}

// Closer or further out as fingers do it: what was at `from` is at `to`.
export function pinched(look: Look, size: Size, from: At, { x, y }: At, by: number): Look {
  const { lon: under } = toEarth(look, size, from.x, from.y)
  // Past a pole too, where there's nothing: a finger there still drags.
  const over = look.lat - (from.y - size.height / 2) / look.scale
  const { scale } = zoomed(look, by)
  const lat = clamp(over + (y - size.height / 2) / scale, -85, 85)
  const lon = turn(under - (x - size.width / 2) / (narrow({ lat, lon: 0, scale }) * scale))
  return { lat, lon, scale }
}

// Where what was drawn for one look goes on screen in another: `x` and `y`,
// after it's made `across` as wide and `down` as tall from the top left.
export function carried(
  drawn: Look,
  look: Look,
  size: Size
): At & { across: number; down: number } {
  const wide = narrow(look) * look.scale
  const across = wide / (narrow(drawn) * drawn.scale)
  const down = look.scale / drawn.scale
  const middle = toScreen(look, size, drawn)
  return {
    x: middle.x - (across * size.width) / 2,
    y: middle.y - (down * size.height) / 2,
    across,
    down
  }
}

// Everything in `points` at once, with room around it, leaving `below` free
// for what covers the bottom.
export function fit(
  points: Point[],
  size: Size,
  opts: { below?: number; near?: number } = {}
): Look {
  const lat = points.map((p) => p.lat)
  const lons = points.map((p) => points[0].lon + turn(p.lon - points[0].lon))
  const [south, north] = [Math.min(...lat), Math.max(...lat)]
  const [west, east] = [Math.min(...lons), Math.max(...lons)]
  const middle = (south + north) / 2
  const tall = size.height - (opts.below ?? 0)
  const wide = (narrowed: number) =>
    Math.min(
      opts.near ?? NEAR,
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

// A geohash cell's edges on screen.
export function cellRect(look: Look, size: Size, cell: string): Rect {
  const { lat, lon } = center(cell)
  const bits = cell.length * 5
  const width = (360 / 2 ** Math.ceil(bits / 2)) * narrow(look) * look.scale
  const height = (180 / 2 ** Math.floor(bits / 2)) * look.scale
  const middle = toScreen(look, size, { lat, lon })
  return { x: middle.x - width / 2, y: middle.y - height / 2, width, height }
}

// How many letters the areas shown have: the smallest there's room for, or
// null from so far out that not even regions fit.
export function gridAt(look: Look): number | null {
  const across = (length: number) => wide(length) * narrow(look) * look.scale
  const least = (length: number) => (length === 2 ? REGION : length === 4 ? PROVINCE : ROOM)
  return LEVELS.find((length) => across(length) >= least(length)) ?? null
}

// Where the edges between areas of so many letters are, over what's shown and
// half a screen around it, which a drag brings in: `x` of those going down,
// `y` of those going across.
export function edgesIn(look: Look, size: Size, length: number): { x: number[]; y: number[] } {
  const middle = cellRect(look, size, encode(look.lat, look.lon, length))
  // No further than the poles.
  const top = toScreen(look, size, { lat: 90, lon: look.lon }).y - 1
  const bottom = toScreen(look, size, { lat: -90, lon: look.lon }).y + 1
  return {
    x: steps(middle.x, middle.width, -size.width / 2, size.width * 1.5),
    y: steps(
      middle.y,
      middle.height,
      Math.max(top, -size.height / 2),
      Math.min(bottom, size.height * 1.5)
    )
  }
}

// Every `by` from one of them, between two ends.
function steps(from: number, by: number, low: number, high: number): number[] {
  const first = from + Math.ceil((low - from) / by) * by
  const count = Math.max(0, Math.floor((high - first) / by) + 1)
  return Array.from({ length: count }, (_, i) => first + i * by)
}

// The biggest town of each part of what's shown and half a screen around it,
// which a drag brings in, biggest first: whatever the
// zoom, a few names spread over it rather than a crowd round a city.
export function townsIn(
  look: Look,
  size: Size,
  towns: Towns
): { name: string; cell: string; population: number; at: Point }[] {
  const across = size.width / (narrow(look) * look.scale)
  const down = size.height / look.scale
  // The shortest cells that still split what's shown a few ways.
  let length = 2
  while (length < 6 && (wide(length) > across / 2 || tall(length) > down / 3)) length++
  // From far out a part of the world has tens of thousands: its biggest is
  // known already.
  if (length === 2) {
    return TOWNS.map(([cell, population, name]) => ({
      name,
      cell,
      population,
      at: center(cell)
    })).filter(({ at }) => {
      const { x, y } = toScreen(look, size, at)
      return (
        x > -size.width / 2 && x < size.width * 1.5 && y > -size.height / 2 && y < size.height * 1.5
      )
    })
  }
  return cellsIn(look, { width: size.width * 2, height: size.height * 2 }, length)
    .map((cell) => towns.biggest(cell))
    .filter((town) => town !== null)
    .sort((a, b) => b.population - a.population)
    .map((town) => ({ ...town, at: center(town.cell) }))
}

// Where people live in what's shown and half a screen around it, from close
// enough by to tell one town from the next.
export function lived(look: Look, size: Size, towns: Towns): Patch[] {
  if (look.scale < LIVED) return []
  const around = { width: size.width * 2, height: size.height * 2 }
  const down = around.height / look.scale
  const length = tall(3) < down ? 3 : tall(4) < down ? 4 : 5
  return cellsIn(look, around, length)
    .flatMap((cell) => towns.in(cell))
    .map((town) => ({ ...center(town.cell), about: Math.sqrt(town.population) * SPREAD }))
}

// The countries whose names fit over them, `letter` pixels to a letter.
export function countriesIn(look: Look, letter: number): (Point & { name: string })[] {
  return COUNTRIES.filter(
    ([name, , , wide]) => wide * narrow(look) * look.scale > (name.length + 1) * letter
  ).map(([name, lat, lon]) => ({ name, lat, lon }))
}

// The areas of so many letters over what's shown, the nearest its middle
// first.
export function areasIn(look: Look, size: Size, length: number): string[] {
  const from = (cell: string) => {
    const { x, y } = toScreen(look, size, center(cell))
    return Math.hypot(x - size.width / 2, y - size.height / 2)
  }
  return cellsIn(look, size, length)
    .filter((cell) => overlaps(cellRect(look, size, cell), { x: 0, y: 0, ...size }))
    .map((cell) => ({ cell, away: from(cell) }))
    .sort((a, b) => a.away - b.away)
    .map(({ cell }) => cell)
}

// The cells of so many letters over what's shown.
function cellsIn(look: Look, size: Size, length: number): string[] {
  const across = size.width / (narrow(look) * look.scale)
  const down = size.height / look.scale
  const cells = new Set<string>()
  const top = toEarth(look, size, 0, 0)
  for (let y = 0; y <= down + tall(length); y += tall(length)) {
    for (let x = 0; x <= across + wide(length); x += wide(length)) {
      const lat = clamp(top.lat - y, -89.9, 89.9)
      cells.add(encode(lat, turn(top.lon + x), length))
    }
  }
  return [...cells]
}

// How many degrees a cell of so many letters is.
export function wide(length: number): number {
  return 360 / 2 ** Math.ceil((length * 5) / 2)
}

export function tall(length: number): number {
  return 180 / 2 ** Math.floor((length * 5) / 2)
}

// Things on screen nearer to each other than `reach`, together, each group
// in the middle of what's in it. The first ones lead, so what's looked at
// moving doesn't change who's with whom.
export function grouped<T extends { x: number; y: number }>(
  things: T[],
  reach: number
): { x: number; y: number; of: T[] }[] {
  let groups = things.map((thing) => ({ x: thing.x, y: thing.y, of: [thing] }))
  // In the middle of what's in them, two can end up near each other again.
  for (let before = Infinity; groups.length < before;) {
    before = groups.length
    const next: typeof groups = []
    for (const { x, y, of } of groups) {
      const near = next.find((g) => Math.hypot(g.x - x, g.y - y) < reach)
      if (near === undefined) next.push({ x, y, of })
      else near.of = [...near.of, ...of]
    }
    groups = next.map(({ of }) => ({
      x: of.reduce((sum, t) => sum + t.x, 0) / of.length,
      y: of.reduce((sum, t) => sum + t.y, 0) / of.length,
      of
    }))
  }
  return groups
}

// A round distance and how long it is on screen: `100 km`.
export function rule(look: Look): { says: string; width: number } {
  const metre = look.scale / DEGREE
  const most = RULE / metre
  const ten = 10 ** Math.floor(Math.log10(most))
  const metres = [5, 2, 1].map((n) => n * ten).find((m) => m <= most)!
  return { says: far(metres), width: metres * metre }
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

const WINDS = [
  'north',
  'north-east',
  'east',
  'south-east',
  'south',
  'south-west',
  'west',
  'north-west'
]

// Which way one is from another, in words.
export function bearing(from: Point, to: Point): string {
  const east = turn(to.lon - from.lon) * Math.cos(from.lat * RADIANS)
  const angle = Math.atan2(east, to.lat - from.lat) / RADIANS
  return WINDS[(Math.round(angle / 45) + 8) % 8]
}

// `400 m`, `2.4 km`, `31 km`.
export function far(metres: number): string {
  if (metres < 1000) return Math.max(10, Math.round(metres / 10) * 10) + ' m'
  const km = metres / 1000
  return (km < 10 ? Math.round(km * 10) / 10 : Math.round(km)) + ' km'
}

// How wide an area is on the ground, across its middle, in round metres.
export function widthOf(cell: string): number {
  const metres = wide(cell.length) * DEGREE * Math.cos(center(cell).lat * RADIANS)
  const round = 10 ** (Math.floor(Math.log10(metres)) - 1)
  return Math.round(metres / round) * round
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

function clamp(value: number, low: number, high: number): number {
  return Math.min(high, Math.max(low, value))
}
