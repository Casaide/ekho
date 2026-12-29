import tap from 'bare-tap'
import Turn from '../lib/turn.ts'
import type { LinkState } from '../lib/link.ts'

const { test } = tap

// Timers a test runs by hand.
function timers() {
  const due: { fn: () => void; ms: number }[] = []
  return {
    due,
    setTimeout(fn: () => void, ms: number) {
      const t = { fn, ms }
      due.push(t)
      return t
    },
    clearTimeout(t: unknown) {
      const i = due.indexOf(t as never)
      if (i !== -1) due.splice(i, 1)
    },
    run() {
      const t = due.shift()!
      t.fn()
      return t.ms
    }
  }
}

// A link that only records what it was told.
function link() {
  return {
    state: 'off' as LinkState,
    starts: 0,
    stops: 0,
    start() {
      this.starts++
      this.state = 'connecting'
    },
    why: '',
    stop(why = '') {
      this.stops++
      this.why = why
      this.state = 'off'
    }
  }
}

function setup(opts: { others?: boolean } = {}) {
  const clock = timers()
  const irc = link()
  const world = { elsewhere: false, others: opts.others ?? true }
  const turn = new Turn(irc, {
    elsewhere: () => world.elsewhere,
    others: () => world.others,
    grace: 10_000,
    again: 3_000,
    timers: clock
  })
  return { clock, irc, world, turn }
}

test('with no linked device that could hold the nick, ours connects at once', (t) => {
  const { irc, turn } = setup({ others: false })
  turn.want(true)
  t.equal(irc.starts, 1)
})

test('with one that could, ours waits to hear from it before taking the nick', (t) => {
  const { clock, irc, world, turn } = setup()
  turn.want(true)
  t.equal(irc.starts, 0, 'not at once')
  t.equal(clock.due[0].ms, 10_000)

  world.elsewhere = true
  turn.update()
  t.equal(clock.due.length, 0, 'it has the nick: no need to wait any more')
  t.equal(irc.starts, 0, 'and ours never tries')
})

test('when nobody else says they have it in time, ours connects', (t) => {
  const { clock, irc, turn } = setup()
  turn.want(true)
  turn.update()
  t.equal(clock.due.length, 1, 'one wait, however many updates')
  clock.run()
  t.equal(irc.starts, 1)
})

test('ours trying when another device turns out to hold it stops, rather than fighting', (t) => {
  const { clock, irc, world, turn } = setup()
  turn.want(true)
  clock.run()
  irc.state = 'waiting' // refused: nick in use
  world.elsewhere = true
  turn.update()
  t.equal(irc.stops, 1)
  t.equal(irc.state, 'off')
})

test('ours already on keeps the nick', (t) => {
  const { clock, irc, world, turn } = setup()
  turn.want(true)
  clock.run()
  irc.state = 'on'
  world.elsewhere = true
  turn.update()
  t.equal(irc.stops, 0)
})

test('refused as the nick is in use, ours waits for the device that has it', (t) => {
  const { turn, irc, world, clock } = setup()
  turn.want(true)
  clock.run()
  t.equal(irc.state, 'connecting', 'nobody said they have it in time')
  turn.refused('ana is in use')
  t.equal(irc.state, 'off', 'no trying again at once')
  t.equal(irc.why, 'ana is in use')
  t.ok(turn.waiting)
  world.elsewhere = true
  turn.update()
  t.notOk(turn.waiting, 'found')
  t.equal(irc.starts, 1)

  world.elsewhere = false
  turn.update()
  clock.run()
  turn.refused('in use')
  t.equal(clock.run(), 60_000)
  t.equal(irc.starts, 3, 'never found: once more')

  world.others = false
  const { stops } = irc
  turn.refused('in use')
  t.equal(irc.stops, stops, 'with no other device it is the link’s to say')
})

test('once the other device lets go, ours waits a moment, then takes over', (t) => {
  const { clock, irc, world, turn } = setup()
  world.elsewhere = true
  turn.want(true)
  t.equal(irc.starts, 0)

  world.elsewhere = false
  turn.update()
  t.equal(irc.starts, 0, 'a moment, in case it was only a blip')
  t.equal(
    clock.due[0].ms,
    3_000,
    'a short one: it was heard from, and lines said now would be missed'
  )
  world.elsewhere = true
  turn.update()
  t.equal(clock.due.length, 0, 'it was')

  world.elsewhere = false
  turn.update()
  clock.run()
  t.equal(irc.starts, 1, 'this time it really went')
})

test('asked to connect now, it skips the wait, unless another device has the nick', (t) => {
  const { clock, irc, world, turn } = setup()
  turn.want(true)
  turn.now()
  t.equal(irc.starts, 1, 'at once')
  t.equal(clock.due.length, 0)

  irc.stop()
  world.elsewhere = true
  turn.now()
  t.equal(irc.starts, 1, 'not while another holds it')
})

test('not wanted, nothing runs', (t) => {
  const { clock, irc, turn } = setup()
  turn.want(true)
  turn.want(false)
  t.equal(clock.due.length, 0)
  t.equal(irc.stops, 1)
  turn.update()
  t.equal(irc.starts, 0)
})

test('turned off and on again, ours waits the long moment again', (t) => {
  const { clock, irc, world, turn } = setup()
  turn.want(true)
  world.elsewhere = true
  turn.update()
  world.elsewhere = false
  turn.update()
  t.equal(clock.due[0].ms, 3_000, 'short after the other let go')

  turn.want(false)
  turn.want(true)
  t.equal(clock.due.length, 1)
  t.equal(clock.due[0].ms, 10_000, 'long once it starts over')
  t.equal(irc.starts, 0)
})

test('it says when it waits to hear from the device that may hold the nick', (t) => {
  const { clock, turn } = setup()
  t.notOk(turn.waiting)
  turn.want(true)
  t.ok(turn.waiting)
  clock.run()
  t.notOk(turn.waiting)
})
