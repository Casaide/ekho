// Fingers on one view, and how far they've gone together since the last one
// came or went: from where their middle was to where it is, and how much
// further apart they are. Counted again from each change, so lifting one of
// two, or adding another, moves nothing by itself.

export interface Point {
  x: number
  y: number
}

export interface Shift {
  from: Point
  to: Point
  by: number
}

interface Finger {
  from: Point
  at: Point
}

export default class Fingers {
  _down: Map<number, Finger>

  constructor() {
    this._down = new Map()
  }

  get count(): number {
    return this._down.size
  }

  down(id: number, x: number, y: number): void {
    // One that's down already was never seen to lift: whatever was is over.
    if (this._down.has(id)) this._down.clear()
    this._down.set(id, { from: { x, y }, at: { x, y } })
    this._again()
  }

  // False for one that isn't down here.
  move(id: number, x: number, y: number): boolean {
    const finger = this._down.get(id)
    if (finger === undefined) return false
    finger.at = { x, y }
    return true
  }

  up(id: number): boolean {
    if (!this._down.delete(id)) return false
    this._again()
    return true
  }

  clear(): void {
    this._down.clear()
  }

  shift(): Shift {
    const fingers = [...this._down.values()]
    const from = middle(fingers.map((f) => f.from))
    const to = middle(fingers.map((f) => f.at))
    const before = spread(
      fingers.map((f) => f.from),
      from
    )
    const now = spread(
      fingers.map((f) => f.at),
      to
    )
    return { from, to, by: before === 0 || now === 0 ? 1 : now / before }
  }

  _again(): void {
    for (const finger of this._down.values()) finger.from = finger.at
  }
}

function middle(points: Point[]): Point {
  return {
    x: points.reduce((sum, p) => sum + p.x, 0) / points.length,
    y: points.reduce((sum, p) => sum + p.y, 0) / points.length
  }
}

// How far they are from their middle, together.
function spread(points: Point[], from: Point): number {
  return points.reduce((sum, p) => sum + Math.hypot(p.x - from.x, p.y - from.y), 0)
}
