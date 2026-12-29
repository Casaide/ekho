import b4a from 'b4a'

// One tile of the street map, read from how OpenStreetMap's are written: a
// Mapbox vector tile, with the layers OpenMapTiles names
// (openmaptiles.org/schema). Only what ekho draws is kept.

// Areas, in the order they're drawn.
export const WOOD = 0
export const BUILT = 1
export const LAKE = 2
export const HOUSE = 3
// Then lines.
export const STREAM = 4
export const RIVER = 5
export const PATH = 6
export const RAIL = 7
export const STREET = 8
export const LANE = 9
export const ROAD = 10
export const FRONTIER = 11

// An area with its holes, or a line, and the box round it. Points are the
// tile's own, across and down from its top left corner.
export interface Shape {
  kind: number
  parts: Float32Array[]
  west: number
  east: number
  north: number
  south: number
}

// Somewhere people live, by name: the smaller `rank`, the bigger it is.
export interface Named {
  name: string
  rank: number
  x: number
  y: number
}

// A street by name, where it runs.
export interface Street {
  name: string
  points: Float32Array
}

export interface Tile {
  // How many of its points make its side.
  side: number
  shapes: Shape[]
  places: Named[]
  streets: Street[]
}

type Tags = Record<string, string | number>

const PLACES = ['city', 'town', 'village', 'suburb', 'quarter', 'hamlet', 'neighbourhood']
const LIVED = [
  'residential',
  'suburb',
  'quarter',
  'neighbourhood',
  'commercial',
  'retail',
  'industrial',
  'garages',
  'school',
  'university',
  'college',
  'hospital'
]
const LINES: Record<string, number | undefined> = {
  // Names come from the tile: only those here are found.
  __proto__: null as never,
  motorway: ROAD,
  trunk: ROAD,
  primary: ROAD,
  secondary: LANE,
  tertiary: LANE,
  minor: STREET,
  service: STREET,
  busway: STREET,
  raceway: STREET,
  track: PATH,
  path: PATH,
  rail: RAIL
}

// Null for what isn't one.
export function readTile(data: Uint8Array): Tile | null {
  const tile: Tile = { side: 4096, shapes: [], places: [], streets: [] }
  try {
    const from = new Reader(data, 0, data.length)
    while (from.more()) {
      if (from.next() === 3) readLayer(from.inside(), tile)
      else from.skip()
    }
  } catch {
    return null
  }
  // Each kind over the one before it, whatever order they came in.
  tile.shapes.sort((a, b) => a.kind - b.kind)
  return tile
}

function readLayer(from: Reader, tile: Tile): void {
  const features: Reader[] = []
  const keys: string[] = []
  const values: (string | number)[] = []
  let name = ''
  while (from.more()) {
    const field = from.next()
    if (field === 1) name = from.text()
    else if (field === 2) features.push(from.inside())
    else if (field === 3) keys.push(from.text())
    else if (field === 4) values.push(readValue(from.inside()))
    else if (field === 5) tile.side = from.varint()
    else from.skip()
  }
  const add = Object.hasOwn(ADD, name) ? ADD[name] : undefined
  if (add === undefined) return
  for (const feature of features) {
    const tags: Tags = Object.create(null)
    let geometry: Reader | null = null
    while (feature.more()) {
      const field = feature.next()
      if (field === 4) geometry = feature.inside()
      else if (field === 2) {
        const pairs = feature.inside()
        while (pairs.more()) tags[keys[pairs.varint()]] = values[pairs.varint()]
      } else feature.skip()
    }
    if (geometry !== null) add(tile, tags, geometry)
  }
}

const ADD: Record<string, (tile: Tile, tags: Tags, geometry: Reader) => void> = {
  landcover: (tile, tags, geometry) => {
    if (tags.class === 'wood') areas(tile, WOOD, geometry)
  },
  landuse: (tile, tags, geometry) => {
    if (LIVED.includes(tags.class as string)) areas(tile, BUILT, geometry)
  },
  water: (tile, tags, geometry) => {
    // One in a tunnel isn't seen.
    if (tags.brunnel !== 'tunnel') areas(tile, LAKE, geometry)
  },
  building: (tile, tags, geometry) => areas(tile, HOUSE, geometry),
  waterway: (tile, tags, geometry) => {
    if (tags.brunnel === 'tunnel') return
    lines(tile, tags.class === 'river' || tags.class === 'canal' ? RIVER : STREAM, geometry)
  },
  transportation: (tile, tags, geometry) => {
    const kind = LINES[tags.class as string]
    if (kind === undefined || (tags.brunnel === 'tunnel' && kind === RAIL)) return
    // A square is drawn as an area; its edge isn't a path.
    if (tags.service === 'driveway' || tags.service === 'parking_aisle') return
    lines(tile, kind, geometry)
  },
  boundary: (tile, tags, geometry) => {
    if (tags.admin_level === 2 && tags.maritime !== 1) lines(tile, FRONTIER, geometry)
  },
  place: (tile, tags, geometry) => {
    const size = PLACES.indexOf(tags.class as string)
    const name = called(tags)
    if (size === -1 || name === '') return
    const [at] = read(geometry)
    const [x, y] = at ?? []
    // The one just over the edge is the next tile's.
    if (x === undefined || x < 0 || y < 0 || x > tile.side || y > tile.side) return
    tile.places.push({ name, rank: size * 100 + Number(tags.rank ?? 99), x, y })
  },
  transportation_name: (tile, tags, geometry) => {
    // As its signs have it.
    const name = String(tags.name ?? '')
    if (name === '' || LINES[tags.class as string] === undefined) return
    for (const points of read(geometry)) if (points.length > 2) tile.streets.push({ name, points })
  }
}

