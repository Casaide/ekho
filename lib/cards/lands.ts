import { center } from 'anypath/geohash'
import { reader } from '../details.ts'
import type Towns from '../towns.ts'
import type { Lie, Thing } from './traits.ts'

// What stands on a room's card, true to where it is: a place by its area, a
// channel by the town it's named for. Mountains, sea or plain is all that's
// known, from inside the app (lib/relief.bin, scripts/relief.py). A room that's
// nowhere in particular gets what's found anywhere, never a boat for a country.

const STEP = 0.2
const ROWS = 180 / STEP
const COLUMNS = 360 / STEP
const [PLAIN, SEA, HIGH] = [0, 1, 2]
// An area that size is one kind of land; a bigger one is many.
const SMALL = 4
// Fewer people than this and the name is likelier a word than the town.
const TOWN = 5000
// Palms grow this near the equator, in degrees.
const WARM = 30

const ANYWHERE: Lie = { things: ['firs', 'tree'], land: null }
const LIES: Record<number, { things: Thing[]; land: number }> = {
  [PLAIN]: { things: ['tree', 'heron', 'tree', 'reeds'], land: 2 },
  [SEA]: { things: ['boat'], land: 4 },
  [HIGH]: { things: ['peak', 'firs', 'peak'], land: 0 }
}

export default class Lands {
  _data: Uint8Array
  _towns: Towns | null
  // Where each row starts. Null until one is asked for.
  _rows: number[] | null
  _known: Map<string, Lie>

  constructor(data: Uint8Array, towns: Towns | null) {
    this._data = data
    this._towns = towns
    this._rows = null
    this._known = new Map()
  }

  // Null for anyone's who isn't a room: a person's says nothing of where they
  // are.
  of(seed: string): Lie | null {
    if (!seed.startsWith('room:')) return null
    let lie = this._known.get(seed)
    if (lie === undefined) this._known.set(seed, (lie = this._lie(seed.slice(5))))
    return lie
  }

  _lie(name: string): Lie {
    const cell = name.startsWith('geo:')
      ? name.slice(4)
      : name.startsWith('#')
        ? (this._towns?.called(name.slice(1), TOWN) ?? '')
        : ''
    if (cell.length < SMALL) return ANYWHERE
    const { lat, lon } = center(cell)
    const lie = LIES[this._kind(lat, lon)]
    if (lie !== LIES[SEA]) return lie
    return Math.abs(lat) < WARM ? { ...lie, things: ['palm', 'boat'] } : lie
  }

  _kind(lat: number, lon: number): number {
    this._rows ??= this._open()
    const read = reader(this._data, this._rows[Math.min(ROWS - 1, Math.floor((lat + 90) / STEP))])
    for (let left = Math.floor((lon + 180) / STEP); ;) {
      const run = read.varint()
      left -= Math.floor(run / 3)
      if (left < 0) return run % 3
    }
  }

  _open(): number[] {
    const read = reader(this._data, 0)
    const rows: number[] = []
    while (read.at < this._data.length) {
      rows.push(read.at)
      for (let left = COLUMNS; left > 0;) left -= Math.floor(read.varint() / 3)
    }
    return rows
  }
}
