import fs from 'bare-fs'
import path from 'bare-path'
import type Ground from './ground.ts'
import type { Paints, Patch } from './ground.ts'
import type { Look, Size } from './map.ts'
import type { Spread } from './streets.ts'

// Pixels drawn for each of the screen's: enough for a thin line to be
// smooth, without a file for every pixel of a phone.
const SHARP = 1.5

export interface Picture {
  source: string
  width: number
  height: number
}

// The map's background as a file, which is all an image view takes. Two take
// turns, so one is never written while it's shown.
export default class GroundFile {
  _ground: Ground
  _dir: string
  _next: number

  constructor(ground: Ground, dir: string) {
    this._ground = ground
    this._dir = dir
    this._next = 0
  }

  // Null when it can't be drawn or written: a full disk costs the background,
  // not the map.
  draw(
    look: Look,
    size: Size,
    paints: Paints,
    towns: Patch[],
    // Each place it's shown has files of its own.
    name = 'map',
    streets: Spread[] = []
  ): Picture | null {
    try {
      const opts = { sharp: SHARP, towns, streets }
      const { image, width, height } = this._ground.draw(look, size, paints, opts)
      const source = path.join(this._dir, name + '-' + this._next + '.bmp')
      fs.mkdirSync(this._dir, { recursive: true })
      fs.writeFileSync(source, image)
      this._next = 1 - this._next
      return { source, width: width / SHARP, height: height / SHARP }
    } catch (err) {
      console.warn('map: no background', err)
      return null
    }
  }
}
