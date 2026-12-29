import type { Shape } from './canvas.ts'

// The letters cards are lettered in, as outlines (scripts/letters.py): the
// system's own text can't be drawn into a picture, nor be given these. Latin,
// Cyrillic and Greek; a name in anything else is written by the system.

export type FaceName =
  'sofia' | 'bitter' | 'playfair' | 'oswald' | 'alegreya' | 'ptserif' | 'hand' | 'small'

const ORDER: FaceName[] = [
  'sofia',
  'bitter',
  'playfair',
  'oswald',
  'alegreya',
  'ptserif',
  'hand',
  'small'
]
const UNIT = 1000

interface Letter {
  width: number
  shape: Shape
}

export default class Letters {
  _data: Uint8Array
  // Where each face begins; read only once it's lettered in.
  _at: Map<FaceName, { from: number; to: number }>
  _faces: Map<FaceName, Map<number, Letter>>

  constructor(data: Uint8Array) {
    this._data = data
    this._at = new Map()
    this._faces = new Map()
    const read = reader(data, 0)
    read.varint()
    for (const name of ORDER) {
      const long = read.varint()
      this._at.set(name, { from: read.at, to: read.at + long })
      read.at += long
    }
  }

  // Whether every letter of it can be drawn.
  has(face: FaceName, words: string): boolean {
    const letters = this._face(face)
    return [...words].every((letter) => letters.has(letter.codePointAt(0)!))
  }

  // How wide it is, at one point tall.
  width(face: FaceName, words: string, spacing = 0): number {
    const letters = this._face(face)
    let wide = 0
    for (const letter of words) {
      wide += (letters.get(letter.codePointAt(0)!)?.width ?? 0) / UNIT + spacing
    }
    return wide
  }

  // Its outline, `size` tall, from `x` along the line it stands on, `y`.
  draw(face: FaceName, words: string, size: number, x: number, y: number): Shape {
    const letters = this._face(face)
    const scale = size / UNIT
    const shape: Shape = []
    for (const letter of words) {
      const found = letters.get(letter.codePointAt(0)!)
      if (found === undefined) continue
      for (const points of found.shape) {
        shape.push(points.map((n, i) => (i % 2 === 0 ? x + n * scale : y - n * scale)))
      }
      x += found.width * scale
    }
    return shape
  }

  // The same around a circle, starting at its left and going over the top.
  around(face: FaceName, words: string, size: number, x: number, y: number, radius: number): Shape {
    const letters = this._face(face)
    const scale = size / UNIT
    const spacing = (2 * Math.PI * radius - this.width(face, words) * size) / words.length
    const shape: Shape = []
    let along = 0
    for (const letter of words) {
      const found = letters.get(letter.codePointAt(0)!)
      if (found === undefined) continue
      const wide = found.width * scale
      const a = Math.PI + (along + wide / 2) / radius
      const [cos, sin] = [Math.cos(a), Math.sin(a)]
      for (const points of found.shape) {
        const turned = []
        for (let i = 0; i < points.length; i += 2) {
          const across = points[i] * scale - wide / 2
          const up = radius + points[i + 1] * scale
          turned.push(x + up * cos - across * sin, y + up * sin + across * cos)
        }
        shape.push(turned)
      }
      along += wide + spacing
    }
    return shape
  }

  _face(name: FaceName): Map<number, Letter> {
    let letters = this._faces.get(name)
    if (letters !== undefined) return letters
    letters = new Map()
    const read = reader(this._data, this._at.get(name)!.from)
    const count = read.varint()
    let code = 0
    for (let i = 0; i < count; i++) {
      code += read.varint()
      const width = read.varint()
      let [x, y] = [0, 0]
      const shape = Array.from({ length: read.varint() }, () => {
        const points = []
        for (let left = read.varint(); left > 0; left--) {
          points.push((x += read.signed()), (y += read.signed()))
        }
        return points
      })
      letters.set(code, { width, shape })
    }
    this._faces.set(name, letters)
    return letters
  }
}

function reader(data: Uint8Array, at: number) {
  const read = {
    at,
    varint(): number {
      let value = 0
      let shift = 0
      while (data[read.at] > 127) {
        value |= (data[read.at++] & 127) << shift
        shift += 7
      }
      return value | (data[read.at++] << shift)
    },
    signed(): number {
      const n = read.varint()
      return n & 1 ? -(n + 1) / 2 : n / 2
    }
  }
  return read
}
