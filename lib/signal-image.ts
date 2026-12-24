import fs from 'bare-fs'
import path from 'bare-path'
import b4a from 'b4a'
import { sha256 } from '@noble/hashes/sha2.js'
import sigil, { BAR_LIGHT, COLUMNS, LIGHT, ROWS, TRACK_LIGHT, bars } from './sigil.ts'

// Someone's signal as an image file, for where the system draws and views
// can't: a notification.

export const SIZE = 160
// Systems cut these round, so the signal stays inside the circle.
const PAD = 36

// The signal for `seed` in `color` on `ground` (`#rrggbb`), as a BMP: no
// compression to get right, and every system reads one. `soft`: as the calm
// look's bars.
export function signalImage(
  seed: string,
  color: string,
  ground: string,
  opts: { soft?: boolean } = {}
): Uint8Array {
  // Rows are padded to four bytes; 160 pixels of three need none.
  const pixels = SIZE * SIZE * 3
  const image = b4a.alloc(HEADER + pixels)
  const data = new DataView(image.buffer, image.byteOffset, image.byteLength)
  image[0] = 0x42
  image[1] = 0x4d
  data.setUint32(2, image.byteLength, true)
  data.setUint32(10, HEADER, true)
  data.setUint32(14, 40, true)
  data.setInt32(18, SIZE, true)
  // Negative: the top row first.
  data.setInt32(22, -SIZE, true)
  data.setUint16(26, 1, true)
  data.setUint16(28, 24, true)
  data.setUint32(34, pixels, true)

  const lightAt = opts.soft === true ? softly(seed) : inCells(seed)
  const [front, back] = [rgb(color), rgb(ground)]
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const light = lightAt(x, y)
      const at = HEADER + (y * SIZE + x) * 3
      for (let i = 0; i < 3; i++) {
        // Blue, green, red.
        image[at + i] = Math.round(back[2 - i] + (front[2 - i] - back[2 - i]) * light)
      }
    }
  }
  return image
}

// How lit each pixel is, 0 to 1.
function inCells(seed: string): (x: number, y: number) => number {
  const cells = sigil(seed)
  const across = (SIZE - PAD * 2) / COLUMNS
  const down = (SIZE - PAD * 2) / ROWS
  return (x, y) => {
    const column = Math.floor((x - PAD) / across)
    const row = Math.floor((y - PAD) / down)
    const inside = column >= 0 && column < COLUMNS && row >= 0 && row < ROWS
    // A gap between cells, as on screen.
    const gap = (x - PAD) % across > across * 0.76 || (y - PAD) % down > down * 0.76
    return inside && !gap ? LIGHT[cells[row * COLUMNS + column]] || 0.07 : 0
  }
}

// The same as bars with round ends, over their tracks.
function softly(seed: string): (x: number, y: number) => number {
  const lit = bars(seed)
  const inner = SIZE - PAD * 2
  const across = inner / COLUMNS
  const down = inner / ROWS
  const radius = across * 0.35
  // How much of the pixel is in the bar between two heights, its edge smoothed.
  const within = (x: number, y: number, top: number, bottom: number) => {
    const nearest = Math.min(Math.max(y, top + radius), bottom - radius)
    return Math.min(Math.max(radius - Math.hypot(x, y - nearest) + 0.5, 0), 1)
  }
  return (px, py) => {
    const column = Math.floor((px - PAD) / across)
    if (column < 0 || column >= COLUMNS) return 0
    const x = px + 0.5 - (PAD + (column + 0.5) * across)
    const y = py + 0.5 - PAD
    const track = within(x, y, 0, inner) * TRACK_LIGHT
    const one = lit[column]
    if (one === null) return track
    const bar = within(x, y, one.top * down, (one.top + one.length) * down) * BAR_LIGHT
    return track + bar * (1 - track)
  }
}

// The same as a file in `dir`, made once; null when it can't be written.
export function signalFile(
  dir: string,
  seed: string,
  color: string,
  ground: string,
  opts: { soft?: boolean } = {}
): string | null {
  const drawn = seed + color + ground + (opts.soft === true ? 'soft' : '')
  const name = b4a.toString(sha256(b4a.from(drawn)), 'hex')
  const file = path.join(dir, 'signal-' + name + '.bmp')
  try {
    if (!fs.existsSync(file)) {
      fs.mkdirSync(dir, { recursive: true })
      // Whole or not at all: half of one would be kept for good.
      fs.writeFileSync(file + '.new', signalImage(seed, color, ground, opts))
      fs.renameSync(file + '.new', file)
    }
    return file
  } catch {
    return null
  }
}

const HEADER = 54

function rgb(color: string): number[] {
  return [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16))
}
