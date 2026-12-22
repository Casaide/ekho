import { closest, type Georelay } from 'anypath/geohash'

// The most cells watched at once: what a relay takes in one ask.
const CELLS = 80
// How long the map has to be still before what it shows is asked for.
const STILL = 600

// The places on the map being looked at, for counting who's in them. Asked
// for once the map is still, as each ask replays the last hour, and dropped
// as soon as it closes.
export default class Watching {
  wait: number
  cells: string[]

  _apply: (cells: string[]) => void
  _wanted: string[]
  _timer: ReturnType<typeof setTimeout> | null

  constructor(apply: (cells: string[]) => void, opts: { wait?: number } = {}) {
    this.wait = opts.wait ?? STILL
    this.cells = []

    this._apply = apply
    this._wanted = []
    this._timer = null
  }

  // What's on screen, the nearest its middle first: past the most watched,
  // the rest go without a count.
  look(cells: string[]): void {
    const wanted = cells.slice(0, CELLS)
    if (same(wanted, this._wanted)) return
    this._wanted = wanted
    if (this._timer !== null) clearTimeout(this._timer)
    this._timer = setTimeout(() => {
      this._timer = null
      this._set(wanted)
    }, this.wait)
  }

  stop(): void {
    if (this._timer !== null) clearTimeout(this._timer)
    this._timer = null
    this._wanted = []
    if (this.cells.length > 0) this._set([])
  }

  _set(cells: string[]): void {
    this.cells = cells
    this._apply(cells)
  }
}

// The most relays the map's cells are heard on, beside those of the places
// followed.
const ASIDE = 12

// Where Bitchat's users are heard: `followed`, the relays nearest each place
// followed, or the user's own until Bitchat's list is had; and `aside`, more
// for the cells watched only. Those wait for the list: the user's own relays
// aren't Bitchat's servers, and are never told where the user looks.
export function placeRelays(
  relays: Georelay[] | null,
  own: string[],
  followed: string[],
  watched: string[]
): { followed: string[]; aside: string[] } {
  if (relays === null || relays.length === 0) {
    return { followed: followed.length === 0 ? [] : own, aside: [] }
  }
  const near = [...new Set(followed.flatMap((cell) => closest(relays, cell)))]
  return {
    followed: near,
    aside: relaysFor(relays, watched, ASIDE).filter((url) => !near.includes(url))
  }
}

// The relays to hear these cells on, at most `most`: the nearest to each
// first, then each one's second nearest, so none goes without while another
// has five.
export function relaysFor(relays: Georelay[], cells: string[], most: number): string[] {
  const nearest = cells.map((cell) => closest(relays, cell))
  const picked = new Set<string>()
  const deepest = Math.max(0, ...nearest.map((urls) => urls.length))
  for (let rank = 0; rank < deepest; rank++) {
    for (const urls of nearest) {
      if (picked.size === most) return [...picked]
      if (rank < urls.length) picked.add(urls[rank])
    }
  }
  return [...picked]
}

function same(a: string[], b: string[]): boolean {
  const had = new Set(b)
  return a.length === b.length && a.every((cell) => had.has(cell))
}
