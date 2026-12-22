import tap from 'bare-tap'
import b4a from 'b4a'
import { center, encode } from 'anypath/geohash'
import Towns from '../lib/towns.ts'
import {
  apart,
  cellRect,
  far,
  fit,
  landIn,
  moved,
  toEarth,
  toScreen,
  townsIn,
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
  t.equal(look.scale, 60_000)
  for (let i = 0; i < 30; i++) look = zoomed(look, 0.5)
  t.equal(look.scale, 1)
})

test('map: a cell is drawn where its square is', (t) => {
  const cell = encode(46.36, 14.11, 5)
  const rect = cellRect(LOOK, SIZE, cell)
  t.ok(rect.x < 195 && rect.x + rect.width > 195 && rect.y < 350 && rect.y + rect.height > 350)
  t.ok(close(rect.height, (180 / 2 ** 12) * 2000), 'five letters are 12 bits of latitude')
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

test('map: the whole world, its land where it is, and its biggest towns', (t) => {
  const look = world(SIZE, { below: 190 })
  const west = toScreen(look, SIZE, { lat: 0, lon: -169 })
  const east = toScreen(look, SIZE, { lat: 0, lon: 179 })
  t.ok(west.x >= 0 && east.x <= SIZE.width, 'all of it across')

  const land = (at: { lat: number; lon: number }, from = look) => {
    const { x, y } = toScreen(from, SIZE, at)
    return landIn(from, SIZE).some(
      (r) => x >= r.x && x <= r.x + r.width && y >= r.y && y <= r.y + r.height
    )
  }
  const places = { paris: { lat: 48.8, lon: 2.3 }, tokyo: { lat: 35.7, lon: 139.6 } }
  for (const at of [...Object.values(places), { lat: -15.8, lon: -47.9 }]) t.ok(land(at))
  t.notOk(land({ lat: 35, lon: -45 }), 'the Atlantic is sea')
  t.notOk(land({ lat: -30, lon: 80 }), 'and the Indian Ocean')
  const near = { ...places.tokyo, scale: 10 }
  t.ok(land(places.tokyo, near) && !land({ lat: 35, lon: 150 }, near), 'closer in too')
  t.deepStrictEqual(landIn({ ...near, scale: 100 }, SIZE), [], 'no squares from close by')

  const towns = townsIn(look, SIZE, null as never).map((t) => t.name)
  t.ok(towns.length > 100 && towns.includes('Tokyo'), 'without reading the town list')
})
