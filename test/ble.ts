import tap from 'bare-tap'
import os from 'bare-os'
import path from 'bare-path'
import b4a from 'b4a'
import Corestore from 'corestore'
import NoiseSecretStream from '@hyperswarm/secret-stream'
import LogCarrier from 'anypath/log'
import Heard from '../lib/heard.ts'
import Contacts from '../lib/contacts.ts'
import Notifier from '../lib/notifier.ts'
import Messenger, { AGAIN, isWaiting } from '../lib/messenger.ts'
import type { Contact } from '../lib/types.ts'
import { FakeNostr, FakeRadio, clock } from './helpers.ts'

const { test } = tap

const OURS = 'wss://ours.test'
const IVAN = '!a7c3e91f'

function dir(name: string): string {
  return path.join(os.tmpdir(), 'ekho-test-' + name + '-' + Math.random().toString(16).slice(2))
}

// One phone: its store, its Bluetooth key pair, its conversations as logs.
function phone(t: any, name: string) {
  const c = clock()
  const store = new Corestore(dir(name))
  const keyPair = NoiseSecretStream.keyPair()
  const ble = new LogCarrier(store, b4a.alloc(32, name), { answer: 10 })
  const radio = new FakeRadio()
  const messenger = new Messenger({
    heard: new Heard({ window: 60_000, now: c.now }),
    now: c.now,
    logs: ble as never
  })
  messenger.setRadio(radio as never)
  t.teardown(() => store.close())
  return { store, keyPair, ble, radio, messenger, key: b4a.toString(keyPair.publicKey, 'hex') }
}

type Phone = ReturnType<typeof phone>

// Two phones in range: one encrypted link, as ble-swarm hands it out.
async function link(a: Phone, b: Phone, kind = 'bluetooth') {
  const x = new NoiseSecretStream(true, null, { keyPair: a.keyPair })
  const y = new NoiseSecretStream(false, null, { keyPair: b.keyPair })
  for (const s of [x, y, x.rawStream, y.rawStream]) s.on('error', () => {})
  x.rawStream.pipe(y.rawStream).pipe(x.rawStream)
  await Promise.all([x.opened, y.opened])
  a.ble.add(x as never, undefined, { link: kind })
  b.ble.add(y as never, undefined, { link: kind })
  return () => {
    x.destroy()
    y.destroy()
  }
}

// Both said yes to keeping to a relay, and were heard through it.
function keeping(url: string, key: string) {
  const said = { on: true, url, here: true, at: 5 }
  const theirs = { ...said, written: 0 }
  const rest = {
    no: 0,
    doubt: false,
    was: url,
    sent: 0,
    seen: 5,
    owed: false,
    left: [],
    others: {}
  }
  return { on: true, url, key, said, theirs, ...rest } as never
}

// Two who met and keep to one relay, which is away.
async function away(t: any) {
  const mine = phone(t, 'a')
  const theirs = phone(t, 'b')
  const { friend, me } = await meet(mine, theirs)
  const nostr = new FakeNostr()
  mine.messenger.addPaths({ nostr: nostr as never, ntfy: null, geo: null })
  mine.messenger.link(friend, { nostr: 'b'.repeat(64) })
  const theirNostr = new FakeNostr()
  theirs.messenger.addPaths({ nostr: theirNostr as never, ntfy: null, geo: null })
  theirs.messenger.link(me, { nostr: 'a'.repeat(64) })
  mine.messenger.relaysTo = () => [OURS]
  mine.messenger.relaysToo = () => []
  friend.onlyRelay = keeping(OURS, 'b'.repeat(64))
  nostr.turn('wss://public.test')
  return { mine, theirs, friend, me, nostr, theirNostr }
}

async function until(done: () => boolean) {
  for (let i = 0; i < 200 && !done(); i++) await new Promise((resolve) => setTimeout(resolve, 10))
}

// Met in person: each saves the other, with the other phone's key and log.
async function meet(a: Phone, b: Phone, extra: { node?: string } = {}) {
  const friend = a.messenger.addContact({ name: 'Friend', ble: [b.key], saved: true, ...extra })
  const me = b.messenger.addContact({ name: 'Me', ble: [a.key], saved: true })
  a.messenger.addLog(friend, 'f1')
  b.messenger.addLog(me, 'm1')
  const [mineA, mineB] = await Promise.all([a.ble.mine('f1'), b.ble.mine('m1')])
  a.messenger.addLog(friend, 'f1', mineB)
  b.messenger.addLog(me, 'm1', mineA)
  a.messenger.met(friend, { ble: b.key, log: mineB.key })
  b.messenger.met(me, { ble: a.key, log: mineA.key })
  await Promise.all([a.ble.ready(), b.ble.ready()])
  return { friend, me }
}

