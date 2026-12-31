import b4a from 'b4a'
import { center, neighbours } from 'anypath/geohash'
import { REGIONS } from './regions.ts'

// Places named for towns, offline: GeoNames' towns of 1000 people or more
// (CC BY 4.0, geonames.org), built into `lib/towns.txt` by
// `scripts/towns.cjs`. The file is provinces (`BG.38\tBlagoevgrad\ttown`, the
// last where a town has that name too), a blank line, then towns sorted by
// geohash (`sx2wn2r\t9232\tBansko\tBG.38`), so a cell's towns are one run of
// lines, found by binary search without reading the rest.

export interface Town {
  name: string
  population: number
  // Its geohash, 7 letters.
  cell: string
  // `BG.38`, or the country alone when the province isn't known. With its
  // county too where provinces are too big to say much: `GB.ENG.D4`.
  province: string
}

// A town found by name: its city-sized place, and where it is.
export interface Found {
  name: string
  where: string
  cell: string
  // Its own spot in it, to 7 letters.
  spot: string
}

const NEWLINE = 10
// Province names that already say what they are.
const KIND =
  /\b(region|province|oblast|county|state|district|prefecture|governorate|department|municipality)$/i
// Towns shown for what's typed.
const FOUND = 8
// Letters of geohash kept for each town.
const LENGTH = 7

export default class Towns {
  _data: Uint8Array
  _start: number
  _provinces: Map<string, { name: string; town: boolean }> | null
  _areas: Map<string, string | null>
  _named: Map<string, Town | null>
  _big: Map<string, Town | null>
  // Every town's line and its name folded for search, read on the first
  // search only.
  _lines: string[] | null
  _keys: string[] | null

  constructor(data: Uint8Array) {
    this._data = data
    this._start = b4a.indexOf(data, '\n\n') + 2
    this._provinces = null
    this._areas = new Map()
    this._named = new Map()
    this._big = new Map()
    this._lines = null
    this._keys = null
  }

  // What to call a place, by how big it is, as Bitchat does. A city-sized or
  // smaller one is the biggest town in it (`Bansko`), or near the nearest one
  // around it when it has none (`near Bansko`). A bigger one is the province
  // or county most people in it live in (`Devon`), and the biggest of all, half
  // a country, the countries or provinces it's most of (`UK and Ireland`).
  // Nothing known in or around it: null.
  name(cell: string): string | null {
    const area = cell.length < 5 ? this._area(cell) : null
    if (area !== null) return area
    const town = this._town(cell)
    if (town === null) return null
    if (!town.cell.startsWith(cell.slice(0, LENGTH))) return 'near ' + town.name
    return cell.length >= 5 ? town.name : town.name + ' area'
  }

  _area(cell: string): string | null {
    if (cell.length < 3) return REGIONS[cell] ?? null
    if (!this._areas.has(cell)) this._areas.set(cell, this._shared(cell))
    return this._areas.get(cell)!
  }

  // What a cell with towns in it shares.
  _shared(cell: string): string | null {
    const town = this._biggest(cell)
    const province = town === null ? null : this._province(this._most(cell, town))
    if (province === null) return null
    // Not taken for the town it shares its name with.
    return province.town && !KIND.test(province.name) ? province.name + ' region' : province.name
  }

  // The province or county of most people in a cell, or that of `town`, by it,
  // when nobody's known to live there.
  _most(cell: string, town: Town): string {
    const people = new Map<string, number>()
    for (const { province, population } of this.in(cell)) {
      people.set(province, (people.get(province) ?? 0) + population)
    }
    let most = town.province
    for (const [code, count] of people) if (count > (people.get(most) ?? 0)) most = code
    return most
  }

  // Where that town is: `Blagoevgrad region, BG`. A bigger area's name
  // says its region already, so only its country, and the biggest say that too.
  where(cell: string): string | null {
    if (cell.length < 3) return null
    const town = this._town(cell)
    if (town === null) return null
    return cell.length < 5 ? this._most(cell, town).split('.')[0] : this._where(town)
  }

  _where(town: Town): string {
    const [country, code] = town.province.split('.')
    const province = this._province(country + '.' + code)?.name ?? null
    if (province === null) return country
    // `Blagoevgrad region`, but not `Bursa Province region`.
    return (KIND.test(province) ? province : province + ' region') + ', ' + country
  }

