// A JPEG's size in pixels, from its frame header, or null if it has none.
export function jpegSize(data: Uint8Array): { width: number; height: number } | null {
  if (data.byteLength < 4 || data[0] !== 0xff || data[1] !== 0xd8) return null
  let i = 2
  while (i + 3 < data.byteLength) {
    if (data[i] !== 0xff) return null
    const marker = data[i + 1]
    // Fill bytes before a marker.
    if (marker === 0xff) {
      i++
      continue
    }
    // None of these come before the frame. A decoder passes over some of
    // them and reads on, so what follows could be another size than it finds.
    if (marker < 0xc0 || (marker >= 0xd0 && marker <= 0xd9)) return null
    const length = (data[i + 2] << 8) | data[i + 3]
    // A frame header: any SOF but the tables that share its numbers.
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      if (i + 8 >= data.byteLength) return null
      const height = (data[i + 5] << 8) | data[i + 6]
      const width = (data[i + 7] << 8) | data[i + 8]
      return width > 0 && height > 0 ? { width, height } : null
    }
    i += 2 + length
  }
  return null
}

// Whether every picture in a JPEG says it's at most `most` pixels a side:
// itself, and any put inside it, as Android's brightness maps are, which are
// drawn too.
export function jpegWithin(data: Uint8Array, most: number): boolean {
  const sizes = jpegSizes(data)
  return sizes !== null && sizes.every(({ width, height }) => width <= most && height <= most)
}

// The size of a JPEG and of each inside it, or null if one doesn't say, or
// there are more than any camera puts there: each is read from its start, so
// thousands would take minutes.
export function jpegSizes(data: Uint8Array): { width: number; height: number }[] | null {
  if (jpegSize(data) === null) return null
  const sizes = []
  for (let i = 0; i + 2 < data.byteLength; i++) {
    if (data[i] !== 0xff || data[i + 1] !== 0xd8 || data[i + 2] !== 0xff) continue
    const size = jpegSize(data.subarray(i))
    if (size === null || sizes.length === INSIDE) return null
    sizes.push(size)
  }
  return sizes
}

const INSIDE = 16

// How far to turn a JPEG to stand upright, in degrees clockwise: a camera
// keeps the picture as its sensor saw it, and says in its Exif how it was
// held. 0 if it doesn't say, or isn't a JPEG.
export function jpegTurn(data: Uint8Array): number {
  if (data[0] !== 0xff || data[1] !== 0xd8) return 0
  let i = 2
  // The headers before the picture itself; anything else ends them.
  while (data[i] === 0xff && data[i + 1] >= 0xc0 && data[i + 1] !== 0xda) {
    // Fill bytes before a marker.
    if (data[i + 1] === 0xff) {
      i++
      continue
    }
    const end = i + 2 + ((data[i + 2] << 8) | data[i + 3])
    if (data[i + 1] === 0xe1 && EXIF.every((byte, at) => data[i + 4 + at] === byte)) {
      return TURNS[orientation(data.subarray(i + 4 + EXIF.length, end))] ?? 0
    }
    i = end
  }
  return 0
}

// "Exif" and two zeros.
const EXIF = [0x45, 0x78, 0x69, 0x66, 0, 0]
const ORIENTATION = 0x0112

// Degrees by Exif orientation. 4, 5 and 7 are mirrored too, which cameras
// don't do: they're stood upright and left mirrored.
const TURNS: Record<number, number> = { 3: 180, 4: 180, 5: 90, 6: 90, 7: 270, 8: 270 }

// The orientation in an Exif block's first directory, or 0. Past the end of
// one cut short reads as zeros.
function orientation(exif: Uint8Array): number {
  const little = exif[0] === 0x49
  const short = (at: number) =>
    little ? exif[at] | (exif[at + 1] << 8) : (exif[at] << 8) | exif[at + 1]
  const directory = little ? short(4) + short(6) * 0x10000 : short(4) * 0x10000 + short(6)
  const count = short(directory)
  for (let n = 0; n < count; n++) {
    const entry = directory + 2 + n * 12
    if (short(entry) === ORIENTATION) return short(entry + 8)
  }
  return 0
}
