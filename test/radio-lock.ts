import tap from 'bare-tap'
import Messenger, { isWaiting } from '../lib/messenger.ts'
import Hub from '../lib/hub.ts'
import Mirror from '../lib/mirror.ts'
import Irc from '../lib/irc.ts'
import { changed, explain, signed } from '../lib/trust.ts'
import { radioLock } from '../lib/radio-lock.ts'
import { privacy, privacyOf, wentPrivate, allPrivate } from '../lib/ui/privacy.ts'
import { FakeLog, FakeRadio, FakeStream, settle } from './helpers.ts'

const { test } = tap

const LENA = '!a7c3e91f'
const OURS = '1'.repeat(64)
const HERS = '2'.repeat(64)

const user = (id: string, key: string | null, licensed = false) => ({
  id,
  longName: null,
  shortName: null,
  key,
  hardware: 0,
  role: 0,
  licensed,
  takes: true
})

// A radio with keys, as lib/sync.ts has it.
class LockingRadio extends FakeRadio {
  users = new Map<string, ReturnType<typeof user>>()
  given = new Map<string, string | null>()
  refused = new Set<string>()

  constructor(ours: string | null = OURS, hers: string | null = HERS) {
    super()
    this.users.set(this.id, user(this.id, ours))
    this.users.set(LENA, user(LENA, hers))
  }
}

function setup(radio = new LockingRadio()) {
  const messenger = new Messenger({ mesh: true })
  messenger.setRadio(radio as never)
  const hear = (text: string, more: object = {}) =>
    radio.emit('message', { from: LENA, name: 'Lena', text, direct: true, hops: 0, ...more })
  hear('hello', { locked: true, key: HERS })
  const lena = messenger.contacts.byNode(LENA)!
  return { messenger, radio, hear, lena }
}

test('radio lock: only between two radios with keys, neither set up for licensed use', (t) => {
  const radio = new LockingRadio()
  t.equal(radioLock(radio as never, LENA).key, HERS)
  radio.given.set(LENA, '3'.repeat(64))
  t.equal(radioLock(radio as never, LENA).key, '3'.repeat(64), 'the last it was given')
  radio.refused.add(LENA)
  t.equal(radioLock(radio as never, LENA).why, 'refused')

  t.equal(radioLock(new LockingRadio(null) as never, LENA).why, 'ours')
  t.equal(radioLock(new LockingRadio(OURS, null) as never, LENA).why, 'old', 'heard, with no key')
  t.equal(radioLock(new LockingRadio() as never, '!00000001').why, 'key', 'never heard of')
  t.equal(radioLock(new FakeRadio() as never, LENA).why, 'unknown')
  const ham = new LockingRadio()
  ham.users.set(LENA, user(LENA, HERS, true))
  t.equal(radioLock(ham as never, LENA).why, 'their-ham')
  ham.users.set(ham.id, user(ham.id, OURS, true))
  t.equal(radioLock(ham as never, LENA).why, 'ham')
})

test('a chat by radio is private when both radios have keys, and says why when not', (t) => {
  const { messenger, radio, lena } = setup()
  const now = privacy(messenger, lena, 'lora')
  t.equal(now.word, 'private')
  t.ok(now.says.includes('only you and Lena can read it'))
  t.ok(allPrivate(messenger, lena), 'the lock by her name too')

  const why = (r: FakeRadio) => {
    messenger.setRadio(r as never)
    const said = privacy(messenger, lena, 'lora')
    t.equal(said.locked, false)
    return said.says
  }
  t.ok(why(new LockingRadio(null)).includes('your radio has no key'))
  t.ok(
    why(new LockingRadio(OURS, null)).includes(
      "Lena's radio looks to be on an old version of meshtastic"
    )
  )
  radio.refused.add(LENA)
  t.ok(why(radio).includes("couldn't use the key"))
})

