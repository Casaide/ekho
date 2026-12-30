import Canvas, { box } from './canvas.ts'
import type { Shape } from './canvas.ts'
import path from './path.ts'
import type Letters from './letters.ts'
import { contrast, dusk, ends, gently, ground, mix } from './colour.ts'
import type { Face, Paper, Thing, Traits } from './traits.ts'

// Cards, the small square by a name, and the landscape over a page: printed
// from two inks on a paper, in flat shapes and cut lines.

interface Part {
  fill?: string
  line?: string
  width?: number
  ink: 'ink' | 'paper' | 'second'
}

// What stands in the landscape, on the ground at 0, about 50 tall.
const THINGS: Record<Thing, Part[]> = {
  mast: [
    {
      line: 'M-9 2L0-52L9 2M-7-10H7M-5.5-20H5.5M-3.8-30H3.8M-7-10L5.5-20M7-10L-5.5-20M5.5-20L-3.8-30M-5.5-20L3.8-30M0-52V-62M-7-58H7',
      width: 2.2,
      ink: 'ink'
    }
  ],
  firs: [
    { fill: 'M0-50L10-32H5L14-16H7L18 2H-18L-7-16H-14L-5-32H-10Z', ink: 'ink' },
    { fill: 'M28-28L35-14H31L40 2H16L25-14H21Z', ink: 'ink' }
  ],
  peak: [
    { fill: 'M-52 4L-14-48L2-30L12-42L50 4Z', ink: 'ink' },
    { fill: 'M-14-48L-25-33L-17-36L-12-29L-5-34L2-30Z', ink: 'paper' }
  ],
  reeds: [
    {
      line: 'M-2 4C-4-14-2-26 0-46M8 4C8-12 12-22 18-36M-10 4C-12-8-16-18-24-30M16 4C18-6 24-12 32-18M-18 4C-22-4-28-8-36-12',
      width: 3,
      ink: 'ink'
    },
    { fill: 'M-3-44Q0-64 4-44ZM15-34Q24-52 23-32ZM-28-28Q-30-46-21-31Z', ink: 'ink' }
  ],
  boat: [
    { fill: 'M-26-6H26L18 4H-18Z', ink: 'ink' },
    { fill: 'M-2-9V-48L-24-11Z', ink: 'ink' },
    { fill: 'M3-9V-42L20-11Z', ink: 'second' }
  ],
  palm: [
    { fill: 'M-44 4C-40-10-26-16-12-18C6-22 34-12 44 4Z', ink: 'ink' },
    { line: 'M0-16L4-42', width: 3.5, ink: 'ink' },
    {
      fill: 'M4-42C-10-58-22-46-22-36C-14-44-4-44 4-41C-2-34-4-28-2-22C2-30 6-36 6-41C16-46 24-40 28-32C28-46 18-54 4-42Z',
      ink: 'ink'
    }
  ],
  tree: [
    { line: 'M0 2V-26', width: 5, ink: 'ink' },
    {
      fill: 'M-22-28C-26-44-10-48-8-54C2-64 16-56 16-48C28-44 26-28 14-26C4-18-14-18-22-28Z',
      ink: 'ink'
    }
  ],
  heron: [
    { line: 'M-4 4L-1-22M4 4L2-22', width: 2, ink: 'ink' },
    {
      fill: 'M-24-16C-16-32 4-36 12-28C16-38 4-46 10-56C14-62 20-60 22-56L38-52L22-51C14-46 26-36 18-24C10-14-10-14-24-16Z',
      ink: 'ink'
    }
  ]
}
// How far each reaches to its left and right, so none is cut off by an edge.
const REACH: Record<Thing, [number, number]> = {
  mast: [10, 10],
  firs: [18, 40],
  peak: [52, 50],
  reeds: [38, 34],
  boat: [27, 27],
  palm: [45, 45],
  tree: [24, 27],
  heron: [25, 39]
}
const BY_WATER: Thing[] = ['reeds', 'boat', 'palm']

