import tap from 'bare-tap'
import b4a from 'b4a'
import { center, encode } from 'anypath/geohash'
import Towns from '../lib/towns.ts'
import {
  apart,
  carried,
  cellRect,
  countriesIn,
  edgesIn,
  far,
  fit,
  grouped,
  moved,
  rule,
  toEarth,
  toScreen,
  pinched,
  townsIn,
  widthOf,
  world,
  zoomed,
  zoomedAt
} from '../lib/map.ts'

const { test } = tap

const SIZE = { width: 390, height: 700 }
const LOOK = { lat: 46.36, lon: 14.11, scale: 2000 }
const close = (a: number, b: number, by = 1e-6) => Math.abs(a - b) < by

test('map: the middle is in the middle, north is up and east is right', (t) => {
  t.deepStrictEqual(toScreen(LOOK, SIZE, LOOK), { x: 195, y: 350 })
  const ne = toScreen(LOOK, SIZE, { lat: 46.4, lon: 14.2 })
  t.ok(ne.x > 195 && ne.y < 350)
})

test('map: what is under a finger is where it was drawn', (t) => {
  const at = toScreen(LOOK, SIZE, { lat: 46.4, lon: 14.2 })
  const back = toEarth(LOOK, SIZE, at.x, at.y)
  t.ok(close(back.lat, 46.4) && close(back.lon, 14.2))
})

test('map: dragging takes what was under the finger along', (t) => {
  const point = { lat: 46.4, lon: 14.2 }
  const before = toScreen(LOOK, SIZE, point)
  const after = toScreen(moved(LOOK, SIZE, 50, -30), SIZE, point)
  t.ok(close(after.x, before.x + 50, 1) && close(after.y, before.y - 30, 1))
})

test('map: across the date line is next door', (t) => {
  const look = { lat: 0, lon: 179.9, scale: 1000 }
  t.ok(close(toScreen(look, SIZE, { lat: 0, lon: -179.9 }).x, 395, 1e-3))
  const both = fit(
    [
      { lat: 0, lon: 179.9 },
      { lat: 0, lon: -179.9 }
    ],
    SIZE
  )
  t.ok(close(Math.abs(both.lon), 180))
})

test('map: everything fits, clear of what covers the bottom', (t) => {
  const points = [
    { lat: 46.1, lon: 13.8 },
    { lat: 46.7, lon: 14.5 },
    { lat: 46.4, lon: 14.9 }
  ]
  const look = fit(points, SIZE, { below: 200 })
  for (const point of points) {
    const { x, y } = toScreen(look, SIZE, point)
    t.ok(x > 20 && x < 370 && y > 20 && y < 480, 'at ' + Math.round(x) + ', ' + Math.round(y))
  }
  t.equal(fit([LOOK], SIZE).scale, 4000, 'one alone is seen from a few streets up, not one')
})

test('map: zooming stops at both ends', (t) => {
  let look = LOOK
  for (let i = 0; i < 30; i++) look = zoomed(look, 2)
  t.equal(look.scale, 400_000)
  for (let i = 0; i < 30; i++) look = zoomed(look, 0.5)
  t.equal(look.scale, 1)
})

test('map: a cell is drawn where its square is', (t) => {
  const cell = encode(46.36, 14.11, 5)
  const rect = cellRect(LOOK, SIZE, cell)
  t.ok(rect.x < 195 && rect.x + rect.width > 195 && rect.y < 350 && rect.y + rect.height > 350)
  t.ok(close(rect.height, (180 / 2 ** 12) * 2000), 'five letters are 12 bits of latitude')
})

test('map: the lines between areas are at their edges, and stop at the poles', (t) => {
  const look = { lat: 51, lon: -4, scale: 300 }
  const { x, y } = edgesIn(look, SIZE, 4)
  const { x: left, y: top, width, height } = cellRect(look, SIZE, encode(51, -4, 4))
  const near = (all: number[], at: number) => all.some((edge) => Math.abs(edge - at) < 0.01)
  t.ok(near(x, left) && near(x, left + width) && near(y, top) && near(y, top + height))
  t.ok(x[0] < -SIZE.width / 2 + width && x[x.length - 1] > SIZE.width * 1.5 - width, 'all over')
  // The next one's too, and one over the date line.
  const next = cellRect(look, SIZE, encode(51.18, -3.6, 4))
  t.ok(near(x, next.x) && near(y, next.y))

  const pole = edgesIn({ lat: 80, lon: 0, scale: 6 }, SIZE, 2)
  const end = toScreen({ lat: 80, lon: 0, scale: 6 }, SIZE, { lat: 90, lon: 0 }).y
  t.ok(near(pole.y, end) && Math.min(...pole.y) > end - 0.01)
})

test('map: how wide an area is, which is less further north', (t) => {
  t.equal(far(widthOf('gc')), '750 km')
  t.equal(far(widthOf('gcpu')), '24 km')
  t.equal(far(widthOf('s000')), '39 km')
  t.equal(far(widthOf('gcpuvpk')), '100 m')
})

