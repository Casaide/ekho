import EventEmitter from 'bare-events'
import { readTile } from './tile.ts'
import type { Tile } from './tile.ts'
import { toEarth } from './map.ts'
import type { Look, Point, Size } from './map.ts'

// Streets, houses, woods and small places, for a close look at the map: from
// OpenStreetMap's, in tiles fetched as they're looked at and kept, so where
// you've looked before is there with no internet.

// The slice of a file store it uses (lib/pictures.ts).
export interface Kept {
  save(name: string, bytes: Uint8Array): Promise<unknown>
  read(name: string): Promise<{ bytes: Uint8Array; at: number } | null>
}

export type Get = (path: string) => Promise<Uint8Array | null>

// A tile where it lies: how close it's for, and which one across and down.
export interface Spread {
  z: number
  x: number
  y: number
  tile: Tile
}

// The map is made in tiles down to this close; any closer they're drawn larger.
const CLOSEST = 14
// Further out than this the map inside the app does. From about a few countries
// across, so roads, then woods and small roads, come in a step at a time.
const FURTHEST = 5
// A tile fills this many pixels at least, and up to twice as many.
const WIDE = 300
// Asked for at a time.
const AT_ONCE = 4
// Kept read, ready to draw: what's on screen a few times over, or less where
// there's a lot on each, as in a city.
const HELD = 48
const HELD_SHAPES = 120_000
// One that couldn't be got isn't asked for again before this.
const AGAIN = 20_000
// Streets hardly change: how long one kept is as good as new.
const FRESH = 60 * 24 * 60 * 60 * 1000
const RADIANS = Math.PI / 180

export default class Streets extends EventEmitter {
  // Whether they may be fetched. Those kept show either way.
  allowed: boolean

  _get: Get
  _kept: Kept
  _now: () => number
  // By name, the one looked at longest ago first. Null: there's nothing there.
  _held: Map<string, Tile | null>
  _wanted: string[]
  _busy: Set<string>
  _failed: Map<string, number>
  _again: ReturnType<typeof setTimeout> | null

  constructor(get: Get, kept: Kept, opts: { allowed?: boolean; now?: () => number } = {}) {
    super()
    this.allowed = opts.allowed ?? true
    this._get = get
    this._kept = kept
    this._now = opts.now ?? Date.now
    this._held = new Map()
    this._wanted = []
    this._busy = new Set()
    this._failed = new Map()
    this._again = null
  }

  // Whether they may be fetched from now on.
  allow(on: boolean): void {
    this.allowed = on
    this._failed.clear()
    this._next()
  }

  // Nobody looks any more: what was read goes, and is read again from the
  // phone when they do.
  rest(): void {
    this._wanted = []
    this._held.clear()
    if (this._again !== null) clearTimeout(this._again)
    this._again = null
  }

  // Asks for what `look` shows, and nothing it showed before that hasn't come.
  look(look: Look, size: Size): void {
    const z = closeness(look)
    this._wanted = z === null ? [] : over(look, size, z, 0).map(called)
    this._next()
  }

  // What there is to draw for `look` and half a screen round it. Where a tile
  // isn't here yet, the one it's part of, if that is.
  within(look: Look, size: Size): Spread[] {
    const z = closeness(look)
    if (z === null) return []
    const found = new Map<string, Spread>()
    for (const at of over(look, size, z, 0.5)) {
      let { z: near, x, y } = at
      while (near >= FURTHEST) {
        const name = called({ z: near, x, y })
        const tile = this._held.get(name)
        if (tile) {
          found.set(name, { z: near, x, y, tile })
          break
        }
        near--
        x >>= 1
        y >>= 1
      }
    }
    // The ones for further out first, under the rest.
    return [...found.values()].sort((a, b) => a.z - b.z)
  }

  _next(): void {
    while (this._busy.size < AT_ONCE) {
      const now = this._now()
      const name = this._wanted.find(
        (name) =>
          !this._held.has(name) &&
          !this._busy.has(name) &&
          now - (this._failed.get(name) ?? -Infinity) > AGAIN
      )
      if (name === undefined) return
      this._busy.add(name)
      this._load(name)
        .then((tile) => {
          this._failed.delete(name)
          this._hold(name, tile)
          this.emit('change')
        })
        .catch(() => {
          this._failed.set(name, now)
          this._again ??= setTimeout(() => {
            this._again = null
            this._next()
          }, AGAIN + 1000)
        })
        .finally(() => {
          this._busy.delete(name)
          this._next()
        })
    }
  }

