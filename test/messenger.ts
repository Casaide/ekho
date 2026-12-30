import tap from 'bare-tap'
import Irc from '../lib/irc.ts'
import Heard from '../lib/heard.ts'
import { canTakeOff } from '../lib/contacts.ts'
import Messenger from '../lib/messenger.ts'
import type { Contact } from '../lib/types.ts'
import { FakeRadio, FakeStream, clock, typing } from './helpers.ts'

const { test } = tap

const IVAN = '!a7c3e91f'

// What a radio on the default channel says it has: one unnamed, public primary.
const DEFAULT = [{ index: 0, name: '', role: 1, private: false }]

function setup() {
  const c = clock()
  const radio = new FakeRadio()
  const stream = new FakeStream()
  const irc = new Irc(stream as never, { nick: 'dom' })

  const messenger = new Messenger({
    heard: new Heard({ window: 60_000, now: c.now }),
    now: c.now,
    node: '!e2f4a910',
    mesh: true,
    ircChannel: '#sofiamesh'
  })

  messenger.setRadio(radio as never)
  messenger.setRadioChannels(DEFAULT)
  messenger.setIrc(irc)

  irc.connect()
  stream.serve(':irc.motaba.net 001 dom :Welcome\r\n')
  stream.lines.length = 0

  const ivan = messenger.contacts.add({ name: 'ivan', node: IVAN, nick: 'ivanp' })

  return { c, radio, stream, messenger, ivan }
}

function hearIvan(radio: FakeRadio) {
  radio.emit('message', {
    from: IVAN,
    name: 'ivan',
    text: 'on the ridge',
    snr: 5,
    rssi: -90,
    hops: 1,
    direct: true
  })
}

test('a node not heard for a while changes the way, and says so by itself', (t) => {
  const { c, radio, messenger, ivan } = setup()
  hearIvan(radio)
  messenger.checkHeard()
  t.equal(messenger.routeFor(ivan), 'lora')

  let said = 0
  messenger.on('status', () => said++)
  c.tick(30_000)
  messenger.checkHeard()
  t.equal(said, 0, 'still heard: nothing to say')

  c.tick(31_000)
  messenger.checkHeard()
  t.equal(messenger.routeFor(ivan), 'irc')
  t.equal(said, 1)
  messenger.checkHeard()
  t.equal(said, 1, 'once')
})

test('with no nodes heard, sends over IRC', (t) => {
  const { radio, stream, messenger, ivan } = setup()

  const msg = messenger.send(ivan, 'take the spare cable')

  t.equal(msg.via, 'irc')
  t.equal(msg.state, 'sent')
  t.equal(radio.sent.length, 0)
  t.deepStrictEqual(stream.lines, ['PRIVMSG ivanp :take the spare cable'])
})

test('with a node heard, sends over LoRa and waits for the ack', (t) => {
  const { radio, messenger, ivan } = setup()

  hearIvan(radio)

  const msg = messenger.send(ivan, 'nice')

  t.equal(msg.via, 'lora')
  t.equal(msg.state, 'sending')
  t.equal(radio.sent[0].opts.to, 0xa7c3e91f)
  t.equal(radio.sent[0].opts.id, msg.id)

  radio.emit('ack', { id: msg.id, delivered: true, reason: 'NONE' })

  t.equal(msg.state, 'delivered')
})

test('a failed LoRa message can be retried or sent via IRC', (t) => {
  const { radio, stream, messenger, ivan } = setup()

  hearIvan(radio)

  const msg = messenger.send(ivan, 'coming down before dark?')
  radio.emit('ack', { id: msg.id, delivered: false, reason: 'MAX_RETRANSMIT' })

  t.equal(msg.state, 'failed')
  t.equal(msg.reason, 'MAX_RETRANSMIT')

  messenger.retry(msg)

  t.equal(msg.state, 'sending')
  t.equal(radio.sent.length, 2)

  radio.emit('ack', { id: msg.id, delivered: false, reason: 'MAX_RETRANSMIT' })
  messenger.sendViaIrc(msg)

  t.equal(msg.via, 'irc')
  t.equal(msg.state, 'sent')
  t.equal(stream.lines.length, 1)
})

test('the route falls back to IRC once nodes go quiet', (t) => {
  const { c, radio, messenger } = setup()

  hearIvan(radio)
  t.equal(messenger.route(), 'lora')

  c.tick(60_001)
  t.equal(messenger.route(), 'irc')
})

test('one thread per person, whichever path a message took', (t) => {
  const { radio, stream, messenger, ivan } = setup()

  hearIvan(radio)
  stream.serve(':ivanp!u@host PRIVMSG dom :also on irc\r\n')

  const thread = messenger.thread(ivan)

  t.equal(thread.length, 2)
  t.deepStrictEqual(
    thread.map((m) => m.via),
    ['lora', 'irc']
  )
})

test("while LoRa is up, only the bridge's copies of Meshtastic channel lines are skipped", (t) => {
  const { radio, stream, messenger } = setup()

  hearIvan(radio)
  // Heard by our radio already: the IRC copy is skipped.
  stream.serve(':Ivan|mt!u@host PRIVMSG #sofiamesh :new node up\r\n')
  // Never on our radio: kept.
  stream.serve(':georgi!u@host PRIVMSG #sofiamesh :from irc\r\n')
  stream.serve(':sho|mc!u@host PRIVMSG #sofiamesh :from meshcore\r\n')

  t.deepStrictEqual(
    messenger.thread(messenger.channel!).map((m) => m.from + ': ' + m.text),
    ['georgi: from irc', 'sho|mc: from meshcore']
  )
})

test('an IRC-only channel keeps every line, even while LoRa is up', (t) => {
  const { radio, stream, messenger } = setup()
  messenger.addChannel('#varna')

  hearIvan(radio)
  stream.serve(':Ivan|mt!u@host PRIVMSG #varna :hello varna\r\n')

  t.equal(messenger.thread(messenger.contacts.get('#varna')!).length, 1)
})

