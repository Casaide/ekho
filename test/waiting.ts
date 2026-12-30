import tap from 'bare-tap'
import Messenger, { isWaiting } from '../lib/messenger.ts'
import Hub from '../lib/hub.ts'
import Irc from '../lib/irc.ts'
import Mirror from '../lib/mirror.ts'
import { portable } from '../lib/restore.ts'
import Ui from '../lib/ui/index.ts'
import {
  FakeBitchat,
  FakeLog,
  FakeNostr,
  FakeRadio,
  FakeStream,
  clock,
  press,
  settle,
  texts
} from './helpers.ts'

const { test } = tap

const LENA = '!a7c3e91f'
const HERS = 'b'.repeat(64)
const NEAR = 'a'.repeat(60) + 'beef'

const user = (id: string, key: string) => ({
  id,
  longName: null,
  shortName: null,
  key,
  hardware: 0,
  role: 0,
  licensed: false,
  takes: true
})

class LockingRadio extends FakeRadio {
  users = new Map([
    [this.id, user(this.id, '1'.repeat(64))],
    [LENA, user(LENA, '2'.repeat(64))]
  ])

  given = new Map<string, string | null>()
  refused = new Set<string>()

  hear(text: string): void {
    this.emit('message', {
      from: LENA,
      name: 'Lena',
      text,
      direct: true,
      hops: 0,
      locked: true,
      key: '2'.repeat(64)
    })
  }

  // How the last one it took went.
  answer(delivered = true): void {
    const { id } = this.sent.at(-1)!.opts as { id: number }
    this.emit('ack', { id, delivered, reason: delivered ? 'NONE' : 'MAX_RETRANSMIT' })
  }
}

// Lena, over Nostr, with a relay on or not; and on IRC too, which is up.
interface Opts {
  irc?: boolean
  state?: any
  now?: ReturnType<typeof clock>
}

function setup({ irc = false, state = null, now = clock(1_790_000_000_000) }: Opts = {}) {
  const nostr = new FakeNostr()
  const messenger = new Messenger({ nostr: nostr as never, now: now.now, state })
  const lena =
    messenger.contacts.byNostr(HERS) ?? messenger.addContact({ name: 'Lena', nostr: HERS })
  messenger.save(lena, true)
  const stream = new FakeStream()
  if (irc) {
    messenger.link(lena, { nick: 'lena' })
    messenger.setIrc(new Irc(stream as never, { nick: 'ana' }))
    stream.serve(':irc.example.net 001 ana :Welcome\r\n')
  }
  const said = () => stream.lines.filter((line) => line.startsWith('PRIVMSG'))
  return { nostr, messenger, lena, now, said }
}

const saved = (messenger: Messenger) => JSON.parse(JSON.stringify(messenger))

test('waiting: a private message goes by itself once a private way is up, in order, once', (t) => {
  const { nostr, messenger, lena } = setup()
  const all = ['one', 'two', 'three'].map((text) => messenger.send(lena, text))
  t.ok(all.every(isWaiting))
  nostr.sends.length = 0
  nostr.relay(true)
  nostr.relay(true)
  t.deepStrictEqual(
    nostr.sends.map((s) => s.out.text),
    ['one', 'two', 'three']
  )
  t.ok(all.every((msg) => msg.state === 'sent'))
})

test('waiting: never by IRC but with a tap, and then no other way', (t) => {
  const { nostr, messenger, lena, said } = setup({ irc: true })
  const msg = messenger.send(lena, 'only for you', { via: 'nostr' })
  messenger.send(lena, 'and this', { via: 'nostr' })
  t.ok(isWaiting(msg))
  messenger.sendWaiting()
  t.equal(said().length, 0)
  messenger.sendViaIrc(msg)
  t.equal(msg.state, 'sent')
  t.equal(said().length, 1)
  nostr.sends.length = 0
  nostr.relay(true)
  t.deepStrictEqual(
    nostr.sends.map((s) => s.out.text),
    ['and this']
  )
})

test('waiting: stopped, it goes nowhere until sent by hand', (t) => {
  const { nostr, messenger, lena } = setup()
  const msg = messenger.send(lena, 'never mind')
  messenger.cancel(msg)
  t.equal(msg.state, 'failed')
  t.equal(msg.reason, 'CANCELLED')
  nostr.sends.length = 0
  nostr.relay(true)
  t.equal(nostr.sends.length, 0)
  messenger.retry(msg)
  t.equal(msg.state, 'sent')
  messenger.cancel(msg)
  t.equal(msg.state, 'sent', 'gone is gone')
})

