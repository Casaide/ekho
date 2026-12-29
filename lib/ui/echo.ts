import native from 'bare-native'
import { colors, view, glows } from './kit.ts'

const { View } = native

// The ekho mark, a node and its echo, drawn as the logo is: a dot and three
// arcs, fading out. In a 64 unit box like the logo's, scaled to `size`.
// Each arc is a ring cut by a box that shows only its right side.
const ARCS = [
  { r: 12, cut: 24 },
  { r: 22, cut: 32 },
  { r: 32, cut: 40 }
]
const ECHO = [1, 0.6, 0.3]

export class Echo extends View {
  _size: number
  _dot: any
  _arcs: any[]

  constructor(size: number) {
    super()
    this._size = size
    const s = size / 64
    const stroke = Math.max(1.5, 5 * s)
    const centre = 20.5
    this.style = { width: size, height: size }
    this._dot = view({
      position: 'absolute',
      left: (14 - 6) * s,
      top: (32 - 6) * s,
      width: 12 * s,
      height: 12 * s,
      borderRadius: 6 * s
    })
    this.appendChild(this._dot)
    this._arcs = []
    for (const { r, cut } of ARCS) {
      const ring = view({
        position: 'absolute',
        left: (centre - r - cut) * s - stroke / 2,
        top: (32 - r) * s - stroke / 2,
        width: 2 * r * s + stroke,
        height: 2 * r * s + stroke,
        borderRadius: r * s + stroke / 2,
        borderWidth: stroke
      })
      this._arcs.push(ring)
      this.appendChild(
        view(
          {
            position: 'absolute',
            left: cut * s,
            top: 0,
            width: (64 - cut) * s,
            height: size,
            overflow: 'hidden'
          },
          [ring]
        )
      )
    }
  }

  // `arcs` of the three are lit, at the logo's 100, 60 and 30%; the rest
  // stay faint. `dim` fades the whole mark, for something not live.
  paint(color: string, arcs = 3, opts: { dim?: number; glow?: boolean } = {}): void {
    const { dim = 1, glow = false } = opts
    const shine = glow
      ? {
          shadowColor: color,
          shadowOpacity: 0.9,
          shadowRadius: Math.max(4, this._size / 4),
          shadowOffset: { width: 0, height: 0 }
        }
      : { shadowOpacity: 0 }
    this._dot.style = { ...this._dot.style, backgroundColor: color, opacity: dim, ...shine }
    this._arcs.forEach((ring, i) => {
      ring.style = {
        ...ring.style,
        borderColor: color,
        opacity: dim * (i < arcs ? ECHO[i] : 0.12)
      }
    })
  }
}

// You, and an arc for each way out, nearest first: lit where it's up.
export function rings(ways: boolean[], size: number, color: string): any {
  const echo = new Echo(size)
  echo.paint(color, 0)
  echo._arcs.forEach((ring, i) => {
    const opacity = i >= ways.length ? 0 : ways[i] ? 1 : 0.3
    ring.style = { ...ring.style, opacity }
  })
  return echo
}

export function mark(size = 22, color = colors.accent): any {
  const echo = new Echo(size)
  echo.paint(color, 3, { glow: glows() })
  return echo
}
