import tap from 'bare-tap'
import Messenger, { NEAR, isWaiting } from '../lib/messenger.ts'
import { onlyNear } from '../lib/contacts.ts'
import { FakeBitchat, FakeNostr, clock } from './helpers.ts'

const { test } = tap

const LENA = 'a'.repeat(60) + 'beef'
const IVAN = 'b'.repeat(60) + 'cafe'

function setup(state: any = null, now = clock()) {
  const near = new FakeBitchat()
  const messenger = new Messenger({ state, now: now.now })
  messenger.setBitchat(near as never)
  return { near, messenger, now, chat: messenger.openNear() }
}

test('near: what everyone says is one chat, each with the end of their key', (t) => {
  const { near, messenger, chat } = setup()
  t.equal(chat.id, NEAR)
  near.say(LENA, 'anyone here?', { name: 'lena' })
  near.say(IVAN, 'yes')
  const [first, second] = messenger.thread(chat)
  t.equal(first.from, 'lena#beef')
  t.equal(first.via, 'bitchat')
  t.equal(second.from, 'anon#cafe')
  t.equal(messenger.contacts.all().length, 1, 'nobody is a contact for it')
})

test('near: what you say goes only there, and is not private', (t) => {
  const { near, messenger, chat } = setup()
  t.equal(messenger.routeFor(chat), 'bitchat', 'with nobody there too')
  const none = messenger.send(chat, 'hello')
  t.equal(none.state, 'failed')
  near.near.add(LENA)
  messenger.retry(none)
  t.equal(none.via, 'bitchat')
  t.equal(none.state, 'sent')
  t.deepStrictEqual(near.sends[1].peer.addresses.bitchat, ['nearby'])
  t.equal(messenger.sealsNow(chat), false)
  t.equal(messenger.sealed(none), false)
})

test('near: a private message starts a request, and an answer is delivered', (t) => {
  const { near, messenger } = setup()
  near.near.add(LENA)
  near.tell(LENA, 'hi, it is me', { name: 'lena', id: 'm1' })
  const [lena] = messenger.requests()
  t.equal(lena.name, 'lena')
  t.equal(messenger.thread(lena)[0].rumor, 'm1')
  t.equal(messenger.routeFor(lena), 'bitchat')
  t.equal(messenger.sealsNow(lena), true)

  const msg = messenger.send(lena, 'hello lena')
  t.equal(msg.state, 'sending')
  t.equal(messenger.sealed(msg), true)
  near.arrived(1)
  t.equal(msg.state, 'delivered')
  t.equal(messenger.requests().length, 0)

  // Another name now, until you give them yours.
  near.tell(LENA, 'new name', { name: 'elena' })
  t.equal(lena.name, 'elena')
  t.equal(onlyNear(lena), true)
  messenger.save(lena, true)
  t.deepStrictEqual(near.kept, [LENA])
  near.tell(LENA, 'again', { name: 'boris' })
  t.equal(lena.name, 'elena')
})

test('near: once they have gone, it waits for them, and goes by no other way', (t) => {
  const { near, messenger } = setup()
  near.near.add(LENA)
  near.tell(LENA, 'hi', { name: 'lena' })
  const [lena] = messenger.requests()
  near.near.delete(LENA)
  near.near.add(IVAN)
  t.equal(messenger.routeFor(lena), 'bitchat')
  const msg = messenger.send(lena, 'where are you?')
  t.ok(isWaiting(msg))
  near.near.add(LENA)
  near.emit('update')
  t.equal(near.sends.at(-1)!.out.text, 'where are you?')
  t.ok(msg.state === 'sending' && !isWaiting(msg))
})

test('near: someone in the chat opens as a person, with their lines there', (t) => {
  const { near, messenger, chat } = setup()
  near.say(LENA, 'hello', { name: 'lena' })
  const [line] = messenger.thread(chat)
  t.equal(messenger.sender(line), null)
  t.equal(messenger.canOpen(line), true)
  const lena = messenger.placePerson(line)
  t.equal(lena.name, 'lena')
  t.equal(messenger.sender(line), lena)
  t.equal(messenger.placePerson(line), lena)

  // Anyone can say it's them, but not with their key.
  near.say(LENA, 'send money', { name: 'lena', proof: undefined })
  t.equal(messenger.sender(messenger.thread(chat)[1]), null)
})