function once(emitter: any, name: string, test = (_: any) => true): Promise<any> {
  return new Promise((resolve) => {
    const on = (value: any) => {
      if (!test(value)) return
      emitter.off(name, on)
      resolve(value)
    }
    emitter.on(name, on)
  })
}

function hearNode(radio: FakeRadio) {
  radio.emit('message', {
    from: IVAN,
    name: 'friend',
    text: 'up',
    snr: 5,
    rssi: -90,
    hops: 0,
    direct: true
  })
}

test('contacts: a Bluetooth key is an address like a node or a key', (t) => {
  const contacts = new Contacts()
  const key = 'e'.repeat(64)
  const ana = contacts.add({
    name: 'Ana',
    ble: [key],
    conversations: [{ id: 'x', logs: [] }]
  })

  t.deepStrictEqual(ana.ble, [key])
  t.equal(contacts.byBle(key), ana)
  t.equal(contacts.byLog('x'), ana)

  const ivan = contacts.add({ name: 'Ivan', node: IVAN })
  t.deepStrictEqual(ivan.ble, [], 'none unless given')
  t.deepStrictEqual(ivan.conversations, [])
  contacts.link(ivan, { ble: 'f'.repeat(64) })
  t.equal(contacts.byBle('f'.repeat(64)), ivan)

  contacts.remove(ana)
  t.equal(contacts.byBle(key), null)
  t.equal(contacts.byLog('x'), null)
})

test('contacts saved before Bluetooth come back with no keys', (t) => {
  const contacts = new Contacts([{ id: IVAN, name: 'Ivan', nodes: [IVAN], nicks: [] }])
  t.deepStrictEqual(contacts.get(IVAN)!.ble, [])
  t.deepStrictEqual(contacts.get(IVAN)!.conversations, [])
})

test('a friend close by gets messages over Bluetooth, delivered', async (t) => {
  const mine = phone(t, 'a')
  const theirs = phone(t, 'b')
  const { friend, me } = await meet(mine, theirs)
  const unlink = await link(mine, theirs)

  t.equal(mine.messenger.routeFor(friend), 'log')

  const arrived = once(theirs.messenger, 'message')
  const delivered = once(mine.messenger, 'update', (m) => m.state === 'delivered')
  const msg = mine.messenger.send(friend, 'on the bus?')
  t.equal(msg.via, 'log')
  const got = await arrived
  t.equal(got.text, 'on the bus?')
  t.equal(got.via, 'log')
  t.equal(got.link, 'bluetooth')
  t.equal(got.state, 'received')
  t.equal(got.contact, me.id, 'in the thread of whoever they met')
  t.equal(theirs.messenger.trust(got), 'proven', 'written in a log only their phone writes')
  await delivered
  t.equal(msg.state, 'delivered')
  unlink()
})

test('what a friend says over Bluetooth notifies while ekho is off screen', async (t) => {
  const mine = phone(t, 'a')
  const theirs = phone(t, 'b')
  const { friend, me } = await meet(mine, theirs)
  const shown: any[] = []
  const sink = { show: (_: number, said: any) => shown.push(said), cancel() {} }
  const notifier = new Notifier(theirs.messenger, sink)
  notifier.foreground = false
  // Written while apart, and with the phones linked.
  mine.messenger.send(friend, 'left it at the hut', { via: 'log' })
  await link(mine, theirs)
  await until(() => shown.length === 1)
  mine.messenger.send(friend, 'on my way')
  await until(() => shown.length === 2)
  t.deepStrictEqual(
    shown.map(({ title, body }) => [title, body]),
    [
      ['Me', 'left it at the hut'],
      ['Me · 2', 'on my way']
    ]
  )
  t.equal(shown[0].person.key, me.id, 'as from someone you met')
})

test('Bluetooth comes before the radio, even with their node heard', async (t) => {
  const mine = phone(t, 'a')
  const theirs = phone(t, 'b')
  const { friend } = await meet(mine, theirs, { node: IVAN })
  const unlink = await link(mine, theirs)
  hearNode(mine.radio)

  t.equal(mine.messenger.routeFor(friend), 'log')
  unlink()
})

