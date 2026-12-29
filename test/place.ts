import tap from 'bare-tap'
import native from 'bare-native'
import Messenger from '../lib/messenger.ts'
import Irc from '../lib/irc.ts'
import Ui from '../lib/ui/index.ts'
import { fresh } from '../lib/setup.ts'
import { FakeNostr, FakeStream } from './helpers.ts'

const { test } = tap
const { Window } = native

// A reader scrolled up in a chat stays there, whatever comes in below.
test('scrolled up, a message in is counted on the arrow, not gone to', async (t) => {
  const { ui, thread, says, laid } = await reading(t)
  thread._list.contentOffset = { y: 900 }
  await wait(300)
  t.ok(shows(thread), 'an arrow to the latest')
  t.equal(thread._arrow.count, 0)

  says('the hut is open')
  says('come up')
  await laid()
  t.equal(thread._list.contentOffset.y, 900, 'still reading there')
  t.equal(thread._arrow.count, 2)

  thread.toEnd()
  await laid()
  t.ok(thread._list.contentOffset.y > 900, 'to the latest')
  t.notOk(shows(thread))

  says('and bring bread')
  await laid()
  t.ok(atEnd(thread), 'there already, it follows')
  t.notOk(shows(thread))
  thread._list.contentOffset = { y: 900 }
  await wait(300)
  t.equal(thread._arrow.count, 0, 'those were seen')
  ui.render()
})

test('sending goes to the end, from wherever the reader was', async (t) => {
  const { thread, laid } = await reading(t)
  thread._list.contentOffset = { y: 900 }
  await wait(300)
  thread._input.value = 'on my way'
  thread._send()
  await laid()
  t.ok(atEnd(thread))
  t.notOk(shows(thread))
})

test('back from another screen, a chat is where it was left', async (t) => {
  const { ui, thread, laid, says, hills } = await reading(t)
  thread._list.contentOffset = { y: 900 }
  await wait(300)
  ui.toggleInfo()
  await wait(50)
  // As Android has a list taken off the screen and put back.
  thread._list.contentOffset = { y: 0 }
  says('the hut is open')
  ui.goBack()
  await laid()
  t.equal(ui.page, 'thread')
  t.ok(Math.abs(thread._list.contentOffset.y - 900) < 2, 'where it was')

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
  const says = (words: string) => {
    at += 20_000
    stream.serve(':ivo!u@h PRIVMSG #hills :' + words + '\r\n')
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
  return { ui, thread, says, laid, hills }
}
