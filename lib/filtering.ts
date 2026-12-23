import { filters, filtered, small, toneOf } from './filters.ts'
import type { Pixels, Tone } from './filters.ts'

// What the picture as it was picked is listed as.
export const NONE = 'none'
// A picture shown small beside the others, in pixels: enough for a screen
// with two for each point.
const THUMB = 88
const QUALITY = 90

// The part of bare-jpeg used here.
export interface Jpegs {
  decode(picture: Uint8Array): Pixels
  encode(pixels: Pixels, opts: { quality: number }): Uint8Array
}

export interface Choice {
  name: string
  // A JPEG of the picture's middle, in that filter's colours.
  thumb: Uint8Array
}

// One picked picture in each colour filter: what to choose from, small, and
// the whole of it in the one chosen, all as JPEGs.
export default class Filtering {
  choices: Choice[]

  _jpeg: Jpegs
  _picture: Uint8Array
  _pixels: Pixels
  // From the middle, which is what's kept unless the square is moved: a
  // picture's white edges don't darken it, and the small ones match it.
  _tone: Tone

  // Throws if the picture can't be read.
  constructor(jpeg: Jpegs, picture: Uint8Array) {
    this._jpeg = jpeg
    this._picture = picture
    this._pixels = jpeg.decode(picture)

    const middle = small(this._pixels, THUMB)
    this._tone = toneOf(middle)
    this.choices = [
      { name: NONE, thumb: this._encode(middle) },
      ...filters.map((filter) => ({
        name: filter.name,
        thumb: this._encode(filtered(middle, filter, this._tone))
      }))
    ]
  }

  whole(name: string): Uint8Array {
    const filter = filters.find((f) => f.name === name)
    return filter === undefined
      ? this._picture
      : this._encode(filtered(this._pixels, filter, this._tone))
  }

  _encode(pixels: Pixels): Uint8Array {
    return this._jpeg.encode(pixels, { quality: QUALITY })
  }
}

// Loaded only once a picture is picked, as the picker is. Null when filters
// can't be had, which costs the filters and not the picture.
export async function filtering(picture: Uint8Array): Promise<Filtering | null> {
  try {
    const { default: jpeg } = await import('bare-jpeg')
    return new Filtering(jpeg, picture)
  } catch (err) {
    console.warn('pictures: no filters', err)
    return null
  }
}
