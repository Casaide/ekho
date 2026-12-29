import tap from 'bare-tap'
import { meshId } from 'anypath/bitchat'
import Messenger from '../lib/messenger.ts'
import { displayName, nostrKeys, onlyNear, otherNames, waysTo } from '../lib/contacts.ts'
import { listenFor } from '../lib/listening.ts'
import { FakeBitchat, FakeNostr, clock } from './helpers.ts'

const { test } = tap

const LENA = 'a'.repeat(60) + 'beef'
const IVAN = 'b'.repeat(60) + 'cafe'
// The Nostr keys their Bitchat reads, and ours.
const READS = '01'.repeat(32)
const OURS = '09'.repeat(32)
const SECRET = new Uint8Array(32).fill(7)
const RELAY = 'wss://relay.example.org'

function setup(state: any = null) {
  const now = clock()
  const on = { nostr: true }
  const near = new FakeBitchat()
  const nostr = new FakeNostr()
  nostr.turn(RELAY)
  const messenger = new Messenger({ state, now: now.now, nostr: nostr as never })
  const phone = { publicKey: new Uint8Array(32).fill(11), secretKey: SECRET }
  messenger.setKeys({ nostr: { publicKey: OURS, secretKey: SECRET }, ble: phone, irc: null })
  messenger.setBitchat(near as never, () => (on.nostr ? SECRET : null))
  return { near, nostr, messenger, now, on }
}

// Lena, saved while near, who has our key and gave us hers; now away.
function apart() {
  const all = setup()
  const { near, messenger } = all
  near.near.add(LENA)
  near.tell(LENA, 'hi', { name: 'lena', id: 'm1' })
  const lena = messenger.contacts.byBitchat(LENA)!
  messenger.save(lena, true)
  near.arrived(near.sends.length)
  near.route(LENA, READS)
  near.near.delete(LENA)
  return { ...all, lena }
}

test('apart: saving someone near tells them our key, once it arrived never again', (t) => {
  const { near, messenger, now } = setup()
  near.near.add(LENA)
  near.tell(LENA, 'hi', { name: 'lena' })
  const lena = messenger.contacts.byBitchat(LENA)!
  t.equal(near.shares.length, 0, 'not someone who only wrote')
  messenger.save(lena, true)
  t.deepStrictEqual(near.shares, [{ address: LENA, secret: SECRET }])
  near.emit('update')
  t.equal(near.shares.length, 1, 'on its way')

  near.settle(near.sends.length, 'failed', 'NO_ANSWER')
  near.emit('update')
  t.equal(near.shares.length, 1, 'not again at once')
  now.tick(10 * 60_000)
  near.emit('update')
  t.equal(near.shares.length, 2)
  near.arrived(near.sends.length)
  now.tick(60 * 60_000)
  near.emit('update')
  t.equal(near.shares.length, 2)
  t.equal(lena.far[0].told, OURS)
})

test('apart: saved while away, or with nostr off, they are told once near with it on', (t) => {
  const { near, messenger, on } = setup()
  on.nostr = false
  const lena = messenger.addContact({ bitchat: [LENA], name: 'Lena' })
  messenger.save(lena, true)
  near.near.add(LENA)
  near.emit('update')
  t.equal(near.shares.length, 0)
  on.nostr = true
  near.emit('update')
  t.equal(near.shares.length, 1)
})

test('apart: over nostr once each has the other’s key, over bluetooth while near', (t) => {
  const { near, nostr, messenger, lena } = apart()
  t.equal(messenger.routeFor(lena), 'nostr')
  t.equal(messenger.sealsNow(lena), true)
  t.equal(nostr.bitchat(READS), true, 'written the way Bitchat reads')
  t.equal(nostr.known(READS), true)
  t.deepStrictEqual(lena.nostr, [], 'not someone with ekho')

  const msg = messenger.send(lena, 'home yet?')
  t.deepStrictEqual(nostr.sends.at(-1)!.peer.addresses.nostr, [READS])
  t.deepStrictEqual([msg.via, msg.state], ['nostr', 'sent'])
  nostr.emit('sent', { id: nostr.sends.length, via: 'nostr', state: 'sent', reason: null })
  nostr.emit('sent', { id: nostr.sends.length, via: 'nostr', state: 'delivered', reason: null })
  t.equal(msg.state, 'delivered', 'their Bitchat says so after the relay does')

  near.near.add(LENA)
  t.equal(messenger.routeFor(lena), 'bitchat')
})

