import { filters, filtered, levelled, print, small, toneOf } from './filters.ts'
import type { Filter, Levels, Pixels, Tone } from './filters.ts'
import type { Paper } from './cards/traits.ts'

// What the picture as it was picked is listed as.
export const NONE = 'none'
// In the colours of the card it goes on.
export const CARD = 'card'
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

// One picked picture in the colours of the card it's for and in each filter: what to choose from, small, and
// the whole of it in the one chosen, all as JPEGs.
export default class Filtering {
  choices: Choice[]

  _filters: Filter[]
  _jpeg: Jpegs
  _picture: Uint8Array
  _pixels: Pixels
  // From the middle, which is what's kept unless the square is moved: a
  // picture's white edges don't darken it, and the small ones match it.
  _tone: Tone
  // Worked out for the first filter tapped, so the next is there at once.
  _levels: Levels | null

  // Throws if the picture can't be read.
  constructor(jpeg: Jpegs, picture: Uint8Array, card: Paper) {
    const own = print(CARD, card)
    // One of the others may be the card's own.
    this._filters = [own, ...filters.filter((f) => !same(f, own))]
    this._jpeg = jpeg
    this._picture = picture
    this._pixels = jpeg.decode(picture)

    const middle = small(this._pixels, THUMB)
    this._tone = toneOf(middle)
    this._levels = null
    const levels = levelled(middle, this._tone)
    this.choices = [
      { name: NONE, thumb: this._encode(middle) },
      ...this._filters.map((filter) => ({
        name: filter.name,
        thumb: this._encode(filtered(levels, filter))
      }))
    ]
  }

  whole(name: string): Uint8Array {
    const filter = this._filters.find((f) => f.name === name)
    if (filter === undefined) return this._picture
    this._levels ??= levelled(this._pixels, this._tone)
    return this._encode(filtered(this._levels, filter))
  }

  _encode(pixels: Pixels): Uint8Array {
    return this._jpeg.encode(pixels, { quality: QUALITY })
  }
}

function same(one: Filter, other: Filter): boolean {
  return String([one.ink, one.paper]) === String([other.ink, other.paper])
}

// Loaded only once a picture is picked, as the picker is. Null when filters
// can't be had, which costs the filters and not the picture.
export async function filtering(picture: Uint8Array, card: Paper): Promise<Filtering | null> {
  try {
    const { default: jpeg } = await import('bare-jpeg')
    return new Filtering(jpeg, picture, card)
  } catch (err) {
    console.warn('pictures: no filters', err)
    return null
  }
}