test('map: distances, and how they are said', (t) => {
  t.ok(close(apart({ lat: 0, lon: 0 }, { lat: 1, lon: 0 }), 111_320, 1))
  t.equal(far(3), '10 m')
  t.equal(far(412), '410 m')
  t.equal(far(2_430), '2.4 km')
  t.equal(far(31_400), '31 km')
})

test('map: towns are spread over what is shown, biggest first', (t) => {
  const towns = new Towns(
    b4a.from(
      [
        'A.1\tX',
        '',
        'sx2rj8u\t71306\tBig\tA.1',
        'sx2wn2r\t9232\tSmall\tA.1',
        'sx2wq4k\t1200\tTiny\tA.1',
        ''
      ].join('\n')
    )
  )
  const from = center('sx2w')
  const wide = townsIn({ ...from, scale: 200 }, SIZE, towns).map((x) => x.name)
  t.equal(wide[0], 'Big')
  t.notOk(wide.includes('Tiny'), 'a village waits for a closer look')
  const near = townsIn({ ...center('sx2wq'), scale: 4000 }, SIZE, towns)
  t.ok(near.some((x) => x.name === 'Tiny'))
})

test('map: zoomed in on a point, it stays under the finger', (t) => {
  const from = world(SIZE)
  const at = toEarth(from, SIZE, 280, 300)
  const { x, y } = toScreen(zoomedAt(from, SIZE, 280, 300, 4), SIZE, at)
  t.ok(close(x, 280, 1) && close(y, 300, 1), x + ', ' + y)
})

test('map: two fingers keep what was between them there, wherever they go', (t) => {
  for (const from of [LOOK, world(SIZE)]) {
    const at = toEarth(from, SIZE, 120, 300)
    const look = pinched(from, SIZE, { x: 120, y: 300 }, { x: 160, y: 280 }, 1.7)
    const { x, y } = toScreen(look, SIZE, at)
    t.ok(close(x, 160, 0.01) && close(y, 280, 0.01), x + ', ' + y)
  }
})

test('map: a drag from past a pole moves it no further than the finger', (t) => {
  const from = world(SIZE, { below: 190 })
  for (const y of [100, 250, 480]) {
    const look = pinched(from, SIZE, { x: 200, y }, { x: 200, y: y + 9 }, 1)
    t.ok(close((look.lat - from.lat) * from.scale, 9, 0.01), 'from ' + y)
  }
})

test('map: what was drawn is carried to where it would be drawn', (t) => {
  for (const from of [LOOK, world(SIZE)]) {
    const look = pinched(from, SIZE, { x: 120, y: 300 }, { x: 160, y: 280 }, 1.7)
    const { x, y, across, down } = carried(from, look, SIZE)
    for (const point of [
      { x: 60, y: 320 },
      { x: 300, y: 420 }
    ]) {
      const at = toScreen(look, SIZE, toEarth(from, SIZE, point.x, point.y))
      t.ok(close(x + across * point.x, at.x, 0.01) && close(y + down * point.y, at.y, 0.01))
    }
  }
})

test('map: the whole world, and its biggest towns', (t) => {
  const look = world(SIZE, { below: 190 })
  const west = toScreen(look, SIZE, { lat: 0, lon: -169 })
  const east = toScreen(look, SIZE, { lat: 0, lon: 179 })
  t.ok(west.x >= 0 && east.x <= SIZE.width, 'all of it across')
  const towns = townsIn(look, SIZE, null as never).map((t) => t.name)
  t.ok(towns.length > 100 && towns.includes('Istanbul'), 'without reading the town list')
})

test('map: a country is named once its name fits over it', (t) => {
  const at = (scale: number) =>
    countriesIn({ lat: 46, lon: 14, scale }, 9).map((country) => country.name)
  t.ok(at(12).includes('Brazil') && !at(12).includes('Slovenia'))
  t.ok(at(88).includes('Slovenia'))
})

test('map: things near each other are one, in the middle of them', (t) => {
  const at = (x: number, y = 0) => ({ x, y })
  const groups = grouped([at(0), at(100), at(10), at(20)], 30)
  t.deepStrictEqual(groups, [
    { x: 10, y: 0, of: [at(0), at(10), at(20)] },
    { x: 100, y: 0, of: [at(100)] }
  ])
  const chain = grouped([at(0), at(31), at(29), at(60)], 30)
  for (const a of chain) {
    for (const b of chain) t.ok(a === b || Math.abs(a.x - b.x) >= 30, 'none left near another')
  }
  t.equal(chain.flatMap((g) => g.of).length, 4, 'and nobody lost')
})

test('map: the scale is a round distance, as long as it is on screen', (t) => {
  t.deepStrictEqual(rule({ lat: 0, lon: 0, scale: 111.32 }), { says: '50 km', width: 50 })
  for (const scale of [1, 88, 1500, 60_000]) {
    const { width } = rule({ lat: 0, lon: 0, scale })
    t.ok(width > 30 && width <= 90, scale + ': ' + width)
  }
})
