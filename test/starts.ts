import tap from 'bare-tap'
import Starts from '../lib/starts.ts'

const { test } = tap

test('a feature that starts gives what it made', (t) => {
  const starts = new Starts()
  t.equal(
    starts.run('radio', () => 42, null),
    42
  )
  t.deepStrictEqual(starts.failed, [])
})

test('a feature that throws gives its fallback, and says which and why', (t) => {
  const starts = new Starts()
  const said: string[] = []
  starts.on('failed', (name: string, error: string) => said.push(name + ': ' + error))

  const made = starts.run(
    'bluetooth',
    () => {
      throw new Error('no adapter')
    },
    null
  )

  t.equal(made, null)
  t.deepStrictEqual(starts.failed, [{ name: 'bluetooth', error: 'no adapter' }])
  t.deepStrictEqual(said, ['bluetooth: no adapter'])
  t.equal(starts.message(), "bluetooth didn't start: no adapter")
})

test('an async feature that rejects gives its fallback', async (t) => {
  const starts = new Starts()
  const made = await starts.wait(
    'notifications',
    async () => {
      throw new Error('addon missing')
    },
    'none'
  )
  t.equal(made, 'none')
  t.equal(starts.message(), "notifications didn't start: addon missing")
})

test('several failures are said together', (t) => {
  const starts = new Starts()
  starts.run(
    'nostr',
    () => {
      throw new Error('bad key')
    },
    null
  )
  starts.run(
    'places',
    () => {
      throw 'odd'
    },
    null
  )
  t.equal(starts.message(), "nostr didn't start: bad key\nplaces didn't start: odd")
})

test('a listener that throws on a failure does not undo the isolation', (t) => {
  const starts = new Starts()
  starts.on('failed', () => {
    throw new Error('no banner yet')
  })
  const made = starts.run(
    'places',
    () => {
      throw new Error('bad cell')
    },
    'off'
  )
  t.equal(made, 'off')
})

test('the banner says each failure in a line, never a stack', (t) => {
  const starts = new Starts()
  starts.run(
    'bluetooth',
    () => {
      throw new Error('no adapter\n    at x (file:///a.js:1:1)')
    },
    null
  )
  t.equal(starts.message(), "bluetooth didn't start: no adapter")
  t.equal(
    starts.failed[0].error,
    'no adapter\n    at x (file:///a.js:1:1)',
    'all of it for the log'
  )
})
