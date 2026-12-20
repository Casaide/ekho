import tap from 'bare-tap'
import theme, { themes, find, apply } from '../lib/theme.ts'
import { thumb, offsetAt } from '../lib/ui/kit.ts'

const { test } = tap

test('every theme names the same colours, and the first is the default', (t) => {
  const keys = Object.keys(themes[0].colors).sort()
  for (const each of themes) {
    t.deepStrictEqual(Object.keys(each.colors).sort(), keys, each.name + ' has every colour')
    t.ok(each.about.length > 0, each.name + ' says what it looks like')
  }
  t.equal(find(null).name, 'phosphor')
  t.equal(find('from a later version').name, 'phosphor', 'an unknown name gets the default')
  t.equal(find('lumen').name, 'lumen')
})

test('applying a theme changes the one set of colours every screen reads', (t) => {
  const { colors } = theme
  t.teardown(() => apply(null))

  t.equal(apply('lumen').name, 'lumen')
  t.equal(colors.ground, find('lumen').colors.ground)
  t.equal(theme.current.theme.glow, true, 'lumen glows')

  apply('phosphor')
  t.equal(colors.ground, '#0A0D0C', 'back to the first look')
  t.equal(theme.current.theme.glow, true, 'phosphor glows too')
})

test('the scrollbar is as long as the share shown, and follows the offset', (t) => {
  t.equal(thumb(400, 400, 0), null, 'nothing to scroll: no bar')
  t.equal(thumb(400, 300, 0), null)

  const top = thumb(400, 1600, 0)!
  t.equal(top.top, 4, 'at the top, kept from the end')
  t.equal(top.length, 98, 'a quarter of the track for a quarter shown')

  const end = thumb(400, 1600, 1200)!
  t.equal(end.top + end.length, 396, 'at the end, kept from the other end')

  t.equal(thumb(400, 1600, -50)!.top, 4, 'pulled past the top, it stays put')
  t.equal(thumb(400, 1600, 1300)!.top, end.top, 'and past the end')

  t.equal(thumb(400, 100000, 0)!.length, 28, 'never too short to see')
  t.equal(thumb(20, 1600, 0), null, 'no bar in a viewport too small for one')
})

test('dragging the bar to a place scrolls to what it stands for', (t) => {
  const at = thumb(400, 1600, 600)!
  t.equal(Math.round(offsetAt(400, 1600, at.top, at.length)), 600, 'the inverse of placing it')
  t.equal(offsetAt(400, 1600, -100, at.length), 0, 'dragged above the top: the top')
  t.equal(offsetAt(400, 1600, 1000, at.length), 1200, 'dragged below the end: the end')
})
