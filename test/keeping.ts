import tap from 'bare-tap'
import Irc from '../lib/irc.ts'
import Messenger from '../lib/messenger.ts'
import Hub from '../lib/hub.ts'
import type { Entry } from '../lib/hub.ts'
import Mirror from '../lib/mirror.ts'
import Keeping, { standIn, apply } from '../lib/keeping.ts'
import type { KeepSetup } from '../lib/keeping.ts'
import type { Command } from '../lib/types.ts'
import { FakeLog, FakeStream, clock, settle } from './helpers.ts'

const { test } = tap

const SETUP: KeepSetup = {
  on: true,
  server: { host: 'irc.example.net', port: 6697, tls: true },
  nick: 'kai',
  password: 'secret',
  channels: ['#mesh']
}

// The always-on device, as keeper.ts runs it, with its IRC on a fake stream.
function keeper(feed: FakeLog<Entry>, outbox: FakeLog<Command>, c = clock()) {
  const keeping = new Keeping(feed, outbox, 'pi', { now: c.now })
  const stream = new FakeStream()
  const irc = new Irc(stream as never, { nick: 'kai', channels: ['#mesh'] })
  keeping.attach(irc)
  return { keeping, stream, irc, c }
}

function online(stream: FakeStream) {
  stream.serve(':irc.example.net 001 kai :Welcome\r\n')
}

// The phone with an always-on device linked that keeps IRC: what app.ts
// wires, through a feed and the keeper's outbox.
async function linked() {
  const feed = new FakeLog<Entry>()
  const outbox = new FakeLog<Command>()
  const phone = new Messenger({ mesh: true, ircChannel: '#mesh' })
  phone.addChannel('#mesh')
  const hub = new Hub(phone, feed)
  await hub.ready()
  const pi = keeper(feed, outbox)
  const irc = standIn((call) => hub.call('pi', call))
  hub.on('kept', (key: string, entry: any) => {
    if (key === 'pi') apply(phone, irc, entry)
  })
  // The phone reads the keeper's outbox only while it's awake.
  const wake = () => hub.follow(outbox, 'pi', done)
  let done = 0
  hub.on('done', (_key: string, n: number) => (done = n))
  return { feed, outbox, phone, hub, pi, irc, wake }
}

test('the keeper connects with what the phone says, and only what is for it', async (t) => {
  const feed = new FakeLog<Entry>()
  const outbox = new FakeLog<Command>()
  const keeping = new Keeping(feed, outbox, 'pi')
  const got: KeepSetup[] = []
  keeping.on('setup', (setup: KeepSetup) => got.push(setup))

  await feed.append({ type: 'keep', to: 'another', setup: { ...SETUP, nick: 'other' } })
  await feed.append({ type: 'keep', to: 'pi', setup: SETUP })
  await feed.append({ type: 'keep', to: 'pi', setup: SETUP })
  await keeping.update()

  t.deepStrictEqual(got, [SETUP], 'once, and not another device’s')
  t.equal(keeping.applied, 3)

  await feed.append({ type: 'keep', to: 'pi', setup: { ...SETUP, on: false } })
  await keeping.update()
  t.equal(got.at(-1)!.on, false, 'logging out reaches it too')
})

test('the keeper starts reading the phone’s feed where it stopped', async (t) => {
  const feed = new FakeLog<Entry>()
  await feed.append({ type: 'call', to: 'pi', call: { method: 'privmsg', args: ['#mesh', 'old'] } })
  await feed.append({ type: 'call', to: 'pi', call: { method: 'privmsg', args: ['#mesh', 'new'] } })
  const outbox = new FakeLog<Command>()
  const keeping = new Keeping(feed, outbox, 'pi', { applied: 1 })
  const stream = new FakeStream()
  keeping.attach(new Irc(stream as never, { nick: 'kai' }))

  await keeping.update()
  t.deepStrictEqual(stream.lines, ['PRIVMSG #mesh :new'])
})

test('what the kept connection does goes into the keeper’s outbox, dated', async (t) => {
  const feed = new FakeLog<Entry>()
  const outbox = new FakeLog<Command>()
  const { stream, c, keeping } = keeper(feed, outbox)

  online(stream)
  c.tick(60_000)
  stream.serve(':ana!u@h PRIVMSG #mesh :anyone on the ridge?\r\n')
  await keeping.flushed()

  const entries = await Promise.all(outbox.values.map((_, i) => outbox.get(i)))
  t.ok(entries.every((e) => e.type === 'kept'))
  const last = entries.at(-1) as any
  t.equal(last.entry.name, 'message')
  t.equal(last.entry.at, 61_000)
  t.equal(last.entry.args[0].text, 'anyone on the ridge?')
})

