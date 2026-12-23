import tap from 'bare-tap'
import LetGo, { collect } from '../lib/ui/let-go.ts'

const { test } = tap

test('let go: a collection is asked for each time enough was made', (t) => {
  let asked = 0
  const letGo = new LetGo({ many: 100, collect: () => asked++ })
  for (let i = 0; i < 9; i++) letGo.add(10)
  t.equal(asked, 0)
  letGo.add(10)
  t.equal(asked, 1)
  for (let i = 0; i < 10; i++) letGo.add(10)
  t.equal(asked, 2, 'counted from the last one')
})

test('let go: what nothing holds any more is collected soon after', async (t) => {
  let gone = 0
  const registry = new FinalizationRegistry(() => gone++)
  const make = () => {
    for (let i = 0; i < 1000; i++) registry.register({ i }, i)
  }
  make()
  for (let tries = 0; tries < 20 && gone < 1000; tries++) {
    collect()
    await new Promise((resolve) => setTimeout(resolve, 50))
  }
  t.equal(gone, 1000)
})