test('channel messages arrive over IRC when no nodes are heard', (t) => {
  const { stream, messenger } = setup()

  stream.serve(':georgi!u@host PRIVMSG #sofiamesh :new node up\r\n')

  const [msg] = messenger.thread(messenger.channel!)
  t.equal(msg.from, 'georgi')
  t.equal(msg.via, 'irc')
})

test('a message to a stranger on LoRa creates a contact', (t) => {
  const { radio, messenger } = setup()

  radio.emit('message', {
    from: '!5d02b7aa',
    name: 'MARI',
    text: 'hi',
    snr: 1,
    rssi: -100,
    hops: 2,
    direct: true
  })

  const maria = messenger.contacts.byNode('!5d02b7aa')
  t.ok(maria)
  t.equal(maria!.name, 'MARI')
  t.equal(messenger.thread(maria!).length, 1)
})

test('sending fails cleanly when no path is up', (t) => {
  const messenger = new Messenger()
  const ivan = messenger.contacts.add({ node: IVAN })

  const msg = messenger.send(ivan, 'hello?')

  t.equal(msg.state, 'failed')
  t.equal(msg.reason, 'RADIO_OFFLINE', 'the way there is to them, never one that is not')
})

test('linking a nick merges that IRC contact into the person', (t) => {
  const { c, radio, stream, messenger } = setup()

  stream.serve(':georgi!u@host PRIVMSG dom :from irc\r\n')
  c.tick(1000)
  radio.emit('message', {
    from: '!1b2c3d4e',
    name: 'GEO',
    text: 'from lora',
    snr: 1,
    rssi: -100,
    hops: 1,
    direct: true
  })

  const node = messenger.contacts.byNode('!1b2c3d4e')!
  messenger.link(node, { nick: 'georgi' })

  t.equal(messenger.contacts.byNick('georgi'), node)
  t.equal(messenger.contacts.get('irc:georgi'), null, 'the IRC-only contact is gone')
  t.deepStrictEqual(
    messenger.thread(node).map((m) => m.text),
    ['from irc', 'from lora']
  )
})

test('a reply or reaction quotes who said it and two words, then answers', (t) => {
  const { stream, messenger, ivan } = setup()

  const original = messenger.send(ivan, 'take the spare cable')
  messenger.react(original, '♥')
  t.equal(stream.lines[1], 'PRIVMSG ivanp :↩️ "dom: take the…": ♥', 'our own, by our nick')

  stream.serve(':ivanp!u@h PRIVMSG dom :ok\r\n')
  const theirs = messenger.thread(ivan).at(-1)!
  messenger.reply(theirs, 'see you at 9')
  t.equal(stream.lines[2], 'PRIVMSG ivanp :↩️ "ivanp: ok": see you at 9', 'nothing cut, no …')
})

test('a message on its way when the radio goes away has failed, unless the radio says it arrived', (t) => {
  const { radio, messenger, ivan } = setup()
  hearIvan(radio)
  const msg = messenger.send(ivan, 'hi')
  const again = messenger.send(ivan, 'you there?')
  const before = again.id
  let said = 0
  messenger.on('update', () => said++)

  radio.emit('close')
  t.equal(msg.state, 'failed')
  t.equal(msg.reason, 'INTERRUPTED')
  t.equal(again.state, 'failed')
  t.equal(said, 2, 'and the screen and linked devices are told')

  const back = new FakeRadio()
  messenger.setRadio(back as never)
  hearIvan(back)
  messenger.retry(again)
  t.equal(again.state, 'sending')
  back.emit('ack', { id: before, delivered: false, reason: 'MAX_RETRANSMIT' })
  t.equal(again.state, 'sending', 'what became of the first try is not this one')
  back.emit('ack', { id: msg.id, delivered: true, reason: 'NONE' })
  t.equal(msg.state, 'delivered')
})

test('tried again while the radio is away, a message still turns to delivered if the first arrived', (t) => {
  const { radio, messenger, ivan } = setup()
  hearIvan(radio)
  const msg = messenger.send(ivan, 'hi')
  const { id } = msg
  radio.emit('close')
  messenger.retry(msg)
  t.equal(msg.reason, 'RADIO_OFFLINE')

  const back = new FakeRadio()
  messenger.setRadio(back as never)
  back.emit('ack', { id, delivered: true, reason: 'NONE' })
  t.equal(msg.state, 'delivered')
})

test('a radio replaced without a word leaves nothing sending', (t) => {
  const { radio, messenger, ivan } = setup()
  hearIvan(radio)
  const msg = messenger.send(ivan, 'hi')
  messenger.setRadio(new FakeRadio() as never)
  t.equal(msg.state, 'failed')
})

test('state survives a restart, and unanswered sends come back failed', (t) => {
  const { radio, messenger, ivan } = setup()

  hearIvan(radio)
  messenger.send(ivan, 'still waiting for an ack')

  const restarted = new Messenger({
    mesh: true,
    ircChannel: '#sofiamesh',
    state: JSON.parse(JSON.stringify(messenger))
  })
  const thread = restarted.thread(restarted.contacts.byNode(IVAN)!)

  t.equal(thread.length, 2)
  t.equal(thread[1].state, 'failed')
  t.equal(thread[1].reason, 'INTERRUPTED')
  t.equal(restarted.channel!.nicks[0], '#sofiamesh')
})

