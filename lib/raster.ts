import b4a from 'b4a'

// A picture drawn a pixel at a time, a byte each: what's under, what's over
// it, and how much of that covers it. The file's palette has the colour of
// each. Lines and areas only, for the map's background (lib/ground.ts).

// Under.
export const SEA = 0
export const LAND = 1
export const TOWN = 2
export const WOOD = 3
export const HOUSE = 4
// Over.
export const COAST = 1
export const BORDER = 2
export const WATER = 3
export const WAY = 4
export const STREET = 5

export interface Paints {
  // The sea, lakes and rivers.
  water: string
  land: string
  border: string
  coast: string
  // Where people live, laid thinly over the land.
  town: string
  road: string
  street: string
  wood: string
  // How much of that shows, up to 1, which is what it is if not said.
  woods?: number
  house: string
}

// Where points fall, in pixels.
export interface Place {
  left: number
  top: number
  across: number
  down: number
}

const OVERS = 6
const COVERS = 8
// How much a town tints the land.
const TINT = 0.12
const HEADER = 54 + 256 * 4

export default class Raster {
  // The whole file, a BMP.
  image: Uint8Array
  width: number
  height: number

  _pixels: Uint8Array
  // Nothing is drawn outside this.
  _left: number
  _top: number
  _right: number
  _bottom: number

  constructor(width: number, height: number, paints: Paints) {
    this.width = width
    this.height = height
    this.image = bitmap(width, height, paints)
    this._pixels = this.image.subarray(HEADER)
    this._left = 0
    this._top = 0
    this._right = width
    this._bottom = height
  }

  // Only inside this from now on. Whether any of it is on the picture.
  within(left: number, top: number, right: number, bottom: number): boolean {
    this._left = Math.max(0, Math.round(left))
    this._top = Math.max(0, Math.round(top))
    this._right = Math.min(this.width, Math.round(right))
    this._bottom = Math.min(this.height, Math.round(bottom))
    return this._right > this._left && this._bottom > this._top
  }

  // All of it one thing.
  clear(under: number): void {
    for (let y = this._top; y < this._bottom; y++) this._run(y, this._left, this._right, under)
  }

  // Edges closed on themselves, a row at a time: every one crossed goes in or
  // out, so an edge inside another is a hole. What's still in at the
  // last goes on to the side. `only`: over nothing but that.
  area(
    parts: Float32Array[],
    { left, top, across, down }: Place,
    under: number,
    opts: { only?: number } = {}
  ): void {
    const rows = new Rows(this._top, this._bottom)
    for (const points of parts) {
      let ax = points[points.length - 2] * across + left
      let ay = points[points.length - 1] * down + top
      for (let i = 0; i < points.length; i += 2) {
        const bx = points[i] * across + left
        const by = points[i + 1] * down + top
        rows.cross(ax, ay, bx, by)
        ax = bx
        ay = by
      }
    }
    this.fill(rows, under, opts.only)
  }

  fill(rows: Rows, under: number, only?: number): void {
    rows.each((y, cuts) => {
      // Still in at the last: so it is to the side and beyond.
      if (cuts.length % 2 !== 0) cuts.push(this._right)
      for (let i = 1; i < cuts.length; i += 2) {
        const from = Math.max(this._left, Math.round(cuts[i - 1]))
        const to = Math.min(this._right, Math.round(cuts[i]))
        if (to > from) this._run(y, from, to, under, only)
      }
    })
  }

  // `half`: how far it reaches to each side. `much`: how strong, at most.
  // `dash`: drawn that long, then as long not.
  trail(
    points: Float32Array,
    { left, top, across, down }: Place,
    over: number,
    half: number,
    opts: { much?: number; dash?: number } = {}
  ): void {
    const { much = 1, dash = Infinity } = opts
    let gone = 0
    let ax = points[0] * across + left
    let ay = points[1] * down + top
    for (let i = 2; i < points.length; i += 2) {
      const bx = points[i] * across + left
      const by = points[i + 1] * down + top
      const long = Math.hypot(bx - ax, by - ay)
      // Points nearer than half a pixel are one, or the world is a blur.
      if (long < 0.5 && i < points.length - 2) continue
      this._segment(ax, ay, bx, by, over, half, much, gone, dash)
      gone += long
      ax = bx
      ay = by
    }
  }

  // Where nobody lives in the sea.
  disc(x: number, y: number, radius: number, under: number): void {
    const bottom = Math.min(this._bottom - 1, Math.ceil(y + radius))
    for (let py = Math.max(this._top, Math.floor(y - radius)); py <= bottom; py++) {
      const off = radius ** 2 - (py + 0.5 - y) ** 2
      if (off <= 0) continue
      const wide = Math.sqrt(off)
      const from = Math.max(this._left, Math.round(x - wide))
      const to = Math.min(this._right, Math.round(x + wide))
      if (to > from) this._run(py, from, to, under, LAND)
    }
  }

  // What's under at a pixel; null off the picture.
  under(x: number, y: number): number | null {
    const [px, py] = [Math.floor(x), Math.floor(y)]
    if (px < 0 || py < 0 || px >= this.width || py >= this.height) return null
    return below(this._pixels[py * this.width + px])
  }

