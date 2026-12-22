import tap from 'bare-tap'
import fs from 'bare-fs'
import os from 'bare-os'
import path from 'bare-path'
import outlines from '../lib/outlines.bin' with { type: 'binary' }
import Ground from '../lib/ground.ts'
import GroundFile from '../lib/ground-file.ts'
import { center, encode } from 'anypath/geohash'
import { tall, toScreen, wide, world } from '../lib/map.ts'
import type { Look } from '../lib/map.ts'

const { test } = tap

const SIZE = { width: 390, height: 700 }
const PAINTS = {
  ground: '#000000',
  land: '#0000ff',
  border: '#ff0000',
  coast: '#00ff00',
  town: '#ffffff',
  grid: '#ff00ff'
}
const ground = new Ground(outlines)

// The colour in the middle of the screen, or `dx`, `dy` from it.
function at(look: Look, dx = 0, dy = 0, opts = {}): string {
  const { image, width, height } = ground.draw(look, SIZE, PAINTS, opts)
  const data = new DataView(image.buffer, image.byteOffset, image.byteLength)
  const pixel = image[data.getUint32(10, true) + (height / 2 + dy) * width + width / 2 + dx]
  return [2, 1, 0].map((c) => image[54 + pixel * 4 + c].toString(16).padStart(2, '0')).join('')
}

const [SEA, LAND] = ['000000', '0000ff']
const PLACES: [string, number, number, string][] = [
  ['the middle of France', 46.6, 2.5, LAND],
  ['the Adriatic', 43.2, 15.2, SEA],
  ['Bosnia', 44.2, 17.8, LAND],
  ['Brazil', -10, -52, LAND],
  ['the Atlantic', 35, -45, SEA],
  ['the Indian Ocean', -30, 80, SEA],
  ['the far end of Siberia, over the date line', 67, -177, LAND],
  ['Siberia, before it', 67, 176, LAND],
  ['Fiji', -17.8, 178, LAND],
  ['the sea by it', -20, -179.9, SEA],
  ['Antarctica', -80, 100, LAND],
  ['Antarctica, near the pole', -87, 20, LAND],
  ['the Arctic', 84, 0, SEA]
]

test('ground: land is land and sea is sea, from far and near', (t) => {
  for (const [name, lat, lon, expected] of PLACES) {
    for (const scale of [10, 60, 2000]) t.equal(at({ lat, lon, scale }), expected, name)
  }
})

test('ground: land that runs off the edge is still land', (t) => {
  const france = { lat: 46.6, lon: 2.5 }
  // Looked at from either side, so it's near an edge, and from above.
  for (const [lat, lon] of [
    [46.6, -4],
    [46.6, 8.5],
    [51, 2.5],
    [43, 2.5]
  ]) {
    const look = { lat, lon, scale: 60 }
    const { x, y } = toScreen(look, SIZE, france)
    t.equal(at(look, Math.round(x - SIZE.width / 2), Math.round(y - SIZE.height / 2)), LAND)
  }
})

test('ground: faint lines between the areas inside one, and an edge where it ends', (t) => {
  // In the middle of France: a province's south west corner, 4 letters, with
  // cities of 5 inside it.
  const within = encode(46.6, 2.5, 4)
  const { lat, lon } = center(within)
  const corner = { lat: lat - tall(4) / 2, lon: lon - wide(4) / 2, scale: 2000 }
  const grid = { length: 5, within }
  const off = at(corner, 0, 0)
  t.equal(off, LAND, 'none unless asked for')
  const edge = at(corner, 40, 0, { grid })
  t.equal(at(corner, 0, -40, { grid }), edge)
  t.equal(at(corner, -40, 0, { grid }), LAND, 'it ends there')
  t.equal(at(corner, 0, 40, { grid }), LAND)

  const inside = { ...corner, lat: corner.lat + tall(5), lon: corner.lon + wide(5) }
  const faint = at(inside, 40, 0, { grid })
  t.ok(faint !== LAND && faint !== edge)
  t.equal(at(inside, 0, -40, { grid }), faint)
  t.equal(at(inside, 40, -40, { grid }), LAND)

  // Where people live it goes over the tint, still fainter than the edge.
  const towns = [{ lat: inside.lat, lon: inside.lon, about: 0.1 }]
  const over = at(inside, 40, 0, { grid, towns })
  t.ok(over !== faint && over !== at(inside, 40, -40, { grid, towns }))

  const outside = { ...corner, lon: corner.lon - wide(5) }
  t.equal(at(outside, 0, -40, { grid }), LAND, 'none outside')
})

test('ground: coast between land and sea, borders between countries', (t) => {
  const { image, width } = ground.draw({ lat: 45.7, lon: 13.6, scale: 88 }, SIZE, PAINTS)
  const kinds = new Set<number>()
  for (const pixel of image.subarray(image.byteLength - width * 1400)) kinds.add(pixel & 112)
  t.ok(kinds.has(16) && kinds.has(32))
  const far = ground.draw(world(SIZE), SIZE, PAINTS).image
  t.notOk(
    far.subarray(1078).some((pixel) => (pixel & 112) === 32),
    'none from far out'
  )
})

test('ground: where people live is tinted', (t) => {
  const look = { lat: 46.6, lon: 2.5, scale: 1500 }
  const towns = [{ lat: 46.6, lon: 2.5, about: 0.01 }]
  t.notEqual(at(look, 0, 0, { towns }), LAND)
  t.equal(at(look, 40, 0, { towns }), LAND)

  const sea = { lat: 43.2, lon: 15.2, scale: 1500 }
  const wide = [{ lat: 43.2, lon: 15.2, about: 0.01 }]
  t.equal(at(sea, 0, 0, { towns: wide }), SEA, 'never the sea')
})

test('ground: a file to show, never the one showing', (t) => {
  const dir = path.join(os.tmpdir(), 'ekho-ground-' + Date.now())
  t.teardown(() => fs.rmSync(dir, { recursive: true, force: true }))
  const file = new GroundFile(ground, dir)
  const one = file.draw(world(SIZE), SIZE, PAINTS, [])!
  const two = file.draw(world(SIZE), SIZE, PAINTS, [])!
  t.notEqual(one.source, two.source)
  t.ok(Math.abs(one.width - SIZE.width * 2) < 4 && one.height === SIZE.height * 2)
  t.equal(b(fs.readFileSync(one.source) as Uint8Array), 'BM')

  const nowhere = new GroundFile(ground, path.join(one.source, 'inside-a-file'))
  t.equal(nowhere.draw(world(SIZE), SIZE, PAINTS, []), null, 'nowhere to write it: no background')

  const broken = new GroundFile(new Ground(new Uint8Array(0)), dir)
  t.equal(broken.draw(world(SIZE), SIZE, PAINTS, []), null, 'outlines that are no good: none')
})

function b(file: Uint8Array): string {
  return String.fromCharCode(file[0], file[1])
}