test('a chat with one person is saved whole; a channel and a request not answered, their newest', (t) => {
  const stream = new FakeStream()
  const messenger = new Messenger({
    mesh: true,
    ircChannel: '#sofiamesh',
    keep: 3,
    now: typing()
  })
  messenger.setIrc(new Irc(stream as never, { nick: 'dom' }))
  stream.serve(':irc.example.net 001 dom :Welcome\r\n')

  for (let i = 1; i <= 5; i++) {
    stream.serve(':ivanp!u@h PRIVMSG dom :' + i + '\r\n')
    stream.serve(':stranger!u@h PRIVMSG dom :' + i + '\r\n')
    stream.serve(':ivanp!u@h PRIVMSG #sofiamesh :' + i + '\r\n')
  }
  messenger.send(messenger.contacts.byNick('ivanp')!, 'got them all')

  const restarted = new Messenger({
    mesh: true,
    ircChannel: '#sofiamesh',
    keep: 3,
    state: JSON.parse(JSON.stringify(messenger))
  })
  const words = (nick: string) =>
    restarted.thread(restarted.contacts.byNick(nick)!).map((m) => m.text)
  t.deepStrictEqual(words('ivanp'), ['1', '2', '3', '4', '5', 'got them all'])
  t.deepStrictEqual(words('stranger'), ['3', '4', '5'])
  t.deepStrictEqual(words('#sofiamesh'), ['3', '4', '5'])
})

test('a room to control is saved with its newest lines only', (t) => {
  const messenger = new Messenger({ mesh: true, keep: 3 })
  const room = messenger.addFleet('ab'.repeat(32), 'workshop')
  for (let i = 1; i <= 5; i++) messenger.happened(room, 'lamp ' + i)
  const saved = messenger.toJSON().threads[room.id].map((m) => m.text)
  t.deepStrictEqual(saved, ['lamp 3', 'lamp 4', 'lamp 5'])
})

test('a replaced radio is let go', (t) => {
  const { radio, messenger, ivan } = setup()

  const fresh = new FakeRadio()
  messenger.setRadio(fresh as never)

  radio.emit('message', {
    from: IVAN,
    name: 'ivan',
    text: 'old radio',
    snr: 1,
    rssi: -100,
    hops: 0,
    direct: true
  })

  t.equal(messenger.thread(ivan).length, 0)
})

test('two contacts joined as one person keep every address, with an alias', (t) => {
  const { radio, stream, messenger } = setup()

  hearIvan(radio)
  stream.serve(':ivan_irc!u@host PRIVMSG dom :hi from irc\r\n')

  const lora = messenger.contacts.byNode(IVAN)!
  const irc = messenger.contacts.byNick('ivan_irc')!

  messenger.join(lora, irc)
  messenger.rename(lora, 'Ivan P')

  t.equal(messenger.contacts.byNick('ivan_irc'), lora)
  t.deepStrictEqual(lora.nicks, ['ivanp', 'ivan_irc'])
  t.equal(lora.alias, 'Ivan P')
  t.deepStrictEqual(
    messenger.thread(lora).map((m) => [m.via, m.address]),
    [
      ['lora', IVAN],
      ['irc', 'ivan_irc']
    ]
  )
})

test('a nick joined by mistake comes off, and writes as someone new', (t) => {
  const { stream, messenger } = setup()
  stream.serve(':ana!u@host PRIVMSG dom :from ekho\r\n')
  stream.serve(':ana_web!u@host PRIVMSG dom :from a browser\r\n')
  const ana = messenger.join(
    messenger.contacts.byNick('ana')!,
    messenger.contacts.byNick('ana_web')!
  )

  messenger.takeOff(ana, { nick: 'ANA_web' })
  t.deepStrictEqual(ana.nicks, ['ana'])
  t.equal(ana.name, 'ana')
  t.equal(messenger.thread(ana).length, 2, 'what was said stays')

  stream.serve(':ana_web!u@host PRIVMSG dom :hello again\r\n')
  const other = messenger.contacts.byNick('ana_web')!
  t.notEqual(other, ana)
  t.notEqual(other.id, ana.id)
  t.deepStrictEqual(
    messenger.thread(other).map((m) => m.text),
    ['hello again']
  )
  t.equal(messenger.thread(ana).length, 2)

  const again = new Messenger({ state: JSON.parse(JSON.stringify(messenger.toJSON())) })
  t.deepStrictEqual(again.contacts.get(ana.id)!.nicks, ['ana'], 'kept over a restart')
  t.equal(again.contacts.byNick('ana_web')!.id, other.id)
})

test('the nick they were first known by comes off, with its name, and is someone new', (t) => {
  const { stream, messenger } = setup()
  stream.serve(':ana!u@host PRIVMSG dom :hi\r\n')
  const ana = messenger.contacts.byNick('ana')!
  messenger.link(ana, { nick: 'boris|mt' })

  messenger.takeOff(ana, { nick: 'ana' })
  t.equal(ana.name, 'boris', 'called what is left')

  stream.serve(':ana!u@host PRIVMSG dom :hi again\r\n')
  const now = messenger.contacts.byNick('ana')!
  t.notEqual(now.id, ana.id, 'never the same conversation')
  t.equal(now.name, 'ana')
})

test('a radio joined by mistake comes off, and its messages are someone new', (t) => {
  const { radio, stream, messenger } = setup()
  hearIvan(radio)
  stream.serve(':georgi!u@host PRIVMSG dom :hi\r\n')
  const georgi = messenger.join(
    messenger.contacts.byNick('georgi')!,
    messenger.contacts.byNode(IVAN)!
  )
  t.ok(canTakeOff(georgi))

  messenger.takeOff(georgi, { node: IVAN })
  t.deepStrictEqual(georgi.nodes, [])
  t.equal(georgi.name, 'georgi')
  t.equal(messenger.contacts.byNode(IVAN), null)

  hearIvan(radio)
  t.notEqual(messenger.contacts.byNode(IVAN), georgi)
})

test('without the radio, someone is never called by its name', (t) => {
  const { radio, messenger } = setup()
  // As the app has it: the long name, where a message brings the short one.
  messenger.who = (node) => ({ node, name: 'Ivan Petrov', nick: null })
  hearIvan(radio)
  const ivan = messenger.contacts.byNode(IVAN)!
  t.notEqual(ivan.name, 'Ivan Petrov')
  messenger.takeOff(ivan, { node: IVAN })
  t.equal(ivan.name, 'ivanp', 'the nick left')
})

