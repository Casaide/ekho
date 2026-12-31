import tap from 'bare-tap'
import native from 'bare-native'
import EventEmitter from 'bare-events'
import Messenger from '../lib/messenger.ts'
import Irc from '../lib/irc.ts'
import Ui from '../lib/ui/index.ts'
import { fresh } from '../lib/setup.ts'
import { FakeNostr, FakeRadio, FakeStream, texts } from './helpers.ts'

const { test } = tap
const { Window } = native

// A reader scrolled up in a chat stays there, whatever comes in below.
test('scrolled up, a message in is counted on the arrow, not gone to', async (t) => {
  const { ui, thread, says, laid } = await reading(t)
  thread._list.contentOffset = { y: 400 }
  await wait(300)
  // Further down by now: earlier ones came in above.
  const up = thread._list.contentOffset.y
  t.ok(shows(thread), 'an arrow to the latest')
  t.equal(thread._arrow.count, 0)

  says('the hut is open')
  says('come up')
  await laid()
  t.equal(thread._list.contentOffset.y, up, 'still reading there')
  t.equal(thread._arrow.count, 2)

  thread.toEnd()
  await laid()
  t.ok(thread._list.contentOffset.y > 400, 'to the latest')
  t.notOk(shows(thread))

  says('and bring bread')
  await laid()
  t.ok(atEnd(thread), 'there already, it follows')
  t.notOk(shows(thread))
  thread._list.contentOffset = { y: 400 }
  await wait(300)
  t.equal(thread._arrow.count, 0, 'those were seen')
  ui.render()
})

test('scrolled up in a busy channel, only so much is drawn, and the rest once gone to', async (t) => {
  const { ui, thread, says, laid } = await reading(t)
  thread._list.contentOffset = { y: 400 }
  await wait(300)
  const up = thread._list.contentOffset.y
  const held = thread._reading(up).id
  for (let i = 0; i < 400; i++) says('busy ' + i)
  ui.render()
  await laid()
  t.ok(thread._views.size <= 200, thread._views.size + ' drawn')
  t.equal(thread._arrow.count, 400, 'all counted')
  t.ok(thread._views.has(held), 'what was being read is still there')
  t.equal(thread._list.contentOffset.y, up)

  const drawn = [...thread._views.keys()].at(-1)
  thread._list.contentOffset = { y: thread._reach() }
  await wait(300)
  await laid()
  t.ok(
    [...thread._views.keys()].indexOf(drawn) < thread._views.size - 1,
    'at the end of those, the next ones'
  )
  t.ok(thread._views.has(drawn), 'below the one read')
  t.ok(shows(thread), 'and still not the latest')

  thread.toEnd()
  await laid()
  t.ok(atEnd(thread))
  t.notOk(shows(thread))
  t.ok(texts(thread._list.content).includes('busy 399'))
  says('and one more')
  await laid()
  t.ok(thread._views.size <= 40, 'no more than a page at the end')
})

test('with more below than is drawn, muting who wrote there leaves the reader where they are', async (t) => {
  const { ui, messenger, hills, thread, says, laid } = await reading(t)
  thread._list.contentOffset = { y: 400 }
  await wait(300)
  // Earlier ones come in above by then, and the list settles after.
  const settled = () => thread._views.size > 40 && thread._anchor === null
  for (let i = 0; i < 100 && !settled(); i++) await wait(50)
  const at = thread._reading(400).id
  says('the last one drawn', 'petar')
  ui.render()
  for (let i = 0; i < 400; i++) says('busy ' + i, i % 2 === 0 ? 'petar' : 'lena')
  ui.render()
  await laid()
  t.equal(thread._arrow.count, 401)
  const last = messenger.thread(hills).find((m) => m.id === thread._held)!
  t.equal(last.text, 'the last one drawn')
  messenger.mute(last)
  ui.render()
  await laid()
  t.ok(thread._views.has(at))
  t.equal(thread._arrow.count, 200, 'without theirs')
  const shown = texts(thread._list.content)
  t.notOk(/hidden/.test(shown[0] + shown[1]), 'hidden lines from below are not at the top')

  for (let i = 0; i < 20 && shows(thread); i++) {
    thread._list.contentOffset = { y: thread._reach() }
    await laid()
  }
  t.notOk(shows(thread), 'read down to the latest')
  t.equal(thread._held, null)
})

test('the arrow is out of the way while a message is open', async (t) => {
  const { ui, messenger, thread, laid, hills } = await reading(t)
  thread._list.contentOffset = { y: 400 }
  await wait(300)
  t.ok(shows(thread), 'scrolled up, it shows')
  const lines = messenger.thread(hills)
  ui._thread._toggle(lines[lines.length - 1])
  t.notOk(shows(thread), 'gone with one open')
  ui._thread._toggle(lines[lines.length - 1])
  t.ok(shows(thread), 'back once it is put away')
})

test('a chat emptied while the reader was up in it is at its end again', async (t) => {
  const { ui, messenger, hills, thread, says, laid } = await reading(t)
  thread._list.contentOffset = { y: 400 }
  await wait(300)
  t.ok(shows(thread))
  ui.toggleInfo()
  await wait(50)
  ;(messenger as any)._threads.set(hills.id, [])
  says('the hut is open')
  ui.goBack()
  await laid()
  t.notOk(shows(thread))
})