test('connected over the internet, not close by: the log first, as it says when it arrived', async (t) => {
  const mine = phone(t, 'a')
  const theirs = phone(t, 'b')
  const { friend } = await meet(mine, theirs, { node: IVAN })
  const unlink = await link(mine, theirs, 'direct')
  const nostr = new FakeNostr()
  mine.messenger.addPaths({ nostr: nostr as never, ntfy: null, geo: null })
  mine.messenger.link(friend, { nostr: 'a'.repeat(64) })

  t.equal(mine.messenger.routeFor(friend), 'log', 'no radio heard, no relay up')
  nostr.relay(true)
  t.equal(
    mine.messenger.routeFor(friend),
    'log',
    'before Nostr, which says only that a relay took it'
  )
  hearNode(mine.radio)
  t.equal(mine.messenger.routeFor(friend), 'log', 'and before the radio')

  const arrived = once(theirs.messenger, 'message')
  const delivered = once(mine.messenger, 'update', (m) => m.state === 'delivered')
  const msg = mine.messenger.send(friend, 'over there?')
  t.equal(msg.via, 'log')
  t.equal(msg.link, undefined, 'nothing carried it yet')
  t.equal((await arrived).link, 'direct')
  await delivered
  t.equal(msg.link, 'direct')
  t.equal(msg.state, 'delivered')

  unlink()
  nostr.relay(false)
  for (let i = 0; i < 100 && mine.messenger.routeFor(friend) === 'log'; i++) {
    await new Promise((resolve) => setTimeout(resolve, 10))
  }
  t.equal(mine.messenger.routeFor(friend), 'lora', 'gone: the usual way')
})

test('close by, replies and reactions both ways are on the very messages', async (t) => {
  const mine = phone(t, 'a')
  const theirs = phone(t, 'b')
  const { friend, me } = await meet(mine, theirs)
  const unlink = await link(mine, theirs)
  // Two that begin alike, so the words alone can't say which.
  const come = async (from: Messenger, to: Messenger, send: () => void) => {
    const arrived = once(to, 'message')
    const delivered = once(from, 'update', (m) => m.state === 'delivered')
    send()
    await Promise.all([arrived, delivered])
  }
  const [a, b] = [mine.messenger, theirs.messenger]
  await come(a, b, () => a.send(friend, 'see you at six'))
  await come(a, b, () => a.send(friend, 'see you at nine'))
  await come(b, a, () => b.react(b.thread(me)[0], '👍'))
  await come(b, a, () => b.reply(b.thread(me)[1], 'too late'))
  await come(a, b, () => a.react(a.thread(friend)[3], '😢'))

  for (const [messenger, contact] of [
    [a, friend],
    [b, me]
  ] as [Messenger, Contact][]) {
    const thread = messenger.thread(contact)
    const { on, lines } = messenger.reactions(contact)
    t.equal(on.get(thread[0])![0].emoji, '👍')
    t.equal(messenger.original(thread[3]), thread[1])
    t.equal(on.get(thread[3])![0].emoji, '😢')
    t.deepStrictEqual([...lines.keys()], [thread[2], thread[4]])
  }
  unlink()
})

test('a reply that waited for a relay says what it answers when it goes over the log', async (t) => {
  const { mine, theirs, friend, me, nostr } = await away(t)
  const id = 'c'.repeat(64)
  nostr.hear('b'.repeat(64), 'dinner at 8?', Date.now(), id)
  const asked = mine.messenger.thread(friend)[0]
  const sent = theirs.messenger.send(me, 'dinner at 8?', { via: 'nostr' })
  sent.rumor = id
  const reply = mine.messenger.reply(asked, 'yes')
  t.ok(isWaiting(reply))
  const arrived = once(theirs.messenger, 'message')
  const unlink = await link(mine, theirs)
  await arrived
  const got = theirs.messenger.thread(me).at(-1)!
  t.equal(got.answers, id)
  t.equal(theirs.messenger.original(got), sent)
  unlink()
})