test('a radio keeps its name when a nick comes off', (t) => {
  const { radio, stream, messenger } = setup()
  hearIvan(radio)
  const ivan = messenger.contacts.byNode(IVAN)!
  const { name } = ivan
  stream.serve(':georgi!u@host PRIVMSG dom :hi\r\n')
  messenger.join(ivan, messenger.contacts.byNick('georgi')!)
  messenger.takeOff(ivan, { nick: 'georgi' })
  t.equal(ivan.name, name)
})

test('the last way to someone never comes off', (t) => {
  const messenger = new Messenger({})
  t.notOk(canTakeOff(messenger.addContact({ nicks: ['ana'] })))
  t.ok(canTakeOff(messenger.addContact({ nicks: ['bo'], nostr: 'ab'.repeat(32) })))
  t.notOk(
    canTakeOff(messenger.channel ?? messenger.addContact({ nicks: ['#a', '#b'], channel: true }))
  )
})

test('nobody is a saved contact until the user saves them, and saving survives a restart', (t) => {
  const { radio, stream, messenger } = setup()

  hearIvan(radio)
  stream.serve(':ivan_irc!u@host PRIVMSG dom :hi from irc\r\n')
  const lora = messenger.contacts.byNode(IVAN)!
  const irc = messenger.contacts.byNick('ivan_irc')!
  t.equal(lora.saved, false)
  t.equal(irc.saved, false)

  messenger.save(irc, true)
  // One person: saved if either half was.
  messenger.join(lora, irc)
  t.equal(lora.saved, true)

  const restored = new Messenger({ state: JSON.parse(JSON.stringify(messenger)) })
  t.equal(restored.contacts.byNode(IVAN)!.saved, true)

  restored.save(restored.contacts.byNode(IVAN)!, false)
  t.equal(restored.contacts.byNode(IVAN)!.saved, false)
  t.equal(restored.thread(restored.contacts.byNode(IVAN)!).length, 2)
})

test('someone not saved who writes first is a request until answered, saved or deleted', (t) => {
  const { radio, stream, messenger } = setup()

  hearIvan(radio)
  stream.serve(':georgi!u@host PRIVMSG dom :hi from irc\r\n')
  stream.serve(':maria|mt!u@host PRIVMSG dom :bridged\r\n')
  const ivan = messenger.contacts.byNode(IVAN)!
  const georgi = messenger.contacts.byNick('georgi')!
  const maria = messenger.contacts.byNick('maria|mt')!
  // Any network, bridged too; never a channel.
  t.deepStrictEqual(messenger.requests(), [ivan, georgi, maria])
  t.equal(messenger.isRequest(messenger.channel!), false)

  messenger.send(ivan, 'hello back')
  messenger.save(georgi, true)
  t.deepStrictEqual(messenger.requests(), [maria])

  messenger.forget(maria)
  t.equal(messenger.contacts.byNick('maria|mt'), null)
  t.deepStrictEqual(messenger.requests(), [])

  // Writing again after a delete is a new request, with only the new line.
  stream.serve(':maria|mt!u@host PRIVMSG dom :again\r\n')
  const again = messenger.contacts.byNick('maria|mt')!
  t.deepStrictEqual(messenger.requests(), [again])
  t.deepStrictEqual(
    messenger.thread(again).map((m) => m.text),
    ['again']
  )
})

test('a conversation the user starts is never a request', (t) => {
  const { messenger } = setup()
  const someone = messenger.addContact({ nicks: ['kestrel'] })
  t.equal(messenger.isRequest(someone), false, 'empty')
  messenger.send(someone, 'hi')
  t.equal(messenger.isRequest(someone), false)
})

test('a person with two nodes is sent to the one heard most recently', (t) => {
  const { c, radio, messenger, ivan } = setup()

  messenger.link(ivan, { node: '!5d02b7aa' })
  hearIvan(radio)
  c.tick(1000)
  radio.emit('position', { from: '!5d02b7aa' })

  const msg = messenger.send(ivan, 'which radio?')

  t.equal(msg.address, '!5d02b7aa')
  t.equal(radio.sent[0].opts.to, 0x5d02b7aa)
})

test('a channel saved under an old name is dropped for the current one', (t) => {
  const before = new Messenger({ mesh: true, ircChannel: '#mesh' })
  const state = JSON.parse(JSON.stringify(before))

  const after = new Messenger({ mesh: true, ircChannel: '#bulgaria', state })
  const channels = after.contacts.all().filter((c) => c.channel)

  t.deepStrictEqual(
    channels.map((c) => c.id),
    ['#bulgaria']
  )
})

test('regional channels are kept across restarts and go over IRC', (t) => {
  const radio = new FakeRadio()
  const stream = new FakeStream()
  const { now } = clock()
  const heard = new Heard({ now })

  const before = new Messenger({ mesh: true, ircChannel: '#bulgaria', heard, now })
  before.addChannel('#sofia')
  const state = JSON.parse(JSON.stringify(before))

  const m = new Messenger({
    mesh: true,
    ircChannel: '#bulgaria',
    ircChannels: ['#sofia'],
    heard,
    now,
    state
  })
  m.setRadio(radio as never)
  radio.emit('position', { from: '!a1b2c3d4' })
  const irc = new Irc(stream as never, { nick: 'dom' })
  m.setIrc(irc)
  stream.serve(':irc.motaba.net 001 dom :Welcome\r\n')

  const sofia = m.contacts.get('#sofia')!
  t.ok(sofia.channel)

  // LoRa is the route, yet a regional channel is IRC only.
  const msg = m.send(sofia, 'hello sofia')
  t.equal(msg.via, 'irc')
  t.equal(stream.lines.at(-1), 'PRIVMSG #sofia :hello sofia')

  m.removeChannel('#sofia')
  t.equal(m.contacts.get('#sofia'), null)
})

