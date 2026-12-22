import b4a from 'b4a'

// `text` in pieces of at most `max` bytes each, never through a character.
export function pieces(text: string, max: number): string[] {
  const all: string[] = []
  let piece = ''
  let used = 0
  for (const char of text) {
    const size = b4a.byteLength(char)
    if (used + size > max && piece !== '') {
      all.push(piece)
      piece = ''
      used = 0
    }
    piece += char
    used += size
  }
  if (piece !== '') all.push(piece)
  return all
}
