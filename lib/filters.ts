// Filters for a picture you pick: printed the way ekho's cards are, in flat
// layers of one ink on one paper. Worked out here rather than by each system's
// own filters, so a picture comes out the same on every device.
import { ends as paleFirst, parts } from './cards/colour.ts'

export interface Pixels {
  width: number
  height: number
  // Red, green, blue and alpha, a byte each, row by row.
  data: Uint8Array
}

export interface Filter {
  name: string
  // The ink for what's dark and the paper for what's light: red, green, blue.
  ink: number[]
  paper: number[]
}

// How much paper shows through each layer, darkest first, and how bright a
// picture is where one gives way to the next: few enough to look printed,
// enough for a face.
const LAYERS = [0, 0.3, 0.55, 0.8, 1]
const CUTS = [0.22, 0.42, 0.62, 0.84]
// How far either side of a cut the two layers blend, so no edge is jagged.
const SOFT = 0.015
// This share of a picture's pixels at each end may go fully dark or fully
// bright, so a dull photo uses every layer.
const CLIPPED = 0.01
// The least a picture's darkest and brightest are taken to be apart: a plain
// wall stays plain, not all noise.
const SPREAD = 64
// How light the picture comes out on average, from 0 to 1, whatever it was,
// and the most it's bent to get there.
const MOOD = 0.52
const DARKEN = 1.6
const LIGHTEN = 0.6
// How much of the detail finer than a few pixels is added back: it's what
// keeps a face readable at the size of a thumbnail.
const DETAIL = 0.5
// Around this share of the longer side counts as detail.
const FINE = 1 / 80
// Smoothed before it's cut into layers, or grass and skin come out as specks:
// over this share of the longer side, this many times, but not across an edge
// where the light changes by more than EDGE.
const SMOOTH = 1 / 130
const TIMES = 2
const EDGE = 11

// How finely lightness is told apart, so a layer's edge is smooth.
const FINEST = 1023

// What of a picture is drawn darkest and brightest, and the power that
// brings its average to MOOD between them.
export interface Tone {
  low: number
  high: number
  power: number
}

// As the picker lists them, after the colours of a card.
export const filters: Filter[] = [
  print('yellow', ['#F2C14B', '#1E2A44']),
  print('red', ['#E46A4A', '#2A1720']),
  print('blue', ['#8FB2C9', '#22203C']),
  print('rose', ['#E7B7B0', '#5A1F33']),
  print('cream', ['#F4EFE6', '#1F2A3C'])
]

// A filter in a card's own ink and paper.
export function print(name: string, [one, other]: string[]): Filter {
  const [paper, ink] = paleFirst([one, other, one])
  return { name, ink: parts(ink), paper: parts(paper) }
}

export function toneOf(picture: Pixels): Tone {
  const light = lightness(picture.data)
  const { low, high } = ends(light)
  return { low, high, power: bend(light, low, high) }
}

// How light each pixel comes out, from 0 to FINEST, before any colour.
export interface Levels {
  width: number
  height: number
  levels: Uint16Array
  power: number
}

// What every filter of one picture begins with, and nearly all the work. By
// another picture's `tone`, it comes out as light or dark as that one.
export function levelled(picture: Pixels, tone = toneOf(picture)): Levels {
  const { width, height } = picture
  const long = Math.max(width, height)
  let calm = lightness(picture.data)
  for (let i = 0; i < TIMES; i++) {
    calm = smoothed(calm, width, height, Math.max(1, Math.round(long * SMOOTH)))
  }
  const soft = blurred(calm, width, height, Math.round(long * FINE))
  const { low, high, power } = tone

  const levels = new Uint16Array(calm.length)
  for (let i = 0; i < calm.length; i++) {
    const sharp = calm[i] + (calm[i] - soft[i]) * DETAIL
    const level = Math.round(((sharp - low) / (high - low)) * FINEST)
    levels[i] = Math.min(FINEST, Math.max(0, level))
  }
  return { width, height, levels, power }
}

// A picture printed in one filter.
export function filtered({ width, height, levels, power }: Levels, filter: Filter): Pixels {
  const table = layers(filter, power)
  const data = new Uint8Array(levels.length * 4)
  for (let i = 0; i < levels.length; i++) {
    const from = levels[i] * 3
    data[i * 4] = table[from]
    data[i * 4 + 1] = table[from + 1]
    data[i * 4 + 2] = table[from + 2]
    data[i * 4 + 3] = 255
  }
  return { width, height, data }
}