function put(
  canvas: Canvas,
  thing: Thing,
  x: number,
  y: number,
  scale: number,
  paper: Paper
): void {
  const inks = { paper: paper[0], ink: paper[1], second: paper[2] }
  for (const part of THINGS[thing]) {
    if (part.fill) canvas.fill(path(part.fill, { x, y, scale }), inks[part.ink])
    if (part.line) {
      canvas.stroke(path(part.line, { x, y, scale }), inks[part.ink], part.width! * scale)
    }
  }
}

// The line of some hills, left to right.
function ridge(t: Traits, width: number, base: number, high: number, from: number, sharp: boolean) {
  const n = sharp ? 7 : 40
  const { lie } = t
  const points: number[] = []
  for (let i = 0; i <= n; i++) {
    const x = i / n
    const up = sharp
      ? (i % 2 ? 1 : 0.25) * (0.45 + lie[(i + from) % 12] * 0.55)
      : 0.5 +
        0.3 * Math.sin(x * 5 * (0.6 + lie[from]) + lie[from + 1] * 6) +
        0.2 * Math.sin(x * 11 * lie[from + 2] + lie[from + 3] * 6)
    points.push(x * width, base - up * high)
  }
  return points
}

function heightAt(points: number[], x: number): number {
  for (let i = 2; i < points.length; i += 2) {
    if (points[i] < x) continue
    const f = (x - points[i - 2]) / (points[i] - points[i - 2])
    return points[i - 1] + f * (points[i + 1] - points[i - 1])
  }
  return points[points.length - 1]
}

// Where a thing's foot is on a line of ground: a wide one's is as low as the
// ground at either side of it, so none of it hangs over a slope.
function footing(thing: Thing, points: number[], x: number, scale: number): number {
  if (thing !== 'peak') return heightAt(points, x) + 2 * scale
  const [left, right] = REACH.peak
  const sides = [heightAt(points, x - left * scale), heightAt(points, x + right * scale)]
  return Math.max(...sides) - 3 * scale
}

function moved(shape: Shape, x: number, y: number): Shape {
  return shape.map((points) => points.map((n, i) => n + (i % 2 === 0 ? x : y)))
}

// The landscape on a card, in a box of the picture.
function view(canvas: Canvas, t: Traits, x: number, y: number, w: number, h: number): void {
  const [paper, ink, second] = t.paper
  const { lie } = t
  const at = (words: string) => path(words, { x, y })
  canvas.clip(x, y, w, h)
  canvas.rect(x, y, w, h, paper)
  const far = ridge(t, w, h * (t.land === 4 ? 0.7 : 0.78), h * 0.42, 0, t.land < 2)
  const near = ridge(t, w, h * 0.98, h * 0.3, 4, false)
  const sx = w * t.skyX
  const sy = h * 0.24
  const r = h * 0.15
  if (t.sky === 'sun') canvas.circle(x + sx, y + sy, r, second)
  if (t.sky === 'low sun') canvas.circle(x + sx, y + h * 0.45, h * 0.33, second)
  if (t.sky === 'moon') {
    canvas.fill(
      at(
        `M${sx} ${sy - r}A${r} ${r} 0 1 0 ${sx + r} ${sy + r * 0.4}A${r * 0.85} ${r * 0.85} 0 0 1 ${sx} ${sy - r}Z`
      ),
      second
    )
  }
  if (t.sky === 'streaks') {
    for (let i = 0; i < 7; i++) {
      const from = w * lie[i] * 0.4
      canvas.rect(
        x + from,
        y + h * (0.08 + i * 0.055),
        w * (0.3 + 0.4 * lie[i + 2]),
        h * 0.018,
        second
      )
    }
  }
  if (t.sky === 'stars') {
    for (let i = 0; i < 12; i++) {
      const px = w * ((i * 0.382 + lie[1]) % 1)
      const py = h * (0.05 + 0.4 * lie[i])
      const arm = r * 0.3
      canvas.stroke(
        at(`M${px - arm} ${py}H${px + arm}M${px} ${py - arm}V${py + arm}`),
        second,
        h * 0.014
      )
    }
  }
  if (t.sky === 'birds') {
    for (let i = 0; i < 4; i++) {
      canvas.stroke(
        at(bird(w * ((i * 0.21 + lie[2]) % 1), h * (0.12 + 0.22 * lie[i]), r * 0.75)),
        ink,
        h * 0.018 + 0.4
      )
    }
  }
  const under = (points: number[]) => moved([[...points, w, h, 0, h]], x, y)
  canvas.fill(under(far), paper)
  canvas.fill(under(far), ink, { hatch: { gap: 4, line: 1.7, turn: t.hatch } })
  canvas.stroke(moved([far], x, y), ink, 2)
  const scale = h / 130
  if (BY_WATER.includes(t.thing) || t.land === 4) {
    const shore = h * 0.74
    canvas.rect(x, y + shore, w, h - shore, paper)
    for (let i = 0; i < 7; i++) {
      const from = w * lie[i] * 0.35
      const to = w * (0.65 + 0.35 * lie[i + 3])
      canvas.rect(x + from, y + shore + 1 + i * h * 0.038, to - from, 1.8, ink)
    }
    put(canvas, t.thing, x + w * t.thingX, y + shore + h * 0.05, scale, t.paper)
  } else {
    const px = w * t.thingX
    put(canvas, t.thing, x + px, y + footing(t.thing, near, px, scale), scale, t.paper)
    canvas.fill(under(near), ink)
  }
  canvas.clip()
}

