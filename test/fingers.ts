import tap from 'bare-tap'
import Fingers from '../lib/fingers.ts'

const { test } = tap

test('fingers: one drags, two zoom about the middle of them', (t) => {
  const fingers = new Fingers()
  fingers.down(0, 100, 100)
  fingers.move(0, 130, 90)
  t.deepStrictEqual(fingers.shift(), { from: { x: 100, y: 100 }, to: { x: 130, y: 90 }, by: 1 })

  fingers.down(1, 230, 90)
  t.deepStrictEqual(
    fingers.shift(),
    { from: { x: 180, y: 90 }, to: { x: 180, y: 90 }, by: 1 },
    'another finger moves nothing'
  )
  fingers.move(0, 80, 90)
  fingers.move(1, 280, 90)
  t.deepStrictEqual(fingers.shift(), { from: { x: 180, y: 90 }, to: { x: 180, y: 90 }, by: 2 })
})

test('fingers: lifting one of two moves nothing, and the other drags on', (t) => {
  const fingers = new Fingers()
  fingers.down(0, 100, 100)
  fingers.down(1, 200, 100)
  fingers.move(1, 300, 100)
  t.ok(fingers.up(0))
  t.equal(fingers.count, 1)
  t.deepStrictEqual(fingers.shift(), { from: { x: 300, y: 100 }, to: { x: 300, y: 100 }, by: 1 })
  fingers.move(1, 310, 100)
  t.deepStrictEqual(fingers.shift().to, { x: 310, y: 100 })
  t.notOk(fingers.move(0, 1, 1), 'one that lifted is no longer followed')
})

test('fingers: one that lands again was never seen to lift, so it starts over', (t) => {
  const fingers = new Fingers()
  fingers.down(0, 10, 10)
  fingers.down(1, 50, 10)
  fingers.down(0, 20, 20)
  t.equal(fingers.count, 1)
})
