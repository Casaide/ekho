import tap from 'bare-tap'
import os from 'bare-os'
import path from 'bare-path'
import Devices from '../lib/devices.ts'
import Hub from '../lib/hub.ts'
import type { Entry } from '../lib/hub.ts'
import Irc from '../lib/irc.ts'
import Linker from '../lib/linker.ts'
import Messenger from '../lib/messenger.ts'
import recover from '../lib/recover.ts'
import type { SavedState } from '../lib/messenger.ts'
import { FakeLog, FakeStream, settle, typing } from './helpers.ts'

const { test } = tap

const NAMED = { mesh: true, ircChannel: '#mesh', keep: 3 }

function online(messenger: Messenger): FakeStream {
  const stream = new FakeStream()
  messenger.setIrc(new Irc(stream as never, { nick: 'kai' }))
  stream.serve(':irc.example.net 001 kai :Welcome\r\n')
  return stream
}

function says(stream: FakeStream, nick: string, ...lines: string[]): void {
  for (const line of lines) stream.serve(':' + nick + '!u@h PRIVMSG kai :' + line + '\r\n')
}

function words(messenger: Messenger, nick: string): string[] {
  return messenger.thread(messenger.contacts.byNick(nick)!).map((m) => m.text)
}

// The phone as it was up to v0.91: its feed has all of it, and at a restart
// each chat its newest three.
async function cut(more: (messenger: Messenger, stream: FakeStream) => void = () => {}) {
  const messenger = new Messenger({ ...NAMED, now: typing() })
  const stream = online(messenger)
  const feed = new FakeLog<Entry>()
  const hub = new Hub(messenger, feed)
  await hub.ready()
  says(stream, 'ana', '1', '2')
  messenger.send(messenger.contacts.byNick('ana')!, '3')
  says(stream, 'ana', '4', '5', '6')
  more(messenger, stream)
  await hub.flushed()
  const state: SavedState = JSON.parse(JSON.stringify(messenger.recent()))
  return { feed, state, restart: () => new Messenger({ ...NAMED, state }) }
}

test('messages a private chat lost come back, once, and before the rest', async (t) => {
  const { feed, restart } = await cut()
  const messenger = restart()
  t.deepStrictEqual(words(messenger, 'ana'), ['4', '5', '6'])

  t.equal(await recover(feed, messenger), 3)
  t.deepStrictEqual(words(messenger, 'ana'), ['1', '2', '3', '4', '5', '6'])
  t.equal(await recover(feed, messenger), 0, 'nothing twice')

  const again = new Messenger({ ...NAMED, state: JSON.parse(JSON.stringify(messenger)) })
  t.equal(words(again, 'ana').length, 6, 'and they stay')
})

test('what comes back counts as read, and what was unread stays so', async (t) => {
  const { feed, restart } = await cut()
  const messenger = restart()
  const ana = messenger.contacts.byNick('ana')!
  const unread = messenger.unread(ana)

  await recover(feed, messenger)
  t.equal(messenger.unread(ana), unread)
})

test('a channel gets nothing back, nor a chat with nothing dropped', async (t) => {
  const { feed, restart } = await cut((messenger, stream) => {
    for (const line of ['a', 'b', 'c', 'd']) {
      stream.serve(':bo!u@h PRIVMSG #mesh :' + line + '\r\n')
    }
    says(stream, 'bo', 'hi')
    messenger.send(messenger.contacts.byNick('bo')!, 'hello')
  })
  const messenger = restart()
  await recover(feed, messenger)
  t.equal(words(messenger, '#mesh').length, 3)
  t.deepStrictEqual(words(messenger, 'bo'), ['hi', 'hello'])
})

test('a chat that was deleted stays deleted, even with the same person writing again', async (t) => {
  const { feed, restart } = await cut((messenger, stream) => {
    messenger.forget(messenger.contacts.byNick('ana')!)
    says(stream, 'ana', 'new 1', 'new 2')
    messenger.send(messenger.contacts.byNick('ana')!, 'new 3')
    says(stream, 'ana', 'new 4')
  })
  const messenger = restart()
  await recover(feed, messenger)
  t.deepStrictEqual(words(messenger, 'ana'), ['new 1', 'new 2', 'new 3', 'new 4'])
})

test('two people joined into one get back what each had', async (t) => {
  const { feed, restart } = await cut((messenger, stream) => {
    says(stream, 'ana2', 'other 1', 'other 2')
    messenger.join(messenger.contacts.byNick('ana')!, messenger.contacts.byNick('ana2')!)
  })
  const messenger = restart()
  await recover(feed, messenger)
  t.deepStrictEqual(words(messenger, 'ana'), ['1', '2', '3', '4', '5', '6', 'other 1', 'other 2'])
})

test('one that came late, dated after those it came before, moves nothing and unreads nothing', async (t) => {
  const { feed, restart } = await cut()
  feed.values = feed.values.map((value) => {
    const entry = JSON.parse(value)
    if (entry.msg?.text === '3') entry.msg.time += 3_600_000
    return JSON.stringify(entry)
  })
  const messenger = restart()
  const ana = messenger.contacts.byNick('ana')!
  messenger.markRead(ana)

  await recover(feed, messenger)
  t.deepStrictEqual(words(messenger, 'ana'), ['1', '2', '3', '4', '5', '6'])
  t.equal(messenger.unread(ana), 0)
})

