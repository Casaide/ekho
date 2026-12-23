import { jpegSizes } from './jpeg.ts'

// The memory a picture takes once drawn, in bytes, by its own headers, or null
// for one that isn't a PNG, JPEG, GIF or WebP, whatever it was sent as. A few
// kilobytes can say they're a picture of any size, and Android ends the app
// that draws one over 100 MB.
export function drawn(data: Uint8Array): number | null {
  const size = png(data) ?? gif(data) ?? webp(data) ?? jpeg(data)
  return size === null ? null : size.width * size.height * (size.deep ? 8 : 4)
}

interface Size {
  width: number
  height: number
  // More than 8 bits a colour, which Android draws in twice the memory.
  deep?: boolean
}

function png(data: Uint8Array): Size | null {
  const starts = says(data, 0, '\x89PNG\r\n\x1a\n') && says(data, 12, 'IHDR')
  if (!starts || data.length < 25) return null
  return { width: big(data, 16), height: big(data, 20), deep: data[24] > 8 }
}

// Its canvas, or its first frame where that reaches past it, as decoders make
// room for that.
function gif(data: Uint8Array): Size | null {
  if (!says(data, 0, 'GIF8')) return null
  const canvas = { width: little(data, 6, 2), height: little(data, 8, 2) }
  let i = 13 + table(data[10])
  // Blocks before the frame: each a kind, then runs up to an empty one.
  while (data[i] === 0x21) {
    i += 2
    while (data[i] > 0) i += data[i] + 1
    i++
  }
  if (data[i] !== 0x2c || i + 9 > data.length) return null
  return {
    width: Math.max(canvas.width, little(data, i + 1, 2) + little(data, i + 5, 2)),
    height: Math.max(canvas.height, little(data, i + 3, 2) + little(data, i + 7, 2))
  }
}

// The bytes of a GIF's colour table, by the flags that say it has one.
function table(flags: number): number {
  return flags & 0x80 ? 3 * 2 ** ((flags & 7) + 1) : 0
}

function webp(data: Uint8Array): Size | null {
  if (!says(data, 0, 'RIFF') || !says(data, 8, 'WEBP') || data.length < 30) return null
  if (says(data, 12, 'VP8X')) {
    return { width: little(data, 24, 3) + 1, height: little(data, 27, 3) + 1 }
  }
  if (says(data, 12, 'VP8L')) {
    const bits = little(data, 21, 4)
    return { width: (bits & 0x3fff) + 1, height: ((bits >>> 14) & 0x3fff) + 1 }
  }
  if (!says(data, 12, 'VP8 ')) return null
  return { width: little(data, 26, 2) & 0x3fff, height: little(data, 28, 2) & 0x3fff }
}

// The biggest in it: a brightness map put inside is drawn too.
function jpeg(data: Uint8Array): Size | null {
  const sizes = jpegSizes(data) ?? []
  return sizes.reduce<Size | null>(
    (most, size) => (most && area(most) > area(size) ? most : size),
    null
  )
}

function area({ width, height }: Size): number {
  return width * height
}

function says(data: Uint8Array, at: number, text: string): boolean {
  for (let i = 0; i < text.length; i++) if (data[at + i] !== text.charCodeAt(i)) return false
  return true
}

function big(data: Uint8Array, at: number): number {
  return data[at] * 0x1000000 + (data[at + 1] << 16) + (data[at + 2] << 8) + data[at + 3]
}

function little(data: Uint8Array, at: number, bytes: number): number {
  let value = 0
  for (let i = 0; i < bytes; i++) value += data[at + i] * 2 ** (8 * i)
  return value
}
