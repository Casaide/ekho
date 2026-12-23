import tap from 'bare-tap'
import Steady from '../lib/steady.ts'
import type { WayState } from '../lib/steady.ts'

const { test } = tap

// Ways a test sets, on a clock it moves, with the timer due as time passes.
function setup(ways: Record<string, WayState>, shown?: string[]) {
  let now = 1000
  let timer: { fn: () => void; at: number } | null = null
  const steady = new Steady({
    state: (way) => ways[way] ?? 'down',
    shown,
    now: () => now,
    limit: 60_000,
    grace: 10_000,
    timers: {
      setTimeout: (fn, ms) => (timer = { fn, at: now + ms }),
      clearTimeout: () => (timer = null)
    }
  })
  let changes = 0
  steady.on('change', () => changes++)
  return {
    steady,
    ways,
    changes: () => changes,
    tick(ms: number) {
      now += ms
      if (timer === null || timer.at > now) return
      const { fn } = timer
      timer = null
      fn()
    }
  }
}

test('on opening, what was on stays on until its way is up and has had a moment', (t) => {
  const { steady, ways, tick, changes } = setup({ irc: 'coming' }, ['ana'])
  t.ok(steady.shows('ana', false, ['irc']), 'before anything started')
  t.notOk(steady.shows('bo', false, ['irc']), 'never on before')

  steady.begin()
  tick(20_000)
  t.ok(steady.shows('ana', false, ['irc']), 'while it connects')

  ways.irc = 'up'
  t.ok(steady.shows('ana', false, ['irc']), 'just up: the names are still coming in')
  const before = changes()
  tick(10_000)
  t.equal(changes(), before + 1, 'says when to look again')
  t.notOk(steady.shows('ana', false, ['irc']), 'up a while, and not there')
})

test('something on shows at once, and stays through its way reconnecting', (t) => {
  const { steady, ways, tick } = setup({ irc: 'up' })
  t.ok(steady.shows('ana', true, ['irc']))
  tick(30_000)

  ways.irc = 'coming'
  steady.check()
  t.ok(steady.shows('ana', false, ['irc']))
  ways.irc = 'up'
  steady.check()
  t.ok(steady.shows('ana', true, ['irc']), 'never went off')

  // Much later it drops again: it has its full time again.
  tick(600_000)
  ways.irc = 'coming'
  steady.check()
  t.ok(steady.shows('ana', false, ['irc']))
})

test('with its ways up a while, someone leaving goes at once', (t) => {
  const { steady, tick } = setup({ irc: 'up' })
  steady.unsure('irc')
  t.ok(steady.shows('ana', true, ['irc']))
  tick(30_000)
  t.notOk(steady.shows('ana', false, ['irc']))
})

test('a way that is off, or never comes, holds nothing for long', (t) => {
  const { steady, ways, tick } = setup({ lora: 'coming', irc: 'coming' })
  t.ok(steady.shows('ana', true, ['irc']))
  t.ok(steady.shows('bo', true, ['lora']))
  t.ok(steady.shows('ana', false, ['irc']))
  ways.irc = 'down'
  t.notOk(steady.shows('ana', false, ['irc']), 'turned off, or failed')

  t.ok(steady.shows('bo', false, ['lora']))
  t.ok(steady.coming('lora'))
  tick(60_000)
  t.notOk(steady.shows('bo', false, ['lora']), 'too long')
  t.notOk(steady.coming('lora'))
})

test('what is on is kept for the next start', (t) => {
  const { steady } = setup({ irc: 'up' })
  steady.shows('ana', true, ['irc'])
  steady.shows('bo', false, ['irc'])
  t.deepStrictEqual(steady.toJSON(), ['ana'])
})

test('back on screen, what is on its way has its full time again', (t) => {
  const { steady, tick } = setup({ phone: 'coming' })
  t.ok(steady.shows('phone', true, ['phone']))
  steady.shows('phone', false, ['phone'])
  tick(59_000)
  steady.again()
  t.ok(steady.shows('phone', false, ['phone']))
  tick(30_000)
  t.ok(steady.shows('phone', false, ['phone']))
})

test('a link that just went has its moment to come back', (t) => {
  const { steady, tick } = setup({ near: 'up' })
  t.ok(steady.shows('ana', true, ['near']))
  steady.unsure('near')
  tick(60_000)
  steady.renew('near')
  t.ok(steady.shows('ana', false, ['near']))
  tick(10_000)
  t.notOk(steady.shows('ana', false, ['near']))
})

test('every way has its time from when it changed, asked about or not', (t) => {
  let now = 0
  let irc: WayState = 'up'
  const steady = new Steady({ state: () => irc, now: () => now, shown: ['ana'], ways: ['irc'] })
  t.teardown(() => steady.stop())
  steady.begin()
  now = 100_000
  irc = 'coming'
  steady.check()
  now = 160_000
  t.notOk(steady.shows('ana', false, ['irc']), 'first asked a minute after it dropped')
})