function bird(x: number, y: number, b: number): string {
  return `M${x - b} ${y}Q${x - b / 2} ${y - b * 0.75} ${x} ${y + b * 0.2}Q${x + b / 2} ${y - b * 0.75} ${x + b} ${y}`
}

// A card's colours for the small ones in a list, where many are on screen at
// once: a little of the page in them, so names are read first and none is dull
// beside a picture someone chose.
export function quiet([paper, ink, second]: Paper, night: boolean): Paper {
  return night
    ? [mix(paper, '#0E1830', 0.72), mix(ink, '#0A1122', 0.82), mix(second, '#0E1830', 0.86)]
    : [mix(paper, '#FBFAF5', 0.84), mix(ink, '#FBFAF5', 0.93), mix(second, '#FBFAF5', 0.9)]
}

// The small one beside a name: the same sky and thing, cut down to what holds
// at the size of a thumbnail.
export function drawSmall(
  own: Traits,
  w: number,
  h: number,
  sharp: number,
  papers: Paper = own.paper
): Uint8Array {
  const t = { ...own, paper: papers }
  const [paper, ink, second] = t.paper
  const { lie } = t
  const canvas = new Canvas(w, h, sharp, paper)
  const wet = BY_WATER.includes(t.thing)
  const flat = wet || t.land === 4
  const low = t.sky === 'low sun'
  const x = w * (t.thingX < 0.5 ? 0.36 : 0.64)
  const mx = w - x
  if (t.sky === 'moon') {
    const [a, b] = [w * 0.2, w * 0.25]
    canvas.fill(
      path(
        `M${mx} ${h * 0.1}a${a} ${a} 0 1 0 ${a} ${b}a${w * 0.17} ${w * 0.17} 0 0 1 ${-a} ${-b}Z`
      ),
      second
    )
  } else if (t.sky === 'streaks') {
    for (let i = 0; i < 3; i++) {
      const from = w * lie[i] * 0.4
      canvas.rect(from, h * (0.08 + 0.12 * i), w * (0.35 + 0.25 * lie[i + 2]), h * 0.045, second)
    }
  } else if (t.sky === 'stars') {
    for (let i = 0; i < 3; i++) {
      const [px, py, arm] = [w * (0.14 + 0.36 * i), h * (0.1 + 0.16 * lie[i]), h * 0.045]
      canvas.stroke(
        path(`M${px - arm} ${py}H${px + arm}M${px} ${py - arm}V${py + arm}`),
        second,
        h * 0.025
      )
    }
  } else if (t.sky === 'birds') {
    for (let i = 0; i < 2; i++) {
      const px = mx + (i ? w * 0.14 : -w * 0.1)
      canvas.stroke(path(bird(px, h * (0.14 + 0.13 * i), w * 0.12)), ink, h * 0.028)
    }
  } else {
    canvas.circle(low ? w * 0.5 : mx, h * (low ? 0.44 : 0.24), w * (low ? 0.36 : 0.2), second)
  }
  const shore = h * (flat ? 0.78 : 0.8)
  const middle = low || ['peak', 'palm', 'reeds'].includes(t.thing)
  const scale = h / (t.thing === 'peak' || t.thing === 'palm' ? 84 : 74)
  // A sail on a low sun is in the paper's colour, or it's lost in it.
  const inks: Paper = t.thing === 'boat' && low ? [paper, ink, paper] : t.paper
  // One whose outline is all it is stays whole; a hill or a tree may run on.
  const [left, right] = REACH[t.thing]
  const whole = Math.min(scale, (w - 6) / (left + right))
  const held = ['heron', 'boat', 'tree', 'firs'].includes(t.thing)
  const size = held ? whole : scale
  const at = held
    ? clamp(middle ? w / 2 : x, 3 + left * size, w - 3 - right * size)
    : middle
      ? w * 0.5
      : x
  put(canvas, t.thing, at, shore + 1, size, inks)
  if (flat) canvas.rect(0, shore, w, h - shore, ink)
  else {
    const f = lie[4]
    canvas.fill(
      path(
        `M0 ${h * (0.7 + f * 0.14)}Q${w / 2} ${h * (0.88 - f * 0.12)} ${w} ${h * (0.84 - f * 0.14)}V${h}H0Z`
      ),
      ink
    )
  }
  if (wet) {
    canvas.rect(w * 0.12, h * 0.85, w * 0.5, h * 0.022, paper)
    canvas.rect(w * 0.4, h * 0.92, w * 0.5, h * 0.022, paper)
  }
  return canvas.image()
}

