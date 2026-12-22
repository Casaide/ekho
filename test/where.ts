import tap from 'bare-tap'
import Where, { spotOf } from '../lib/where.ts'
import { fromRadio, position } from './helpers.ts'

const { test } = tap

const NOW = 1_800_000_000_000
const spot = (at: number, lat = 46.36123456) => ({ lat, lon: 14.11, about: 0, at })

test('where: a radio with no fix, or off the earth, is nowhere', (t) => {
  t.equal(spotOf(fromRadio.position(7, position(0, 0)), NOW), null)
  t.equal(spotOf(fromRadio.position(7, position(95, 14)), NOW), null)
  t.equal(spotOf(fromRadio.telemetry(7, 50), NOW), null)
})

test('where: a time still to come is now', (t) => {
  const said = spotOf(fromRadio.node(7, 'x', null, position(46, 14, 2_000_000_000)), NOW)!
  t.equal(said.spot.at, NOW)
})

test("where: the newest is kept, and the radio's old list doesn't undo it", (t) => {
  const where = new Where()
  let changes = 0
  where.on('change', () => changes++)
  where.set('!a', spot(2000, 46))
  where.set('!a', spot(1000, 47))
  t.equal(where.spots.get('!a')!.lat, 46)
  where.set('!a', spot(3000, 48))
  t.equal(where.spots.get('!a')!.lat, 48)
  t.equal(changes, 2)

  where.set('!b', { ...spot(1), name: 'Ridge' })
  where.set('!b', spot(2))
  t.equal(where.spots.get('!b')!.name, 'Ridge', 'its name stays')
})

test('where: only so many are kept, the oldest goes', (t) => {
  const where = new Where()
  for (let i = 0; i < 501; i++) where.set('!' + i, spot(i + 1))
  t.equal(where.spots.size, 500)
  t.notOk(where.spots.has('!0'))
})

test('where: saved and loaded, and one that makes no sense is left out', (t) => {
  const where = new Where()
  where.own = '!me'
  where.set('!a', spot(5000))
  const saved = JSON.parse(JSON.stringify(where))
  t.deepStrictEqual(new Where(saved).spots.get('!a'), spot(5000))
  t.equal(new Where(saved).own, '!me')
  const odd = { '!a': spot(1), '!b': { lat: 'north' }, '!c': null, '!d': spot(1, 200) }
  t.deepStrictEqual([...new Where({ spots: odd } as never).spots.keys()], ['!a'])
})

test("where: another device gets the newest, and small wobbles aren't news", (t) => {
  const phone = new Where()
  phone.set('!a', spot(NOW))
  const before = JSON.stringify(phone.shared())
  phone.set('!a', spot(NOW + 60_000, 46.36123999))
  t.equal(JSON.stringify(phone.shared()), before)
  for (let i = 0; i < 120; i++) phone.set('!' + i, spot(i))
  t.equal(Object.keys(phone.shared()).length, 100)

  const mac = new Where()
  mac.set('!gone', spot(1))
  mac.load(phone.shared())
  t.equal(mac.spots.get('!a')!.lat, 46.3612)
  t.notOk(mac.spots.has('!gone'))
})
