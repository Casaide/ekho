import tap from 'bare-tap'
import safetyCatch from 'safety-catch'

const { test } = tap

// What console.warn is given while `fn` runs.
function warned(fn: () => void): unknown[][] {
  const { warn } = console
  const said: unknown[][] = []
  console.warn = (...args: unknown[]) => void said.push(args)
  try {
    fn()
  } finally {
    console.warn = warn
  }
  return said
}

test('an error a library caught is logged, not thrown, and never fills the log', (t) => {
  const err = new RangeError('too far')
  t.deepStrictEqual(
    warned(() => safetyCatch(err)),
    [['a library recovered from:', err]]
  )
  t.deepStrictEqual(
    warned(() => safetyCatch(new Error('hung up'))),
    [],
    'one that is ordinary is passed over'
  )
  const said = warned(() => {
    for (let i = 0; i < 100; i++) safetyCatch(err)
  })
  t.equal(said.length < 100, true)
})