test('a phone that slept gets every line it missed, dated when it was said', async (t) => {
  const { phone, pi, wake } = await linked()

  online(pi.stream)
  pi.c.tick(10 * 60_000)
  pi.stream.serve(':ana!u@h PRIVMSG #mesh :anyone on the ridge?\r\n')
  pi.c.tick(10 * 60_000)
  pi.stream.serve(':bo!u@h PRIVMSG kai :call me when you are back\r\n')
  await pi.keeping.flushed()
  t.equal(phone.thread(phone.contacts.byNick('#mesh')!).length, 0, 'nothing while asleep')

  wake()
  await settle()

  const channel = phone.thread(phone.contacts.byNick('#mesh')!)
  t.deepStrictEqual(
    channel.map((m) => [m.from, m.text, m.time]),
    [['ana', 'anyone on the ridge?', 601_000]]
  )
  const bo = phone.contacts.byNick('bo')!
  t.deepStrictEqual(
    phone.thread(bo).map((m) => [m.text, m.time]),
    [['call me when you are back', 1_201_000]]
  )
  t.equal(phone.unread(bo), 1, 'and it counts as unread')
  t.equal(phone.route(), 'irc', 'IRC is up, through the keeper')
})

test('after a restart, the phone hears lines on a connection already up', async (t) => {
  const { feed, outbox, pi, wake } = await linked()
  online(pi.stream)
  wake()
  await settle()

  // The phone restarts: a new Messenger and stand-in, reading from where the
  // last one stopped, with no `ready` to come.
  const phone = new Messenger({ mesh: true, ircChannel: '#mesh' })
  phone.addChannel('#mesh')
  const hub = new Hub(phone, feed)
  await hub.ready()
  const irc = standIn((call) => hub.call('pi', call))
  hub.on('kept', (_key: string, entry: any) => apply(phone, irc, entry))
  hub.follow(outbox, 'pi', outbox.length)

  pi.stream.serve(':ana!u@h PRIVMSG #mesh :still there?\r\n')
  await settle()
  t.deepStrictEqual(
    phone.thread(phone.contacts.byNick('#mesh')!).map((m) => m.text),
    ['still there?']
  )
  void wake
})

test('sending from the phone goes out the keeper’s connection', async (t) => {
  const { phone, pi, wake } = await linked()
  online(pi.stream)
  wake()
  await settle()
  pi.stream.lines.length = 0

  const ana = phone.addContact({ nick: 'ana' })
  const msg = phone.send(ana, 'on my way')
  await settle()
  await pi.keeping.update()

  t.equal(msg.via, 'irc')
  t.equal(msg.state, 'sent')
  t.deepStrictEqual(pi.stream.lines, ['PRIVMSG ana :on my way'])
})

test('the keeper runs only what IRC is kept for', async (t) => {
  const feed = new FakeLog<Entry>()
  const outbox = new FakeLog<Command>()
  const { stream, keeping } = keeper(feed, outbox)
  online(stream)
  stream.lines.length = 0

  await feed.append({ type: 'call', to: 'pi', call: { method: 'quit', args: [] } })
  await feed.append({
    type: 'call',
    to: 'pi',
    call: { method: 'privmsg', args: ['NickServ', 'x'] }
  })
  await feed.append({ type: 'call', to: 'other', call: { method: 'join', args: ['#x'] } })
  await keeping.update()

  t.deepStrictEqual(stream.lines, ['PRIVMSG NickServ :x'], 'no quit, nothing for another device')
})

test('stopping IRC on the phone leaves the keeper connected', async (t) => {
  const { pi, irc, wake } = await linked()
  online(pi.stream)
  wake()
  await settle()

  irc.close()
  irc.quit()
  t.equal(await irc.probe(), true, 'still up, as the keeper says')
  t.equal(pi.stream.ended, false)
})

test('the keeper’s outbox entries are checked before they’re applied', async (t) => {
  const { hub, phone, outbox, wake } = await linked()
  const kept: unknown[] = []
  // Past the keeper's own first entry, written on attaching its client.
  hub.on('kept', (_key: string, entry: any) => {
    if (entry.name !== null) kept.push(entry)
  })

  await outbox.append({
    type: 'kept',
    entry: { at: 'soon', name: 'message', args: [], props: {} }
  } as any)
  await outbox.append({ type: 'kept', entry: { at: 1, name: 'exit', args: [], props: {} } } as any)
  await outbox.append({
    type: 'kept',
    entry: { at: 1, name: 'message', args: 'x', props: {} }
  } as any)
  wake()
  await settle()

  t.equal(kept.length, 0)
  t.equal(phone.irc, null)
})

test('a linked Mac skips what’s for the keeper', async (t) => {
  const { feed, hub } = await linked()
  hub.keep('pi', SETUP)
  hub.call('pi', { method: 'privmsg', args: ['#mesh', 'hi'] })
  await hub.flushed()

  const mac = new Messenger({ mesh: true, ircChannel: '#mesh' })
  const mirror = new Mirror(mac, feed, new FakeLog<Command>())
  let newer = false
  mirror.on('newer', () => (newer = true))
  await mirror.update()

  t.equal(mirror.applied, feed.length, 'read to the end')
  t.notOk(newer)
  t.ok(mac.remote, 'no status taken from them')
})