  async _load(name: string): Promise<Tile | null> {
    const file = name.replaceAll('/', '-') + '.pbf'
    const kept = await this._kept.read(file)
    const old = kept === null ? null : readTile(kept.bytes)
    if (old !== null && (!this.allowed || this._now() - kept!.at < FRESH)) return old
    if (!this.allowed) throw new Error('not to be fetched')
    try {
      const bytes = await this._get(name)
      if (bytes === null) return null
      const tile = readTile(bytes)
      if (tile === null) throw new Error('not a tile')
      await this._kept.save(file, bytes).catch(() => {})
      return tile
    } catch (err) {
      if (old !== null) return old
      throw err
    }
  }

  _hold(name: string, tile: Tile | null): void {
    this._held.set(name, tile)
    let shapes = 0
    for (const held of this._held.values()) shapes += held?.shapes.length ?? 0
    for (const [old, held] of this._held) {
      if (this._held.size <= HELD && shapes <= HELD_SHAPES) return
      if (this._wanted.includes(old)) continue
      shapes -= held?.shapes.length ?? 0
      this._held.delete(old)
    }
  }
}

// Which size of tile suits how close it's looked at; null from too far out.
export function closeness(look: Look): number | null {
  const world = look.scale * Math.cos(look.lat * RADIANS) * 360
  const z = Math.floor(Math.log2(world / WIDE))
  return z < FURTHEST ? null : Math.min(CLOSEST, z)
}

// A tile's edges on the earth.
export function edges({ z, x, y }: { z: number; x: number; y: number }): {
  west: number
  east: number
  north: number
  south: number
} {
  const across = 2 ** z
  const lat = (y: number) => Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / across))) / RADIANS
  return {
    west: (x / across) * 360 - 180,
    east: ((x + 1) / across) * 360 - 180,
    north: lat(y),
    south: lat(y + 1)
  }
}

function called({ z, x, y }: { z: number; x: number; y: number }): string {
  return z + '/' + x + '/' + y
}

// The tiles over a screen and `more` of one on each side, the middle first.
function over(look: Look, size: Size, z: number, more: number) {
  const all = 2 ** z
  const from = toEarth(look, size, -size.width * more, -size.height * more)
  const to = toEarth(look, size, size.width * (1 + more), size.height * (1 + more))
  const across = (lon: number) => ((lon + 180) / 360) * all
  const down = (lat: number) => ((1 - Math.asinh(Math.tan(lat * RADIANS)) / Math.PI) / 2) * all
  const left = across(from.lon)
  // Over the date line.
  const right = across(to.lon) + (to.lon < from.lon ? all : 0)
  const tiles: { z: number; x: number; y: number; off: number }[] = []
  const middle = { x: (left + right) / 2 - 0.5, y: (down(from.lat) + down(to.lat)) / 2 - 0.5 }
  for (let y = Math.floor(down(from.lat)); y <= down(to.lat); y++) {
    for (let x = Math.floor(left); x <= right; x++) {
      const off = Math.hypot(x - middle.x, y - middle.y)
      tiles.push({ z, x: x % all, y, off })
    }
  }
  return tiles.sort((a, b) => a.off - b.off)
}

// Somewhere by name, on the earth: the smaller `rank`, the bigger it is.
export interface Somewhere extends Point {
  name: string
  rank: number
}

// The villages, quarters and the like on those tiles, the biggest first.
export function places(spreads: Spread[]): Somewhere[] {
  return spreads
    .flatMap((spread) =>
      spread.tile.places.map(({ name, rank, x, y }) => ({ name, rank, ...earth(spread, x, y) }))
    )
    .sort((a, b) => a.rank - b.rank)
}

// The streets with a name on them, each as it runs.
export function named(spreads: Spread[]): { name: string; points: Point[] }[] {
  return spreads.flatMap((spread) =>
    spread.tile.streets.map(({ name, points }) => {
      const run: Point[] = []
      for (let i = 0; i < points.length; i += 2) {
        run.push(earth(spread, points[i], points[i + 1]))
      }
      return { name, points: run }
    })
  )
}

// Near enough flat inside one tile.
function earth(spread: Spread, x: number, y: number): Point {
  const { west, east, north, south } = edges(spread)
  const { side } = spread.tile
  return { lat: north + ((south - north) * y) / side, lon: west + ((east - west) * x) / side }
}
