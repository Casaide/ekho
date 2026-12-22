import encodeQR from 'qr'
import { view } from './kit.ts'

// Empty space every reader needs round a code.
const MARGIN = 4
// Pixels a square of it takes: whole, so no line shows between two.
const SQUARE = 5

// A QR code for a camera, black on white in every theme.
export default function qr(value: string): any {
  const rows = encodeQR(value, 'raw', { border: MARGIN }).map((row) =>
    view(
      { flexDirection: 'row', height: SQUARE },
      runs(row).map(({ dark, length }) =>
        view({
          width: length * SQUARE,
          height: SQUARE,
          backgroundColor: dark ? '#000000' : '#ffffff'
        })
      )
    )
  )
  return view({ alignSelf: 'flex-start', backgroundColor: '#ffffff' }, rows)
}

// Squares of one colour side by side, as one: a view each would be thousands.
function runs(row: boolean[]): { dark: boolean; length: number }[] {
  const found: { dark: boolean; length: number }[] = []
  for (const dark of row) {
    const last = found.at(-1)
    if (last?.dark === dark) last.length++
    else found.push({ dark, length: 1 })
  }
  return found
}
