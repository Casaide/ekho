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
  if (jpegSize(data) === null) return false
  for (let i = 0; i + 2 < data.byteLength; i++) {
    if (data[i] !== 0xff || data[i + 1] !== 0xd8 || data[i + 2] !== 0xff) continue
    const size = jpegSize(data.subarray(i))
    if (size === null || size.width > most || size.height > most) return false
  }
  return true
}