test('apart: only once they have ours, and only while saved', (t) => {
  const { near, messenger } = setup()
  near.near.add(LENA)
  near.tell(LENA, 'hi', { name: 'lena' })
  const lena = messenger.contacts.byBitchat(LENA)!
  near.route(LENA, READS)
  t.equal(onlyNear(lena), true)
  messenger.save(lena, true)
  t.deepStrictEqual(nostrKeys(lena), [], 'they would drop it')
  near.arrived(near.sends.length)
  t.deepStrictEqual(nostrKeys(lena), [READS])
  t.deepStrictEqual(waysTo(lena), ['nostr', 'bitchat'])
  t.deepStrictEqual(otherNames(lena), ['bitchat'])
  messenger.save(lena, false)
  t.deepStrictEqual(nostrKeys(lena), [])
})

test('apart: what they write lands in their chat, once', (t) => {
  const { near, nostr, messenger, lena } = apart()
  const proof = { kind: 'key', key: READS }
  const say = (text: string, id: string) =>
    nostr.emit('message', { via: 'nostr', from: READS, to: OURS, text, id, proof })
  say('hi', 'm1')
  t.equal(messenger.thread(lena).length, 1, 'come already over bluetooth')
  say('home', 'm2')
  near.tell(LENA, 'home', { name: 'lena', id: 'm2' })
  t.deepStrictEqual(
    messenger.thread(lena).map((m) => [m.text, m.via]),
    [
      ['hi', 'bitchat'],
      ['home', 'nostr']
    ]
  )
  t.equal(messenger.contacts.all().filter((c) => !c.channel).length, 1)
  t.equal(messenger.requests().length, 0)
})

test('apart: they no longer have you as a favourite, so it waits until near', (t) => {
  const { near, nostr, messenger, lena } = apart()
  near.route(LENA, null)
  t.equal(messenger.routeFor(lena), 'bitchat')
  t.equal(messenger.contacts.byFar(READS), null)
  t.equal(nostr.bitchat(READS), false)
  near.route(LENA, READS)
  t.equal(messenger.routeFor(lena), 'nostr')
})

test('apart: a key said before they were a contact is kept for then', (t) => {
  const { near, messenger } = setup()
  near.near.add(IVAN)
  near.route(IVAN, READS)
  t.equal(messenger.contacts.all().filter((c) => !c.channel).length, 0)
  const ivan = messenger.nearPerson(IVAN, 'ivan')
  t.equal(ivan.far[0].key, READS)
})

test('apart: a key someone else has is not theirs too', (t) => {
  const { near, messenger } = setup()
  const ana = messenger.addContact({ nostr: READS, name: 'Ana' })
  const ivan = messenger.addContact({ bitchat: [IVAN], name: 'Ivan' })
  near.route(IVAN, READS)
  t.equal(messenger.contacts.byFar(READS), null)
  t.deepStrictEqual(ivan.far, [])
  t.equal(messenger.contacts.byNostr(READS), ana)
})

test('apart: after a restart it goes on, and one sent before arrives', (t) => {
  const first = apart()
  const msg = first.messenger.send(first.lena, 'home yet?')
  const state = JSON.parse(JSON.stringify(first.messenger.toJSON()))
  const { messenger, nostr } = setup(state)
  const lena = messenger.contacts.byBitchat(LENA)!
  t.equal(messenger.routeFor(lena), 'nostr')
  nostr.emit('arrived', IVAN, msg.rumor)
  t.equal(messenger.thread(lena).at(-1)!.state, 'sent')
  nostr.emit('arrived', READS, msg.rumor)
  t.equal(messenger.thread(lena).at(-1)!.state, 'delivered')
})