test('counts unread messages until a conversation is read, across restarts', (t) => {
  const radio = new FakeRadio()
  const time = clock()
  const m = new Messenger({ now: time.now, heard: new Heard({ now: time.now }) })
  m.setRadio(radio as never)

  const hello = { from: '!a1b2c3d4', name: 'ivan', snr: 1, rssi: -90, hops: 1, direct: true }
  radio.emit('message', { ...hello, text: 'one' })
  time.tick(1000)
  radio.emit('message', { ...hello, text: 'two' })
  const ivan = m.contacts.byNode('!a1b2c3d4')!
  t.equal(m.unread(ivan), 2)

  time.tick(1000)
  m.markRead(ivan)
  t.equal(m.unread(ivan), 0)

  time.tick(1000)
  radio.emit('message', { ...hello, text: 'three' })
  t.equal(m.unread(ivan), 1)

  const restored = new Messenger({ state: JSON.parse(JSON.stringify(m)), now: time.now })
  t.equal(restored.unread(restored.contacts.byNode('!a1b2c3d4')!), 1)
})

test('marked unread to come back to, a chat is until it is read', (t) => {
  const radio = new FakeRadio()
  const m = new Messenger()
  m.setRadio(radio as never)
  radio.emit('message', { from: '!a1b2c3d4', name: 'ivan', text: 'one', direct: true })
  const ivan = m.contacts.byNode('!a1b2c3d4')!
  m.markRead(ivan)
  // What you said last is no line to read.
  m.send(ivan, 'and you?')
  t.ok(m.canUnread(ivan))
  let said = 0
  m.on('read', () => said++)
  m.markUnread(ivan)
  t.equal(m.unread(ivan), 1)
  t.equal(said, 1, 'told, so it is saved and shown')

  const restored = new Messenger({ state: JSON.parse(JSON.stringify(m)) })
  t.equal(restored.unread(restored.contacts.byNode('!a1b2c3d4')!), 1, 'across restarts')

  // Each device's own: the phone's whole state neither brings one nor takes it.
  const mac = new Messenger({ state: JSON.parse(JSON.stringify(m)) })
  const there = () => mac.contacts.byNode('!a1b2c3d4')!
  mac.markRead(there())
  mac.adopt(JSON.parse(JSON.stringify(m)))
  t.equal(mac.unread(there()), 0, "not the phone's")
  mac.markUnread(there())
  m.markRead(ivan)
  mac.adopt(JSON.parse(JSON.stringify(m)))
  t.equal(mac.unread(there()), 1, 'its own kept')

  m.markRead(ivan)
  t.equal(m.unread(ivan), 0)

  const lena = m.contacts.add({ node: '!a7c3e91f', name: 'Lena' })
  m.send(lena, 'hi')
  t.notOk(m.canUnread(lena), 'nothing of theirs')
})

test('a channel the radio also has goes over LoRa on that channel; others over IRC', (t) => {
  const radio = new FakeRadio()
  const stream = new FakeStream()
  const time = clock()
  const heard = new Heard({ now: time.now })
  const m = new Messenger({
    mesh: true,
    ircChannel: '#bulgaria',
    ircChannels: ['#sofia', '#varna'],
    heard,
    now: time.now
  })
  m.setRadio(radio as never)
  radio.emit('position', { from: '!a1b2c3d4' })
  m.setIrc(new Irc(stream as never, { nick: 'dom' }))
  stream.serve(':irc.motaba.net 001 dom :Welcome\r\n')

  m.setRadioChannels([
    { index: 0, name: '', role: 1, private: false },
    { index: 1, name: 'Sofia', role: 2, private: false },
    { index: 2, name: null, role: 0, private: false }
  ])

  const sofia = m.contacts.get('#sofia')!
  const varna = m.contacts.get('#varna')!
  t.equal(m.radioChannel(m.channel!), 0)
  t.equal(m.radioChannel(sofia), 1)
  t.equal(m.radioChannel(varna), null)

  const toSofia = m.send(sofia, 'hi sofia')
  t.equal(toSofia.via, 'lora')
  t.deepStrictEqual(radio.sent.at(-1), {
    text: 'hi sofia',
    opts: { id: toSofia.id, channel: 1 }
  })
  t.equal(toSofia.state, 'sending')
  radio.emit('ack', { id: toSofia.id, delivered: true, reason: 'NONE' })
  t.equal(toSofia.state, 'relayed')

  const toVarna = m.send(varna, 'hi varna')
  t.equal(toVarna.via, 'irc')
  t.equal(stream.lines.at(-1), 'PRIVMSG #varna :hi varna')
})

test('a direct message to a node the radio doesn’t know, with no nick, fails at once', (t) => {
  const { radio, messenger } = setup()
  // Another node heard: LoRa is the route, but this one never was.
  radio.emit('position', { from: '!0000beef' })
  const stranger = messenger.contacts.add({ name: 'stranger', node: '!00c0ffee' })

  const msg = messenger.send(stranger, 'are you up?')

  t.equal(msg.via, 'lora')
  t.equal(msg.state, 'failed')
  t.equal(msg.reason, 'NO_NODE')
  t.equal(radio.sent.length, 0, 'nothing tried over the air')
})

test('the bridge’s radio repeating IRC onto the mesh is skipped while on IRC', (t) => {
  const { radio, stream, messenger } = setup()
  const line = {
    from: '!0000b41d',
    name: 'irc',
    text: 'it is worse there',
    snr: 5,
    rssi: -90,
    hops: 1,
    direct: false
  }

  stream.serve(':BLAGOY!u@h PRIVMSG #sofiamesh :it is worse there\r\n')
  radio.emit('message', line)
  t.deepStrictEqual(
    messenger.thread(messenger.channel!).map((m) => m.from),
    ['BLAGOY'],
    'once, with who said it'
  )

  const alone = new Messenger({ mesh: true, ircChannel: '#sofiamesh' })
  const own = new FakeRadio()
  alone.setRadio(own as never)
  own.emit('message', line)
  t.deepStrictEqual(
    alone.thread(alone.channel!).map((m) => m.text),
    ['it is worse there'],
    'without IRC, the radio’s copy is how the line arrives'
  )
})

