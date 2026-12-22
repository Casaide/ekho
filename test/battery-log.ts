import tap from 'bare-tap'
import BatteryLog from '../lib/battery-log.ts'

const { test } = tap

const MINUTE = 60_000
const at = (minutes: number, level: number | null) => ({
  level,
  plugged: level === null,
  at: minutes * MINUTE
})

test('the battery goes in the log now and then, with how fast it drains', (t) => {
  const log = new BatteryLog()
  t.equal(log.line(at(0, 90)), 'battery 90%', 'the first at once')
  t.equal(log.line(at(1, 90)), null, 'not every minute')
  t.equal(log.line(at(29, 88)), null)
  t.equal(log.line(at(31, 88)), 'battery 88%, down 2% in 31 min')
  t.equal(log.line(at(90, 84)), 'battery 84%, down 6% in 1 h 30 min', 'from the first')
})

test('plugging it in and out is said at once, and starts the count again', (t) => {
  const log = new BatteryLog()
  log.line(at(0, 40))
  t.equal(log.line(at(5, null)), 'battery plugged in')
  t.equal(log.line(at(6, null)), null)
  t.equal(log.line(at(60, 95)), 'battery 95%')
  t.equal(log.line(at(120, 90)), 'battery 90%, down 5% in 1 h 0 min')
})

test('charged while away, it counts from there; a wandering reading does not', (t) => {
  const log = new BatteryLog()
  log.line(at(0, 60))
  log.line(at(40, 55))
  t.equal(log.line(at(80, 56)), 'battery 56%, down 4% in 1 h 20 min')
  t.equal(log.line(at(400, 100)), 'battery 100%', 'charged')
  t.equal(log.line(at(460, 98)), 'battery 98%, down 2% in 1 h 0 min')
})

test('a slow charge counts too', (t) => {
  const log = new BatteryLog()
  for (let i = 0; i <= 60; i++) log.line(at(i, 40 + i))
  t.equal(log.line(at(120, 97)), 'battery 97%, down 3% in 1 h 0 min')
})
