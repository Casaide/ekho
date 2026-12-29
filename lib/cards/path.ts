import type { Shape } from './canvas.ts'

// An outline as SVG writes one, as the points of straight lines: moves, lines,
// both kinds of curve and arcs.

const NEEDS: Record<string, number> = { M: 2, L: 2, H: 1, V: 1, Q: 4, T: 2, C: 6, A: 7, Z: 0 }
const STEPS = 14

export default function path(
  words: string,
  at: { x?: number; y?: number; scale?: number } = {}
): Shape {
  const { x: left = 0, y: top = 0, scale = 1 } = at
  const parts = words.match(/[a-zA-Z]|-?(?:\d*\.\d+|\d+)/g) ?? []
  const shape: Shape = []
  let line: number[] = []
  let [x, y, startX, startY, bendX, bendY] = [0, 0, 0, 0, 0, 0]
  const to = (nx: number, ny: number) => {
    x = nx
    y = ny
    line.push(left + x * scale, top + y * scale)
  }
  const curve = (ax: number, ay: number, bx: number, by: number, cx: number, cy: number) => {
    const [fromX, fromY] = [x, y]
    for (let i = 1; i <= STEPS; i++) {
      const t = i / STEPS
      const u = 1 - t
      const mix = (s: number, a: number, b: number, c: number) =>
        u * u * u * s + 3 * u * u * t * a + 3 * u * t * t * b + t * t * t * c
      to(mix(fromX, ax, bx, cx), mix(fromY, ay, by, cy))
    }
  }
  let command = 'M'
  let i = 0
  while (i < parts.length) {
    if (/[a-zA-Z]/.test(parts[i])) command = parts[i++]
    const kind = command.toUpperCase()
    const own = command !== kind
    const n = parts.slice(i, i + NEEDS[kind]).map(Number)
    i += NEEDS[kind]
    const ox = own ? x : 0
    const oy = own ? y : 0
    if (kind === 'M') {
      line = []
      shape.push(line)
      to(n[0] + ox, n[1] + oy)
      startX = x
      startY = y
      command = own ? 'l' : 'L'
    } else if (kind === 'L') to(n[0] + ox, n[1] + oy)
    else if (kind === 'H') to(n[0] + ox, y)
    else if (kind === 'V') to(x, n[0] + oy)
    else if (kind === 'Q' || kind === 'T') {
      const [fromX, fromY] = [x, y]
      const smooth = kind === 'T'
      const bx = smooth ? 2 * x - bendX : n[0] + ox
      const by = smooth ? 2 * y - bendY : n[1] + oy
      const [cx, cy] = [n[smooth ? 0 : 2] + ox, n[smooth ? 1 : 3] + oy]
      const third = (a: number, b: number) => a + ((b - a) * 2) / 3
      curve(third(fromX, bx), third(fromY, by), third(cx, bx), third(cy, by), cx, cy)
      bendX = bx
      bendY = by
      continue
    } else if (kind === 'C') {
      curve(n[0] + ox, n[1] + oy, n[2] + ox, n[3] + oy, n[4] + ox, n[5] + oy)
    } else if (kind === 'A') {
      for (const [px, py] of arc(x, y, n[0], n[3] !== 0, n[4] !== 0, n[5] + ox, n[6] + oy)) {
        to(px, py)
      }
    } else to(startX, startY)
    bendX = x
    bendY = y
  }
  return shape
}

// Along a circle of `radius` from one point to another; a radius too short to
// reach is as long as it takes.
function arc(
  ax: number,
  ay: number,
  radius: number,
  large: boolean,
  sweep: boolean,
  bx: number,
  by: number
): number[][] {
  const [mx, my] = [(ax + bx) / 2, (ay + by) / 2]
  const half = Math.hypot(bx - ax, by - ay) / 2
  if (half === 0) return []
  const r = Math.max(radius, half)
  const off = Math.sqrt(Math.max(0, r * r - half * half)) * (large === sweep ? -1 : 1)
  const [cx, cy] = [mx - (off * (by - ay)) / (2 * half), my + (off * (bx - ax)) / (2 * half)]
  const from = Math.atan2(ay - cy, ax - cx)
  let turn = Math.atan2(by - cy, bx - cx) - from
  if (sweep && turn < 0) turn += 2 * Math.PI
  if (!sweep && turn > 0) turn -= 2 * Math.PI
  const n = Math.max(6, Math.ceil(Math.abs(turn) * 8))
  return Array.from({ length: n }, (_, i) => {
    const a = from + (turn * (i + 1)) / n
    return [cx + r * Math.cos(a), cy + r * Math.sin(a)]
  })
}
