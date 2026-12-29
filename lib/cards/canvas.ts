import b4a from 'b4a'

// Shapes filled into a picture, smooth at their edges, and that picture as a
// BMP, which every system reads. The system's views draw boxes and text only;
// cards, landscapes and stamps are drawn here.

// Contours one after another, each its points as x and y in turn.
export type Shape = number[][]

const HEADER = 54

export default class Canvas {
  width: number
  height: number
  // Points drawn to one of the page's.
  scale: number
  _pixels: Float32Array
  // How much of each pixel the shape being filled covers, as it changes along
  // a row; empty between two fills.
  _cover: Float32Array
  _clip: { left: number; top: number; right: number; bottom: number }

  constructor(width: number, height: number, scale: number, ground: string) {
    this.scale = scale
    this.width = Math.round(width * scale)
    this.height = Math.round(height * scale)
    this._pixels = new Float32Array(this.width * this.height * 3)
    this._cover = new Float32Array((this.width + 2) * this.height)
    this._clip = { left: 0, top: 0, right: this.width, bottom: this.height }
    const [r, g, b] = rgb(ground)
    for (let i = 0; i < this._pixels.length; i += 3) {
      this._pixels[i] = r
      this._pixels[i + 1] = g
      this._pixels[i + 2] = b
    }
  }

  // Only what's in this box is drawn from here on; the whole picture without.
  clip(x = 0, y = 0, width = Infinity, height = Infinity): void {
    const at = (n: number, most: number) => Math.max(0, Math.min(most, Math.round(n * this.scale)))
    this._clip = {
      left: at(x, this.width),
      top: at(y, this.height),
      right: at(x + width, this.width),
      bottom: at(y + height, this.height)
    }
  }

  // Fills what's inside. Contours over each other count once; one turning the
  // other way cuts a hole. `hatch` lets the paint through in lines.
  fill(shape: Shape, color: string, opts: { alpha?: number; hatch?: Hatch } = {}): void {
    const { alpha = 1, hatch = null } = opts
    const stride = this.width + 2
    const s = this.scale
    let [top, bottom] = [this.height, 0]
    for (const points of shape) {
      const last = points.length - 2
      if (last < 4) continue
      let ax = points[last] * s
      let ay = points[last + 1] * s
      for (let i = 0; i <= last; i += 2) {
        const bx = points[i] * s
        const by = points[i + 1] * s
        edge(this._cover, stride, this.width, this.height, ax, ay, bx, by)
        top = Math.min(top, by)
        bottom = Math.max(bottom, by)
        ax = bx
        ay = by
      }
    }
    const from = Math.max(0, Math.floor(top))
    const to = Math.min(this.height, Math.ceil(bottom) + 1)
    const [r, g, b] = rgb(color)
    const { left, right } = this._clip
    for (let y = from; y < to; y++) {
      const row = y * stride
      const inside = y >= this._clip.top && y < this._clip.bottom
      let sum = 0
      for (let x = 0; x < this.width; x++) {
        sum += this._cover[row + x]
        if (!inside || x < left || x >= right) continue
        let much = Math.min(1, Math.abs(sum)) * alpha
        if (much < 0.004) continue
        if (hatch !== null) much *= hatched(hatch, (x + 0.5) / s, (y + 0.5) / s, s)
        const at = (y * this.width + x) * 3
        const p = this._pixels
        p[at] += (r - p[at]) * much
        p[at + 1] += (g - p[at + 1]) * much
        p[at + 2] += (b - p[at + 2]) * much
      }
      this._cover.fill(0, row, row + stride)
    }
  }

  rect(x: number, y: number, width: number, height: number, color: string): void {
    this.fill([box(x, y, width, height)], color)
  }

  circle(x: number, y: number, radius: number, color: string): void {
    this.fill([round(x, y, radius)], color)
  }

  // Lines along each contour, which isn't closed unless it ends where it began.
  stroke(shape: Shape, color: string, width: number, opts: { alpha?: number } = {}): void {
    const lines = shape.flatMap((points) => outline(points, width / 2))
    this.fill(lines, color, opts)
  }