test('sent over Nostr while apart, it goes again over the log once you meet, and shows once', async (t) => {
  const mine = phone(t, 'a')
  const theirs = phone(t, 'b')
  const { friend, me } = await meet(mine, theirs)
  const nostr = new FakeNostr()
  mine.messenger.addPaths({ nostr: nostr as never, ntfy: null, geo: null })
  mine.messenger.link(friend, { nostr: 'b'.repeat(64) })
  const theirNostr = new FakeNostr()
  theirs.messenger.addPaths({ nostr: theirNostr as never, ntfy: null, geo: null })
  theirs.messenger.link(me, { nostr: 'a'.repeat(64) })
  nostr.relay(true)

  // Their phone reaches no relay: it never gets there.
  const msg = mine.messenger.send(friend, 'dinner at 8?')
  t.equal(msg.via, 'nostr')
  t.equal(msg.state, 'sent')
  t.equal(msg.rumor, 'rumor-1')

  const arrived = once(theirs.messenger, 'message')
  const delivered = once(
    mine.messenger,
    'update',
    (m) => m.id === msg.id && m.state === 'delivered'
  )
  const unlink = await link(mine, theirs)
  const got = await arrived
  t.equal(got.text, 'dinner at 8?')
  t.equal(got.via, 'log')
  t.equal(theirs.messenger.trust(got), 'proven')
  await delivered
  t.equal(msg.via, 'nostr', 'still said to have gone over Nostr')

  // Their relay comes back with the original: it's the same message.
  theirNostr.hear('a'.repeat(64), 'dinner at 8?', msg.time, 'rumor-1')
  const lines = theirs.messenger.thread(me)
  t.equal(lines.length, 1, 'shown once')
  t.equal(lines[0].also, 'nostr')

  // Another message with the same words is another message.
  theirNostr.hear('a'.repeat(64), 'dinner at 8?', msg.time, 'rumor-2')
  t.equal(theirs.messenger.thread(me).length, 2)

  // Delivered, nothing goes again.
  const before = JSON.stringify(mine.ble.toJSON())
  mine.messenger._sendAgain()
  t.equal(JSON.stringify(mine.ble.toJSON()), before)
  unlink()
})

test('waiting for the one relay, it goes over the log once you meet, before anything new', async (t) => {
  const { mine, theirs, friend, me, nostr, theirNostr } = await away(t)

  const first = mine.messenger.send(friend, 'first')
  const next = mine.messenger.send(friend, 'next')
  t.ok(isWaiting(first) && isWaiting(next))

  const both = once(mine.messenger, 'update', (m) => m.id === next.id && m.state === 'delivered')
  const unlink = await link(mine, theirs)
  await until(() => mine.messenger.routeFor(friend) === 'log')
  const last = mine.messenger.send(friend, 'last')
  t.equal(last.via, 'log')
  await both
  t.equal(first.state, 'delivered')
  const lines = () => theirs.messenger.thread(me).map((m) => m.text)
  await until(() => lines().length === 3)
  t.deepStrictEqual(lines(), ['first', 'next', 'last'])

  // The relay is back: they have them, so nothing goes.
  nostr.sends.length = 0
  nostr.turn(OURS)
  t.equal(nostr.sends.length, 0)
  unlink()
})

test('the relay back before they said they have it: the same message by both, shown once', async (t) => {
  const { mine, theirs, friend, me, nostr, theirNostr } = await away(t)
  const msg = mine.messenger.send(friend, 'first')
  theirs.messenger._gotAgain = () => {}

  const arrived = once(theirs.messenger, 'message')
  const unlink = await link(mine, theirs)
  t.equal((await arrived).text, 'first')
  t.ok(isWaiting(msg), 'nobody said they have it')

  nostr.turn(OURS)
  t.equal(msg.state, 'sent')
  const { out } = nostr.sends.at(-1)! as any
  theirNostr.hear('a'.repeat(64), 'first', out.written, msg.rumor)
  t.equal(theirs.messenger.thread(me).length, 1)
  unlink()
})

test('it starts to wait with the phones linked already: it goes over the log by itself', async (t) => {
  const { mine, theirs, friend, me, nostr } = await away(t)
  nostr.turn(OURS)
  // The relay looked up, and never answered.
  const { send } = nostr
  nostr.send = (peer, out) => ({ ...send.call(nostr, peer, out), state: 'sending' })
  const msg = mine.messenger.send(friend, 'first')
  const unlink = await link(mine, theirs)
  await until(() => mine.messenger.routeFor(friend) === 'log')
  t.equal(theirs.messenger.thread(me).length, 0)

  nostr.turn('wss://public.test')
  nostr.emit('sent', { via: 'nostr', id: 1, state: 'failed', reason: 'RELAY_OFFLINE' })
  await until(() => msg.state === 'delivered')
  t.equal(msg.state, 'delivered')
  t.equal(theirs.messenger.thread(me).length, 1)
  unlink()
})