test('waiting: a restart keeps it, in order, and one cut off goes as the same message', (t) => {
  const { nostr, messenger, lena, now } = setup()
  nostr.relay(true)
  const cut = messenger.send(lena, 'cut off')
  const name = cut.rumor
  nostr.relay(false)
  messenger.send(lena, 'waits')
  // The relay hadn't said it took it when ekho ended.
  cut.state = 'sending'

  const again = setup({ state: saved(messenger), now })
  const thread = again.messenger.thread(again.lena)
  t.ok(thread.every(isWaiting))
  again.nostr.refs = nostr.refs
  again.nostr.relay(true)
  t.deepStrictEqual(
    again.nostr.sends.map((s) => s.out.text),
    ['cut off', 'waits']
  )
  t.equal(thread[0].rumor, name)
})

test('waiting: one in a backup is not sent again by the phone it is restored to', (t) => {
  const { messenger, lena } = setup()
  messenger.send(lena, 'long gone')
  Object.assign(messenger.thread(lena)[0], { via: 'lora', key: 'private' })
  const { messenger: state } = portable({ messenger: saved(messenger) })
  t.equal(Object.values(state.threads as any)[0]![0].reason, 'INTERRUPTED')
})

test('waiting: the first private way that comes up takes it, whichever it was to go by', (t) => {
  const { nostr, messenger, lena } = setup()
  const near = new FakeBitchat()
  messenger.setBitchat(near as never)
  lena.bitchat = [NEAR]
  const msg = messenger.send(lena, 'where are you?')
  t.equal(msg.via, 'nostr')
  near.near.add(NEAR)
  near.emit('update')
  t.equal(msg.via, 'bitchat')
  t.equal(near.sends.length, 1)
  nostr.sends.length = 0
  nostr.relay(true)
  t.equal(nostr.sends.length, 0, 'and no other after')
})

test('waiting: one a relay may have goes only where it would be known for the same', (t) => {
  const { nostr, messenger, lena } = setup()
  const near = new FakeBitchat()
  messenger.setBitchat(near as never)
  lena.bitchat = [NEAR]
  nostr.relay(true)
  const { send } = nostr
  nostr.send = (...args) => ({ ...send.apply(nostr, args), state: 'sending' })
  const msg = messenger.send(lena, 'did it go?')
  const { rumor } = msg
  nostr.relay(false)
  nostr.emit('sent', { id: 1, via: 'nostr', state: 'failed', reason: 'RELAY_CLOSED' })
  t.ok(isWaiting(msg))
  near.near.add(NEAR)
  near.emit('update')
  t.equal(near.sends.length, 0)
  // Written since, and never sent: nothing keeps it.
  t.equal(messenger.send(lena, 'hello?').via, 'bitchat')
  t.equal(near.sends.length, 1)
  nostr.send = send
  nostr.relay(true)
  t.equal(msg.state, 'sent')
  t.equal(msg.rumor, rumor)
})

test('waiting: one a relay refuses for good fails, for you to choose', (t) => {
  const { nostr, messenger, lena } = setup()
  nostr.relay(true)
  const { send } = nostr
  nostr.send = (...args) => ({ ...send.apply(nostr, args), state: 'sending' })
  const msg = messenger.send(lena, 'hi')
  nostr.emit('sent', { id: 1, via: 'nostr', state: 'failed', reason: 'blocked: no' })
  t.equal(msg.state, 'failed')
})

test('waiting: a busy relay is left alone a while, and those after wait too', (t) => {
  const { nostr, messenger, lena, now } = setup()
  nostr.relay(true)
  const { send } = nostr
  nostr.send = (...args) => ({ ...send.apply(nostr, args), state: 'sending' })
  const first = messenger.send(lena, 'first')
  nostr.emit('sent', { id: 1, via: 'nostr', state: 'failed', reason: 'rate-limited: slow down' })
  nostr.send = send
  const second = messenger.send(lena, 'second')
  t.ok(isWaiting(first) && isWaiting(second))
  nostr.sends.length = 0
  now.tick(61_000)
  nostr.emit('update')
  t.deepStrictEqual(
    nostr.sends.map((s) => s.out.text),
    ['first', 'second']
  )
})

function radioed() {
  const { messenger, nostr, now } = setup()
  const radio = new LockingRadio()
  messenger.setRadio(radio as never)
  radio.hear('hello')
  const lena = messenger.contacts.byNode(LENA)!
  return { messenger, nostr, now, radio, lena }
}

