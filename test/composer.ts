import tap from 'bare-tap'
import native from 'bare-native'
import EventEmitter from 'bare-events'
import Messenger from '../lib/messenger.ts'
import Irc from '../lib/irc.ts'
import Ui from '../lib/ui/index.ts'
import Composer from '../lib/ui/composer.ts'
import { fresh } from '../lib/setup.ts'
import { FakeStream, typing } from './helpers.ts'

const { test } = tap
const { TextInput, Window } = native

// The view that says exactly `words`.
function says(node: any, words: string): any {
  if (node.text === words) return node
  for (const child of node.children ?? []) {
    const found = says(child, words)
    if (found !== null) return found
  }
  return null
}

test('the message box on a phone: send keeps its place as it grows, and says what is left near the end', async (t) => {
  const input = new TextInput({ multiline: true })
  const composer = new Composer(
    input,
    () => {},
    () => {},
    () => {}
  )
  const window = new Window(380, 800)
  window.content(composer.root)
  window.show()
  t.teardown(() => window.hide())
  const grow = async (lines: number) => {
    input.style = { height: lines * 23 + 34 }
    composer.setRoom(lines > 1)
    composer.setClear(lines > 1)
    // A slow machine may not have laid the window out by then.
    do await new Promise((r) => setTimeout(r, 100))
    while (Number.isNaN(input.measure().width))
    return { box: composer._line.measure().height, words: input.measure().width }
  }
  composer.setSend(true, '#123456')
  t.equal(composer._disc.style.backgroundColor, '#123456', 'in the colour it was given')
  composer.setUsed(52, 2000, '#123456')
  const one = await grow(1)
  const two = await grow(2)
  const three = await grow(3)
  t.equal(two.words, one.words, 'the words are as wide on two lines')
  t.equal(three.words, one.words, 'and on three')
  t.ok(two.box <= 81 && three.box <= 104, 'no taller than its words: ' + two.box + ' ' + three.box)
  t.equal(composer._count.text, '', 'a count nobody needs yet is left out')
  t.equal(composer._used.style.flex, 0, 'and so is the line under it')

  composer.setUsed(1990, 2000, '#123456')
  t.equal(composer._count.text, '10', 'what is left, once that is little')
  t.ok(composer._used.style.flex > 0)
  composer.setUsed(2012, 2000, '#aa0000')
  t.equal(composer._count.text, '-12', 'and by how much it is too long')
  t.equal((await grow(3)).box, three.box, 'with room for it')
})

test('words in a room stay clear of the right side, translated or not', async (t) => {
  const messenger = new Messenger({ ircChannels: ['#hills'], now: typing() })
  const stream = new FakeStream()
  messenger.setIrc(new Irc(stream as never, { nick: 'ana' }))
  stream.serve(':irc.example.net 001 ana :Welcome\r\n')
  const long = 'the path over the ridge is open again and '.repeat(4).trim()
  const first = 'Пътеката е отворена'
  stream.serve(':ivo!u@h PRIVMSG #hills :' + first + '\r\n')
  stream.serve(':mila!u@h PRIVMSG #hills :' + long + '\r\n')
  const translator = Object.assign(new EventEmitter(), {
    state: 'on',
    progress: 1,
    error: null,
    want() {},
    pending: () => false,
    translation: (text: string) => (text === first ? long + '.' : null)
  })
  const ui = new Ui(messenger, {} as never, {
    compact: true,
    setup: fresh(),
    translator: translator as never
  })
  ui.setWidth(372)
  const window = new Window(372, 800)
  window.content(ui.root)
  window.show()
  t.teardown(() => window.hide())
  ui.select(messenger.contacts.get('#hills')!)
  await new Promise((r) => setTimeout(r, 500))
  const right = (words: string): number => {
    let node = says((ui as any)._thread._list.content, words)
    let x = node._layout.layout.width
    for (; node; node = node._parent) x += node._layout?.layout.left ?? 0
    return x
  }
  t.ok(right(long) <= 372 - 24, 'as it came: ' + right(long))
  t.ok(right(long + '.') <= 372 - 24, 'translated: ' + right(long + '.'))
})
