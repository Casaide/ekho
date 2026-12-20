import tap from 'bare-tap'
import Heard from '../lib/heard.ts'
import { clock } from './helpers.ts'

const { test } = tap

test('a node heard inside the window counts', (t) => {
  const c = clock()
  const heard = new Heard({ window: 60_000, now: c.now })

  t.equal(heard.any(), false, 'nothing heard yet')

  heard.mark('!a7c3e91f')
  c.tick(30_000)

  t.equal(heard.recent('!a7c3e91f'), true)
  t.equal(heard.count(), 1)
  t.equal(heard.any(), true)
})

test('a node drops out once the window passes', (t) => {
  const c = clock()
  const heard = new Heard({ window: 60_000, now: c.now })

  heard.mark('!a7c3e91f')
  c.tick(60_001)

  t.equal(heard.recent('!a7c3e91f'), false)
  t.equal(heard.any(), false)
  t.equal(heard.since('!5d02b7aa'), Infinity, 'never heard')
})

test('times saved last run come back if they are inside the window', (t) => {
  const c = clock()
  const before = new Heard({ window: 60_000, now: c.now })
  before.mark('!a7c3e91f')
  c.tick(50_000)
  before.mark('!5d02b7aa')
  c.tick(20_000)

  const after = new Heard({ window: 60_000, now: c.now })
  after.load(JSON.parse(JSON.stringify(before)))

  t.equal(after.recent('!5d02b7aa'), true)
  t.equal(after.since('!5d02b7aa'), 20_000)
  t.equal(after.since('!a7c3e91f'), Infinity, 'one heard too long ago is let go')
})

test('a saved time ahead of the clock counts as now, and still expires', (t) => {
  const c = clock()
  const heard = new Heard({ window: 60_000, now: c.now })

  heard.load({ '!a7c3e91f': c.now() + 3_600_000 })

  t.equal(heard.since('!a7c3e91f'), 0)
  c.tick(60_001)
  t.equal(heard.recent('!a7c3e91f'), false)
})