test('the same line from someone joined across both paths shows once, marked both ways', (t) => {
  const { c, radio, stream, messenger } = setup()
  messenger.contacts.add({ name: 'blagoy', node: '!0b1a6000', nicks: ['BLAGOY', 'BLAGOY|mt'] })

  radio.emit('message', {
    from: '!0b1a6000',
    name: 'BLAGOY',
    text: 'it is  worse there',
    snr: 5,
    rssi: -90,
    hops: 1,
    direct: false
  })
  c.tick(5000)
  stream.serve(':BLAGOY!u@h PRIVMSG #sofiamesh :it is worse there\r\n')
  stream.serve(':georgi!u@h PRIVMSG #sofiamesh :it is worse there\r\n')

  const thread = messenger.thread(messenger.channel!)
  t.deepStrictEqual(
    thread.map((m) => m.from + ':' + m.via + (m.also ? '+' + m.also : '')),
    ['BLAGOY:lora+irc', 'georgi:irc'],
    'once for him; someone else saying the same is their own'
  )
})

test('the same line from someone not joined across paths shows twice', (t) => {
  const { radio, stream, messenger } = setup()
  radio.emit('message', {
    from: '!0b1a6000',
    name: 'BLAGOY',
    text: 'hi',
    snr: 5,
    rssi: -90,
    hops: 1,
    direct: false
  })
  stream.serve(':BLAGOY!u@h PRIVMSG #sofiamesh :hi\r\n')
  t.equal(messenger.thread(messenger.channel!).length, 2)
})

test('someone whose node the radio doesn’t know is written to over IRC, if they have a nick', (t) => {
  const { radio, stream, messenger } = setup()
  radio.emit('position', { from: '!0000beef' })
  const mirco = messenger.contacts.add({ name: 'mirco', node: '!00c0ffee', nick: 'mirco' })

  const msg = messenger.send(mirco, 'hey')

  t.equal(messenger.route(), 'lora', 'LoRa is the route')
  t.equal(msg.via, 'irc', 'but not to him')
  t.deepStrictEqual(stream.lines, ['PRIVMSG mirco :hey'])
  t.equal(radio.sent.length, 0)
})

test('a message sent translated keeps what was typed', (t) => {
  const { messenger, ivan } = setup()
  const msg = messenger.send(ivan, 'тръгвам в 9', { wrote: 'leaving at 9' })
  t.equal(msg.text, 'тръгвам в 9')
  t.equal(msg.wrote, 'leaving at 9')
})

test('a /me goes over IRC as an action, and reads as * nick does', (t) => {
  const { stream, messenger, ivan } = setup()
  const msg = messenger.send(ivan, 'waves', { action: true, via: 'irc' })
  t.equal(msg.text, '* dom waves')
  t.equal(stream.lines.at(-1), 'PRIVMSG ivanp :\x01ACTION waves\x01')
})

test('peers: a contact’s node and nick are one entry, under their contact', (t) => {
  const { radio, stream, messenger, ivan } = setup()
  hearIvan(radio)
  stream.serve(':irc.motaba.net 353 dom = #sofiamesh :dom ivanp mira\r\n')
  stream.serve(':irc.motaba.net 366 dom #sofiamesh :End\r\n')

  const peers = messenger.paths.peers()
  const entry = peers.find((p) => p.id === ivan.id)!
  t.deepStrictEqual(
    entry.via.map((v) => v.carrier + ' ' + v.address),
    ['lora ' + IVAN, 'irc ivanp']
  )
  t.equal(entry.best, 'lora')
  t.ok(
    peers.some((p) => p.id === 'irc:mira'),
    'a stranger is listed by address'
  )
})

test('with the radio channels hidden, only direct radio messages arrive', (t) => {
  const messenger = new Messenger({ mesh: false })
  const radio = new FakeRadio()
  messenger.setRadio(radio as never)

  t.equal(messenger.channel, null, 'no mesh channel')

  radio.emit('message', {
    from: IVAN,
    name: 'ivan',
    text: 'anyone out there?',
    snr: 5,
    rssi: -90,
    hops: 1,
    direct: false
  })
  hearIvan(radio)

  t.deepStrictEqual(
    messenger.contacts.all().map((c) => c.name),
    ['ivan'],
    'the channel line made no conversation'
  )
  t.equal(messenger.thread(messenger.contacts.byNode(IVAN)!).length, 1)
  t.ok(messenger.heard.count() > 0, 'still heard, for routing')
})

test('the radio channels shown with no IRC channel paired are radio only', (t) => {
  const messenger = new Messenger({ mesh: true })
  const radio = new FakeRadio()
  messenger.setRadio(radio as never)
  messenger.setRadioChannels(DEFAULT)

  const channel = messenger.channel!
  t.ok(channel.channel)
  t.deepStrictEqual(channel.nicks, [], 'nothing to reach on IRC')
  t.equal(messenger.radioChannel(channel), 0, 'the primary channel')

  radio.emit('message', {
    from: IVAN,
    name: 'ivan',
    text: 'anyone out there?',
    snr: 5,
    rssi: -90,
    hops: 1,
    direct: false
  })
  t.equal(messenger.thread(channel)[0].text, 'anyone out there?')
})

