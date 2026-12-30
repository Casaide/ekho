import tap from 'bare-tap'
import Slept from '../lib/slept.ts'
import Checks from '../lib/checks.ts'
import { whichNetwork } from '../lib/internet.ts'
import { probe } from '../lib/probe.ts'
import EventEmitter from 'bare-events'

const { test } = tap

test('notices a sleep: a tick that came long after the last', (t) => {
  const slept = new Slept({ every: 15_000, gap: 60_000, now: 0 })
  const woke: number[] = []
  slept.on('woke', (ms: number) => woke.push(ms))
  t.equal(slept.tick(15_000), false)
  t.equal(slept.tick(31_000), false, 'a little late is not asleep')
  t.equal(slept.tick(31_000 + 10 * 60_000), true)
  t.deepStrictEqual(woke, [10 * 60_000])
  t.equal(slept.tick(31_000 + 10 * 60_000 + 15_000), false, 'and awake after')
})

test('connections are checked now and then while the phone is awake', (t) => {
  const checks = new Checks(() => 'wlan0', { most: 300_000, now: 0 })
  const due: string[] = []
  checks.on('due', (why: string) => due.push(why))
  for (let now = 5_000; now < 300_000; now += 5_000) checks.tick(now)
  t.deepStrictEqual(due, [])
  checks.tick(300_000)
  t.deepStrictEqual(due, ['a while'])
  checks.tick(305_000)
  t.equal(due.length, 1, 'and not again until later')
  checks.tick(-600_000)
  t.equal(due.length, 2, 'nor held up by a clock set back')
})

test('and at once when it changes network', (t) => {
  let wifi = true
  const read = () => {
    const address = { address: '192.168.1.5', internal: false }
    const mobile = { address: '10.40.0.9', internal: false }
    return wifi ? { wlan0: [address], rmnet0: [mobile] } : { rmnet0: [mobile] }
  }
  const checks = new Checks(() => whichNetwork(read), { now: 0 })
  const due: string[] = []
  let moved = 0
  checks.on('due', (why: string) => due.push(why))
  checks.on('moved', () => moved++)
  checks.tick(5_000)
  t.deepStrictEqual(due, [])
  wifi = false
  checks.tick(10_000)
  t.deepStrictEqual(due, ['a change of network'])
  t.equal(moved, 1)
  checks.tick(15_000)
  t.equal(due.length, 1)
})

class FakeSocket extends EventEmitter {
  pings: number
  destroyed: Error | null
  answer: boolean
  connected: boolean

  constructor(answer: boolean, connected = true) {
    super()
    this.pings = 0
    this.destroyed = null
    this.answer = answer
    this.connected = connected
  }

  ping() {
    if (!this.connected) throw new Error('NOT_CONNECTED')
    this.pings++
    if (this.answer) queueMicrotask(() => this.emit('pong'))
  }

  destroy(err?: Error) {
    this.destroyed = err ?? new Error('destroyed')
    queueMicrotask(() => this.emit('close'))
  }
}

test('a connection that answers is kept', async (t) => {
  const socket = new FakeSocket(true)
  t.equal(await probe(socket, 50), true)
  t.equal(socket.pings, 1)
  t.equal(socket.destroyed, null)
})

test('one that does not answer is ended, so it connects again', async (t) => {
  const socket = new FakeSocket(false)
  t.equal(await probe(socket, 20), false)
  t.ok(socket.destroyed !== null)
})

test('and is said once it has closed, so it can be taken up at once', async (t) => {
  const socket = new FakeSocket(false)
  let closed = false
  socket.on('close', () => (closed = true))
  t.equal(await probe(socket, 20), false)
  t.ok(closed)
})

test('one still connecting is left alone', async (t) => {
  const socket = new FakeSocket(false, false)
  t.equal(await probe(socket, 20), null, 'not open: nothing to say')
  t.equal(socket.destroyed, null, 'its own connect goes on')
})