export interface Strip {
  sky: string
  land: string
  ink: string
}

// The colours of the landscape over a page, and of the words on its sky.
export function stripColors({ paper }: Traits, night: boolean, yours = false): Strip {
  const [pale, deep] = ends(paper)
  const dark = yours ? null : paper
  const air = gently(pale, '#FBFAF5', 0.45, 135)
  return night
    ? {
        sky: dusk(dark, 0.24, 0.052),
        land: dusk(dark, 0.21, 0.048),
        ink: mix(pale, '#EDF1F9', 0.2)
      }
    : {
        sky: air,
        land: mix(deep, air, 0.42),
        ink: mix(deep, '#000000', 0.55)
      }
}

const STARS = [
  [206, 30],
  [232, 62],
  [300, 28],
  [334, 46],
  [366, 24],
  [188, 58]
]

export const STRIP = { width: 390, height: 112 }

// The landscape over a page: open sky at the left for the words, the land and
// what stands on it at the right.
export function drawStrip(t: Traits, night: boolean, sharp: number, yours = false): Uint8Array {
  const { width: W, height: H } = STRIP
  const { sky, land } = stripColors(t, night, yours)
  const [pale, deep] = ends(t.paper)
  const second = mix(t.paper[2], sky, 0.5)
  const far = night
    ? mix(deep, dusk(yours ? null : t.paper, 0.22, 0.05), 0.16)
    : mix(deep, sky, 0.18)
  const q = (i: number) => t.lie[i] * 6
  const canvas = new Canvas(W, H, sharp, sky)
  if (night) {
    // Whatever it has by day, a moon and a few stars.
    const moon = mix(mix(pale, '#DCE6FA', 0.35), sky, 0.45)
    canvas.fill(path('M262 34a15 15 0 1 0 16 20a12.5 12.5 0 0 1-16-20Z'), moon)
    STARS.forEach(([x, y], i) =>
      canvas.circle(x + q(i), y + q(i + 3), i % 2 === 0 ? 1.6 : 1.1, moon)
    )
  } else if (t.sky === 'moon') {
    canvas.fill(path('M268 40a13 13 0 1 0 14 17a11 11 0 0 1-14-17Z'), second)
  } else if (t.sky === 'streaks') {
    ;[37, 45, 53].forEach((y, i) =>
      canvas.rect(240 + t.lie[i] * 40, y, 50 + t.lie[i + 3] * 40, 2.5, second)
    )
  } else {
    const low = t.sky === 'low sun'
    canvas.circle(low ? 306 : 264, low ? 70 : 52, low ? 30 : 12, second)
  }
  const back =
    t.land < 2
      ? `M0 110L236 105L${268 + q(2)} ${66 + q(2) * 2}L300 84L${342 + q(1)} ${58 + q(3) * 2}L390 80V112H0Z`
      : `M0 109Q200 108 244 ${98 - q(1)}T390 ${68 + q(2)}V112H0Z`
  canvas.fill(path(back), far)
  // Clear of the hill it's on, and by night lighter than it: its shape is what
  // tells whose page this is.
  const thing = night ? mix(moonlit(pale), far, 0.16) : land
  put(canvas, t.thing, 292, 96, 0.88, [sky, thing, night ? far : second])
  canvas.fill(
    path(`M0 108Q150 ${107 - q(4) / 2} 240 ${104 - q(5) / 2}T390 ${88 + q(6)}V112H0Z`),
    land
  )
  return canvas.image()
}

