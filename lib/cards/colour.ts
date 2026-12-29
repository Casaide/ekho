import type { Paper } from './traits.ts'

export function parts(color: string): number[] {
  return [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16))
}

// `much` of one colour over another, from 0 to 1.
export function mix(over: string, under: string, much: number): string {
  const below = parts(under)
  const each = parts(over).map((n, i) => Math.round(n * much + below[i] * (1 - much)))
  return '#' + each.map((n) => n.toString(16).padStart(2, '0')).join('')
}

// Each part as so much light, which is what adds up.
function lit(color: string): number[] {
  return parts(color).map((n) => {
    const v = n / 255
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4
  })
}

export function light(color: string): number {
  const [r, g, b] = lit(color)
  return r * 0.2126 + g * 0.7152 + b * 0.0722
}

// How well one reads on the other: 4.5 for words, 3 for shapes.
export function contrast(a: string, b: string): number {
  const [high, low] = [light(a), light(b)].sort((x, y) => y - x)
  return (high + 0.05) / (low + 0.05)
}

// The lighter of paper and ink, then the darker.
export function ends([paper, ink]: Paper): [string, string] {
  return light(paper) > light(ink) ? [paper, ink] : [ink, paper]
}

// How far a colour is from white, all it has less of added up.
function strength(color: string): number {
  return parts(color).reduce((sum, n) => sum + 255 - n, 0)
}

// `over` on `under`, `much` of it, or less where that would be stronger than
// `most`: a warm red fills a page at an amount that's hardly seen of a cream.
export function gently(over: string, under: string, much: number, most: number): string {
  const [full, least] = [strength(over), strength(under)]
  return mix(over, under, Math.min(much, (most - least) / (full - least)))
}

// Hue and lightness as they're seen (Oklab), in turns of a circle.
function hue(color: string): number {
  const [r, g, b] = lit(color)
  const l = Math.cbrt(0.4122 * r + 0.5363 * g + 0.0514 * b)
  const m = Math.cbrt(0.2119 * r + 0.6807 * g + 0.1074 * b)
  const s = Math.cbrt(0.0883 * r + 0.2817 * g + 0.63 * b)
  const across = 1.978 * l - 2.4286 * m + 0.4506 * s
  const down = 0.0259 * l + 0.7828 * m - 0.8087 * s
  return Math.atan2(down, across) / (2 * Math.PI)
}

function seen(lightness: number, chroma: number, turn: number): string {
  const across = chroma * Math.cos(turn * 2 * Math.PI)
  const down = chroma * Math.sin(turn * 2 * Math.PI)
  const l = (lightness + 0.3963 * across + 0.2158 * down) ** 3
  const m = (lightness - 0.1056 * across - 0.0639 * down) ** 3
  const s = (lightness - 0.0895 * across - 1.2915 * down) ** 3
  const each = [
    4.0767 * l - 3.3077 * m + 0.231 * s,
    -1.2684 * l + 2.6098 * m - 0.3413 * s,
    -0.0042 * l - 0.7034 * m + 1.7076 * s
  ].map((v) => {
    const on = v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055
    return Math.round(255 * Math.min(1, Math.max(0, on)))
  })
  return '#' + each.map((n) => n.toString(16).padStart(2, '0')).join('')
}

// Midnight blue's own hue, and how much of the way from it to its own a card's
// goes by night: from sea blue to violet, never leaving the night.
const MIDNIGHT = 0.735
const STRAY = 0.16

// Null: nobody's, midnight as it is.
export function dusk(paper: Paper | null, lightness: number, chroma: number): string {
  if (paper === null) return seen(lightness, chroma, MIDNIGHT)
  const [pale] = ends(paper)
  const off = ((hue(pale) - MIDNIGHT + 1.5) % 1) - 0.5
  return seen(lightness, chroma, MIDNIGHT + off * STRAY)
}

// A page's ground: almost white by day and midnight by night, with a breath of
// the colours of whoever it's about. `yours`: chats, settings and the like,
// which by night are plain midnight, so what's tinted is someone's.
export function ground(paper: Paper, night: boolean, yours = false): string {
  return night ? dusk(yours ? null : paper, 0.2, 0.04) : gently(ends(paper)[0], '#FDFDFC', 0.13, 38)
}
