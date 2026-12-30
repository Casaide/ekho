import fs from 'bare-fs'
import path from 'bare-path'
import b4a from 'b4a'
import { sha256 } from '@noble/hashes/sha2.js'
import { drawnFile } from '../drawn-file.ts'
import Letters from './letters.ts'
import type { Known } from './draw.ts'
import traits from './traits.ts'
import type { Paper, Traits } from './traits.ts'
import { drawIcon, drawTile } from './icons.ts'
import type { Drawn } from './icons.ts'
import type { FaceName } from './letters.ts'
import Canvas from './canvas.ts'
import { drawBoxes, drawCard, drawLand, drawScene, drawSmall, drawStrip, quiet } from './draw.ts'

// Pixels drawn for each of the screen's.
const SHARP = 3
// The faint landscape has no fine lines in it.
const SCENE_SHARP = 2

// Raised when any of them is drawn another way, so none from before is shown.
const DRAWN = 8

// Whether a file of this name is one of them.
export function isDrawn(name: string): boolean {
  return name.startsWith('card-')
}

// Cards, and what goes with them, as files in `dir`: all an image view takes.
// Each is drawn the first time it's wanted and kept. Null when one can't be
// written: a full disk costs the picture, not the page.
export default class Pictures {
  dir: string
  letters: Letters
  version: string
  _warned: boolean

  // `letters`: their outlines (letters.bin). `version`: ekho's, as another may
  // draw them another way, and they're kept from one start to the next.
  constructor(dir: string, letters: Uint8Array, version = '') {
    this.dir = dir
    this.letters = new Letters(letters)
    this.version = version
    this._warned = false
  }

  // `given`: its path goes to a notification, so it's not to go meanwhile.
  small(seed: string, width: number, height: number, mast = false, given = false): string | null {
    const draw = () => drawSmall(traits(seed, { mast }), width, height, SHARP)
    return this._file(['small', seed, width, height, mast], draw, given)
  }

  // The same in a list, in its quiet colours.
  listed(seed: string, night: boolean, width: number, height: number, mast = false): string | null {
    return this._file(['listed', seed, night, width, height, mast], () => {
      const t = traits(seed, { mast })
      return drawSmall(t, width, height, SHARP, quiet(t.paper, night))
    })
  }

  // `yours`: on a page of the app's own, as `ground` has it.
  strip(seed: string, night: boolean, mast = false, yours = false): string | null {
    return this._file(['strip', seed, night, mast, yours], () =>
      drawStrip(traits(seed, { mast }), night, SHARP, yours)
    )
  }

  // Whether that's drawn already, so showing it takes no time.
  sceneReady(
    seed: string,
    night: boolean,
    fresh: boolean,
    width: number,
    mast = false,
    yours = false
  ): boolean {
    const name = this._name(['scene', seed, night, fresh, width, mast, yours])
    return fs.existsSync(path.join(this.dir, name))
  }

  scene(
    seed: string,
    night: boolean,
    fresh: boolean,
    width: number,
    mast = false,
    yours = false
  ): string | null {
    return this._file(['scene', seed, night, fresh, width, mast, yours], () =>
      drawScene(traits(seed, { mast }), night, fresh, width, SCENE_SHARP, yours)
    )
  }

  land(seed: string, width: number, height: number): string | null {
    return this._file(['land', seed, width, height], () =>
      drawLand(traits(seed), width, height, SHARP)
    )
  }

  card(seed: string, name: string, width: number, facts: number, mast = false): string | null {
    return this._file(['card', seed, name, width, facts, mast], () =>
      drawCard(this.letters, traits(seed, { mast }), name, width, facts, SHARP)
    )
  }

  boxes(t: Traits, seed: string, known: Known, width: number): string | null {
    const { saved, met } = known
    return this._file(['boxes', seed, saved, known.private, met, width], () =>
      drawBoxes(this.letters, t, known, width, SHARP)
    )
  }

  icon(kind: Drawn, size: number, ink: string, ground: string): string | null {
    return this._file(['icon', kind, size, ink, ground], () =>
      drawIcon(kind, size, ink, ground, SHARP)
    )
  }

  tile(kind: Drawn, width: number, height: number, paper: Paper): string | null {
    return this._file(['tile', kind, width, height, ...paper], () =>
      drawTile(kind, width, height, paper, SHARP)
    )
  }

  // A word in one of the cards' own letters, as wide as it comes.
  word(
    words: string,
    face: FaceName,
    size: number,
    ink: string,
    ground: string
  ): { file: string; width: number; height: number } | null {
    const width = Math.ceil(this.letters.width(face, words) * size) + 2
    const height = Math.ceil(size * 1.1)
    const file = this._file(['word', words, face, size, ink, ground], () => {
      const canvas = new Canvas(width, height, SHARP, ground)
      canvas.fill(this.letters.draw(face, words, size, 1, size * 0.86), ink)
      return canvas.image()
    })
    return file === null ? null : { file, width, height }
  }

  _name(what: unknown[]): string {
    const hash = b4a.toString(
      sha256(b4a.from(JSON.stringify([DRAWN, this.version, ...what]))),
      'hex'
    )
    return 'card-' + hash.slice(0, 32) + '.bmp'
  }

  _file(what: unknown[], draw: () => Uint8Array, given = false): string | null {
    try {
      return drawnFile(this.dir, this._name(what), draw, given)
    } catch (err) {
      if (!this._warned) console.warn('cards: not drawn', err)
      this._warned = true
      return null
    }
  }
}