// The landscape at the foot of a page, so faint that words read over it. On a
// page with nothing on it yet it's larger and in its colours: a start, not a
// blank.
export function drawScene(
  t: Traits,
  night: boolean,
  fresh: boolean,
  width: number,
  sharp: number,
  yours = false
): Uint8Array {
  const under = ground(t.paper, night, yours)
  const height = sceneHeight(fresh)
  const deep = ends(t.paper)[1]
  const base = night ? mix(deep, '#8FA9DC', 0.3) : deep
  const far = mix(base, under, fresh ? 0.16 : night ? 0.09 : 0.05)
  const near = mix(base, under, fresh ? 0.34 : night ? 0.17 : 0.1)
  const sun = night
    ? mix('#C9D8F5', under, fresh ? 0.16 : 0.1)
    : mix(t.paper[2], under, fresh ? 0.6 : 0.1)
  const canvas = new Canvas(width, height, sharp, under)
  const back = ridge(t, width, height * 0.98, height * (fresh ? 0.5 : 0.6), 0, t.land < 2)
  const front = ridge(t, width, height * 1.02, height * (fresh ? 0.3 : 0.42), 4, false)
  const filled = (points: number[]) => [[...points, width, height, 0, height]]
  const x = width * (0.3 + t.thingX * 0.4)
  canvas.circle(
    width * (x < width / 2 ? 0.73 : 0.27),
    height * (fresh ? 0.24 : 0.26),
    fresh ? 44 : 26,
    sun
  )
  canvas.fill(filled(back), far)
  const inks: Paper = [under, near, fresh ? sun : near]
  const scale = fresh ? 2.8 : 1.8
  put(canvas, t.thing, x, footing(t.thing, front, x, scale), scale, inks)
  canvas.fill(filled(front), near)
  return canvas.image()
}

function moonlit(pale: string): string {
  return mix(pale, '#9DB2DC', 0.3)
}

function clamp(value: number, low: number, high: number): number {
  return Math.min(high, Math.max(low, value))
}

export function sceneHeight(fresh: boolean): number {
  return fresh ? 430 : 250
}

// Where things go on a card, for what the system draws over it: words, and
// someone's photo in place of the landscape.
export interface Layout {
  height: number
  view: Place
  // Null where the name is drawn in the picture.
  name: (Place & { center: boolean; size: number }) | null
  facts: Place
}

interface Place {
  x: number
  y: number
  width: number
  height: number
}

const FACT = 17

