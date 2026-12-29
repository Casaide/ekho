import tap from 'bare-tap'
import Irc from '../lib/irc.ts'
import Heard from '../lib/heard.ts'
import Contacts from '../lib/contacts.ts'
import Messenger from '../lib/messenger.ts'
import { invite, newChannel } from '../lib/channel-link.ts'
import { FakeNostr, FakeRadio, FakeStream, clock } from './helpers.ts'

const { test } = tap

const ANA = 'a'.repeat(64)
const IVAN = '!a7c3e91f'

function setup() {
  const c = clock()
  const radio = new FakeRadio()
  const stream = new FakeStream()
  const irc = new Irc(stream as never, { nick: 'dom' })
  const nostr = new FakeNostr()

  const messenger = new Messenger({
    heard: new Heard({ window: 60_000, now: c.now }),
    now: c.now,
    nostr: nostr as never
  })
  messenger.setRadio(radio as never)
  messenger.setIrc(irc)
  irc.connect()
  stream.serve(':irc.example.net 001 dom :Welcome\r\n')
  stream.lines.length = 0

  return { c, radio, stream, nostr, messenger }
}

function hearIvan(radio: FakeRadio) {
  radio.emit('message', {
    from: IVAN,
    name: 'ivan',
    text: 'up',
    snr: 5,
    rssi: -90,
    hops: 1,
    direct: true
  })
}

test('contacts: a Nostr key is an address like a node or a nick', (t) => {
  const contacts = new Contacts()
  const ana = contacts.add({ name: 'Ana', nostr: ANA })

  t.deepStrictEqual(ana.nostr, [ANA])
  t.equal(ana.id, 'nostr:' + ANA)
  t.equal(contacts.byNostr(ANA), ana)

  const ivan = contacts.add({ name: 'Ivan', node: IVAN })
  t.deepStrictEqual(ivan.nostr, [], 'none unless given')
  contacts.link(ivan, { nostr: 'b'.repeat(64) })
  t.equal(contacts.byNostr('b'.repeat(64)), ivan)

  contacts.remove(ana)
  t.equal(contacts.byNostr(ANA), null)
})

test('contacts saved before Nostr come back with no keys', (t) => {
  const contacts = new Contacts([
    { id: IVAN, name: 'ivan', nodes: [IVAN], nicks: [], channel: false, saved: true } as never
  ])
  t.deepStrictEqual(contacts.get(IVAN)!.nostr, [])
})

test('a contact with a key goes over Nostr while a relay is on and no node is heard', (t) => {
  const { nostr, stream, messenger } = setup()
  const ana = messenger.addContact({ name: 'Ana', nostr: ANA, nick: 'ana' })

  t.equal(messenger.routeFor(ana), 'irc', 'no relay on yet')

  nostr.relay(true)
  t.equal(messenger.routeFor(ana), 'nostr', 'private before IRC')

  const msg = messenger.send(ana, 'see you at the hut')
  t.equal(msg.via, 'nostr')
  t.equal(msg.state, 'sent')
  t.equal(msg.address, ANA)
  t.deepStrictEqual(nostr.sends[0].peer.addresses.nostr, [ANA])
  t.equal(stream.lines.length, 0, 'never both ways')
})

test('LoRa still comes first when their node is heard', (t) => {
  const { nostr, radio, messenger } = setup()
  nostr.relay(true)
  hearIvan(radio)
  const ivan = messenger.contacts.byNode(IVAN)!
  messenger.link(ivan, { nostr: ANA })

  t.equal(messenger.routeFor(ivan), 'lora')
})

test('without a key, nobody goes over Nostr', (t) => {
  const { nostr, messenger } = setup()
  nostr.relay(true)
  const georgi = messenger.addContact({ nick: 'georgi' })

  t.equal(messenger.routeFor(georgi), 'irc')
})