test('apart: joined with someone you know, their ekho goes before their Bitchat', (t) => {
  const { messenger, nostr, lena } = apart()
  const key = 'c'.repeat(64)
  const known = messenger.addContact({ nostr: key, name: 'Lena' })
  messenger.join(known, lena)
  t.deepStrictEqual(nostrKeys(known), [key, READS])
  t.equal(messenger.contacts.byFar(READS), known)
  t.equal(nostr.bitchat(key), false)
})

test('apart: told while ekho is closed by name, in their chat', (t) => {
  const { messenger, lena } = apart()
  const config = listenFor({
    onboarded: true,
    linked: false,
    nostr: true,
    pub: OURS,
    secret: '07'.repeat(32),
    relays: [RELAY],
    contacts: messenger.contacts.all(),
    others: []
  } as never)!
  t.deepStrictEqual(config.names, { [READS]: displayName(lena) })
})

test('apart: a saved entry that is not one is dropped', (t) => {
  const { messenger } = setup()
  const good = { by: LENA, key: READS, signed: true, told: OURS, at: 0 }
  const far = [null, { ...good, by: 'x' }, { ...good, by: null, key: null }, good]
  const lena = messenger.contacts.add({ bitchat: [LENA], name: 'Lena', far } as never)
  t.equal(lena.far.length, 1)
  t.equal(messenger.contacts.byFar(READS), lena)
  const ivan = messenger.contacts.add({ bitchat: [IVAN], name: 'Ivan', far: {} } as never)
  t.deepStrictEqual(ivan.far, [])
})

// What someone writes from Bitchat over Nostr.
function letter(nostr: FakeNostr, from: string, text: string, id: string, by = LENA) {
  const proof = { kind: 'key', key: from }
  nostr.come({ via: 'nostr', from, to: OURS, text, id, proof, bitchat: meshId(by) })
}

test('apart: someone you no longer have saved still writes in their chat', (t) => {
  const { nostr, messenger, lena } = apart()
  messenger.send(lena, 'hi you')
  messenger.save(lena, false)
  letter(nostr, READS, 'hello?', 'm5')
  t.equal(messenger.thread(lena).at(-1)!.text, 'hello?')
  t.equal(messenger.contacts.all().filter((c) => !c.channel).length, 1)
})

test('apart: nobody new from bitchat gets in over nostr', (t) => {
  const { nostr, messenger } = setup()
  letter(nostr, READS, 'found you', 'm5')
  t.equal(messenger.contacts.byFar(READS), null)
})

test('apart: one who wrote before is a request to answer, never taken for ekho', (t) => {
  const { nostr, messenger } = setup()
  // As kept by an ekho that let anyone in.
  const far = [{ by: null, key: READS, signed: true, told: OURS, at: 0 }]
  const who = messenger.contacts.add({ far } as never)
  letter(nostr, READS, 'found you', 'm5')
  t.equal(messenger.thread(who).length, 0, 'nothing more until answered')
  t.deepStrictEqual(who.nostr, [])
  t.equal(messenger.routeFor(who), 'nostr')
  t.equal(messenger.send(who, 'hi').state, 'sent')
  t.equal(messenger.thread(who).length, 2, 'then it all comes')
  t.equal(nostr.bitchat(READS), true)
  t.deepStrictEqual(otherNames(who), ['bitchat'])
  letter(nostr, READS, 'again', 'm6')
  t.equal(messenger.thread(who).length, 3)
})

test('apart: who that was is known once near, and it is one chat', (t) => {
  const { near, nostr, messenger, lena } = apart()
  near.route(LENA, null)
  letter(nostr, READS, 'found you', 'm5')
  t.equal(messenger.requests().length, 0)
  near.route(LENA, READS)
  t.equal(messenger.thread(lena).at(-1)!.text, 'found you')
  t.deepStrictEqual(nostrKeys(lena), [READS])
  t.equal(lena.far.length, 1)
})

