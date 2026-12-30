import tap from 'bare-tap'
import jpeg from 'bare-jpeg'
import { filters, filtered, levelled, print, small } from '../lib/filters.ts'
import type { Pixels } from '../lib/filters.ts'
import { CARD, filtering, NONE } from '../lib/filtering.ts'

const { test } = tap

// Grey from black at the left to white at the right.
function shades(width: number, height: number, from = 0, to = 255): Pixels {
  const data = new Uint8Array(width * height * 4)
  for (let i = 0; i < width * height; i++) {
    const level = Math.round(from + ((to - from) * (i % width)) / (width - 1))
    data.set([level, level, level, 255], i * 4)
  }
  return { width, height, data }
}

// The same as a real JPEG.
export function grey(width: number, height: number): Uint8Array {
  return new Uint8Array(jpeg.encode(shades(width, height)))
}

const at = (p: Pixels, x: number, y = 0) => [...p.data.subarray((y * p.width + x) * 4).slice(0, 4)]
const sum = (colour: number[]) => colour[0] + colour[1] + colour[2]

function named(name: string) {
  return filters.find((f) => f.name === name)!
}

const INKS = 5
const CREAM_CARD = ['#F4EFE6', '#1F2A3C', '#3E7C93'] as [string, string, string]
const TEAL_CARD = ['#2C4A52', '#F2D9A6', '#E0745A'] as [string, string, string]

test('a filter prints a picture in flat layers, from its ink to its paper', (t) => {
  const picture = shades(200, 20)
  const before = picture.data.slice()
  for (const filter of filters) {
    const out = filtered(levelled(picture), filter)
    t.equal(out.width, 200)
    t.equal(out.height, 20)
    t.deepStrictEqual(at(out, 0, 10), [...filter.ink, 255], filter.name + ': dark is all ink')
    t.deepStrictEqual(at(out, 199, 10), [...filter.paper, 255], filter.name + ': light is paper')
    const flat = new Map<number, number>()
    for (let x = 1; x < 200; x++) {
      const now = sum(at(out, x, 10))
      if (now < sum(at(out, x - 1, 10))) t.fail(filter.name + ': darker at ' + x)
      flat.set(now, (flat.get(now) ?? 0) + 1)
    }
    t.equal([...flat.values()].filter((n) => n > 10).length, INKS, 'in five layers')
  }
  t.deepStrictEqual(picture.data, before, 'the picture given is left as it was')

  // Whichever of a card's two is the paler is what's light in a picture.
  const dark = print('card', TEAL_CARD)
  t.ok(sum(dark.paper) > sum(dark.ink))
})

test('a dull photo uses every layer; a plain wall stays plain', (t) => {
  const { ink, paper } = named('blue')
  const dull = filtered(levelled(shades(100, 20, 90, 170)), named('blue'))
  t.deepStrictEqual(at(dull, 0, 10), [...ink, 255])
  t.deepStrictEqual(at(dull, 99, 10), [...paper, 255])

  for (const level of [0, 128, 255]) {
    const wall = filtered(levelled(shades(40, 40, level, level)), named('blue'))
    t.deepStrictEqual(at(wall, 0, 0), at(wall, 39, 39), 'one colour at ' + level)
  }
  const noise = filtered(levelled(shades(100, 20, 126, 130)), named('blue'))
  t.ok(sum(at(noise, 99, 10)) - sum(at(noise, 0, 10)) < 150, 'hardly told apart still')
})

test('the small one is the middle square, up or down in size', (t) => {
  // White in the middle square, black either side.
  const wide = shades(60, 20, 0, 0)
  for (let y = 0; y < 20; y++) {
    for (let x = 20; x < 40; x++) wide.data.set([255, 255, 255], (y * 60 + x) * 4)
  }
  for (const size of [8, 20, 33]) {
    const out = small(wide, size)
    t.equal(out.data.byteLength, size * size * 4)
    t.ok(
      out.data.every((byte) => byte === 255),
      'all white at ' + size
    )
  }
  t.equal(
    filtered(levelled(shades(1, 1)), named('rose')).data.byteLength,
    4,
    'one pixel is a picture too'
  )
})

test('a picked picture comes in every filter, small and whole', async (t) => {
  const photo = grey(64, 48)
  const found = (await filtering(photo, TEAL_CARD))!
  t.deepStrictEqual(
    found.choices.map((c) => c.name),
    [NONE, CARD, ...filters.map((f) => f.name)]
  )
  for (const { thumb } of found.choices) t.equal(jpeg.decode(thumb).width, 88)
  t.deepStrictEqual(found.whole(NONE), photo, 'none is the picture itself')
  const rose = jpeg.decode(found.whole('rose'))
  t.equal(rose.width, 64)
  t.equal(rose.height, 48)
  t.ok(at(rose, 48, 20)[0] > at(rose, 48, 20)[1])

  // The card's own is there once, not twice.
  const cream = (await filtering(photo, CREAM_CARD))!
  t.deepStrictEqual(
    cream.choices.map((c) => c.name),
    [NONE, CARD, 'yellow', 'red', 'blue', 'rose']
  )

  // White edges, a dim middle: as light once tapped as it was shown small.
  const framed = shades(120, 40, 255, 255)
  for (let y = 0; y < 40; y++) {
    for (let x = 40; x < 80; x++) framed.data.fill(30 + x, (y * 120 + x) * 4, (y * 120 + x) * 4 + 3)
  }
  const bars = (await filtering(jpeg.encode(framed), TEAL_CARD))!
  const shown = at(jpeg.decode(bars.choices[1].thumb), 44, 44)
  const tapped = at(jpeg.decode(bars.whole(CARD)), 60, 20)
  t.ok(Math.abs(sum(shown) - sum(tapped)) < 40, sum(shown) + ' and ' + sum(tapped))

  t.equal(
    await filtering(new Uint8Array([0xff, 0xd8, 0xff]), TEAL_CARD),
    null,
    'no filters for a broken one'
  )
})