  _run(y: number, from: number, to: number, under: number, only?: number): void {
    const row = y * this.width
    const value = under * OVERS * COVERS
    if (only === undefined) {
      this._pixels.fill(value, row + from, row + to)
      return
    }
    for (let i = row + from; i < row + to; i++) {
      if (below(this._pixels[i]) === only) this._pixels[i] = value
    }
  }

  // One straight line, stepped along its longer way, each step covering the
  // few pixels across it in part, so it's smooth.
  _segment(
    ax: number,
    ay: number,
    bx: number,
    by: number,
    over: number,
    half: number,
    much: number,
    gone: number,
    dash: number
  ): void {
    const flat = Math.abs(bx - ax) >= Math.abs(by - ay)
    if (flat ? ax > bx : ay > by) {
      // The same line the other way, its dashes counted back from the end.
      const long = Math.hypot(bx - ax, by - ay)
      this._segment(bx, by, ax, ay, over, half, much, -gone - long, dash)
      return
    }
    // `m` is along it, `c` across.
    const [am, ac, bm, bc] = flat ? [ax, ay, bx, by] : [ay, ax, by, bx]
    const [mStart, mEnd] = flat ? [this._left, this._right] : [this._top, this._bottom]
    const [cStart, cEnd] = flat ? [this._top, this._bottom] : [this._left, this._right]
    if (bm === am) return
    const slope = (bc - ac) / (bm - am)
    const stretch = Math.sqrt(1 + slope * slope)
    const reach = half * stretch
    // A wide one goes on by half its width, so no notch is left at a bend.
    const on = half > 1.5 ? half / stretch : 0
    const from = Math.max(mStart, Math.round(am - 0.5 - on))
    const to = Math.min(mEnd - 1, Math.round(bm - 0.5 + on))
    for (let m = from; m <= to; m++) {
      if (dash !== Infinity) {
        const along = gone + (m + 0.5 - am) * stretch
        if (Math.floor(along / dash) % 2 !== 0) continue
      }
      const c = ac + (m + 0.5 - am) * slope
      const last = Math.min(cEnd - 1, Math.floor(c + reach + 0.5))
      for (let n = Math.max(cStart, Math.floor(c - reach - 0.5)); n <= last; n++) {
        const cover = Math.min(1, reach + 0.5 - Math.abs(n + 0.5 - c)) * much
        if (cover > 0) this._put(flat ? m + n * this.width : n + m * this.width, over, cover)
      }
    }
  }

  // Over what's there, unless that's the same and covers more.
  _put(at: number, over: number, cover: number): void {
    const was = this._pixels[at]
    const under = below(was)
    // No river shows over the sea or a lake. A road does, on its bridge.
    if (under === SEA && over === WATER) return
    const amount = Math.round(cover * (COVERS - 1))
    if (amount === 0) return
    // A line's soft edge never thins a stronger one that's already there.
    if (amount <= was % COVERS && (amount < COVERS / 2 || above(was) === over)) return
    this._pixels[at] = (under * OVERS + over) * COVERS + amount
  }
}

// Where lines cross the middle of each row.
export class Rows {
  _top: number
  _bottom: number
  _cuts: Map<number, number[]>

  constructor(top: number, bottom: number) {
    this._top = top
    this._bottom = bottom
    this._cuts = new Map()
  }

  cross(ax: number, ay: number, bx: number, by: number): void {
    const from = Math.max(this._top, Math.ceil(Math.min(ay, by) - 0.5))
    const to = Math.min(this._bottom - 1, Math.ceil(Math.max(ay, by) - 0.5) - 1)
    const slope = (bx - ax) / (by - ay)
    for (let y = from; y <= to; y++) {
      const x = ax + (y + 0.5 - ay) * slope
      const cuts = this._cuts.get(y)
      if (cuts === undefined) this._cuts.set(y, [x])
      else cuts.push(x)
    }
  }

  each(fn: (y: number, cuts: number[]) => void): void {
    for (const [y, cuts] of this._cuts) {
      cuts.sort((a, b) => a - b)
      fn(y, cuts)
    }
  }
}

function below(pixel: number): number {
  return Math.floor(pixel / (OVERS * COVERS))
}

function above(pixel: number): number {
  return Math.floor(pixel / COVERS) % OVERS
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
  const land = rgb(paints.land)
  const under = [
    rgb(paints.water),
    land,
    mixed(land, rgb(paints.town), TINT),
    mixed(land, rgb(paints.wood), paints.woods ?? 1),
    rgb(paints.house)
  ]
  const over = [paints.land, paints.coast, paints.border, paints.water, paints.road, paints.street]
  for (let i = 0; i < 256; i++) {
    const base = under[below(i)] ?? land
    const much = i % COVERS
    const kind = above(i)
    const color = mixed(base, rgb(over[kind]), kind === 0 ? 0 : much / (COVERS - 1))
    // Blue, green, red.
    for (let c = 0; c < 3; c++) image[54 + i * 4 + c] = Math.round(color[2 - c])
  }
  return image
}

function mixed(under: number[], paint: number[], much: number): number[] {
  return under.map((c, i) => c + (paint[i] - c) * much)
}

function rgb(color: string): number[] {
  return [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16))
}