test('apart: from android, only their word: written to, but it gives way', (t) => {
  const { near, messenger, lena } = apart()
  near.route(LENA, null)
  near.route(LENA, READS, false)
  t.equal(messenger.routeFor(lena), 'nostr')
  near.route(LENA, READS)
  near.route(LENA, READS, false)
  t.equal(lena.far[0].signed, true, 'said both ways, the better stays')

  near.route(LENA, null)
  near.route(LENA, READS, false)
  // Someone met in person with that key: hers, and nobody else's.
  const ana = messenger.addContact({ nodes: ['!0a0a0a0a'], name: 'Ana' })
  messenger.link(ana, { nostr: READS })
  t.ok(messenger.contacts.get(lena.id), 'not joined with her')
  t.deepStrictEqual(nostrKeys(lena), [])
  t.deepStrictEqual(nostrKeys(ana), [READS])
})

test('apart: signed takes a key from whoever only said it was theirs', (t) => {
  const { near, messenger, lena } = apart()
  near.route(LENA, null)
  const ivan = messenger.addContact({ bitchat: [IVAN], name: 'Ivan' })
  near.route(IVAN, READS, false)
  near.route(LENA, READS)
  t.equal(messenger.contacts.byFar(READS), lena)
  t.equal(ivan.far[0].key, null)
})

test('apart: with a new phone, it goes to that one', (t) => {
  const { near, messenger, lena, now } = apart()
  const newer = '02'.repeat(32)
  now.tick(60_000)
  near.near.add(IVAN)
  near.tell(IVAN, 'new phone', { name: 'lena' })
  const other = messenger.contacts.byBitchat(IVAN)!
  messenger.join(lena, other)
  t.deepStrictEqual(messenger.peerOf(lena).addresses.bitchat, [IVAN, LENA], 'the one near')
  near.arrived(near.sends.length)
  near.route(IVAN, newer)
  t.deepStrictEqual(nostrKeys(lena), [newer, READS])
})

test('apart: our own key changed, they are told again before we use it', (t) => {
  const { near, messenger, lena } = apart()
  const secretKey = new Uint8Array(32).fill(8)
  const phone = { publicKey: new Uint8Array(32).fill(11), secretKey }
  messenger.setKeys({ nostr: { publicKey: '0a'.repeat(32), secretKey }, ble: phone, irc: null })
  t.deepStrictEqual(nostrKeys(lena), [])
  const before = near.shares.length
  near.near.add(LENA)
  near.emit('update')
  t.equal(near.shares.length, before + 1)
})

test('apart: a key someone only said is theirs is, once it writes as them', (t) => {
  const { near, nostr, messenger, lena } = apart()
  near.route(LENA, null)
  near.route(LENA, READS, false)
  letter(nostr, READS, 'home', 'm5')
  t.equal(messenger.thread(lena).at(-1)!.text, 'home')
  t.equal(lena.far[0].signed, true)
})

test('apart: what someone else writes never shows under the name of who claimed their key', (t) => {
  for (const by of [IVAN, null]) {
    const { near, nostr, messenger, lena } = apart()
    near.route(LENA, null)
    near.route(LENA, READS, false)
    const before = messenger.thread(lena).length
    if (by !== null) letter(nostr, READS, 'hello', 'm5', by)
    else nostr.hear(READS, 'hello')
    t.equal(messenger.thread(lena).length, before)
    t.equal(messenger.requests().length, 0)
  }
})

test('apart: nostr failing to start once forgets nothing', (t) => {
  const { messenger, lena } = apart()
  const phone = { publicKey: new Uint8Array(32).fill(11), secretKey: SECRET }
  messenger.setKeys({ nostr: null, ble: phone, irc: null })
  t.deepStrictEqual(nostrKeys(lena), [READS])
})