test('a Nostr message lands in the thread of whoever has that key', (t) => {
  const { nostr, messenger } = setup()
  const ana = messenger.addContact({ name: 'Ana', nostr: ANA, saved: true })

  nostr.hear(ANA, 'on my way')

  const [msg] = messenger.thread(ana)
  t.equal(msg.text, 'on my way')
  t.equal(msg.via, 'nostr')
  t.equal(msg.state, 'received')
  t.equal(msg.address, ANA)
})

test('a Nostr message a relay held goes where it was written, marked late', (t) => {
  const { c, nostr, messenger } = setup()
  const ana = messenger.addContact({ name: 'Ana', nostr: ANA, saved: true })
  c.tick(60 * 60_000)
  const asked = c.now() - 30 * 60_000

  nostr.hear(ANA, 'are you home?', asked)
  c.tick(1000)
  nostr.hear(ANA, 'never mind', c.now() - 1000)
  messenger.markRead(ana)
  c.tick(60_000)
  // Her phone reached no relay until now: this one was written before both.
  nostr.hear(ANA, 'leaving now', asked - 5 * 60_000)

  const thread = messenger.thread(ana)
  t.deepStrictEqual(
    thread.map((m) => m.text),
    ['leaving now', 'are you home?', 'never mind'],
    'in the order she wrote them'
  )
  t.equal(thread[0].time, asked - 5 * 60_000, 'shown with when she wrote it')
  t.equal(thread[0].late, true)
  t.equal(thread[1].late, true, 'the first came half an hour late too')
  t.equal(thread[2].late, undefined, 'a second late is on time')
  t.equal(messenger.unread(ana), 1, 'above where it was read, but not read')

  messenger.markRead(ana)
  t.equal(messenger.unread(ana), 0)
  t.equal(thread[0].unseen, undefined)
})

test('a phone a minute slow is not late', (t) => {
  const { c, nostr, messenger } = setup()
  const ana = messenger.addContact({ name: 'Ana', nostr: ANA, saved: true })
  c.tick(60 * 60_000)
  messenger.send(ana, 'home?')
  c.tick(1000)
  nostr.hear(ANA, 'yes', c.now() - 60_000)

  const thread = messenger.thread(ana)
  t.deepStrictEqual(
    thread.map((m) => m.text),
    ['home?', 'yes']
  )
  t.equal(thread[1].late, undefined)
})

test('a late message goes no further up than the last 20 lines, and still counts', (t) => {
  const { c, nostr, messenger } = setup()
  const ana = messenger.addContact({ name: 'Ana', nostr: ANA, saved: true })
  c.tick(60 * 60_000)
  for (let i = 0; i < 30; i++) {
    nostr.hear(ANA, 'line ' + i)
    c.tick(1000)
  }
  messenger.markRead(ana)
  nostr.hear(ANA, 'from 1970', 0)

  const thread = messenger.thread(ana)
  t.equal(
    thread.findIndex((m) => m.text === 'from 1970'),
    10
  )
  t.equal(messenger.unread(ana), 1)
})

test('read on another device: a late one put above stays unread here', (t) => {
  const { c, nostr, messenger } = setup()
  const ana = messenger.addContact({ name: 'Ana', nostr: ANA, saved: true })
  c.tick(60 * 60_000)
  nostr.hear(ANA, 'newest')
  messenger.markRead(ana)
  nostr.hear(ANA, 'held', c.now() - 30 * 60_000)
  t.equal(messenger.unread(ana), 1)

  // Read there up to the newest, maybe before this came.
  messenger.readTo(ana, messenger.thread(ana).at(-1)!.id)
  t.equal(messenger.unread(ana), 1)
  messenger.markRead(ana)
  t.equal(messenger.unread(ana), 0)
})

