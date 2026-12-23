import tap from 'bare-tap'
import EventEmitter from 'bare-events'
import Strangers from '../lib/strangers.ts'

const { test } = tap

class FakeConnection extends EventEmitter {
  rawStream = new EventEmitter()
  destroyed = false

  destroy() {
    this.destroyed = true
    this.emit('close')
  }

  receives(bytes: number) {
    this.rawStream.emit('data', new Uint8Array(bytes))
  }
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

test('a few strangers at once, and room again once one goes', (t) => {
  const strangers = new Strangers({ max: 2 })
  const [a, b, c, d] = Array.from({ length: 4 }, () => new FakeConnection())
  for (const conn of [a, b, c]) strangers.add(conn)
  t.deepStrictEqual([a.destroyed, b.destroyed, c.destroyed], [false, false, true])
  a.destroy()
  strangers.add(d)
  t.notOk(d.destroyed)
  strangers.clear()
  t.ok(b.destroyed && d.destroyed, 'all go when nobody new is expected')
})

test('a stranger sends little', (t) => {
  const strangers = new Strangers({ bytes: 100 })
  const conn = new FakeConnection()
  strangers.add(conn)
  conn.receives(60)
  conn.receives(40)
  t.notOk(conn.destroyed)
  conn.receives(1)
  t.ok(conn.destroyed)
})

test('a stranger has a moment, and whoever is known by then stays', async (t) => {
  const strangers = new Strangers({ time: 30, bytes: 100 })
  const known = new FakeConnection()
  const unknown = new FakeConnection()
  strangers.add(known)
  strangers.add(unknown)
  strangers.delete(known)
  known.receives(1000)
  await wait(60)
  t.notOk(known.destroyed)
  t.ok(unknown.destroyed)
})
