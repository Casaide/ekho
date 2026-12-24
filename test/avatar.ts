import tap from 'bare-tap'
import native from 'bare-native'
import b4a from 'b4a'
import Messenger from '../lib/messenger.ts'
import Ui from '../lib/ui/index.ts'
import { view, avatar } from '../lib/ui/kit.ts'
import theme from '../lib/theme.ts'
import { wear } from '../lib/ui/style.ts'
import sigil, { BAR_LIGHT, COLUMNS, LIGHT, TRACK_LIGHT, bars } from '../lib/sigil.ts'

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

test('in the calm look, a signal is soft bars inside a circle, at every size', (t) => {
  const was = { theme: theme.current.theme.name, look: theme.current.look.name }
  t.teardown(() => wear(was.theme, was.look))
  wear('lumen', 'calm')
  for (const seed of ['name:ana', 'name:boris', 'room:#mesh']) {
    const lit = bars(seed)
    for (const size of [22, 32, 38, 120]) {
      const face = avatar(seed, size, { color: '#E8B04B' })
      t.equal(face.style.borderRadius, size / 2)
      const drawn = face.children.map((c: any) => c.style)
      const of = (opacity: number) => drawn.filter((s: any) => s.opacity === opacity)
      t.equal(of(TRACK_LIGHT).length, COLUMNS, 'a track for every column')
      t.equal(
        of(BAR_LIGHT).length,
        lit.filter((bar) => bar !== null).length,
        'a bar for each lit one'
      )
      const middle = size / 2 - 1
      t.ok(
        drawn.every((s: any) => {
          const r = s.width / 2
          const x = Math.abs(s.left + r - middle)
          const y = Math.max(middle - s.top, s.top + s.height - middle) - r
          return s.height >= s.width && Math.hypot(x, y) + r <= middle
        }),
        'every bar inside the circle, none squashed'
      )
      t.ok(
        drawn.every((s: any) => s.backgroundColor === '#E8B04B'),
        'in the colour given'
      )
    }
  }
})

test('a picture that won’t decode gives way to the signal', (t) => {
  const square = avatar('name:ana', 38, { picture: './docs/screenshots/demo-hut.jpg' })
  t.equal(square.children.length, 1, 'only the picture')
  square.children[0].emit('error', new Error('not a picture'))
  t.equal(square.children.length, sigil('name:ana').length)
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
