import tap from 'bare-tap'
import native from 'bare-native'
import b4a from 'b4a'
import Messenger from '../lib/messenger.ts'
import Ui from '../lib/ui/index.ts'
import Cards from '../lib/cards/pictures.ts'
import theme from '../lib/theme.ts'
import { quiet } from '../lib/cards/draw.ts'
import traits from '../lib/cards/traits.ts'
import { avatar, setPictures } from '../lib/ui/kit.ts'
import letters from '../lib/cards/letters.bin' with { type: 'binary' }
import os from 'bare-os'
import path from 'bare-path'

const { test } = tap
const { Window } = native

// The actions the screens call, none of them used here.
const actions = { wore: () => {} } as never

test('without a picture, a face is their card’s own drawing, the same each time', (t) => {
  setPictures(new Cards(path.join(os.tmpdir(), 'ekho-cards-' + Date.now()), letters))
  t.teardown(() => setPictures(null))
  const source = (seed: string) => avatar(seed, 52).children[0].source
  t.equal(source('name:ana'), source('name:ana'))
  t.notEqual(source('name:ana'), source('name:boris'))
  t.notEqual(source('name:ana'), avatar('name:ana', 52, { mast: true }).children[0].source)
})

test('a picture that won’t decode gives way to the drawing', (t) => {
  const square = avatar('name:ana', 52, { picture: './docs/screenshots/demo-hut.jpg' })
  const [picture] = square.children
  picture.emit('error', new Error('not a picture'))
  t.equal(square.children.length, 1)
  t.equal(square.children[0].source, avatar('name:ana', 52).children[0].source)
})

test('your own card is drawn from your phone’s key once it has one', (t) => {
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

test('a card in a list is quieter than the card itself, by day and by night', (t) => {
  const { paper } = traits('name:ana')
  const day = quiet(paper, false)
  const night = quiet(paper, true)
  t.notEqual(day.join(), paper.join())
  t.notEqual(night.join(), day.join())
  t.equal(avatar('name:ana', 52).style.backgroundColor, quiet(paper, theme.current.night)[0])
})

test('chats has no landscape behind its rows, and its first day does', (t) => {
  const messenger = new Messenger({})
  const ui = new Ui(messenger, actions, { compact: true })
  const window = new Window(380, 800)
  window.content(ui.root)
  window.show()
  t.teardown(() => window.hide())
  t.equal(ui._scene.style.opacity, 1)
  messenger.addByKey('ab'.repeat(32), 'ana')
  ui.render()
  t.equal(ui._scene.style.opacity, 0)
})
