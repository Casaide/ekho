import fs from 'bare-fs'
import path from 'bare-path'
import b4a from 'b4a'
import encodeQR from 'qr'
import { sha256 } from '@noble/hashes/sha2.js'

// A QR code as an image file: drawn from views it takes over a thousand,
// slow to put on screen.

export interface Code {
  source: string
  // How many squares across it is, with the empty ones round it.
  squares: number
}

// Empty space every reader needs round a code, in squares.
const MARGIN = 4
// Pixels of the image a square takes. With 8, rows of three bytes a pixel
// are a multiple of four, as a BMP's have to be.
const PIXELS = 8
const HEADER = 54

// The code for `value`, black on white for a camera in every theme, as a BMP.
export function qrImage(value: string): Uint8Array {
  const rows = encodeQR(value, 'raw', { border: MARGIN, textEncoder: encode })
  const size = rows.length * PIXELS
  const pixels = size * size * 3
  const image = b4a.alloc(HEADER + pixels)
  const data = new DataView(image.buffer, image.byteOffset, image.byteLength)
  image[0] = 0x42
  image[1] = 0x4d
  data.setUint32(2, image.byteLength, true)
  data.setUint32(10, HEADER, true)
  data.setUint32(14, 40, true)
  data.setInt32(18, size, true)
  // Negative: the top row first.
  data.setInt32(22, -size, true)
  data.setUint16(26, 1, true)
  data.setUint16(28, 24, true)
  data.setUint32(34, pixels, true)
  image.fill(0xff, HEADER)
  for (let y = 0; y < size; y++) {
    const row = rows[Math.floor(y / PIXELS)]
    for (let x = 0; x < row.length; x++) {
      if (!row[x]) continue
      const at = HEADER + (y * size + x * PIXELS) * 3
      image.fill(0, at, at + PIXELS * 3)
    }
  }
  return image
}

// The same as a file in `dir`, made once; null when it can't be written.
export function qrFile(dir: string, value: string): Code | null {
  const name = b4a.toString(sha256(b4a.from(value)), 'hex')
  const source = path.join(dir, 'code-' + name + '.bmp')
  try {
    const image = qrImage(value)
    if (!fs.existsSync(source)) {
      fs.mkdirSync(dir, { recursive: true })
      // Whole or not at all: half of one would be kept for good.
      fs.writeFileSync(source + '.new', image)
      fs.renameSync(source + '.new', source)
    }
    const size = new DataView(image.buffer, image.byteOffset).getInt32(18, true)
    return { source, squares: size / PIXELS }
  } catch (err) {
    console.warn('no code for the link', err)
    return null
  }
}

// Bare has no TextEncoder, which qr looks for without this.
function encode(value: string): Uint8Array {
  return b4a.from(value)
}
