import tap from 'bare-tap'
import theme, { apply, find, followSystem, mix, nameColor } from '../lib/theme.ts'
import { sentence } from '../lib/ui/style.ts'
import { PAPERS } from '../lib/cards/traits.ts'
import { ground } from '../lib/cards/colour.ts'
import { thumb, offsetAt } from '../lib/ui/kit.ts'

const { test } = tap

test('as the phone, by day or by night; a colour from before is as the phone', (t) => {
  t.equal(find(null).name, 'auto')
  t.equal(find('phosphor').name, 'auto')
  t.equal(find('night').name, 'night')
})

test('the one set of colours every screen reads turns with the day', (t) => {
  const { colors, current } = theme
  let night = false
  followSystem(() => night)
  t.teardown(() => {
    followSystem(() => false)
    apply(null)
  })

  apply('auto')
  const day = { ...colors }
  t.equal(current.night, false)
  night = true
  t.equal(colors.ground, day.ground, 'not before it is asked for')
  apply('auto')
  t.equal(current.night, true)
  t.notEqual(colors.ground, day.ground)
  apply('day')
  t.deepStrictEqual({ ...colors }, day, 'by day whatever the phone is')
})

test('words can be read on the paper of any card, by day and by night', (t) => {
  t.teardown(() => apply(null))
  for (const of of PAPERS) {
    for (const name of ['day', 'night']) {
      apply(name, of)
      const { ground, text, soft, muted, hint, mine } = theme.colors
      // On the page, and in the boxes that are a tone of it.
      for (const under of [ground, mix(text, ground, 0.06)]) {
        for (const words of [text, soft, muted]) t.ok(contrast(words, under) >= 4.5, name)
        t.ok(contrast(hint, under) >= 3, name)
      }
      // Names in a room, a contact's and anyone's.
      const names = Array.from({ length: 40 }, (_, i) => nameColor('name:' + i))
      t.equal(new Set(names).size, 7)
      for (const words of [theme.colors.known, ...names]) {
        t.ok(contrast(words, ground) >= 4.5, words + ' ' + name)
      }
      for (const words of [text, soft]) t.ok(contrast(words, mine) >= 4.5, name)
    }
  }
})

test('no page is much more coloured than another by day, and each has its own by night', (t) => {
  const from = (c: string) =>
    [1, 3, 5].reduce((n, i) => n + 255 - parseInt(c.slice(i, i + 2), 16), 0)
  const days = PAPERS.map((paper) => ground(paper, false))
  t.ok(Math.max(...days.map(from)) <= 40, 'none stands out')
  const nights = PAPERS.map((paper) => ground(paper, true))
  t.ok(new Set(nights).size > 6, 'told apart in the dark')
  const lights = nights.map(light)
  t.ok(Math.max(...lights) / Math.min(...lights) < 1.4, 'and as dark as each other')
})

// WCAG's, 1 to 21.
function contrast(a: string, b: string): number {
  const [low, high] = [a, b].map(light).sort((x, y) => x - y)
  return (high + 0.05) / (low + 0.05)
}

function light(color: string): number {
  const [r, g, b] = [1, 3, 5].map((at) => {
    const c = parseInt(color.slice(at, at + 2), 16) / 255
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

test("the app's own words are written as sentences", (t) => {
  t.equal(sentence('no radio, irc off'), 'No radio, IRC off')
  t.equal(sentence('failed. tap to retry'), 'Failed. Tap to retry')
  t.equal(sentence('lora radio'), 'LoRa radio')
  t.equal(sentence('+ add someone'), '+ Add someone')
  t.equal(sentence('via irc.example.net'), 'Via irc.example.net', 'not in an address')
  t.equal(sentence('join #irc'), 'Join #irc', "nor a channel's name")
  t.equal(sentence('#hikers'), '#hikers')
  t.equal(
    sentence('irc.example.net · as mira'),
    'irc.example.net · as mira',
    'nor an address first'
  )
  t.equal(sentence('mira on irc', ['mira']), 'mira on IRC', "nor someone's name")
  t.equal(sentence('open irc. ask j. smith', ['irc', 'j. smith']), 'Open irc. Ask j. smith')
  t.equal(sentence('!a7c3e91f'), '!a7c3e91f')
  t.equal(sentence('ekho is off. ntfy too'), 'ekho is off. ntfy too')
  t.equal(sentence('включи'), 'Включи')
  t.equal(sentence(''), '')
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

test('one colour laid on another', (t) => {
  t.equal(mix('#ffffff', '#000000', 0.5), '#808080')
  t.equal(mix('#102030', '#000000', 1), '#102030')
  t.equal(mix('#102030', '#0a0b0c', 0), '#0a0b0c')
})