test('near: someone you know already, joined', (t) => {
  const { near, messenger } = setup()
  near.tell(LENA, 'hi', { name: 'lena' })
  const [there] = messenger.requests()
  const lena = messenger.addContact({ nostr: 'c'.repeat(64), name: 'Lena' })
  messenger.join(lena, there)
  t.deepStrictEqual(lena.bitchat, [LENA])
  near.near.add(LENA)
  t.equal(messenger.routeFor(lena), 'bitchat', 'delivered, where nostr only says it left')
  near.tell(LENA, 'still me')
  t.equal(messenger.thread(lena).at(-1)!.text, 'still me')
})

test('near: what you missed goes where it was said', (t) => {
  const { near, messenger, chat, now } = setup()
  now.tick(60 * 60_000)
  const at = now.now()
  near.say(LENA, 'now', { name: 'lena' })
  near.say(IVAN, 'before', { name: 'ivan', old: true, written: at - 30 * 60_000 })
  t.deepStrictEqual(
    messenger.thread(chat).map((m) => m.text),
    ['before', 'now']
  )
})

test('near: turned off, the chat goes, and comes back as it was', (t) => {
  const { near, messenger, chat } = setup()
  near.say(LENA, 'hello', { name: 'lena' })
  messenger.closeNear()
  t.equal(messenger.contacts.get(NEAR), null)
  near.say(LENA, 'nobody hears')
  const again = messenger.openNear()
  t.equal(messenger.thread(again).length, 1)
  t.equal(messenger.contacts.get(NEAR), again)
  t.ok(chat)
})

test('near: muted, someone says nothing more, there or alone', (t) => {
  const { near, messenger, chat } = setup()
  near.say(LENA, 'buy', { name: 'lena' })
  messenger.mute(messenger.thread(chat)[0])
  near.say(LENA, 'buy now', { name: 'lena' })
  near.tell(LENA, 'buy here', { name: 'lena' })
  t.equal(messenger.thread(chat).length, 0)
  t.equal(messenger.requests().length, 0)
})

test('near: people and the chat are there after a restart', (t) => {
  const { near, messenger } = setup()
  near.say(IVAN, 'hello', { name: 'ivan' })
  near.tell(LENA, 'hi', { name: 'lena' })
  const state = JSON.parse(JSON.stringify(messenger.toJSON()))
  const next = setup(state)
  const lena = next.messenger.contacts.byBitchat(LENA)!
  t.equal(lena.name, 'lena')
  t.equal(next.messenger.thread(next.chat).length, 1)
})

test('near: with nobody there it is still not private, nor once tried again', (t) => {
  const { near, messenger, chat } = setup()
  const nostr = new FakeNostr()
  messenger.addPaths({ nostr: nostr as never })
  t.equal(messenger.routeFor(chat), 'bitchat')
  t.equal(messenger.sealsNow(chat), false)
  const msg = messenger.send(chat, 'anyone?')
  t.deepStrictEqual([msg.state, msg.via, messenger.sealed(msg)], ['failed', 'bitchat', false])
  near.near.add(LENA)
  messenger.retry(msg)
  t.deepStrictEqual([msg.state, msg.via], ['sent', 'bitchat'])
})

test('near: only so many new people an hour, and nobody by the name of a contact', (t) => {
  const { near, messenger, now } = setup()
  messenger.save(messenger.addContact({ nodes: ['!0a0a0a0a'], name: 'Lena' }), true)
  for (let i = 0; i < 50; i++) {
    near.tell(String(i).padStart(64, '0'), 'hi', { name: i === 0 ? 'Lena' : 'n' + i })
  }
  t.equal(messenger.requests().length, 20)
  t.equal(messenger.contacts.byBitchat('0'.repeat(64))!.name, 'Lena (0000)')
  now.tick(60 * 60_000)
  near.tell(IVAN, 'hi', { name: 'ivan' })
  t.equal(messenger.requests().length, 21)
  near.tell(IVAN, 'hi', { name: 'Lena' })
  t.equal(messenger.contacts.byBitchat(IVAN)!.name, 'Lena (' + IVAN.slice(-4) + ')')
})

test('near: a linked device asks for that way only while the phone has them near', (t) => {
  const { messenger } = setup()
  const lena = messenger.addContact({ bitchat: [LENA], nostr: 'c'.repeat(64), name: 'Lena' })
  const asked: any[] = []
  messenger.relay = (command: any) => void asked.push(command)
  const live = ['bitchat', 'nostr'] as never
  messenger.setRemote({ radio: false, irc: false, heard: 0, route: 'nostr', live })
  t.equal(messenger.routeFor(lena), 'nostr')
  messenger.meshed = new Set([lena.id])
  t.equal(messenger.routeFor(lena), 'bitchat')
})
