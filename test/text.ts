import tap from 'bare-tap'
import { roomy } from '../lib/ui/kit.ts'

const { test } = tap

// A text as bare-native measures it on Android: each line gets the line
// height, whatever Android draws it as. At 3 pixels a point.
function measured(lines: number, drawn: number) {
  const lineHeight = 22
  const height = lineHeight * lines
  return {
    style: { lineHeight },
    _lineHeight: lineHeight * 3,
    _leading: height * 3 - drawn,
    _layout: { measure: (..._: number[]) => ({ width: 200, height }) }
  }
}

test("a long message's box holds every line Android draws", (t) => {
  // 13 lines, each drawn at 74 pixels where 66 were counted.
  const long = roomy(measured(13, 13 * 74))
  const { width, height } = long._layout.measure(300, 0, 0, 0)
  t.equal(width, 200)
  t.ok(height * 3 >= 13 * 74, 'all of the last line')
  t.ok(height * 3 < 14 * 74, 'and no line more')

  const short = roomy(measured(2, 2 * 60))
  t.equal(short._layout.measure(300, 0, 0, 0).height, 44, 'as it was where they fit')
})
