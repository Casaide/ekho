import tap from 'bare-tap'
import b4a from 'b4a'
import relief from '../lib/relief.bin' with { type: 'binary' }
import townList from '../lib/towns.txt' with { type: 'binary' }
import Lands from '../lib/cards/lands.ts'
import Streets, { closeness, places } from '../lib/streets.ts'
import { BUILT, LAKE, STREET, readTile } from '../lib/tile.ts'
import Towns from '../lib/towns.ts'

const { test } = tap

const SIZE = { width: 390, height: 700 }
const LOOK = { lat: 41.9, lon: 12.5, scale: 30_000 }

// A tile as a server writes one, from what's on it.
type On = { layer: string; tags: Record<string, string>; type: number; lines: number[][] }

function varint(n: number): number[] {
  const bytes: number[] = []
  for (; n > 127; n = Math.floor(n / 128)) bytes.push((n % 128) + 128)
  return [...bytes, n]
}
const field = (number: number, bytes: number[]) => [
  number * 8 + 2,
  ...varint(bytes.length),
  ...bytes
]
const words = (text: string) => [...b4a.from(text)]
const signed = (n: number) => varint(n < 0 ? -n * 2 - 1 : n * 2)

function made(all: On[]): Uint8Array {
  return Uint8Array.from(
    all.flatMap(({ layer, tags, type, lines }) => {
      const pen = { x: 0, y: 0 }
      const move = ([x, y]: number[]) => {
        const by = [...signed(x - pen.x), ...signed(y - pen.y)]
        Object.assign(pen, { x, y })
        return by
      }
      const geometry = lines.flatMap((line) => {
        const points = Array.from({ length: line.length / 2 }, (_, i) => [
          line[i * 2],
          line[i * 2 + 1]
        ])
        const start = [9, ...move(points[0])]
        const on = points.slice(1).flatMap(move)
        return [
          ...start,
          ...(points.length > 1 ? [...varint((points.length - 1) * 8 + 2), ...on] : [])
        ]
      })
      const pairs = Object.keys(tags).flatMap((_, i) => [i, i])
      const feature = [...field(2, pairs), 24, type, ...field(4, geometry)]
      return field(3, [
        ...field(1, words(layer)),
        ...field(2, feature),
        ...Object.keys(tags).flatMap((key) => field(3, words(key))),
        ...Object.values(tags).flatMap((value) => field(4, field(1, words(value)))),
        ...[40, ...varint(4096)]
      ])
    })
  )
}

const TOWN = made([
  { layer: 'transportation', tags: { class: 'minor' }, type: 2, lines: [[0, 0, 900, 40]] },
  { layer: 'landuse', tags: { class: 'residential' }, type: 3, lines: [[0, 0, 100, 0, 100, 100]] },
  { layer: 'water', tags: { class: 'lake' }, type: 3, lines: [[0, 0, 50, 0, 50, 50]] },
  { layer: 'poi', tags: { class: 'bank' }, type: 1, lines: [[5, 5]] },
  {
    layer: 'place',
    tags: { class: 'village', name: 'Μύλος', name_int: 'Mylos' },
    type: 1,
    lines: [[2048, 2048]]
  }
])

function kept() {
  const files = new Map<string, { bytes: Uint8Array; at: number }>()
  return {
    files,
    save: async (name: string, bytes: Uint8Array) => files.set(name, { bytes, at: 1000 }),
    read: async (name: string) => files.get(name) ?? null
  }
}

const settled = () => new Promise((resolve) => setTimeout(resolve, 20))

test('streets: a tile is read for what the map draws, in the order it does', (t) => {
  const tile = readTile(TOWN)!
  const odd = made([{ layer: 'constructor', tags: {}, type: 1, lines: [[5, 5]] }])
  t.deepStrictEqual(readTile(odd)?.shapes, [], 'a layer by any other name is passed over')
  t.deepStrictEqual(
    tile.shapes.map(({ kind }) => kind),
    [BUILT, LAKE, STREET]
  )
  t.deepStrictEqual([...tile.shapes[2].parts[0]], [0, 0, 900, 40])
  t.equal(tile.places[0].name, 'Mylos', 'in the letters the towns are in')
  t.equal(readTile(TOWN.subarray(0, TOWN.length - 7)), null, 'one cut short is none')
})

test('streets: none from far out, then those looked at, and kept for next time', async (t) => {
  t.equal(closeness({ ...LOOK, scale: 20 }), null)
  const steps = [40, 90, 200, 400, 640].map((scale) => closeness({ ...LOOK, scale }))
  t.deepStrictEqual(steps, [5, 6, 7, 8, 9], 'a step at a time from there')
  const asked: string[] = []
  const store = kept()
  const get = async (tile: string) => {
    asked.push(tile)
    return TOWN
  }
  const streets = new Streets(get, store)
  streets.look({ ...LOOK, scale: 20 }, SIZE)
  await settled()
  t.equal(asked.length, 0)

  streets.look(LOOK, SIZE)
  await settled()
  t.ok(asked.length > 0 && asked.length < 12)
  t.ok(asked.every((tile) => tile.startsWith('14/')))
  t.equal(streets.within(LOOK, SIZE).length, asked.length)
  t.ok(places(streets.within(LOOK, SIZE)).every(({ name }) => name === 'Mylos'))

  const nowhere = async () => {
    throw new Error('no internet')
  }
  const later = new Streets(nowhere, store)
  later.look(LOOK, SIZE)
  await settled()
  t.equal(later.within(LOOK, SIZE).length, asked.length, 'with no internet')
  later.rest()
  t.equal(later.within(LOOK, SIZE).length, 0, 'nor kept in memory once nobody looks')
})

test('streets: turned off, nothing is fetched and what was kept still shows', async (t) => {
  const store = kept()
  let asked = 0
  const get = async () => {
    asked++
    return TOWN
  }
  const off = new Streets(get, store, { allowed: false })
  off.look(LOOK, SIZE)
  await settled()
  t.equal(asked, 0)
  t.equal(off.within(LOOK, SIZE).length, 0)

  off.allow(true)
  await settled()
  t.ok(asked > 0 && off.within(LOOK, SIZE).length > 0, 'turned on, they come at once')
})

test("streets: closer, a tile that isn't here yet is stood in for by the wider one", async (t) => {
  const wide = { ...LOOK, scale: 14_000 }
  const get = async (tile: string) => {
    if (tile.startsWith('14/')) throw new Error('no internet')
    return TOWN
  }
  const streets = new Streets(get, kept())
  streets.look(wide, SIZE)
  await settled()
  streets.look(LOOK, SIZE)
  await settled()
  const drawn = streets.within(LOOK, SIZE)
  t.ok(drawn.length > 0 && drawn.every(({ z }) => z < 14))
  streets.rest()
})

test('lands: a room is drawn as the land is where it is, and a country as neither', (t) => {
  const lands = new Lands(relief, new Towns(townList))
  const on = (name: string) => lands.of('room:' + name)!.things
  t.ok(on('#bansko').includes('peak'))
  t.deepStrictEqual(on('#varna'), ['boat'])
  t.ok(on('geo:sx2wn').includes('peak'))
  for (const name of ['#bulgaria', '#hiking', 'geo:sx']) {
    t.deepStrictEqual(on(name), ['firs', 'tree'], name)
  }
  t.equal(lands.of('key:00'), null, "a person's own says nothing of where they are")
})