test('in a chat made of two, what comes back goes by its date, and only what was unread is', async (t) => {
  const { feed, restart } = await cut((messenger, stream) => {
    says(stream, 'ana2', 'other 1', 'other 2')
    messenger.join(messenger.contacts.byNick('ana')!, messenger.contacts.byNick('ana2')!)
  })
  // Each was cut on its own before they were joined.
  const messenger = restart()
  const ana = messenger.contacts.byNick('ana')!
  const thread = messenger.thread(ana)
  thread.forEach((m, i) => (m.time = [1, 2_500, 9e15][i]))
  feed.values = feed.values.map((value) => {
    const entry = JSON.parse(value)
    if (Number(entry.msg?.text) < 6) {
      entry.msg.time = 1_000 * entry.msg.text
    }
    return JSON.stringify(entry)
  })
  messenger._read.set(ana.id, thread[1].id)

  await recover(feed, messenger)
  t.deepStrictEqual(words(messenger, 'ana'), ['6', '1', '2', 'other 1', '3', '4', '5', 'other 2'])
  t.equal(messenger.unread(ana), 1)
})

test('an address given to someone else since takes no messages there', async (t) => {
  const { feed, restart } = await cut((messenger, stream) => {
    const ana = messenger.contacts.byNick('ana')!
    messenger.contacts.link(ana, { nick: 'ana2' })
    messenger.takeOff(ana, { nick: 'ana' })
    says(stream, 'ana', 'bob 1', 'bob 2', 'bob 3', 'bob 4')
    messenger.send(messenger.contacts.byNick('ana')!, 'bob 5')
    messenger.forget(ana)
  })
  const messenger = restart()
  await recover(feed, messenger)
  t.deepStrictEqual(words(messenger, 'ana'), ['bob 1', 'bob 2', 'bob 3', 'bob 4', 'bob 5'])
})

test('an entry that can’t be read is passed over, and one that came twice is back once', async (t) => {
  const { feed, restart } = await cut()
  const entries = feed.values.map((value) => JSON.parse(value))
  const first = entries.find((e) => e.type === 'message' && e.msg.text === '1')
  first.msg.rumor = 'ab'.repeat(32)
  const twice = { ...first, msg: { ...first.msg, ref: 9_000 } }
  const odd = [null, {}, { type: 'state' }, { type: 'contacts' }, { type: 'message', msg: null }]
  const bare = { type: 'message', contact: { id: 'gone' }, msg: { ref: 8_000, text: 'odd' } }
  feed.values = [...odd, ...entries, bare, twice].map((entry) => JSON.stringify(entry))
  const get = feed.get.bind(feed)
  feed.get = async (i: number) => {
    if (i === 1) throw Object.assign(new Error('not JSON'), { code: 'DECODING_ERROR' })
    return get(i)
  }

  const messenger = restart()
  await recover(feed, messenger)
  t.deepStrictEqual(words(messenger, 'ana'), ['1', '2', '3', '4', '5', '6'])
})

test('a feed is searched before it’s deleted, and what it had is saved first', async (t) => {
  const { feed, restart, state } = await cut()
  const at = path.join(os.tmpdir(), 'ekho-test-recover-' + Math.random().toString(16).slice(2))
  // What v0.91 left: a feed not searched yet, whose last reader was forgotten.
  const before = new Linker(new Messenger({ ...NAMED, state }), at, null)
  await before.ready()
  for (let i = 0; i < feed.length; i++) await before.devices.feed.append(await feed.get(i))
  const saved = JSON.parse(JSON.stringify(before.devices.saved))
  delete saved.recovered
  await before.destroy()

  const messenger = restart()
  const kept: { lines: number; gone: number }[] = []
  const phone = new Linker(messenger, at, saved, {
    save: () => {
      const gone = phone.devices.saved.gone?.length ?? 0
      kept.push({ lines: words(messenger, 'ana').length, gone })
      return true
    }
  })
  t.teardown(() => phone.destroy())
  await phone.ready()
  for (let i = 0; i < 100 && (kept.length === 0 || phone.devices.saved.gone); i++) await settle()

  t.equal(words(messenger, 'ana').length, 6)
  t.deepStrictEqual(kept[0], { lines: 6, gone: 1 }, 'saved with them back before it’s deleted')
  t.equal(phone.devices.feed.length, 0)
  t.equal(phone.devices.unread(), null, 'nothing to search next time')
})

test('forgetting the Mac before the search is done loses nothing, and the next one has its own feed', async (t) => {
  const { feed, restart } = await cut()
  const at = path.join(os.tmpdir(), 'ekho-test-recover-' + Math.random().toString(16).slice(2))
  const before = new Devices(at)
  await before.ready()
  for (let i = 0; i < feed.length; i++) await before.feed.append(await feed.get(i))
  const saved = JSON.parse(JSON.stringify(before.saved))
  delete saved.recovered
  await before.destroy()

  const forgotten = new Devices(at, saved)
  await forgotten.ready()
  forgotten.freshFeed()
  await forgotten.sweep()
  t.equal(forgotten.feed.length, 0)
  const left = JSON.parse(JSON.stringify(forgotten.saved))
  await forgotten.destroy()

  const messenger = restart()
  const phone = new Linker(messenger, at, left)
  t.teardown(() => phone.destroy())
  await phone.ready()
  for (let i = 0; i < 100 && phone.devices.unread() !== null; i++) await settle()
  t.equal(words(messenger, 'ana').length, 6)
  await phone.devices.sweep()
  t.equal(phone.devices.saved.gone, undefined, 'deleted after')
})