test('waiting: by radio, locked, one at a time once it is back', (t) => {
  const { messenger, radio, lena } = radioed()
  radio.emit('close')
  const one = messenger.send(lena, 'one')
  const two = messenger.send(lena, 'two')
  t.ok(isWaiting(one) && isWaiting(two))
  const back = new LockingRadio()
  messenger.setRadio(back as never)
  t.equal(back.sent.length, 1)
  t.equal(one.key, 'private')
  back.answer()
  t.equal(one.state, 'delivered')
  t.equal(back.sent.length, 2)
  back.answer()
  t.equal(two.state, 'delivered')
})

test('waiting: a radio try with no answer may have arrived, so it asks', (t) => {
  const { messenger, nostr, radio, lena } = radioed()
  messenger.link(lena, { nostr: 'c'.repeat(64) })
  const msg = messenger.send(lena, 'are you there?')
  t.equal(msg.via, 'lora')
  radio.answer(false)
  t.equal(msg.state, 'failed')
  nostr.relay(true)
  t.equal(msg.state, 'failed')
  t.equal(nostr.sends.length, 0)
})

test('waiting: a radio reply that goes another way says in its text what it answers', (t) => {
  const { messenger, nostr, radio, lena } = radioed()
  radio.emit('message', {
    from: LENA,
    name: 'Lena',
    text: 'dinner at eight',
    direct: true,
    hops: 0,
    locked: true,
    key: '2'.repeat(64),
    id: 77
  })
  radio.emit('close')
  const reply = messenger.reply(messenger.thread(lena).at(-1)!, 'yes')
  t.ok(isWaiting(reply))
  messenger.link(lena, { nostr: 'c'.repeat(64) })
  nostr.relay(true)
  t.equal(reply.via, 'nostr')
  t.equal(reply.text, '↩️ "Lena: dinner at…": yes')
  t.equal(nostr.sends.at(-1)!.out.text, reply.text)
})

test('waiting: one tried again behind another goes too, though its first try had a name', (t) => {
  const near = new FakeBitchat()
  const messenger = new Messenger()
  messenger.setBitchat(near as never)
  const lena = messenger.addContact({ name: 'Lena' })
  lena.bitchat = [NEAR]
  messenger.save(lena, true)
  near.near.add(NEAR)
  const one = messenger.send(lena, 'one', { via: 'bitchat' })
  near.settle(1, 'failed', 'NO_ANSWER')
  t.equal(one.state, 'failed', 'it may have arrived')
  near.near.clear()
  const two = messenger.send(lena, 'two', { via: 'bitchat' })
  messenger.retry(one)
  t.ok(isWaiting(one) && isWaiting(two))
  near.near.add(NEAR)
  near.emit('update')
  t.deepStrictEqual(
    near.sends.slice(-2).map((s) => s.out.text),
    ['one', 'two']
  )
})

test('waiting: one that went by itself is not sent over IRC by a late tap', (t) => {
  const { nostr, messenger, lena, said } = setup({ irc: true })
  const msg = messenger.send(lena, 'only for you', { via: 'nostr' })
  nostr.relay(true)
  t.equal(msg.state, 'sent')
  messenger.sendViaIrc(msg)
  t.equal(said().length, 0)
  t.equal(msg.via, 'nostr')
})

test('waiting: a radio back in a quiet mesh sends it once anyone is heard', (t) => {
  const { messenger, radio, lena } = radioed()
  radio.emit('close')
  const msg = messenger.send(lena, 'home yet?')
  t.ok(isWaiting(msg))
  messenger.heard._last.clear()
  const back = new LockingRadio()
  messenger.setRadio(back as never)
  t.equal(back.sent.length, 0)
  back.emit('telemetry', { from: LENA })
  t.equal(back.sent.length, 1)
})

test('waiting: what was read stays read as it goes', (t) => {
  const { messenger, radio, lena } = radioed()
  radio.emit('close')
  messenger.send(lena, 'one')
  messenger.markRead(lena)
  t.equal(messenger.unread(lena), 0)
  messenger.setRadio(new LockingRadio() as never)
  t.equal(messenger.unread(lena), 0)
})

test('waiting: cut off as it goes by radio, it asks in the next run', (t) => {
  const { messenger, radio, lena } = radioed()
  radio.emit('close')
  messenger.send(lena, 'one')
  let state: any = null
  messenger.saving = () => (state = saved(messenger))
  messenger.setRadio(new LockingRadio() as never)
  const next = new Messenger({ state })
  const msg = next.thread(next.contacts.byNode(LENA)!).at(-1)!
  t.equal(msg.state, 'failed')
  t.equal(msg.reason, 'INTERRUPTED')
})

