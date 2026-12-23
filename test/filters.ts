import tap from 'bare-tap'
import jpeg from 'bare-jpeg'
import { filters, filtered, small } from '../lib/filters.ts'
import type { Pixels } from '../lib/filters.ts'
import { filtering, NONE } from '../lib/filtering.ts'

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

test('a filter takes a picture from near black, through its colour, to nearly white', (t) => {
  const picture = shades(100, 20)
  const before = picture.data.slice()
  for (const filter of filters) {
    const out = filtered(picture, filter)
    t.equal(out.width, 100)
    t.equal(out.height, 20)
    t.ok(sum(at(out, 0, 10)) < 60, filter.name + ': dark stays dark')
    t.ok(sum(at(out, 99, 10)) > 600, filter.name + ': light is nearly white')
    t.equal(at(out, 50, 10)[3], 255, 'nothing see-through')
    for (let x = 1; x < 100; x++) {
      if (sum(at(out, x, 10)) < sum(at(out, x - 1, 10))) t.fail(filter.name + ': darker at ' + x)
    }
  }
  t.deepStrictEqual(picture.data, before, 'the picture given is left as it was')

  const [red, green, blue] = at(filtered(picture, named('green')), 75, 10)
  t.ok(green > red && green > blue)
  const orange = at(filtered(picture, named('orange')), 75, 10)
  t.ok(orange[0] > orange[1] && orange[1] > orange[2])
})

test('a dull photo uses the whole range of the colour; a plain wall stays plain', (t) => {
  const dull = filtered(shades(100, 20, 90, 170), named('blue'))
  t.ok(sum(at(dull, 0, 10)) < 60)
  t.ok(sum(at(dull, 99, 10)) > 600)

  for (const level of [0, 128, 255]) {
    const wall = filtered(shades(40, 40, level, level), named('blue'))
    t.deepStrictEqual(at(wall, 0, 0), at(wall, 39, 39), 'one colour at ' + level)
  }
  const noise = filtered(shades(100, 20, 126, 130), named('blue'))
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
  t.equal(filtered(shades(1, 1), named('gold')).data.byteLength, 4, 'one pixel is a picture too')
})

test('a picked picture comes in every filter, small and whole', async (t) => {
  const photo = grey(64, 48)
  const found = (await filtering(photo))!
  t.deepStrictEqual(
    found.choices.map((c) => c.name),
    [NONE, ...filters.map((f) => f.name)]
  )
  for (const { thumb } of found.choices) t.equal(jpeg.decode(thumb).width, 88)
  t.deepStrictEqual(found.whole(NONE), photo, 'none is the picture itself')
  const pink = jpeg.decode(found.whole('pink'))
  t.equal(pink.width, 64)
  t.equal(pink.height, 48)
  t.ok(at(pink, 48, 20)[0] > at(pink, 48, 20)[1])

  // White edges, a dim middle: as light once tapped as it was shown small.
  const framed = shades(120, 40, 255, 255)
  for (let y = 0; y < 40; y++) {
    for (let x = 40; x < 80; x++) framed.data.fill(30 + x, (y * 120 + x) * 4, (y * 120 + x) * 4 + 3)
  }
  const bars = (await filtering(jpeg.encode(framed)))!
  const shown = at(jpeg.decode(bars.choices[1].thumb), 44, 44)
  const tapped = at(jpeg.decode(bars.whole('green')), 60, 20)
  t.ok(Math.abs(sum(shown) - sum(tapped)) < 40, sum(shown) + ' and ' + sum(tapped))

  t.equal(await filtering(new Uint8Array([0xff, 0xd8, 0xff])), null, 'no filters for a broken one')
})
