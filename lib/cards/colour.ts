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

export function light(color: string): number {
  const [r, g, b] = parts(color).map((n) => {
    const v = n / 255
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4
  })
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

// A page's ground: almost white by day and midnight blue by night, with a
// breath of the colours of whoever it's about.
export function ground(paper: Paper, night: boolean): string {
  const [pale, deep] = ends(paper)
  return night ? mix(deep, '#0B1326', 0.04) : mix(pale, '#FDFDFC', 0.13)
}