export function layout(t: Traits, width: number, facts: number): Layout & { room: Place } {
  const height = Math.round(width * 0.64)
  const m = 14
  const inner = width - 2 * m
  const below = facts * FACT
  const base = { height, name: null }
  if (t.layout === 0) {
    return {
      ...base,
      room: { x: m, y: m - 2, width: inner, height: 62 },
      view: { x: m, y: 82, width: inner, height: height - 82 - below - 16 },
      facts: { x: m, y: height - below - 8, width: inner, height: below }
    }
  }
  if (t.layout === 1) {
    const top = height * 0.56
    return {
      ...base,
      view: { x: 0, y: 0, width, height: top },
      room: { x: m, y: top + 4, width: inner, height: height - top - below - 14 },
      facts: { x: m, y: height - below - 8, width: inner, height: below }
    }
  }
  if (t.layout === 2) {
    const wide = inner * 0.42
    const left = m + wide + 14
    return {
      ...base,
      view: { x: m, y: m, width: wide, height: height - 2 * m },
      room: { x: left, y: m, width: inner - wide - 14, height: height - 2 * m - below - 8 },
      facts: { x: left, y: height - m - below, width: inner - wide - 14, height: below }
    }
  }
  return {
    ...base,
    room: { x: 22, y: 16, width: width - 44, height: 66 },
    view: { x: 22, y: 88, width: width - 44, height: height - 88 - below - 26 },
    facts: { x: 22, y: height - below - 18, width: width - 44, height: below }
  }
}

// A name in one line or two, as large as fits.
export function fitted(
  letters: Letters,
  face: Face,
  name: string,
  width: number,
  height: number
): { lines: string[]; size: number } {
  const words = face.capitals ? name.toUpperCase() : name
  const fits = (line: string, most: number) =>
    Math.min(width / Math.max(0.01, letters.width(face.name, line)), most)
  const one = fits(words, height)
  const parts = words.split(' ')
  if (parts.length < 2 || one > height * 0.62) return { lines: [words], size: one }
  let best = { lines: [words], size: 0 }
  for (let i = 1; i < parts.length; i++) {
    const lines = [parts.slice(0, i).join(' '), parts.slice(i).join(' ')]
    const size = Math.min(...lines.map((line) => fits(line, height)))
    if (size > best.size) best = { lines, size }
  }
  return { ...best, size: Math.min(best.size, height * 0.56) }
}

// A card: its name, its landscape and its rules. The facts, a photo, and a name
// in letters there are no outlines for are the system's, over it.
export function drawCard(
  letters: Letters,
  t: Traits,
  name: string,
  width: number,
  facts: number,
  sharp: number
): Uint8Array {
  const [paper, ink] = t.paper
  const { height, view: seen, room } = layout(t, width, facts)
  const canvas = new Canvas(width, height, sharp, paper)
  const frame = (x: number, y: number, w: number, h: number, line: number) =>
    canvas.stroke([[...box(x, y, w, h), x, y]], ink, line)
  view(canvas, t, seen.x, seen.y, seen.width, seen.height)
  if (t.layout === 0 || t.layout === 2) frame(seen.x, seen.y, seen.width, seen.height, 1.5)
  if (t.layout === 1) canvas.rect(0, seen.height - 0.75, width, 1.5, ink)
  if (t.layout === 3) {
    frame(6, 6, width - 12, height - 12, 1.5)
    frame(10, 10, width - 20, height - 20, 0.7)
    canvas.rect(seen.x, seen.y - 0.75, seen.width, 1.5, ink)
    canvas.rect(seen.x, seen.y + seen.height - 0.75, seen.width, 1.5, ink)
  }
  if (drawable(letters, t, name)) {
    const { lines, size } = fitted(letters, t.face, name, room.width, room.height)
    const tall = size * 0.92
    const top = room.y + (room.height - tall * lines.length) / 2
    lines.forEach((line, i) => {
      const spare = room.width - letters.width(t.face.name, line) * size
      const x = room.x + (t.layout === 3 ? spare / 2 : 0)
      canvas.fill(letters.draw(t.face.name, line, size, x, top + tall * (i + 0.82)), ink)
    })
  }
  return canvas.image()
}