test('lines in an IRC channel not joined are dropped, not made a conversation', (t) => {
  const messenger = new Messenger({ ircChannels: ['#city'] })
  const stream = new FakeStream()
  const irc = new Irc(stream as never, { nick: 'ana' })
  messenger.setIrc(irc)
  irc.connect()
  stream.serve(':irc.example.net 001 ana :Welcome\r\n')

  stream.serve(':georgi!u@host PRIVMSG #lobby :hello lobby\r\n')
  stream.serve(':georgi!u@host PRIVMSG #city :hello city\r\n')

  t.deepStrictEqual(
    messenger.contacts.all().map((c) => c.id),
    ['#city'],
    'no conversation for #lobby, nor any other'
  )
  t.equal(messenger.thread(messenger.contacts.get('#city')!)[0].text, 'hello city')
  irc.quit()
})

test('nothing joined by default: no channel conversations at all', (t) => {
  const messenger = new Messenger()
  t.equal(messenger.channel, null)
  t.deepStrictEqual(
    messenger.contacts.all().filter((c) => c.channel),
    []
  )
})

test('the radio channels can be shown and hidden while running', (t) => {
  const messenger = new Messenger({ ircChannel: '#general', ircChannels: ['#general'] })
  const radio = new FakeRadio()
  messenger.setRadio(radio as never)
  messenger.setRadioChannels(DEFAULT)
  const line = {
    from: IVAN,
    name: 'ivan',
    text: 'anyone out there?',
    snr: 5,
    rssi: -90,
    hops: 1,
    direct: false
  }

  t.equal(messenger.channel, null)
  t.equal(messenger.radioChannelOf('#general'), null, 'an IRC channel like any other')

  messenger.setMesh(true)
  t.equal(messenger.channel!.id, '#general', 'its IRC channel and the radio are one')
  t.equal(messenger.radioChannelOf('#general'), 0)
  radio.emit('message', line)
  t.equal(messenger.thread(messenger.channel!).length, 1)

  messenger.setMesh(false)
  t.equal(messenger.channel, null)
  t.ok(messenger.contacts.get('#general'), 'still joined on IRC')
  t.equal(messenger.radioChannelOf('#general'), null)
  radio.emit('message', line)
  t.equal(messenger.thread(messenger.contacts.get('#general')!).length, 1, 'no more radio lines')
})

test('hiding radio channels with none paired on IRC closes the mesh conversation', (t) => {
  const messenger = new Messenger({ mesh: true })
  messenger.setMesh(false)
  t.equal(messenger.channel, null)
  t.equal(messenger.contacts.get('mesh'), null)
})

test('channel lines from two contacts joined as one person have one sender', (t) => {
  const { radio, stream, messenger } = setup()

  stream.serve(':Mir0!u@h PRIVMSG #sofiamesh :here\r\n')
  radio.emit('message', {
    from: '!0b1a6000',
    name: 'MirOo',
    text: 'aha',
    snr: 5,
    rssi: -90,
    hops: 1,
    direct: false
  })

  const [irc, lora] = messenger.thread(messenger.channel!)
  t.equal(messenger.sender(irc), null, 'not a contact yet')

  const nick = messenger.addContact({ nicks: ['Mir0'] })
  const node = messenger.addContact({ name: 'MirOo', nodes: ['!0b1a6000'] })
  messenger.join(nick, node)
  messenger.rename(nick, 'Miro')

  t.equal(messenger.sender(irc), nick)
  t.equal(messenger.sender(lora), nick)
  t.equal(messenger.sender(messenger.thread(messenger.channel!)[0]), nick)
})

test('a private radio channel is never paired with an IRC channel, whatever its name', (t) => {
  const radio = new FakeRadio()
  const stream = new FakeStream()
  const time = clock()
  const m = new Messenger({
    mesh: true,
    ircChannel: '#bulgaria',
    ircChannels: ['#home', '#sofia'],
    heard: new Heard({ now: time.now }),
    now: time.now
  })
  m.setRadio(radio as never)
  radio.emit('position', { from: '!a1b2c3d4' })
  m.setIrc(new Irc(stream as never, { nick: 'dom' }))
  stream.serve(':irc.example.net 001 dom :Welcome\r\n')

  m.setRadioChannels([
    // Its own key: private, even though #home exists on IRC.
    { index: 0, name: 'Home', role: 1, private: true },
    { index: 1, name: 'Sofia', role: 2, private: false }
  ])

  const home = m.contacts.get('#home')!
  t.equal(m.radioChannel(home), null, 'not paired by name')
  t.equal(m.radioChannelOf('#home'), null)
  t.equal(m.radioChannel(m.contacts.get('#sofia')!), 1, 'a public one still is')

  const msg = m.send(home, 'hello')
  t.equal(msg.via, 'irc', 'the IRC channel goes on IRC only')
  t.equal(radio.sent.length, 0, 'and nothing reaches the private channel')
})

test('a private unnamed primary is not the mesh channel either', (t) => {
  const radio = new FakeRadio()
  const time = clock()
  const m = new Messenger({
    mesh: true,
    ircChannel: '#bulgaria',
    heard: new Heard({ now: time.now }),
    now: time.now
  })
  m.setRadio(radio as never)

  m.setRadioChannels([{ index: 0, name: '', role: 1, private: true }])

  t.equal(m.radioChannel(m.channel!), null)
})

test('a channel whose privacy is unknown is taken as private', (t) => {
  const m = new Messenger({ ircChannels: ['#home'] })
  m.setRadioChannels([{ index: 0, name: 'Home', role: 1 } as never])
  t.equal(m.radioChannelOf('#home'), null)
})

test('showing or hiding the radio channels never changes which radio channel each is paired with', (t) => {
  const radio = new FakeRadio()
  const time = clock()
  const m = new Messenger({
    mesh: false,
    ircChannel: '#bulgaria',
    ircChannels: ['#bulgaria'],
    heard: new Heard({ now: time.now }),
    now: time.now
  })
  m.setRadio(radio as never)
  m.setRadioChannels([
    { index: 0, name: 'Home', role: 1, private: true },
    { index: 3, name: 'Bulgaria', role: 2, private: false }
  ])
  t.equal(m.radioChannelOf('#bulgaria'), 3)

  m.setMesh(true)
  t.equal(m.radioChannelOf('#bulgaria'), 3, 'shown: still Bulgaria, never Home')
  t.equal(m.radioChannel(m.channel!), 3)

  m.setMesh(false)
  t.equal(m.radioChannelOf('#bulgaria'), 3, 'hidden: Bulgaria keeps its IRC channel')

  m.setMesh(true)
  radio.emit('position', { from: '!a1b2c3d4' })
  const msg = m.send(m.channel!, 'hi')
  t.equal(radio.sent.at(-1)!.opts.channel, 3, 'and a message goes out on Bulgaria, not Home')
  t.equal(msg.via, 'lora')
})

