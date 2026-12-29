import type { Point } from './map.ts'

// What the map shows once it's closer than a country: rivers, lakes, roads and
// where towns are built up. From Natural Earth, in tiles of a few degrees
// (`scripts/details.cjs`), each read the first time it's looked at.

export const RIVER = 0
export const STREAM = 1
export const ROAD = 2
export const LANE = 3
export const BUILT = 4
export const LAKE = 5

export interface Detail {
  kind: number
  // Lines, or for an area its edge and those of what's cut out of it: longitude
  // and latitude, in turn.
  parts: Float32Array[]
}

// Tiles kept read: what's on screen a few times over.
const KEPT = 40

export default class Details {
  _data: Uint8Array
  _unit: number
  _size: number
  // Where each is, by its number. Null until it's first looked at.
  _places: Map<number, { at: number; length: number }> | null
  _tiles: Map<number, Detail[]>

  constructor(data: Uint8Array) {
    this._data = data
    this._unit = 1
    this._size = 1
    this._places = null
    this._tiles = new Map()
  }

  // All there is between two corners.
  within(southWest: Point, northEast: Point): Detail[] {
    this._places ??= this._open()
    const size = this._size
    const found: Detail[] = []
    const columns = 360 / size
    for (let y = Math.floor((southWest.lat + 90) / size); y * size - 90 < northEast.lat; y++) {
      for (let x = Math.floor((southWest.lon + 180) / size); x * size - 180 < northEast.lon; x++) {
        // Round the world.
        const turns = Math.floor(x / columns)
        const tile = this._tile(y * columns + x - turns * columns)
        found.push(...(turns === 0 ? tile : tile.map((detail) => shifted(detail, turns * 360))))
      }
    }
    return found
  }

  _open(): Map<number, { at: number; length: number }> {
    const read = reader(this._data, 0)
    this._unit = read.varint()
    this._size = read.varint()
    const places = new Map<number, { at: number; length: number }>()
    let at = 0
    for (let left = read.varint(); left > 0; left--) {
      const number = read.varint()
      const length = read.varint()
      places.set(number, { at, length })
      at += length
    }
    for (const place of places.values()) place.at += read.at
    return places
  }

  _tile(number: number): Detail[] {
    const held = this._tiles.get(number)
    if (held !== undefined) {
      // The one looked at longest ago goes first.
      this._tiles.delete(number)
      this._tiles.set(number, held)
      return held
    }
    const place = this._places!.get(number)
    if (place === undefined) return []
    const columns = 360 / this._size
    const left = (number % columns) * this._size - 180
    const bottom = Math.floor(number / columns) * this._size - 90
    const read = reader(this._data, place.at)
    const tile: Detail[] = []
    while (read.at < place.at + place.length) {
      const kind = read.varint()
      const parts = Array.from({ length: read.varint() }, () => {
        const points = new Float32Array(read.varint() * 2)
        let [x, y] = [0, 0]
        for (let i = 0; i < points.length; i += 2) {
          points[i] = left + (x += read.signed()) / this._unit
          points[i + 1] = bottom + (y += read.signed()) / this._unit
        }
        return points
      })
      tile.push({ kind, parts })
    }
    this._tiles.set(number, tile)
    if (this._tiles.size > KEPT) this._tiles.delete(this._tiles.keys().next().value!)
    return tile
  }
}

function shifted({ kind, parts }: Detail, by: number): Detail {
  return { kind, parts: parts.map((points) => points.map((n, i) => (i % 2 === 0 ? n + by : n))) }
}

// Numbers as both of the map's files have them.
export function reader(data: Uint8Array, at: number) {
  const read = {
    at,
    varint(): number {
      let value = 0
      let shift = 0
      while (data[read.at] > 127) {
        value |= (data[read.at++] & 127) << shift
        shift += 7
      }
      return value | (data[read.at++] << shift)
    },
    signed(): number {
      const n = read.varint()
      return n & 1 ? -(n + 1) / 2 : n / 2
    }
  }
  return read
}
