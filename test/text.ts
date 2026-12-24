import tap from 'bare-tap'
import { roomy } from '../lib/ui/kit.ts'

const { test } = tap

// A text as bare-native measures it on Android: each line gets the line
// height in whole pixels, whatever Android draws it as.
function measured(lines: number, drawn: number, density = 3) {
  const lineHeight = 22
  const pixels = Math.round(lineHeight * density)
  return {
    style: { lineHeight },
    _lineHeight: pixels,
    _leading: lines * pixels - drawn,
    _layout: {
      measure: (..._: number[]) => ({ width: 200, height: (lines * pixels) / density })
    }
  }
}

test("a long message's box holds every line Android draws", (t) => {
  for (const [lines, line, density] of [
    [13, 74, 3],
    [300, 68, 2.75]
  ]) {
    const text = roomy(measured(lines, lines * line, density))
    const { width, height } = text._layout.measure(300, 0, 0, 0)
    t.equal(width, 200)
    t.ok(height * density >= lines * line, 'all of the last line')
    t.ok(height * density < (lines + 1) * line, 'and no line more')
  }

  const short = roomy(measured(2, 2 * 60))
  t.equal(short._layout.measure(300, 0, 0, 0).height, 44, 'as it was where they fit')
})