// In the letters the app's own names of towns are in.
function called(tags: Tags): string {
  return String(tags.name_int ?? tags['name:latin'] ?? tags.name ?? '')
}

function lines(tile: Tile, kind: number, geometry: Reader): void {
  for (const points of read(geometry)) {
    if (points.length > 2) tile.shapes.push(shape(kind, [points]))
  }
}

// Each on its own, so those off screen cost nothing: an outer edge turns one
// way, and the holes in it, which come after it, the other.
function areas(tile: Tile, kind: number, geometry: Reader): void {
  let last: Shape | null = null
  for (const points of read(geometry)) {
    if (points.length < 6) continue
    if (last === null || turns(points) > 0) tile.shapes.push((last = shape(kind, [points])))
    else last.parts.push(points)
  }
}

function shape(kind: number, parts: Float32Array[]): Shape {
  const box = { west: Infinity, east: -Infinity, north: Infinity, south: -Infinity }
  const [points] = parts
  for (let i = 0; i < points.length; i += 2) {
    box.west = Math.min(box.west, points[i])
    box.east = Math.max(box.east, points[i])
    box.north = Math.min(box.north, points[i + 1])
    box.south = Math.max(box.south, points[i + 1])
  }
  return { kind, parts, ...box }
}

function turns(points: Float32Array): number {
  let sum = 0
  let j = points.length - 2
  for (let i = 0; i < points.length; i += 2) {
    sum += points[j] * points[i + 1] - points[i] * points[j + 1]
    j = i
  }
  return sum
}

// Lines, edges or points: moves of a pen, each from where the last ended.
function read(from: Reader): Float32Array[] {
  const parts: Float32Array[] = []
  let points: number[] = []
  let [x, y] = [0, 0]
  const done = () => {
    if (points.length > 0) parts.push(Float32Array.from(points))
    points = []
  }
  while (from.more()) {
    const command = from.varint()
    const kind = command & 7
    if (kind === 7) continue
    if (kind !== 1 && kind !== 2) throw new Error('not a pen move')
    for (let left = command >> 3; left > 0; left--) {
      if (kind === 1) done()
      points.push((x += from.signed()), (y += from.signed()))
    }
  }
  done()
  return parts
}

function readValue(from: Reader): string | number {
  let value: string | number = ''
  while (from.more()) {
    const field = from.next()
    if (field === 1) value = from.text()
    else if (field === 6) value = from.signed()
    else if (field === 4 || field === 5 || field === 7) value = from.varint()
    else from.skip()
  }
  return value
}

// Protobuf, a field at a time: millions of numbers, so nothing is made for
// each.
class Reader {
  _data: Uint8Array
  _at: number
  _end: number
  _wire: number

  constructor(data: Uint8Array, at: number, end: number) {
    this._data = data
    this._at = at
    this._end = end
    this._wire = 0
  }

  more(): boolean {
    return this._at < this._end
  }

  // The number of the next field.
  next(): number {
    const head = this.varint()
    this._wire = head & 7
    return head >> 3
  }

  varint(): number {
    let value = 0
    let scale = 1
    for (;;) {
      if (this._at >= this._end) throw new Error('cut short')
      const byte = this._data[this._at++]
      value += (byte & 127) * scale
      if (byte < 128) return value
      scale *= 128
    }
  }

  signed(): number {
    const n = this.varint()
    return n % 2 === 1 ? -(n + 1) / 2 : n / 2
  }

  inside(): Reader {
    const length = this.varint()
    const from = this._at
    this._at += length
    if (this._at > this._end) throw new Error('cut short')
    return new Reader(this._data, from, this._at)
  }

  text(): string {
    const { _at: at, _end: end } = this.inside()
    return b4a.toString(this._data, 'utf8', at, end)
  }

  skip(): void {
    if (this._wire === 0) this.varint()
    else if (this._wire === 1) this._at += 8
    else if (this._wire === 2) this.inside()
    else if (this._wire === 5) this._at += 4
    else throw new Error('not a field')
  }
}
