import tap from 'bare-tap'
import native from 'bare-native'
import b4a from 'b4a'
import Messenger from '../lib/messenger.ts'
import Ui from '../lib/ui/index.ts'
import { view, avatar } from '../lib/ui/kit.ts'
import sigil, { LIGHT } from '../lib/sigil.ts'

const { test } = tap
const { Window } = native

// The actions the screens call, none of them used here.
const actions = {} as never

test('without a picture, a square shows its signal in the colour given', (t) => {
  const window = new Window(200, 200)
  const square = avatar('key:7f3ac21e9b', 38, { color: '#E8B04B' })
  window.content(view({}, [square]))
  window.show()
  t.teardown(() => window.hide())

  const cells = square.children
  const lit = sigil('key:7f3ac21e9b')
  t.equal(cells.length, lit.length, 'a cell for every place on the grid')
  t.ok(
    cells.every((c: any) => c.style.backgroundColor === '#E8B04B'),
    'all in the colour given'
  )
  t.ok(
    cells.every((c: any, i: number) => c.style.opacity === (lit[i] > 0 ? LIGHT[lit[i]] : 0.07)),
    'lit at the logo’s steps over a faint grid'
  )
  t.ok(
    cells.every(
      (c: any) => c.style.left + c.style.width <= 37 && c.style.top + c.style.height <= 37
    ),
    'every cell inside the border'
  )
})

test('your own signal is drawn from your phone’s key once it has one', (t) => {
  const messenger = new Messenger({})
  const ui = new Ui(messenger, actions)
  const window = new Window(380, 800)
  window.content(ui.root)
  window.show()
  t.teardown(() => window.hide())

  const before = ui.ownSeed()
  messenger.setKeys({
    nostr: null,
    ble: { publicKey: b4a.alloc(32, 7) },
    irc: null
  } as never)
  t.equal(ui.ownSeed(), 'key:' + '07'.repeat(32), 'drawn from your phone’s key once it has one')
  t.notEqual(ui.ownSeed(), before)
})
