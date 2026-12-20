import tap from 'bare-tap'
import plain from '../lib/plain.ts'

const { test } = tap

test('an error is one short line, never its stack', (t) => {
  const err = new Error('boom\nmore detail')
  err.stack = 'Error: boom\n    at x (file:///a.js:1:1)'
  const line = plain(err)
  t.equal(line, 'something went wrong: boom', 'the first line of the message')
  t.ok(!line.includes('at x'), 'no stack')
})

test('a long message is cut', (t) => {
  const line = plain(new Error('x'.repeat(500)))
  t.ok(line.length <= 140, 'at most 140 characters')
  t.ok(line.endsWith('…'), 'and says it was cut')
})

test('a Bluetooth permission refused says what to do', (t) => {
  const line = plain(
    new Error(
      'java.lang.SecurityException: Need android.permission.BLUETOOTH_ADVERTISE permission for android.content.AttributionSource@6762b0f9: AdvertiseManager'
    )
  )
  t.equal(
    line,
    "bluetooth isn't allowed: allow nearby devices in android settings, apps, ekho, permissions"
  )
})

test('anything thrown that is not an error still reads', (t) => {
  t.equal(plain('nope'), 'something went wrong: nope')
  t.equal(plain(undefined), 'something went wrong')
})