test('waiting: all that goes at once is saved once, each by its name on Nostr', (t) => {
  const { nostr, messenger, lena } = setup()
  for (const text of ['one', 'two', 'three']) messenger.send(lena, text)
  const states: any[] = []
  messenger.saving = () => states.push(saved(messenger))
  nostr.relay(true)
  t.equal(states.length, 1)
  const kept = states[0].threads[lena.id].map((msg: any) => msg.rumor)
  t.deepStrictEqual(
    kept,
    messenger.thread(lena).map((msg) => msg.rumor)
  )
  t.ok(kept.every((name: any) => typeof name === 'string'))
})

test('waiting: copies into a log whose reader never answers have an end', (t) => {
  let runs = 0
  let state: any = null
  let copies = 0
  while (runs++ < 6) {
    const { messenger, lena } = setup({ state })
    lena.conversations = [{ id: 'x', logs: [] }] as never
    if (state === null) messenger.send(lena, 'hi', { via: 'nostr' })
    messenger.logs = {
      reaches: () => 'now',
      send: () => ({ id: ++copies, via: 'log', state: 'sending' })
    } as never
    messenger._sendAgain()
    state = saved(messenger)
  }
  t.equal(copies, 3)
})

test('waiting: what others can read never waits', (t) => {
  const messenger = new Messenger()
  const ivan = messenger.addContact({ name: 'Ivan', nodes: [LENA], nick: 'ivan' })
  const msg = messenger.send(ivan, 'hi')
  t.equal(msg.state, 'failed')
})

test('waiting: stopped from a linked device, once the phone can', async (t) => {
  const { messenger, nostr, lena } = setup()
  const feed = new FakeLog()
  const outbox = new FakeLog()
  const hub = new Hub(messenger, feed as never, { every: 0 })
  hub.snapshot()
  hub.follow(outbox as never)
  const mac = new Messenger()
  const mirror = new Mirror(mac, feed as never, outbox as never)
  await mirror.update()
  hub.around({ radioChannels: [], server: null, heard: {}, nodes: [], irc: {} } as never)
  await settle()
  t.equal(mac.cancels, false, 'an older phone never says')
  hub.around({
    cancels: true,
    radioChannels: [],
    server: null,
    heard: {},
    nodes: [],
    irc: {}
  } as never)
  const there = mac.contacts.byNostr(HERS)!
  const msg = mac.send(there, 'never mind')
  await settle()
  t.equal(mac.cancels, true)
  t.ok(isWaiting(msg) && isWaiting(messenger.thread(lena)[0]))
  mac.cancel(msg)
  await settle()
  t.equal(messenger.thread(lena)[0].reason, 'CANCELLED')
  t.equal(msg.reason, 'CANCELLED')
  nostr.relay(true)
  t.equal(messenger.thread(lena)[0].state, 'failed')
  mirror.close()
  hub.close()
})

test('waiting: the message says so in a word, and a tap stops it or sends it openly', async (t) => {
  const { messenger, lena } = setup({ irc: true })
  const ui = new Ui(messenger, {} as never, { compact: true })
  ui.select(lena)
  const msg = messenger.send(lena, 'only for you', { via: 'nostr' })
  const says = () => (ui.render(), texts(ui.root))
  t.ok(says().includes('Waiting'))
  ui._thread._toggle(msg)
  t.ok(says().includes('Send via IRC · not private'))
  await press(ui, "Don't send")
  t.equal(msg.reason, 'CANCELLED')
  t.ok(says().some((said) => said.startsWith('Not sent · tap to')))
})

test('waiting: for the radio, a tap says what keeps it', (t) => {
  const { messenger, radio, lena } = radioed()
  radio.emit('close')
  messenger.send(lena, 'one')
  const two = messenger.send(lena, 'two')
  const ui = new Ui(messenger, {} as never, { compact: true })
  ui.setup.lora = false
  ui.select(lena)
  ui._thread._toggle(two)
  const says = (words: string) => (ui.render(), texts(ui.root).includes(words))
  t.ok(says('Off in ekho'))
  ui.setup.lora = true
  t.ok(says('Not connected'))
  messenger.setRadio(new LockingRadio() as never)
  t.ok(says('Sending another first'))
})
