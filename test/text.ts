import tap from 'bare-tap'
import { centring, roomy, text } from '../lib/ui/kit.ts'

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

// What a Mac's own text field needs, against the box it's given: a field with
// less puts its last word, or letter, on a line there's no room for.
if (Bare.platform === 'darwin') {
  test('a text has all the room its field needs on a Mac', (t) => {
    for (const words of [
      '#varna',
      '#blagoevgrad',
      'Иван Вазов',
      '#varna · channel · radio and irc'
    ]) {
      for (const textAlign of ['left', 'center', 'right']) {
        for (const fontSize of [11, 13, 14, 18, 24]) {
          for (const fontWeight of ['normal', 'bold']) {
            const node = text(words, { fontSize, fontWeight, textAlign })
            const { width } = node._layout.measure(NaN, 0, NaN, 0)
            const needs = node._text.fittingSize.width
            t.equal(width, needs, [words, textAlign, fontSize, fontWeight].join(' '))
            node.destroy()
          }
        }
      }
    }
  })
}

test('centred words get more at their sides, within the width there is', (t) => {
  const asked: number[] = []
  const made = (textAlign: string) =>
    centring({
      style: { textAlign },
      _layout: {
        measure: (across: number) => {
          asked.push(across)
          return { width: Math.min(across, 500), height: 20 }
        }
      }
    })
  t.equal(made('center')._layout.measure(300, 0, 0, 0).width, 300)
  t.equal(made('center')._layout.measure(900, 0, 0, 0).width, 504)
  t.equal(made('left')._layout.measure(900, 0, 0, 0).width, 500)
  t.deepStrictEqual(asked, [296, 896, 900])
})
