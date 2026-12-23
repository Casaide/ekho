// Colour filters for a picture you pick: ekho's own look, one colour from
// near black through to nearly white. Worked out here rather than by each
// system's own filters, so a picture comes out the same on every device.

export interface Pixels {
  width: number
  height: number
  // Red, green, blue and alpha, a byte each, row by row.
  data: Uint8Array
}

export interface Filter {
  name: string
  // From the darkest to the brightest, placed at STOPS.
  ramp: [number, number, number][]
}

// How bright each of a ramp's colours is, from 0 to 1: more than half of a
// picture stays dark, so the colour is kept for what's lit.
const STOPS = [0, 0.35, 0.7, 1]
// This share of a picture's pixels at each end may go fully dark or fully
// bright, so a dull photo uses the whole ramp.
const CLIPPED = 0.01
// The least a picture's darkest and brightest are taken to be apart: a plain
// wall stays plain, not all noise.
const SPREAD = 64
// How light the picture comes out on average, from 0 to 1, whatever it was:
// ekho is dark, so a bright one is brought down more than a dark one up.
const MOOD = 0.36
const DARKEN = 1.5
const LIGHTEN = 0.65
// The brightest it goes, so a white wall isn't a glare on a dark screen.
const BRIGHTEST = 0.93
// How much of the detail finer than a few pixels is added back: it's what
// keeps a face readable in one colour, at the size of a thumbnail.
const DETAIL = 0.5
// Around this share of the longer side counts as detail.
const FINE = 1 / 80

// What of a picture is drawn darkest and brightest, and the power that
// brings its average to MOOD between them.
export interface Tone {
  low: number
  high: number
  power: number
}

// As the picker lists them.
export const filters: Filter[] = [
  filter('green', '#0A0D0C', '#164A2A', '#5CF29B', '#E8FFEE'),
  filter('blue', '#060708', '#124652', '#3FE0FF', '#E6F6FF'),
  filter('purple', '#0B0910', '#3A2A66', '#B79CFF', '#F4EEFF'),
  filter('pink', '#0E090D', '#5A2450', '#F58AD8', '#FFEEFA'),
  filter('orange', '#0D0A08', '#5A2A12', '#FF9A5C', '#FFEEE2'),
  filter('gold', '#0D0B07', '#54400F', '#F2C04E', '#FFF7E0')
]

export function toneOf(picture: Pixels): Tone {
  const light = lightness(picture.data)
  const { low, high } = ends(light)
  return { low, high, power: bend(light, low, high) }
}

// The picture in one filter's colours; the one given is left as it was. By
// another picture's `tone`, it comes out as light or dark as that one.
export function filtered(picture: Pixels, filter: Filter, tone = toneOf(picture)): Pixels {
  const { width, height } = picture
  const light = lightness(picture.data)
  const soft = blurred(light, width, height, Math.round(Math.max(width, height) * FINE))
  const { low, high, power } = tone
  const table = colours(filter, power)

  const data = new Uint8Array(picture.data.byteLength)
  for (let i = 0; i < light.length; i++) {
    const sharp = light[i] + (light[i] - soft[i]) * DETAIL
    const level = Math.round(((sharp - low) / (high - low)) * 255)
    const from = Math.min(255, Math.max(0, level)) * 3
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

function filter(name: string, ...ramp: string[]): Filter {
  const channel = (hex: string, at: number) => parseInt(hex.slice(at, at + 2), 16)
  return { name, ramp: ramp.map((hex) => [channel(hex, 1), channel(hex, 3), channel(hex, 5)]) }
}

// How light each pixel looks, from 0 to 255.
function lightness(data: Uint8Array): Uint8Array {
  const light = new Uint8Array(data.byteLength / 4)
  for (let i = 0; i < light.length; i++) {
    light[i] = Math.round(0.299 * data[i * 4] + 0.587 * data[i * 4 + 1] + 0.114 * data[i * 4 + 2])
  }
  return light
}

// The lightness to draw darkest and brightest, SPREAD apart or more.
function ends(light: Uint8Array): { low: number; high: number } {
  const counts = new Array(256).fill(0)
  for (const level of light) counts[level]++
  const most = light.length * CLIPPED
  let low = 0
  for (let seen = counts[0]; seen <= most; seen += counts[low]) low++
  let high = 255
  for (let seen = counts[255]; seen <= most; seen += counts[high]) high--
  const short = Math.max(0, SPREAD - (high - low)) / 2
  return { low: low - short, high: high + short }
}

// The power that brings a picture's average lightness to MOOD.
function bend(light: Uint8Array, low: number, high: number): number {
  let sum = 0
  for (const level of light) sum += level
  const mean = (sum / light.length - low) / (high - low)
  const power = Math.log(MOOD) / Math.log(Math.min(0.99, Math.max(0.01, mean)))
  return Math.min(DARKEN, Math.max(LIGHTEN, power))
}

// The average of the pixels within `radius` each way, sideways then down.
function blurred(light: Uint8Array, width: number, height: number, radius: number): Uint8Array {
  const across = new Uint8Array(light.length)
  const down = new Uint8Array(light.length)
  for (let y = 0; y < height; y++) average(light, across, y * width, 1, width, radius)
  for (let x = 0; x < width; x++) average(across, down, x, width, height, radius)
  return down
}

// One row or column of `count` pixels, `step` apart, averaged with a sum
// that takes in one pixel and lets go of another as it moves along.
function average(
  from: Uint8Array,
  to: Uint8Array,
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
    to[start + i * step] = Math.round(sum / (last - first + 1))
  }
}

// The ramp's colour for each of 256 levels, bent by `power`, three bytes each.
function colours({ ramp }: Filter, power: number): Uint8Array {
  const table = new Uint8Array(256 * 3)
  let stop = 0
  for (let level = 0; level < 256; level++) {
    const at = (level / 255) ** power * BRIGHTEST
    while (at > STOPS[stop + 1]) stop++
    const along = (at - STOPS[stop]) / (STOPS[stop + 1] - STOPS[stop])
    for (let c = 0; c < 3; c++) {
      table[level * 3 + c] = Math.round(ramp[stop][c] + (ramp[stop + 1][c] - ramp[stop][c]) * along)
    }
  }
  return table
}