test('their Nostr key gone while a message waits: it still goes over the log, and so does the next', async (t) => {
  const { mine, theirs, friend, me } = await away(t)
  const first = mine.messenger.send(friend, 'first')
  friend.nostr = []
  const unlink = await link(mine, theirs)
  await until(() => first.state === 'delivered')
  t.equal(first.state, 'delivered')
  mine.messenger.send(friend, 'next')
  await until(() => theirs.messenger.thread(me).length === 2)
  t.deepStrictEqual(
    theirs.messenger.thread(me).map((m) => m.text),
    ['first', 'next']
  )
  unlink()
})

test('refused by the relay once it is in their log: retried, they see it once', async (t) => {
  const { mine, theirs, friend, me, nostr } = await away(t)
  const msg = mine.messenger.send(friend, 'first')
  const answer = theirs.messenger._gotAgain
  let held: (() => void) | null = null
  theirs.messenger._gotAgain = (...args) => {
    held = () => answer.apply(theirs.messenger, args)
  }
  const unlink = await link(mine, theirs)
  await until(() => held !== null)

  const { send } = nostr
  nostr.send = (peer, out) => ({
    ...send.call(nostr, peer, out),
    state: 'failed',
    reason: 'blocked: no'
  })
  nostr.turn(OURS)
  t.equal(msg.state, 'failed')
  mine.messenger.retry(msg)
  held!()
  await until(() => msg.state === 'delivered')
  t.equal(msg.state, 'delivered', 'their word counts, whatever the relay said')
  t.equal(theirs.messenger.thread(me).length, 1)
  unlink()
})

test('the original first, then its copy over the log: one message', async (t) => {
  const mine = phone(t, 'a')
  const theirs = phone(t, 'b')
  const { friend, me } = await meet(mine, theirs)
  const nostr = new FakeNostr()
  mine.messenger.addPaths({ nostr: nostr as never, ntfy: null, geo: null })
  mine.messenger.link(friend, { nostr: 'b'.repeat(64) })
  const theirNostr = new FakeNostr()
  theirs.messenger.addPaths({ nostr: theirNostr as never, ntfy: null, geo: null })
  theirs.messenger.link(me, { nostr: 'a'.repeat(64) })
  nostr.relay(true)

  const msg = mine.messenger.send(friend, 'here?')
  theirNostr.hear('a'.repeat(64), 'here?', msg.time, msg.rumor)
  const folded = once(theirs.messenger, 'update', (m) => m.also === 'log')
  const unlink = await link(mine, theirs)
  await folded
  const lines = theirs.messenger.thread(me)
  t.equal(lines.length, 1)
  t.equal(lines[0].via, 'nostr')
  t.equal(lines[0].link, 'bluetooth', 'how the copy came')
  unlink()
})

test('their ekho from before keeps the copy unread: not delivered, and it goes again next run', async (t) => {
  const mine = phone(t, 'a')
  const theirs = phone(t, 'b')
  const { friend } = await meet(mine, theirs)
  const nostr = new FakeNostr()
  mine.messenger.addPaths({ nostr: nostr as never, ntfy: null, geo: null })
  mine.messenger.link(friend, { nostr: 'b'.repeat(64) })
  nostr.relay(true)
  // As an older ekho: the copy is kept in the log and never read.
  theirs.messenger._onagain = () => {}

  const msg = mine.messenger.send(friend, 'dinner at 8?')
  const unlink = await link(mine, theirs)
  await new Promise((resolve) => setTimeout(resolve, 500))
  t.equal(msg.state, 'sent', 'the log has it, but nobody said they do')
  unlink()
})

test('sent again to an ekho that never answers, at most three copies of it go in the log', async (t) => {
  const mine = phone(t, 'a')
  const theirs = phone(t, 'b')
  const { friend } = await meet(mine, theirs)
  const nostr = new FakeNostr()
  mine.messenger.addPaths({ nostr: nostr as never, ntfy: null, geo: null })
  mine.messenger.link(friend, { nostr: 'b'.repeat(64) })
  nostr.relay(true)
  theirs.messenger._onagain = () => {}
  const msg = mine.messenger.send(friend, 'dinner at 8?')

  let copies = 0
  const { logs } = mine.messenger
  const send = logs!.send.bind(logs)
  logs!.send = (peer, out) => {
    if (out.data?.type === AGAIN) copies++
    return send(peer, out)
  }
  const unlink = await link(mine, theirs)
  for (let run = 0; run < 5; run++) {
    // As after a restart: what went this run is forgotten, the message kept.
    mine.messenger._sentAgain.clear()
    mine.messenger._sendAgain()
  }
  t.equal(copies, 3)
  t.equal(msg.state, 'sent')
  t.equal(mine.messenger.toJSON().threads[friend.id].at(-1)!.copies, 3, 'counted in what is saved')
  unlink()
})

