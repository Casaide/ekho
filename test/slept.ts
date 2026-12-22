import tap from 'bare-tap'
import Slept from '../lib/slept.ts'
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

test('one still connecting is left alone', async (t) => {
  const socket = new FakeSocket(false, false)
  t.equal(await probe(socket, 20), null, 'not open: nothing to say')
  t.equal(socket.destroyed, null, 'its own connect goes on')
})