test('before the radio says its channels, the mesh channel is paired with none', (t) => {
  const m = new Messenger({ mesh: true, ircChannel: '#bulgaria' })
  t.equal(m.radioChannel(m.channel!), null, 'not assumed to be the primary, which may be private')
})

test('nodes heard before a restart still count once the radio is back', (t) => {
  const time = clock()
  const before = new Messenger({ now: time.now, heard: new Heard({ now: time.now }) })
  const radio = new FakeRadio()
  before.setRadio(radio as never)
  radio.emit('position', { from: '!a1b2c3d4' })
  radio.emit('telemetry', { from: '!0badc0de' })
  time.tick(20 * 60 * 1000)
  radio.emit('position', { from: '!a1b2c3d4' })

  // An update or a restart: the radio reconnects, but nothing is heard yet.
  time.tick(60 * 1000)
  const heard = new Heard({ now: time.now })
  const after = new Messenger({ state: JSON.parse(JSON.stringify(before)), now: time.now, heard })
  after.setRadio(new FakeRadio() as never)

  t.equal(after.status().heard, 1, 'only the node heard inside the window')
  t.equal(after.status().route, 'lora')
  t.ok(heard.recent('!a1b2c3d4'))
  t.equal(heard.since('!0badc0de'), Infinity, 'one heard too long ago is let go')
})

test('someone gone from the phone’s list for a moment keeps their messages', (t) => {
  const phone = new Messenger({ mesh: true, ircChannel: '#mesh' })
  const ana = phone.addContact({ name: 'ana', nicks: ['ana'] })
  const other = phone.addContact({ name: 'other', nicks: ['other'] })
  const line = (ref: number, contact: Contact) =>
    ({ id: ref, ref, contact: contact.id, text: 't' + ref, state: 'received', time: ref }) as never
  const state = { ...phone.toJSON(), threads: { [ana.id]: [line(1, ana), line(2, ana)] } }
  const mac = new Messenger({ mesh: true, ircChannel: '#mesh' })
  mac.adopt(copyOf(state), { unread: new Set() })
  mac.setContacts(copyOf([{ ...other, nicks: ['other', 'ana'] }]))
  mac.setContacts(copyOf([ana, other]))
  const newest = { ...state, threads: { [ana.id]: [line(2, ana)] }, cut: [ana.id] }
  mac.adopt(copyOf(newest), { unread: new Set() })
  t.equal(mac.thread(mac.contacts.get(ana.id)!).length, 2)
})

function copyOf<T>(value: T): T {
  return JSON.parse(JSON.stringify(value))
}

test('a private first channel that moves takes its chat along: the public one starts empty', (t) => {
  const radio = new FakeRadio()
  const messenger = new Messenger({ mesh: true })
  messenger.setRadio(radio as never)
  const family = { name: 'Family', private: true }
  messenger.setRadioChannels([{ index: 0, role: 1, ...family }])
  const first = messenger.channel!
  first.notify = 'all'
  messenger.send(first, 'dinner at eight')

  const open = { index: 0, name: '', role: 1, private: false }
  messenger.setRadioChannels([open, { index: 2, role: 2, ...family }])
  const moved = messenger.contacts.get(messenger.roomId(2)!)!
  t.deepStrictEqual(
    messenger.thread(moved).map((m) => m.text),
    ['dinner at eight']
  )
  t.equal(moved.notify, 'all')
  t.equal(messenger.channel, first)
  t.equal(first.notify, null)
  t.equal(messenger.thread(first).length, 0)
  messenger.send(moved, 'or nine')
  t.equal(radio.sent.at(-1)!.opts.channel, 2)

  // Taken off instead, its chat has nowhere to go.
  messenger.send(first, 'hello all')
  messenger.setRadioChannels([open])
  t.equal(messenger.thread(first).length, 1)
})

test('one moved while ekho was closed takes its chat along too', (t) => {
  const family = { name: '', private: true, print: 'aa' }
  const earlier = new Messenger({ mesh: true })
  earlier.setRadio(new FakeRadio() as never)
  earlier.setRadioChannels([{ index: 0, role: 1, ...family }])
  earlier.send(earlier.channel!, 'dinner at eight')

  const state = JSON.parse(JSON.stringify(earlier))
  const messenger = new Messenger({ mesh: true, state })
  messenger.setRadioChannels([
    { index: 0, name: '', role: 1, private: false },
    { index: 1, role: 2, ...family, print: 'bb' },
    { index: 2, role: 2, ...family }
  ])
  t.equal(messenger.thread(messenger.contacts.get(messenger.roomId(2)!)!).length, 1)
  t.equal(messenger.thread(messenger.channel!).length, 0)
})

test('a public first channel keeps its chat, whatever a private one is called', (t) => {
  const channels = [
    { index: 0, name: '', role: 1, private: false },
    { index: 1, name: 'mesh', role: 2, private: true, print: 'aa' }
  ]
  const earlier = new Messenger({ mesh: true })
  earlier.setRadio(new FakeRadio() as never)
  earlier.setRadioChannels(channels)
  earlier.send(earlier.channel!, 'hello all')
  const state = JSON.parse(JSON.stringify(earlier))
  const messenger = new Messenger({ mesh: true, state })
  messenger.setRadioChannels(channels)
  t.equal(messenger.thread(messenger.channel!).length, 1)
})