test('all that was drawn gone, those below are still counted', async (t) => {
  const { ui, messenger, hills, thread, says, laid } = await reading(t)
  thread._list.contentOffset = { y: 400 }
  await wait(300)
  for (let i = 0; i < 400; i++) says('busy ' + i)
  ui.render()
  await laid()
  ;(messenger as any)._threads.set(hills.id, messenger.thread(hills).slice(-300))
  ui.render()
  await laid()
  t.equal(thread._arrow.count, 260)
  t.ok(texts(thread._list.content).includes('busy 100'), 'from the oldest left')
})

test('sending goes to the end, from wherever the reader was', async (t) => {
  const { thread, laid } = await reading(t)
  thread._list.contentOffset = { y: 400 }
  await wait(300)
  thread._input.value = 'on my way'
  thread._send()
  await laid()
  t.ok(atEnd(thread))
  t.notOk(shows(thread))
})

test('back from another screen, a chat is where it was left', async (t) => {
  const { ui, thread, laid, says, hills } = await reading(t)
  thread._list.contentOffset = { y: 400 }
  await wait(300)
  // Earlier ones come in above by then, and the list settles after.
  const settled = () => thread._views.size > 40 && thread._anchor === null
  for (let i = 0; i < 100 && !settled(); i++) await wait(50)
  const at = thread._reading(thread._list.contentOffset.y)
  ui.toggleInfo()
  await wait(50)
  // As Android has a list taken off the screen and put back.
  thread._list.contentOffset = { y: 0 }
  says('the hut is open')
  ui.goBack()
  await laid()
  t.equal(ui.page, 'thread')
  // By the message: what's above it may still be laid out.
  const now = () => thread._reading(thread._list.contentOffset.y)
  const there = () => now().id === at.id && Math.abs(now().from - at.from) < 2
  for (let i = 0; i < 100 && !there(); i++) await wait(50)
  t.ok(there(), 'where it was')

  ui.goBack()
  says('come up')
  ui.goTo(hills)
  await laid()
  await laid()
  t.ok(atEnd(thread), 'opened again, it starts at the latest')
})

test('left at the end, a chat is still there on coming back', async (t) => {
  const { ui, thread, laid } = await reading(t)
  ui.toggleInfo()
  await wait(50)
  thread._list.contentOffset = { y: 0 }
  ui.goBack()
  await laid()
  t.ok(atEnd(thread))
  t.notOk(shows(thread))
})

test('in a channel a reaction says who; a translated line shows its original on a tap', (t) => {
  const messenger = new Messenger({ mesh: true, ircChannel: '#hills' })
  const radio = new FakeRadio()
  messenger.setRadio(radio as never)
  messenger.setRadioChannels([{ index: 0, name: '', role: 1, private: false }])
  const translator = Object.assign(new EventEmitter(), {
    want() {},
    pending: () => false,
    translation: (words: string) => (words === 'Ела горе' ? 'Come up' : null)
  })
  const ui = new Ui(messenger, {} as never, {
    compact: true,
    setup: fresh(),
    translator: translator as never
  })
  const hear = (id: number, name: string, text: string, more: object = {}) =>
    radio.emit('message', {
      ...{ from: '!0000000' + name.length, name, text, snr: 5, rssi: -90, hops: 1 },
      ...{ direct: false, channel: 0, id, reply: null, emoji: false, ...more }
    })
  hear(1, 'Lena', 'Ела горе')
  hear(2, 'Petar', '👍', { reply: 1, emoji: true })
  hear(3, 'Al', '👍', { reply: 1, emoji: true })
  hear(4, 'Bo Derek', '👍', { reply: 1, emoji: true })
  ui.select(messenger.channel!)
  const shown = texts(ui._thread._list.content)
  t.ok(shown.includes('Come up'))
  t.notOk(shown.includes('Ела горе'), 'only a line says it was translated')
  t.ok(shown.includes('Petar, Al +1'), shown.join())

  const lena = messenger.thread(messenger.channel!)[0]
  const tapped = () => {
    ui._thread._toggle(lena)
    return texts(ui._thread._list.content)
  }
  t.ok(tapped().includes('Ела горе'), 'the original under it, on a tap')
  t.notOk(tapped().includes('Ела горе'), 'and away again')
})

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))

const shows = (thread: any) => thread._arrow.root.style.display === 'flex'

const atEnd = (thread: any) => thread._reach() - thread._list.contentOffset.y < 2

async function reading(t: any) {
  let at = Date.now() - 3_600_000
  const messenger = new Messenger({
    ircChannels: ['#hills'],
    nostr: new FakeNostr() as never,
    now: () => at
  })
  const stream = new FakeStream()
  messenger.setIrc(new Irc(stream as never, { nick: 'ana' }))
  stream.serve(':irc.example.net 001 ana :Welcome\r\n')
  const says = (words: string, who = 'ivo') => {
    at += 20_000
    stream.serve(':' + who + '!u@h PRIVMSG #hills :' + words + '\r\n')
  }
  for (let i = 0; i < 60; i++) says('line ' + i)
  const ui = new Ui(messenger, {} as never, { compact: true, setup: fresh() })
  const window = new Window(380, 800)
  window.content(ui.root)
  window.show()
  t.teardown(() => window.hide())
  const thread = ui._thread as any
  const hills = messenger.contacts.get('#hills')!
  ui.select(hills)
  const laid = async () => {
    await wait(700)
  }
  await laid()
  // Until it's there: a slow machine is still on its way to the end, and would
  // go on past where a test scrolls to.
  for (let i = 0; i < 100 && (thread._views.size < 40 || !atEnd(thread)); i++) await wait(50)
  return { ui, messenger, thread, says, laid, hills }
}