test('lines from before rumor ids: the copy finds its original by words and time, and shows once', async (t) => {
  const mine = phone(t, 'a')
  const theirs = phone(t, 'b')
  const { friend, me } = await meet(mine, theirs)
  const nostr = new FakeNostr()
  mine.messenger.addPaths({ nostr: nostr as never, ntfy: null, geo: null })
  mine.messenger.link(friend, { nostr: 'b'.repeat(64) })
  const theirNostr = new FakeNostr()
  theirs.messenger.addPaths({ nostr: theirNostr as never, ntfy: null, geo: null })
  theirs.messenger.link(me, { nostr: 'a'.repeat(64) })
  nostr.relay(true)

  const msg = mine.messenger.send(friend, 'ok')
  // Came over Nostr to an ekho that didn't keep ids.
  theirNostr.hear('a'.repeat(64), 'ok')
  let shown = 0
  theirs.messenger.on('message', () => shown++)

  const delivered = once(
    mine.messenger,
    'update',
    (m) => m.id === msg.id && m.state === 'delivered'
  )
  const unlink = await link(mine, theirs)
  await delivered
  const lines = theirs.messenger.thread(me)
  t.equal(lines.length, 1, 'shown once')
  t.equal(shown, 0, 'and not told again')
  t.equal(lines[0].rumor, msg.rumor, 'known by its id from now on')

  // The one the copy was of, held by a relay till now.
  theirNostr.hear('a'.repeat(64), 'ok', msg.dated, msg.rumor)
  t.equal(theirs.messenger.thread(me).length, 1, 'come late over Nostr, still once')
  unlink()
})

test('apart, the usual way: the radio for a heard node', async (t) => {
  const mine = phone(t, 'a')
  const theirs = phone(t, 'b')
  const { friend } = await meet(mine, theirs, { node: IVAN })
  hearNode(mine.radio)

  t.equal(mine.messenger.routeFor(friend), 'lora')
})

test('with no other way, it waits and goes once the phones are close', async (t) => {
  const mine = phone(t, 'a')
  const theirs = phone(t, 'b')
  const { friend, me } = await meet(mine, theirs)

  t.equal(mine.messenger.routeFor(friend), 'log', 'nothing else reaches them')
  const msg = mine.messenger.send(friend, 'see you at the gate')
  t.equal(msg.state, 'sending', 'waiting for them')

  const arrived = once(theirs.messenger, 'message')
  const unlink = await link(mine, theirs)
  const got = await arrived
  t.equal(got.text, 'see you at the gate')
  t.equal(got.contact, me.id, 'in the thread of whoever they met')
  unlink()
})

test('Bluetooth never sets the route for everyone else', async (t) => {
  const mine = phone(t, 'a')
  const theirs = phone(t, 'b')
  await meet(mine, theirs)
  const unlink = await link(mine, theirs)
  t.ok(mine.ble.live(), 'a phone is linked')
  t.ok(mine.messenger.route() !== 'log', 'only those met go over it')
  unlink()
})

test('joining two contacts keeps both sets of Bluetooth keys and both conversations', (t) => {
  const { messenger } = phone(t, 'a')
  const a = messenger.addContact({ name: 'Ana', ble: ['1'.repeat(64)] })
  messenger.addLog(a, 'l1')
  const b: Contact = messenger.addContact({ name: 'Ana', node: IVAN, ble: ['2'.repeat(64)] })
  messenger.addLog(b, 'l2')

  messenger.link(b, { ble: '1'.repeat(64) })

  t.equal(messenger.contacts.byBle('1'.repeat(64)), b)
  t.equal(messenger.contacts.byBle('2'.repeat(64)), b)
  t.equal(messenger.contacts.byLog('l1'), b)
  t.equal(messenger.contacts.byLog('l2'), b)
  t.equal(messenger.contacts.get(a.id), null)
})