  image(): Uint8Array {
    // Rows are padded to four bytes.
    const stride = Math.ceil((this.width * 3) / 4) * 4
    const image = b4a.alloc(HEADER + stride * this.height)
    const data = new DataView(image.buffer, image.byteOffset, image.byteLength)
    image[0] = 0x42
    image[1] = 0x4d
    data.setUint32(2, image.byteLength, true)
    data.setUint32(10, HEADER, true)
    data.setUint32(14, 40, true)
    data.setInt32(18, this.width, true)
    // Negative: the top row first.
    data.setInt32(22, -this.height, true)
    data.setUint16(26, 1, true)
    data.setUint16(28, 24, true)
    data.setUint32(34, stride * this.height, true)
    for (let y = 0; y < this.height; y++) {
      for (let x = 0; x < this.width; x++) {
        const from = (y * this.width + x) * 3
        const to = HEADER + y * stride + x * 3
        // Blue, green, red.
        for (let i = 0; i < 3; i++) image[to + i] = Math.round(this._pixels[from + 2 - i])
      }
    }
    return image
  }
}

// Lines across a shape: how far apart, how thick, and turned by how much.
export interface Hatch {
  gap: number
  line: number
  // In degrees.
  turn: number
}

function hatched({ gap, line, turn }: Hatch, x: number, y: number, scale: number): number {
  const a = (turn * Math.PI) / 180
  const across = y * Math.cos(a) - x * Math.sin(a)
  const from = Math.abs((((across % gap) + gap) % gap) - gap / 2)
  return Math.max(0, Math.min(1, (line / 2 - from) * scale + 0.5))
}

// One edge of a shape: what it adds to the cover of the pixels it crosses, and
// to all those right of them.
function edge(
  cover: Float32Array,
  stride: number,
  width: number,
  height: number,
  ax: number,
  ay: number,
  bx: number,
  by: number
): void {
  if (ay === by) return
  const turn = ay < by ? 1 : -1
  if (turn < 0) [ax, ay, bx, by] = [bx, by, ax, ay]
  const slope = (bx - ax) / (by - ay)
  const last = Math.min(height, by)
  let y = Math.max(0, ay)
  let x = ax + (y - ay) * slope
  while (y < last) {
    const row = Math.floor(y)
    const next = Math.min(row + 1, last)
    const to = x + (next - y) * slope
    span(cover, row * stride, width, Math.min(x, to), Math.max(x, to), (next - y) * turn)
    y = next
    x = to
  }
}

// `much` of a row's height, crossed from `left` to `right`.
function span(
  cover: Float32Array,
  row: number,
  width: number,
  left: number,
  right: number,
  much: number
): void {
  if (left >= width) return
  if (right <= 0) {
    cover[row] += much
    return
  }
  const from = Math.max(0, left)
  const to = Math.min(width, right)
  // Off the left side it covers all of the row, off the right none.
  if (right - left > 1e-6) {
    const all = much
    if (left < 0) {
      cover[row] += (all * (0 - left)) / (right - left)
      much = (all * (to - from)) / (right - left)
    } else {
      much = (all * (to - from)) / (right - left)
    }
  }
  const first = Math.floor(from)
  if (to <= first + 1) {
    const right = 1 - ((from + to) / 2 - first)
    cover[row + first] += much * right
    cover[row + first + 1] += much * (1 - right)
    return
  }
  const each = much / (to - from)
  // The area right of the line inside a pixel, and what's left for the next.
  let before = 0
  for (let x = first; x < to; x++) {
    const [a, b] = [Math.max(from, x), Math.min(to, x + 1)]
    const high = (b - a) * each
    const area = high * (1 - ((a + b) / 2 - x))
    cover[row + x] += before + area
    before = high - area
  }
  cover[row + Math.ceil(to)] += before
}

export function box(x: number, y: number, width: number, height: number): number[] {
  return [x, y, x + width, y, x + width, y + height, x, y + height]
}

export function round(x: number, y: number, radius: number): number[] {
  const points = []
  const n = Math.max(24, Math.ceil(radius * 3))
  for (let i = 0; i < n; i++) {
    const a = (i / n) * 2 * Math.PI
    points.push(x + radius * Math.cos(a), y + radius * Math.sin(a))
  }
  return points
}

// A line as shapes: a box for each part of it, and a round where two meet, all
// turning the same way so none cuts a hole in another.
function outline(points: number[], half: number): Shape {
  const shape: Shape = []
  for (let i = 2; i < points.length; i += 2) {
    const [ax, ay, bx, by] = [points[i - 2], points[i - 1], points[i], points[i + 1]]
    const long = Math.hypot(bx - ax, by - ay)
    if (long === 0) continue
    const [dx, dy] = [((bx - ax) / long) * half, ((by - ay) / long) * half]
    shape.push([ax + dy, ay - dx, bx + dy, by - dx, bx - dy, by + dx, ax - dy, ay + dx])
    if (i + 2 < points.length && half > 0.4) shape.push(round(bx, by, half))
  }
  return shape
}

function rgb(color: string): number[] {
  return [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16))
}