test('a late Nostr message after the last read one counts once', (t) => {
  const { c, nostr, messenger } = setup()
  const ana = messenger.addContact({ name: 'Ana', nostr: ANA, saved: true })
  nostr.hear(ANA, 'first')
  messenger.markRead(ana)
  c.tick(60 * 60_000)
  nostr.hear(ANA, 'second')
  nostr.hear(ANA, 'held', c.now() - 30 * 60_000)

  t.deepStrictEqual(
    messenger.thread(ana).map((m) => m.text),
    ['first', 'held', 'second']
  )
  t.equal(messenger.unread(ana), 2)
})

test('a Nostr message from someone not added is dropped, and comes once they are', (t) => {
  const { nostr, messenger } = setup()

  nostr.hear(ANA, 'hello?')
  t.equal(messenger.contacts.byNostr(ANA), null)
  t.equal(messenger.requests().length, 0)

  const ana = messenger.addKey(messenger.addContact({ name: 'Ana', nick: 'ana' }), ANA)
  t.deepStrictEqual(
    messenger.thread(ana).map((m) => m.text),
    ['🔑 Ana added you', 'hello?']
  )
})

test('the carrier is told who the saved contacts are', (t) => {
  const { nostr, messenger } = setup()
  messenger.addContact({ name: 'Ana', nostr: ANA, saved: true })
  messenger.addContact({ nostr: 'c'.repeat(64) })

  t.equal(nostr.known(ANA), true)
  t.equal(nostr.known('c'.repeat(64)), false)
  t.equal(nostr.known('d'.repeat(64)), false)
})

test('joining two contacts keeps both sets of keys', (t) => {
  const { messenger } = setup()
  const ana = messenger.addContact({ name: 'Ana', nick: 'ana' })
  const other = messenger.addContact({ nostr: ANA })

  messenger.join(ana, other)
  t.deepStrictEqual(ana.nostr, [ANA])
  t.equal(messenger.contacts.byNostr(ANA), ana)
})

test('linking a key someone else holds joins them', (t) => {
  const { nostr, messenger } = setup()
  nostr.hear(ANA, 'it is me, ana')
  const ana = messenger.addContact({ name: 'Ana', nick: 'ana', saved: true })

  messenger.link(ana, { nostr: ANA })

  t.equal(messenger.contacts.byNostr(ANA), ana)
  t.equal(messenger.thread(ana).length, 1)
})

test('keys are typed as npub or hex and kept as hex', async (t) => {
  const { toKey, npub, shortNpub } = await import('../lib/npub.ts')
  const hex = '3bf0c63fcb93463407af97a5e5ee64fa883d107ef9e558472c4eb9aaaefa459d'
  const shared = 'npub180cvv07tjdrrgpa0j7j7tmnyl2yr6yr7l8j4s3evf6u64th6gkwsyjh6w6'

  t.equal(npub(hex), shared)
  t.equal(toKey(shared), hex)
  t.equal(toKey(hex.toUpperCase()), hex)
  t.equal(toKey('npub1notakey'), null)
  t.equal(toKey('!a7c3e91f'), null)
  t.ok(shortNpub(hex).startsWith('npub180cvv07') && shortNpub(hex).endsWith('yjh6w6'))
})

test('a private line never goes by IRC or radio, even when those are the way now', (t) => {
  const { radio, stream, nostr, messenger } = setup()
  hearIvan(radio)
  const ivan = messenger.contacts.byNode(IVAN)!
  messenger.rename(ivan, 'Ivan')
  const both = messenger.addContact({ name: 'Ana', nicks: ['ana'], nostr: [ANA] })
  t.equal(messenger.routeFor(both), 'irc', 'no relay is on')

  const waits = messenger.sendPrivately(both, 'join my channel')
  t.equal(waits.via, 'nostr')
  t.equal(stream.lines.length, 0)
  t.equal(radio.sent.length, 0)

  nostr.relay(true)
  messenger.sendPrivately(both, 'join my channel')
  t.equal(nostr.sends.at(-1)!.out.text, 'join my channel')
  t.equal(stream.lines.length, 0)
  t.equal(radio.sent.length, 0)

  // Nor when it failed and IRC would take anything else.
  const failed = messenger.sendPrivately(both, invite(newChannel('Hikers')))
  failed.state = 'failed'
  messenger.sendViaIrc(failed)
  t.equal(failed.via, 'nostr')
  t.equal(stream.lines.length, 0)
})

