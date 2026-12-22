import { PICTURE_SIZE } from './profiles.ts'

// A picture is picked whole, fitted within WHOLE pixels and at most
// WHOLE_MAX bytes, for the user to choose a square of it; that square is
// then made PICTURE_SIZE across.
export const WHOLE = 640
export const WHOLE_MAX = 300 * 1024
// Zoomed in no further than this, nor past a square smaller than the
// picture made from it.
const MOST = 4

export interface Square {
  x: number
  y: number
  side: number
}

// The square chosen of a picture `width` by `height` pixels: where its
// centre is and how far it's zoomed in. It starts as the middle square, the
// largest there is, and never leaves the picture.
export default class Crop {
  width: number
  height: number
  zoom: number
  x: number
  y: number

  constructor(width: number, height: number) {
    this.width = width
    this.height = height
    this.zoom = 1
    this.x = width / 2
    this.y = height / 2
  }

  // The most it zooms in: 1 for a picture too small to zoom.
  get most(): number {
    return Math.max(1, Math.min(MOST, Math.min(this.width, this.height) / PICTURE_SIZE))
  }

  get side(): number {
    return Math.min(this.width, this.height) / this.zoom
  }

  // Moved by this many of the picture's pixels, as far as it goes.
  move(dx: number, dy: number): void {
    this.x += dx
    this.y += dy
    this._inside()
  }

  // Zoomed in from 1 (the largest square) to `most`, about its centre.
  setZoom(zoom: number): void {
    this.zoom = Math.min(this.most, Math.max(1, zoom))
    this._inside()
  }

  // In whole pixels, inside the picture.
  square(): Square {
    const side = Math.min(Math.round(this.side), this.width, this.height)
    const x = Math.min(Math.max(0, Math.round(this.x - side / 2)), this.width - side)
    const y = Math.min(Math.max(0, Math.round(this.y - side / 2)), this.height - side)
    return { x, y, side }
  }

  _inside(): void {
    const half = this.side / 2
    this.x = Math.min(Math.max(half, this.x), this.width - half)
    this.y = Math.min(Math.max(half, this.y), this.height - half)
  }
}