test('each radio message keeps how it went, whatever changes after', (t) => {
  const { messenger, hear, lena } = setup()
  const sent = messenger.send(lena, 'hi')
  hear('from my old radio', { locked: false, key: null })
  messenger.setRadio(new LockingRadio(OURS, null) as never)
  const open = messenger.send(lena, 'can others read this?')

  const [first, , old] = messenger.thread(lena)
  t.equal(wentPrivate(messenger, lena, first), true, 'hers came locked')
  t.equal(wentPrivate(messenger, lena, sent), true)
  t.equal(wentPrivate(messenger, lena, old), false)
  t.equal(wentPrivate(messenger, lena, open), false)
  t.equal(wentPrivate(messenger, lena, { via: 'lora' }), null, 'nothing claimed of an older one')
  t.notOk(privacyOf(messenger, lena, { via: 'lora' }).locked)
})

test('a private radio message is never sent another way by itself', (t) => {
  const { messenger, radio, lena } = setup()
  messenger.link(lena, { nick: 'lena' })
  const sent = messenger.send(lena, 'the code is 1234')
  t.equal(radio.sent.length, 1)
  radio.refused.add(LENA)
  radio.emit('ack', { id: sent.id, delivered: false, reason: 'PKI_FAILED' })
  t.equal(sent.state, 'failed')
  t.ok(messenger.sealed(sent), 'still private')
  t.equal(privacy(messenger, lena, 'lora').locked, false, 'and the chat says it no longer is')

  messenger.retry(sent)
  t.equal(radio.sent.length, 1, 'not without the lock')
  t.ok(isWaiting(sent), 'it waits for that')
  radio.refused.clear()
  radio.emit('keys')
  t.equal(radio.sent.length, 2)
  t.equal(sent.state, 'sending')

  // By IRC only as asked, without what was said privately before it.
  radio.emit('ack', { id: sent.id, delivered: false, reason: 'MAX_RETRANSMIT' })
  const stream = new FakeStream()
  messenger.setIrc(new Irc(stream as never, { nick: 'ana' }))
  stream.serve(':irc.example.net 001 ana :Welcome\r\n')
  messenger.sendViaIrc(sent)
  t.equal(sent.key, undefined)
  t.equal(privacyOf(messenger, lena, sent).locked, false)
})

test('what a private message said is never quoted where others can read it', (t) => {
  const { messenger, radio, hear, lena } = setup()
  messenger.link(lena, { nick: 'lena' })
  const stream = new FakeStream()
  messenger.setIrc(new Irc(stream as never, { nick: 'ana' }))
  stream.serve(':irc.example.net 001 ana :Welcome\r\n')
  hear('codeword swordfish tonight', { locked: true, key: HERS, id: 77 })
  const said = messenger.thread(lena).at(-1)!

  const reply = messenger.reply(said, 'got it')
  t.equal(reply.reply!.packet, 77, 'a reply of the radio itself')
  radio.emit('ack', { id: reply.id, delivered: false, reason: 'MAX_RETRANSMIT' })
  messenger.sendViaIrc(reply)
  t.equal(reply.text, '↩️ lena: got it')
  t.notOk(stream.lines.join(' ').includes('codeword'))

  // Nor in an open answer to a private message.
  radio.users.set(LENA, user(LENA, null))
  const open = messenger.reply(said, 'ok')
  t.equal(open.key, 'public')
  radio.emit('ack', { id: open.id, delivered: false, reason: 'MAX_RETRANSMIT' })
  messenger.sendViaIrc(open)
  t.equal(open.text, '↩️ lena: ok')
})

test('a private radio reply tried again over nostr says in its text what it answers', (t) => {
  const { messenger, radio, hear, lena } = setup()
  hear('codeword swordfish tonight', { locked: true, key: HERS, id: 77 })
  const reply = messenger.reply(messenger.thread(lena).at(-1)!, 'got it')
  radio.emit('ack', { id: reply.id, delivered: false, reason: 'MAX_RETRANSMIT' })
  messenger.routeFor = () => 'nostr'
  messenger.retry(reply)
  t.equal(reply.via, 'nostr')
  t.equal(reply.text, '↩️ "Lena: codeword swordfish…": got it')
  t.equal(reply.reply, undefined)
})