// The landscape alone, as large as a page takes it.
export function drawLand(t: Traits, width: number, height: number, sharp: number): Uint8Array {
  const canvas = new Canvas(width, height, sharp, t.paper[0])
  view(canvas, t, 0, 0, width, height)
  return canvas.image()
}

export function drawable(letters: Letters, { face }: Traits, name: string): boolean {
  return name !== '' && letters.has(face.name, face.capitals ? name.toUpperCase() : name)
}

export const BOXES = { height: 66 }
// Written where there's no date for it: it was before ekho kept one.
export const TICK = '✓'

// What's filled in under a card: saved and met with a date in handwriting,
// private with a stamp. Empty until each happens.
export interface Known {
  saved?: string | null
  // Stamped, or asked for and written in pencil.
  private?: 'yes' | 'asked' | null
  met?: string | null
}

export function drawBoxes(
  letters: Letters,
  t: Traits,
  known: Known,
  width: number,
  sharp: number
): Uint8Array {
  const [paper, ink, second] = t.paper
  const { height } = BOXES
  const each = width / 3
  const canvas = new Canvas(width, height, sharp, paper)
  canvas.rect(0, 0, width, 1.5, ink)
  for (const i of [0, 1, 2]) {
    if (i > 0) canvas.rect(i * each, 0, 1.5, height, ink)
    // A dotted line to write on.
    for (let x = 12; x < each - 12; x += 3.5) {
      canvas.fill([box(i * each + x, height - 13, 1.6, 1.4)], ink, { alpha: 0.6 })
    }
  }
  const write = (words: string, i: number, alpha = 1) => {
    if (words === TICK) {
      const x = i * each + 22
      const pen = [x, height - 22, x + 7, height - 14, x + 23, height - 34]
      return canvas.stroke([pen], ink, 2.4)
    }
    const size = Math.min(29, (each - 22) / letters.width('hand', words))
    const shape = letters.draw('hand', words, size, 0, 0)
    canvas.fill(turned(shape, -4, i * each + 14, height - 15), ink, { alpha })
  }
  if (known.saved) write(known.saved, 0)
  if (known.met) write(known.met, 2)
  if (known.private === 'asked') write('asked', 1, 0.7)
  if (known.private === 'yes') {
    const color = contrast(second, paper) >= 3 ? second : ink
    // Clear of its word where the card is narrow.
    const r = Math.min(31, each * 0.23)
    stamp(canvas, letters, 2 * each - r - 2, height / 2, r, color)
  }
  return canvas.image()
}

function stamp(
  canvas: Canvas,
  letters: Letters,
  x: number,
  y: number,
  r: number,
  color: string
): void {
  const much = r / 31
  const ring = (radius: number, line: number) => {
    const n = 64
    const points = []
    for (let i = 0; i <= n; i++) {
      const a = (i / n) * 2 * Math.PI
      points.push(x + radius * Math.cos(a), y + radius * Math.sin(a))
    }
    canvas.stroke([points], color, line)
  }
  ring(r, 2)
  ring(r * 0.6, 1.2)
  canvas.fill(
    letters
      .around('small', 'PRIVATE · JUST YOU TWO · ', 8.2 * much, 0, 0, r * 0.7)
      .map((points) => turned([points], -13, x, y)[0]),
    color
  )
  const lock = [path('M-8-2H8V9H-8ZM-8-2'), path('M-5-2V-6A5 5 0 0 1 5-6V-2')].flat()
  canvas.stroke(
    turned(
      lock.map((points) => points.map((n) => n * much)),
      -13,
      x,
      y
    ),
    color,
    2.2 * much
  )
}

function turned(shape: Shape, degrees: number, x: number, y: number): Shape {
  const a = (degrees * Math.PI) / 180
  const [cos, sin] = [Math.cos(a), Math.sin(a)]
  return shape.map((points) => {
    const out = []
    for (let i = 0; i < points.length; i += 2) {
      out.push(x + points[i] * cos - points[i + 1] * sin, y + points[i] * sin + points[i + 1] * cos)
    }
    return out
  })
}
