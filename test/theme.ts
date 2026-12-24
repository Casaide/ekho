import tap from 'bare-tap'
import theme, { themes, looks, find, findLook, mix, starting } from '../lib/theme.ts'
import style, { wear } from '../lib/ui/style.ts'
import { sentence } from '../lib/ui/looks/calm.ts'
import { thumb, offsetAt } from '../lib/ui/kit.ts'

const { test } = tap

test('every colour has the same names in every look, and the first is the default', (t) => {
  const keys = Object.keys(themes[0].looks.signal).sort()
  for (const each of themes) {
    for (const look of looks) {
      const colors = each.looks[look.name]
      t.deepStrictEqual(Object.keys(colors).sort(), keys, each.name + ' in ' + look.name)
    }
  }
  t.equal(find(null).name, 'phosphor')
  t.equal(find('from a later version').name, 'phosphor', 'an unknown name gets the default')
  t.equal(find('lumen').name, 'lumen')
  t.equal(findLook(null).name, 'signal')
  t.equal(findLook('from a later version').name, 'signal')
})

test('ekho opens in what was chosen, or else calm in blue', async (t) => {
  const calm = { look: 'calm', theme: 'lumen', before: null }
  t.deepStrictEqual(starting(null), calm)
  t.deepStrictEqual(starting({ onboarded: false }), calm, 'the first run not finished')

  const chosen = { look: 'signal', theme: 'pink' }
  t.deepStrictEqual(starting({ onboarded: false, ...chosen }), { ...chosen, before: null })
  t.deepStrictEqual(starting({ onboarded: true, ...chosen }), { ...chosen, before: null })
})

test('one in use before there were looks is moved once, and keeps what it had until told', async (t) => {
  const before = { look: 'signal', theme: 'phosphor' }
  const moved = { look: 'calm', theme: 'lumen', before }
  t.deepStrictEqual(starting({ onboarded: true }), moved)
  t.deepStrictEqual(starting({ onboarded: true, ...moved }), moved, 'closed before they answered')
  t.deepStrictEqual(starting({ onboarded: true, ...moved, before: null }), {
    ...moved,
    before: null
  })

  const pink = starting({ onboarded: true, theme: 'pink' })
  t.deepStrictEqual(pink.before, { look: 'signal', theme: 'pink' }, 'with the colour they chose')
  t.deepStrictEqual(starting({ ...pink, onboarded: true, look: null }), pink, 'a damaged look')
  t.deepStrictEqual(starting({ onboarded: true, ...before }), { ...before, before: null }, 'undone')
})

test('a colour and a look change the one set every screen reads', (t) => {
  const { colors, current } = theme
  t.teardown(() => wear(null))

  wear('lumen')
  t.equal(colors.ground, find('lumen').looks.signal.ground)
  t.equal(current.look.glow, true, 'signal glows')
  t.equal(style.say('turn on irc'), 'turn on irc')

  wear('lumen', 'calm')
  t.equal(colors.ground, find('lumen').looks.calm.ground)
  t.equal(current.look.glow, false)
  t.equal(style.say('turn on irc'), 'Turn on IRC')

  wear('phosphor')
  t.equal(colors.ground, '#0A0D0C', 'back to the first look')
  t.equal(style.name, 'signal')
})

test("the calm look writes the app's words as sentences", (t) => {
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

test('in calm, people have soft colours, none of them one that means something', (t) => {
  t.teardown(() => wear(null))
  for (const { name, looks } of themes) {
    wear(name, 'calm')
    const tones = style.message.tones()
    t.equal(new Set(tones).size, 6)
    const { accent, failed, irc, lora, nostr, ntfy, geo, ble } = looks.calm
    for (const taken of [accent, failed, irc, lora, nostr, ntfy, geo, ble]) {
      t.notOk(tones.includes(taken))
    }
  }
  wear('lumen')
  t.deepStrictEqual(style.message.tones(), [], 'none in signal')
})

test('one colour laid on another', (t) => {
  t.equal(mix('#ffffff', '#000000', 0.5), '#808080')
  t.equal(mix('#102030', '#000000', 1), '#102030')
  t.equal(mix('#102030', '#0a0b0c', 0), '#0a0b0c')
})
