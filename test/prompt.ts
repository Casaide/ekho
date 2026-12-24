import tap from 'bare-tap'
import prompt from '../lib/ndk/prompt.ts'

const { test } = tap

test('each event wakes ekho after it, those together once', (t) => {
  const happened: string[] = []
  class Native {
    _dispatch(name: string, x: number) {
      happened.push(name + x)
      if (name === 'bad') throw new Error('bad')
    }
  }
  let done = () => {}
  prompt(Native, (woken) => {
    happened.push('poke')
    done = woken
  })
  const view = new Native()

  view._dispatch('down', 1)
  t.deepStrictEqual(happened.splice(0), ['down1', 'poke'], 'after what it does')
  view._dispatch('move', 2)
  new Native()._dispatch('move', 3)
  t.deepStrictEqual(happened.splice(0), ['move2', 'move3'], 'already on its way')
  done()
  t.throws(() => view._dispatch('bad', 4))
  t.deepStrictEqual(happened.splice(0), ['bad4', 'poke'], 'also after one that fails')
})