test('what you write is in the chat before the work of sealing it, then goes in order', (t) => {
  const nostr = new FakeNostr()
  nostr.relay(true)
  const waiting: (() => void)[] = []
  const messenger = new Messenger({
    nostr: nostr as never,
    later: (fn: () => void) => waiting.push(fn)
  })
  const ana = messenger.contacts.add({ name: 'Ana', nostr: ANA, saved: true })
  const shown: string[] = []
  messenger.on('message', (msg: { text: string }) => shown.push(msg.text))
  const went = () => nostr.sends.map((s) => s.out.text)

  messenger.send(ana, 'one')
  messenger.send(ana, 'two')
  t.deepStrictEqual(shown, ['one', 'two'])
  t.deepStrictEqual(went(), [], 'not sealed yet')

  waiting.shift()!()
  t.deepStrictEqual(went(), ['one'])

  // Pausing or closing: nothing waits for a screen that's gone.
  messenger.sendNow()
  t.deepStrictEqual(went(), ['one', 'two'])
  waiting.shift()!()
  t.equal(went().length, 2, 'and nothing goes twice')
})

test('someone joined into another between writing and sending still gets it, once', (t) => {
  const nostr = new FakeNostr()
  nostr.relay(true)
  const waiting: (() => void)[] = []
  const messenger = new Messenger({
    nostr: nostr as never,
    later: (fn: () => void) => waiting.push(fn)
  })
  const ana = messenger.contacts.add({ name: 'Ana', nostr: ANA, saved: true })
  const nick = messenger.contacts.add({ nick: 'ana', saved: true })
  messenger.send(ana, 'hi')
  messenger.join(nick, ana)
  waiting.shift()!()
  t.equal(nostr.sends.length, 1)
  t.deepStrictEqual(nostr.sends[0].peer.addresses.nostr, [ANA])
})

test('one that cannot be sealed fails, to try again, and the next still goes', (t) => {
  const nostr = new FakeNostr()
  nostr.relay(true)
  const messenger = new Messenger({ nostr: nostr as never, later: () => {} })
  const ana = messenger.contacts.add({ name: 'Ana', nostr: ANA, saved: true })
  const send = nostr.send.bind(nostr)
  nostr.send = (peer, out, opts) => {
    if (out.text === 'one') throw new Error('bad key')
    return send(peer, out, opts)
  }
  const one = messenger.send(ana, 'one')
  messenger.send(ana, 'two')
  t.ok(messenger.unsent)
  messenger.sendNow()
  t.equal(one.state, 'failed')
  t.equal(one.reason, 'bad key')
  t.deepStrictEqual(
    nostr.sends.map((s) => s.out.text),
    ['two']
  )
  t.notOk(messenger.unsent)
})

test('a message that goes another way at once stays behind the one written before it', (t) => {
  const { messenger, nostr, stream } = setup()
  nostr.relay(true)
  messenger._later = () => {}
  const ana = messenger.contacts.add({ name: 'Ana', nostr: ANA, nick: 'ana', saved: true })
  messenger.send(ana, 'one')
  t.equal(nostr.sends.length, 0)
  messenger.send(ana, 'two', { via: 'irc' })
  t.equal(nostr.sends.length, 1, 'the first went before it')
  t.ok(stream.lines.some((line: string) => line.includes('two')))
})

test('over the radio and IRC a message goes at once, as nothing there takes long', (t) => {
  const messenger = new Messenger({ later: () => t.fail('waited') })
  const radio = new FakeRadio()
  messenger.setRadio(radio as never)
  hearIvan(radio)
  messenger.send(messenger.contacts.byNode(IVAN)!, 'hi')
  t.equal(radio.sent.length, 1)
})
