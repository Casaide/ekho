import b4a from 'b4a'
import { center, neighbours } from 'anypath/geohash'

// Places named for towns, offline: GeoNames' towns of 1000 people or more
// (CC BY 4.0, geonames.org), built into `lib/towns.txt` by
// `scripts/towns.cjs`. The file is provinces (`BG.38\tBlagoevgrad`), a blank
// line, then towns sorted by geohash (`sx2wn2r\t9232\tBansko\tBG.38`), so a
// cell's towns are one run of lines, found by binary search without reading
// the rest.

export interface Town {
  name: string
  population: number
  // Its geohash, 7 letters.
  cell: string
  // `BG.38`, or the country alone when the province isn't known.
  province: string
}

const NEWLINE = 10
// Letters of geohash kept for each town.
const LENGTH = 7

export default class Towns {
  _data: Uint8Array
  _start: number
  _provinces: Map<string, string> | null
  _named: Map<string, Town | null>

  constructor(data: Uint8Array) {
    this._data = data
    this._start = b4a.indexOf(data, '\n\n') + 2
    this._provinces = null
    this._named = new Map()
  }

  // What to call a place: the biggest town in it, or the nearest one around
  // it when none is. A city-sized or smaller place is the town itself
  // (`Bansko`), a bigger one its area (`Razlog area`), one with no town in
  // it is near one (`near Bansko`). None in or around it: null.
  name(cell: string): string | null {
    const town = this._town(cell)
    if (town === null) return null
    if (!town.cell.startsWith(cell.slice(0, LENGTH))) return 'near ' + town.name
    return cell.length >= 5 ? town.name : town.name + ' area'
  }

  // Where that town is: `Blagoevgrad region, BG`.
  where(cell: string): string | null {
    const town = this._town(cell)
    if (town === null) return null
    const country = town.province.split('.')[0]
    const province = this._province(town.province)
    return province === null ? country : province + ' region, ' + country
  }

  // The towns in a cell, biggest first.
  in(cell: string): Town[] {
    const towns: Town[] = []
    this._each(cell, (at, end) => towns.push(this._read(at, end)))
    return towns.sort((a, b) => b.population - a.population)
  }

  // Towns are kept to 7 letters, so a smaller cell is looked up by the one
  // it's in; one with nothing in or around it is named from the cell
  // around it, down to a city.
  _town(cell: string): Town | null {
    if (this._named.has(cell)) return this._named.get(cell)!
    const town =
      this._biggest(cell.slice(0, LENGTH)) ??
      this._nearest(cell.slice(0, LENGTH)) ??
      (cell.length > 5 ? this._town(cell.slice(0, -1)) : null)
    this._named.set(cell, town)
    return town
  }

  // The biggest town in a cell, reading only populations until the end:
  // a region's cell has tens of thousands.
  _biggest(cell: string): Town | null {
    let best = -1
    let most = -1
    let end = -1
    this._each(cell, (at, stop) => {
      const tab = at + LENGTH + 1
      const population = Number(
        b4a.toString(this._data, 'utf8', tab, b4a.indexOf(this._data, 9, tab))
      )
      if (population > most) {
        most = population
        best = at
        end = stop
      }
    })
    return best === -1 ? null : this._read(best, end)
  }

  _each(cell: string, fn: (at: number, end: number) => void): void {
    const prefix = b4a.from(cell)
    let at = this._first(prefix)
    while (at < this._data.length && this._starts(at, prefix)) {
      const end = this._end(at)
      fn(at, end)
      at = end + 1
    }
  }

  _read(at: number, end: number): Town {
    const [cell, population, name, province] = b4a.toString(this._data, 'utf8', at, end).split('\t')
    return { name, population: Number(population), cell, province }
  }

  _nearest(cell: string): Town | null {
    const from = center(cell)
    let best: Town | null = null
    let far = Infinity
    for (const next of neighbours(cell)) {
      for (const town of this.in(next)) {
        const d = distance(from, center(town.cell))
        if (d < far) {
          far = d
          best = town
        }
      }
    }
    return best
  }

  _province(code: string): string | null {
    if (this._provinces === null) {
      this._provinces = new Map()
      const head = b4a.toString(this._data, 'utf8', 0, this._start - 2)
      for (const line of head.split('\n')) {
        const tab = line.indexOf('\t')
        this._provinces.set(line.slice(0, tab), line.slice(tab + 1))
      }
    }
    return this._provinces.get(code) ?? null
  }

  // The first line at or after `prefix`, by binary search over line starts.
  _first(prefix: Uint8Array): number {
    let lo = this._start
    let hi = this._data.length
    while (lo < hi) {
      const line = this._line((lo + hi) >>> 1)
      if (this._before(line, prefix)) lo = this._end(line) + 1
      else hi = line
    }
    return lo
  }

  // The start of the line `at` is in.
  _line(at: number): number {
    while (at > this._start && this._data[at - 1] !== NEWLINE) at--
    return at
  }

  _end(at: number): number {
    const end = b4a.indexOf(this._data, NEWLINE, at)
    return end === -1 ? this._data.length : end
  }

  _before(at: number, prefix: Uint8Array): boolean {
    for (let i = 0; i < prefix.length; i++) {
      const c = this._data[at + i]
      if (c !== prefix[i]) return c < prefix[i]
    }
    return false
  }

  _starts(at: number, prefix: Uint8Array): boolean {
    for (let i = 0; i < prefix.length; i++) {
      if (this._data[at + i] !== prefix[i]) return false
    }
    return true
  }
}

// Near enough for choosing the closest town: degrees, longitude narrowed by
// latitude, the short way round.
function distance(a: { lat: number; lon: number }, b: { lat: number; lon: number }): number {
  let lon = a.lon - b.lon
  if (lon > 180) lon -= 360
  if (lon < -180) lon += 360
  const x = lon * Math.cos(((a.lat + b.lat) / 2) * (Math.PI / 180))
  const y = a.lat - b.lat
  return x * x + y * y
}
