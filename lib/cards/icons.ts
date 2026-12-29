import Canvas from './canvas.ts'
import type { Shape } from './canvas.ts'
import path from './path.ts'

// Icons in one line's width, on a square of 24.

const BOX = 24
const LINE = 1.8

const circle = (x: number, y: number, r: number) =>
  `M${x - r} ${y}A${r} ${r} 0 0 1 ${x + r} ${y}A${r} ${r} 0 0 1 ${x - r} ${y}`

const DRAWN = {
  radio: 'M7 9H17V21H7ZM9 9V3M10 13H14',
  bluetooth: 'M7 7L17 17L12 21V3L17 7L7 17',
  internet: circle(12, 12, 9) + 'M3 12H21M12 3C6 9 6 15 12 21C18 15 18 9 12 3',
  irc: 'M9 4L7 20M17 4L15 20M4 9H20M4 15H20',
  find: circle(10, 10, 6) + 'M15 15L21 21',
  map: 'M12 21C7 15 5 12 5 9A7 7 0 0 1 19 9C19 12 17 15 12 21Z' + circle(12, 9, 2.5),
  note: 'M5 4H19V15L14 20H5ZM19 15H14V20M8 9H16M8 13H12',
  near: 'M12 21V11M8 21H16' + circle(12, 8, 2.4) + 'M7 13A7 7 0 0 1 7 3M17 3A7 7 0 0 1 17 13',
  machines: 'M7 7H17V17H7ZM10 3V7M14 3V7M10 17V21M14 17V21M3 10H7M3 14H7M17 10H21M17 14H21',
  devices: 'M3 5H16V15H3ZM8 19H12M15 10H21V20H15Z',
  backup: 'M12 4V15M7 10L12 15L17 10M4 17V20H20V17',
  storage: 'M4 8H20V20H4ZM3 4H21V8H3ZM10 12H14',
  messages: 'M4 5H20V16H11L6 20V16H4Z',
  night: 'M19 15A8 8 0 1 1 10 4A7 7 0 0 0 19 15Z',
  alerts: 'M6 17V10A6 6 0 0 1 18 10V17L20 19H4ZM10 21H14',
  language:
    'M3 6H13M8 3V6M11 6C10 11 7 14 3 16M5 9C6 12 9 14 12 15M12 21L16.5 11L21 21M13.5 18H19.5',
  about: circle(12, 12, 9) + 'M12 11V17M12 7V9',
  people: circle(12, 8, 4) + 'M4 21A8 8 0 0 1 20 21',
  mark: 'M16.99 14.58A6.72 6.72 0 0 0 16.99 5.58M7.01 5.58A6.72 6.72 0 0 0 7.01 14.58M19.85 17.15A10.56 10.56 0 0 0 19.85 3.01M4.15 3.01A10.56 10.56 0 0 0 4.15 17.15',
  direct: 'M3 12H20M13 5L20 12L13 19'
}

// ekho's own mark, the sun over a peak and sending: what of it is solid, under
// its waves (assets/mark.svg).
const SOLID: Partial<Record<Drawn, string>> = {
  mark: 'M8.64 10.08A3.36 3.36 0 0 1 15.36 10.08A3.36 3.36 0 0 1 8.64 10.08ZM1.12 24.48Q7.84 22.56 12 15.52Q16.16 22.56 22.88 24.48Z'
}

export type Drawn = keyof typeof DRAWN

function strokes(kind: Drawn, x: number, y: number, size: number): Shape {
  return path(DRAWN[kind], { x, y, scale: size / BOX })
}

export function drawIcon(
  kind: Drawn,
  size: number,
  ink: string,
  ground: string,
  sharp: number
): Uint8Array {
  const canvas = new Canvas(size, size, sharp, ground)
  canvas.stroke(strokes(kind, 0, 0, size), ink, (LINE * size) / BOX)
  const solid = SOLID[kind]
  if (solid) canvas.fill(path(solid, { x: 0, y: 0, scale: size / BOX }), ink)
  return canvas.image()
}

// An icon in the middle of a coloured square.
export function drawTile(
  kind: Drawn,
  width: number,
  height: number,
  [ground, ink]: readonly string[],
  sharp: number
): Uint8Array {
  const size = 22
  const canvas = new Canvas(width, height, sharp, ground)
  canvas.stroke(strokes(kind, (width - size) / 2, (height - size) / 2, size), ink, 1.7)
  return canvas.image()
}