test('until the radio connects, a chat is as private as its last radio message was', (t) => {
  const { messenger, radio, lena } = setup()
  radio.emit('close')
  t.ok(privacy(messenger, lena, 'lora').locked)
  const sent = messenger.send(lena, 'on my way')
  t.ok(isWaiting(sent))

  const open = new LockingRadio(null)
  messenger.setRadio(open as never)
  t.ok(isWaiting(sent), 'shown as private, so not sent under a channel key')
  t.equal(open.sent.length, 0)

  const new_ = new Messenger({ mesh: true })
  const ivo = new_.addContact({ name: 'Ivo', nodes: [LENA] })
  t.equal(privacy(new_, ivo, 'lora').word, "can't tell yet", 'with nothing to go by')
})

test('a locked radio message is from their radio, met or not, and a new key is marked once', (t) => {
  const { messenger, hear, lena } = setup()
  const [first] = messenger.thread(lena)
  t.equal(messenger.trust(first), null, 'nothing to say')
  t.ok(signed(lena, first))
  t.ok(explain('unproven', 'Lena', first).includes('only the radio with its key'))
  messenger.met(lena, { nostr: 'a'.repeat(64) })
  t.ok(signed(lena, first), 'meeting takes nothing away')

  hear('by the channel key', { locked: false, key: null })
  t.equal(messenger.trust(messenger.thread(lena).at(-1)!), 'unproven')

  hear('new radio, who dis', { locked: true, key: '4'.repeat(64) })
  const rekeyed = messenger.thread(lena).at(-1)!
  t.equal(messenger.trust(rekeyed), 'suspect')
  t.notOk(signed(lena, rekeyed))
  t.ok(
    explain('suspect', 'Lena', rekeyed).includes('another key than the radio of Lena used before')
  )
  t.equal(changed('suspect', rekeyed), "their radio's key changed")
  t.equal(changed('unproven', first), null)
  messenger.save(lena, true)
  t.ok(messenger.opensLinks(lena, first))
  t.notOk(messenger.opensLinks(lena, rekeyed), 'its links wait for a tap')
  hear('still me', { locked: true, key: '4'.repeat(64) })
  t.equal(messenger.trust(messenger.thread(lena).at(-1)!), 'unproven', 'the one since')
})

test('a linked device says what the phone does, and what it calls private goes only so', async (t) => {
  const { messenger, radio, lena } = setup()
  const feed = new FakeLog()
  const outbox = new FakeLog()
  const hub = new Hub(messenger, feed as never, { every: 0 })
  hub.snapshot()
  hub.follow(outbox as never)
  const mac = new Messenger({ mesh: true })
  const mirror = new Mirror(mac, feed as never, outbox as never)
  await mirror.update()
  await settle()
  const there = mac.contacts.byNode(LENA)!
  t.equal(privacy(mac, there, 'lora').word, "can't tell yet", 'an older phone never says')

  hub.around({
    radioChannels: [],
    server: null,
    heard: {},
    nodes: [],
    irc: {},
    locks: messenger.radioLocks()
  } as never)
  await settle()
  t.ok(privacy(mac, there, 'lora').locked)

  // The phone's radio can't any more, and the other device doesn't know yet.
  radio.refused.add(LENA)
  mac.react(mac.thread(there)[0], '👍')
  const mine = mac.send(there, 'only for you')
  t.equal(mine.key, 'private', 'as shown, before the phone answers')
  await settle()
  t.equal(messenger.thread(lena)[0].reactions, undefined)
  t.equal(mac.thread(there)[0].reactions, undefined, 'taken back')
  t.equal(radio.sent.length, 0)
  t.ok(isWaiting(messenger.thread(lena).at(-1)!))
  radio.refused.clear()
  mac.send(there, 'and this')
  await settle()
  // What waited goes first, each once the radio is done with the one before.
  for (let i = 0; i < radio.sent.length; i++) {
    radio.emit('ack', { id: radio.sent[i].opts.id, delivered: true, reason: 'NONE' })
  }
  const went = radio.sent.map((s) => s.text)
  t.equal(went.length, 3)
  t.deepStrictEqual(went.slice(1), ['only for you', 'and this'])
  mirror.close()
  hub.close()
})