  // Towns by name as typed, any case or accents, by the start of the name
  // or of a later word in it: a whole name first, then the biggest.
  find(typed: string): Found[] {
    const query = fold(typed).trim()
    if (query.length < 2) return []
    if (this._lines === null) {
      this._lines = b4a.toString(this._data, 'utf8', this._start).split('\n')
      this._keys = this._lines.map((line) => fold(line.split('\t')[2] ?? ''))
    }
    const found: { town: Town; rank: number }[] = []
    for (let i = 0; i < this._keys!.length; i++) {
      const key = this._keys![i]
      const rank =
        key === query ? 0 : key.startsWith(query) ? 1 : key.includes(' ' + query) ? 2 : -1
      if (rank === -1) continue
      found.push({ town: town(this._lines[i]), rank })
    }
    return found
      .sort((a, b) => a.rank - b.rank || b.town.population - a.town.population)
      .slice(0, FOUND)
      .map(({ town }) => ({
        name: town.name,
        where: this._where(town),
        cell: town.cell.slice(0, 5),
        spot: town.cell
      }))
  }

  // Where the biggest town of exactly that name is, with at least so many
  // people; null for none. As channels write it: `bansko` or `veliko-tarnovo`.
  called(name: string, least: number): string | null {
    const words = name.split(/[-_ ]+/).map((word) => word.slice(0, 1).toUpperCase() + word.slice(1))
    const wanted = b4a.from('\t' + words.join(' ') + '\t')
    let best: Town | null = null
    let at = b4a.indexOf(this._data, wanted, this._start)
    while (at !== -1) {
      const line = this._line(at)
      const found = this._read(line, this._end(line))
      if (found.population >= least && found.population > (best?.population ?? 0)) best = found
      at = b4a.indexOf(this._data, wanted, at + 1)
    }
    return best?.cell ?? null
  }

  // The biggest town in a cell, or null when it has none.
  biggest(cell: string): Town | null {
    if (!this._big.has(cell)) this._big.set(cell, this._biggest(cell))
    return this._big.get(cell)!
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
    return town(b4a.toString(this._data, 'utf8', at, end))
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

  _province(code: string): { name: string; town: boolean } | null {
    if (this._provinces === null) {
      this._provinces = new Map()
      const head = b4a.toString(this._data, 'utf8', 0, this._start - 2)
      for (const line of head.split('\n')) {
        const [code, name, town] = line.split('\t')
        this._provinces.set(code, { name, town: town !== undefined })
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

// Lower case, accents dropped, Cyrillic in Bulgarian Latin, and words split
// on anything but letters and digits: `Sant Julià de Lòria` is
// `sant julia de loria`, `Русе` is `ruse`. GeoNames writes Bulgarian ъ as
// ŭ (`Veliko Tŭrnovo`), where Bulgarian Latin has a.
function fold(name: string): string {
  return name
    .toLowerCase()
    .replace(/ŭ/g, 'a')
    .replace(/[\u0400-\u04ff]/g, (c) => CYRILLIC[c] ?? c)
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
}

// Bulgarian's official Latin spelling, the one GeoNames uses for Bulgaria.
const CYRILLIC: Record<string, string> = {
  а: 'a',
  б: 'b',
  в: 'v',
  г: 'g',
  д: 'd',
  е: 'e',
  ж: 'zh',
  з: 'z',
  и: 'i',
  й: 'y',
  к: 'k',
  л: 'l',
  м: 'm',
  н: 'n',
  о: 'o',
  п: 'p',
  р: 'r',
  с: 's',
  т: 't',
  у: 'u',
  ф: 'f',
  х: 'h',
  ц: 'ts',
  ч: 'ch',
  ш: 'sh',
  щ: 'sht',
  ъ: 'a',
  ь: 'y',
  ю: 'yu',
  я: 'ya'
}

// A line of the file: `sx2wn2r\t9232\tBansko\tBG.38`.
function town(line: string): Town {
  const [cell, population, name, province] = line.split('\t')
  return { name, population: Number(population), cell, province }
}