// The middle square of a picture, `size` pixels across, to show a filter
// small. Each pixel is the average of those it stands for.
export function small(picture: Pixels, size: number): Pixels {
  const side = Math.min(picture.width, picture.height)
  const left = Math.floor((picture.width - side) / 2)
  const top = Math.floor((picture.height - side) / 2)
  const data = new Uint8Array(size * size * 4)
  const edge = (n: number) => Math.floor((n * side) / size)
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const sum = [0, 0, 0]
      let count = 0
      for (let v = edge(y); v < Math.max(edge(y) + 1, edge(y + 1)); v++) {
        for (let u = edge(x); u < Math.max(edge(x) + 1, edge(x + 1)); u++) {
          const from = ((top + v) * picture.width + left + u) * 4
          for (let c = 0; c < 3; c++) sum[c] += picture.data[from + c]
          count++
        }
      }
      const to = (y * size + x) * 4
      for (let c = 0; c < 3; c++) data[to + c] = Math.round(sum[c] / count)
      data[to + 3] = 255
    }
  }
  return { width: size, height: size, data }
}

// How light each pixel looks, from 0 to 255.
function lightness(data: Uint8Array): Float32Array {
  const light = new Float32Array(data.byteLength / 4)
  for (let i = 0; i < light.length; i++) {
    light[i] = 0.299 * data[i * 4] + 0.587 * data[i * 4 + 1] + 0.114 * data[i * 4 + 2]
  }
  return light
}

// The lightness to draw darkest and brightest, SPREAD apart or more.
function ends(light: Float32Array): { low: number; high: number } {
  const counts = new Array(256).fill(0)
  for (const level of light) counts[Math.round(level)]++
  const most = light.length * CLIPPED
  let low = 0
  for (let seen = counts[0]; seen <= most; seen += counts[low]) low++
  let high = 255
  for (let seen = counts[255]; seen <= most; seen += counts[high]) high--
  const short = Math.max(0, SPREAD - (high - low)) / 2
  return { low: low - short, high: high + short }
}

// The power that brings a picture's average lightness to MOOD.
function bend(light: Float32Array, low: number, high: number): number {
  let sum = 0
  for (const level of light) sum += level
  const mean = (sum / light.length - low) / (high - low)
  const power = Math.log(MOOD) / Math.log(Math.min(0.99, Math.max(0.01, mean)))
  return Math.min(DARKEN, Math.max(LIGHTEN, power))
}

// Smoothed where it's all but one shade, and left alone at an edge: each spot
// is as much itself as its neighbours differ (a guided filter).
function smoothed(
  light: Float32Array,
  width: number,
  height: number,
  radius: number
): Float32Array {
  const mean = blurred(light, width, height, radius)
  const keep = blurred(
    light.map((level) => level * level),
    width,
    height,
    radius
  )
  const rest = new Float32Array(light.length)
  for (let i = 0; i < light.length; i++) {
    const varies = Math.max(0, keep[i] - mean[i] * mean[i])
    keep[i] = varies / (varies + EDGE * EDGE)
    rest[i] = (1 - keep[i]) * mean[i]
  }
  const own = blurred(keep, width, height, radius)
  const others = blurred(rest, width, height, radius)
  return light.map((level, i) => own[i] * level + others[i])
}

// The average of the pixels within `radius` each way, sideways then down.
function blurred(light: Float32Array, width: number, height: number, radius: number): Float32Array {
  const across = new Float32Array(light.length)
  const down = new Float32Array(light.length)
  for (let y = 0; y < height; y++) average(light, across, y * width, 1, width, radius)
  for (let x = 0; x < width; x++) average(across, down, x, width, height, radius)
  return down
}

// One row or column of `count` pixels, `step` apart, averaged with a sum
// that takes in one pixel and lets go of another as it moves along.
function average(
  from: Float32Array,
  to: Float32Array,
  start: number,
  step: number,
  count: number,
  radius: number
): void {
  let sum = 0
  let first = 0
  let last = -1
  for (let i = 0; i < count; i++) {
    while (last < Math.min(count - 1, i + radius)) sum += from[start + ++last * step]
    while (first < i - radius) sum -= from[start + first++ * step]
    to[start + i * step] = sum / (last - first + 1)
  }
}

// The colour for each lightness, bent by `power`, three bytes each.
function layers({ ink, paper }: Filter, power: number): Uint8Array {
  const table = new Uint8Array((FINEST + 1) * 3)
  for (let level = 0; level <= FINEST; level++) {
    const at = (level / FINEST) ** power
    let bare = LAYERS[0]
    for (let i = 0; i < CUTS.length; i++) {
      const past = Math.min(1, Math.max(0, (at - CUTS[i] + SOFT) / (2 * SOFT)))
      bare += (LAYERS[i + 1] - LAYERS[i]) * past
    }
    for (let c = 0; c < 3; c++) {
      table[level * 3 + c] = Math.round(ink[c] + (paper[c] - ink[c]) * bare)
    }
  }
  return table
}