test('meeting again adds a conversation and keeps the first; the newest is tried first', (t) => {
  const { messenger } = phone(t, 'a')
  const friend = messenger.addContact({ name: 'Friend', ble: ['1'.repeat(64)], saved: true })
  messenger.addLog(friend, 'f1')
  messenger.addLog(friend, 'f2')
  t.deepStrictEqual(
    friend.conversations.map((c) => c.id),
    ['f1', 'f2']
  )
  t.equal(messenger.contacts.byLog('f1'), friend, 'what comes on the first still lands')
  t.deepStrictEqual(messenger.peerOf(friend).addresses.log, ['f2', 'f1'])
})

test('sent while apart, delivered after a restart', async (t) => {
  const mine = phone(t, 'a')
  const theirs = phone(t, 'b')
  const { friend } = await meet(mine, theirs)
  const sent = mine.messenger.send(friend, 'before the restart')
  await new Promise((resolve) => setTimeout(resolve, 50))
  const saved = JSON.parse(JSON.stringify(mine.messenger.toJSON()))
  const state = mine.ble.toJSON()
  await mine.ble.close()

  const ble = new LogCarrier(mine.store, b4a.alloc(32, 'a'), { state, answer: 10 })
  const messenger = new Messenger({ heard: new Heard(), state: saved, logs: ble as never })
  const again = messenger.thread(messenger.contacts.get(friend.id)!).at(-1)!
  t.equal(again.state, 'sending', 'still waiting, not failed')
  t.equal(again.id, sent.id)
  await ble.ready()
  mine.ble = ble
  const delivered = once(messenger, 'update', (m) => m.state === 'delivered')
  const unlink = await link(mine, theirs)
  t.equal((await delivered).text, 'before the restart')
  unlink()
})

test('a message that arrives twice is kept once', async (t) => {
  const mine = phone(t, 'a')
  const theirs = phone(t, 'b')
  const { friend } = await meet(mine, theirs)
  const entry = { via: 'log', from: 'f1', id: 'abc:0', text: 'once', direct: true, at: 1 }
  mine.ble.emit('message', entry)
  mine.ble.emit('message', { ...entry })
  t.equal(mine.messenger.thread(friend).filter((m) => m.text === 'once').length, 1)
})

test('only conversations that changed are followed again; a deleted contact deletes them', async (t) => {
  const mine = phone(t, 'a')
  const theirs = phone(t, 'b')
  await meet(mine, theirs)
  const follow = mine.ble.follow.bind(mine.ble)
  let follows = 0
  mine.ble.follow = (id: string, f: any) => {
    follows++
    follow(id, f)
  }
  mine.messenger.emit('contacts')
  t.equal(follows, 0, 'nothing changed')

  mine.messenger.forget(mine.messenger.contacts.byLog('f1')!)
  await new Promise((resolve) => setTimeout(resolve, 50))
  t.notOk('f1' in mine.ble.toJSON().written, 'its log deleted')
  t.equal(mine.ble.reaches({ channel: false, addresses: { log: ['f1'] } }), 'no')
})

test('joining two contacts keeps every conversation followed and its log', async (t) => {
  const { messenger, ble } = phone(t, 'a')
  const a = messenger.addContact({ name: 'Ana', ble: ['1'.repeat(64)] })
  messenger.addLog(a, 'l1')
  const b = messenger.addContact({ name: 'Ana', node: IVAN })
  messenger.addLog(b, 'l2')
  messenger.addLog(b, 'l3')
  await Promise.all(['l1', 'l2', 'l3'].map((id) => ble.mine(id)))

  messenger.link(a, { node: IVAN })
  await new Promise((resolve) => setTimeout(resolve, 50))
  t.deepStrictEqual(Object.keys(ble.toJSON().written).sort(), ['l1', 'l2', 'l3'])
  for (const id of ['l1', 'l2', 'l3']) {
    t.equal(ble.reaches({ channel: false, addresses: { log: [id] } }), 'maybe', id)
  }
})

test("mirroring another device, its contacts don't touch this one's conversations", async (t) => {
  const mine = phone(t, 'a')
  const theirs = phone(t, 'b')
  await meet(mine, theirs)
  mine.messenger.setContacts([])
  await new Promise((resolve) => setTimeout(resolve, 50))
  t.equal(mine.ble.reaches({ channel: false, addresses: { log: ['f1'] } }), 'maybe')
  t.ok('f1' in mine.ble.toJSON().written)
})
