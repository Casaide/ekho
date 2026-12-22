import tap from 'bare-tap'
import b4a from 'b4a'
import crypto from 'hypercore-crypto'
import 'anypath/nostr'
import { schnorr } from '@noble/curves/secp256k1.js'
import Heard from '../lib/heard.ts'
import Messenger from '../lib/messenger.ts'
import { TYPE, announce, read, type Own } from '../lib/keys.ts'
import { FakeNostr, clock } from './helpers.ts'

const { test } = tap

function nostrKeys() {
  const secretKey = schnorr.utils.randomSecretKey()
  return { publicKey: b4a.toString(schnorr.getPublicKey(secretKey), 'hex'), secretKey }
}

function own(opts: Partial<Own> = {}): Own {
  return { nostr: nostrKeys(), ble: crypto.keyPair(), irc: null, ...opts }
}

function hex(bytes: Uint8Array) {
  return b4a.toString(bytes, 'hex')
}

// You, with Maya met in person: her phone key and her first Nostr key.
function setup() {
  const c = clock()
  const nostr = new FakeNostr()
  const messenger = new Messenger({
    heard: new Heard({ window: 60_000, now: c.now }),
    now: c.now,
    nostr: nostr as never
  })
  const maya = own()
  const contact = messenger.addContact({
    name: 'Maya',
    nostr: [maya.nostr!.publicKey],
    ble: [hex(maya.ble.publicKey)],
    saved: true
  })
  messenger.met(contact, { nostr: maya.nostr!.publicKey, ble: hex(maya.ble.publicKey) })
  return { c, nostr, messenger, maya, contact }
}

function fromNostr(nostr: FakeNostr, key: string, body: string) {
  nostr.emit('message', {
    via: 'nostr',
    from: key,
    text: '',
    data: { type: TYPE, body },
    proof: { kind: 'key', key }
  })
}

const NOW = 1000

test('keys: an announcement reads back only when the phone and every key signed it', (t) => {
  const me = own({ irc: { server: 'irc.example.net', account: 'maya', nick: 'maya' } })
  const body = announce(3, me)
  const a = read(body, NOW)!
  t.equal(a.seq, 3)
  t.equal(a.anchor, hex(me.ble.publicKey))
  t.deepStrictEqual(
    a.nostr.map((s) => s.key),
    [me.nostr!.publicKey]
  )
  t.deepStrictEqual(a.irc, [{ server: 'irc.example.net', account: 'maya', nick: 'maya' }])

  const forged = JSON.parse(body)
  forged.nostr[0].key = nostrKeys().publicKey
  t.equal(read(JSON.stringify(forged), NOW), null, 'a key that did not sign is refused')
  const changed = JSON.parse(body)
  changed.seq = 4
  t.equal(read(JSON.stringify(changed), NOW), null, 'anything the phone did not sign is refused')
  t.equal(read('not json', NOW), null)
  t.equal(read(announce(NOW + 2 * 86_400_000, me), NOW), null, 'not from the future')
})

test('keys: a login that does not look like one is left out, not the rest', (t) => {
  const me = own()
  const body = JSON.parse(announce(1, me))
  // Signed as sent: build it the way a sender with an odd login would.
  const odd = own({ irc: { server: 'irc.example.net', account: 'bad name', nick: 'x' } as any })
  const a = read(announce(1, odd), NOW)!
  t.deepStrictEqual(a.irc, [], 'left out when sending too')
  t.ok(body)
})

test('keys: a new Nostr key from someone you met is taken, and said in the conversation', (t) => {
  const { nostr, messenger, maya, contact } = setup()
  const fresh = nostrKeys()
  // Sent from the new key itself: the phone's signature is what counts.
  fromNostr(nostr, fresh.publicKey, announce(1, { ...maya, nostr: fresh }))

  t.equal(contact.nostr[0], fresh.publicKey, 'sent to first from now on')
  const added = contact.proofs.find((p) => p.key === fresh.publicKey)!
  t.equal(added.path, 'nostr')
  t.equal(added.how, 'sent')
  const notice = messenger.thread(contact).at(-1)!
  t.equal(notice.notice, true)
  t.ok(notice.text.includes('a new Nostr key'), notice.text)
  t.equal(messenger.unread(contact), 0, 'never unread')
  t.equal(messenger.trust(notice), null)

  nostr.emit('message', {
    via: 'nostr',
    from: fresh.publicKey,
    text: 'hi from my new key',
    proof: { kind: 'key', key: fresh.publicKey }
  })
  t.equal(messenger.trust(messenger.thread(contact).at(-1)!), 'proven')
})

test('keys: an older or repeated announcement is ignored', (t) => {
  const { nostr, messenger, maya, contact } = setup()
  fromNostr(nostr, maya.nostr!.publicKey, announce(2, maya))
  const length = messenger.thread(contact).length
  fromNostr(nostr, maya.nostr!.publicKey, announce(1, { ...maya, nostr: nostrKeys() }))
  t.equal(contact.seqs[hex(maya.ble.publicKey)], 2)
  t.equal(messenger.thread(contact).length, length, 'nothing new')
})

test('keys: a leaked Nostr key alone changes nothing', (t) => {
  const { nostr, maya, contact } = setup()
  // Everything but her phone: the announcement is signed by another one.
  const thief = { ...maya, ble: crypto.keyPair() }
  fromNostr(nostr, maya.nostr!.publicKey, announce(1, { ...thief, nostr: nostrKeys() }))
  t.deepStrictEqual(contact.seqs, {})
})

test('keys: a stranger announcing keys starts nothing', (t) => {
  const { nostr, messenger } = setup()
  const before = messenger.contacts.all().length
  const stranger = own()
  fromNostr(nostr, stranger.nostr!.publicKey, announce(1, stranger))
  t.equal(messenger.contacts.all().length, before)
})

test('keys: a Nostr key no longer listed stops proving their messages from then on', (t) => {
  const { c, nostr, messenger, maya, contact } = setup()
  const old = maya.nostr!.publicKey
  nostr.emit('message', {
    via: 'nostr',
    from: old,
    text: 'before',
    proof: { kind: 'key', key: old }
  })
  const before = messenger.thread(contact).at(-1)!
  c.tick(1000)
  fromNostr(nostr, old, announce(1, { ...maya, nostr: nostrKeys() }))
  t.ok(messenger.thread(contact).at(-1)!.text.includes('stopped using a Nostr key'))
  t.notOk(contact.nostr.includes(old), 'no longer theirs to message')
  t.equal(messenger.trust(before), 'proven', 'what came before still is')
  c.tick(1000)
  nostr.emit('message', { via: 'nostr', from: old, text: 'hi', proof: { kind: 'key', key: old } })
  t.notOk(
    messenger.thread(contact).some((m) => m.text === 'hi'),
    'from it now: someone else, not them'
  )
  // Listed again later: never taken back.
  fromNostr(nostr, old, announce(2, maya))
  t.ok(contact.proofs.find((p) => p.key === old)!.retired !== undefined)
})

test('keys: their IRC login sent later is kept', (t) => {
  const { nostr, maya, contact } = setup()
  const irc = { server: 'irc.example.net', account: 'maya', nick: 'maya' }
  fromNostr(nostr, maya.nostr!.publicKey, announce(1, { ...maya, irc }))
  t.deepStrictEqual(
    contact.logins.map((l) => [l.server, l.account]),
    [['irc.example.net', 'maya']]
  )
})

test('keys: a key someone else you met uses is not taken', (t) => {
  const { nostr, messenger, maya, contact } = setup()
  const ivan = own()
  const other = messenger.addContact({ name: 'Ivan', nostr: [ivan.nostr!.publicKey], saved: true })
  messenger.met(other, { nostr: ivan.nostr!.publicKey, ble: hex(ivan.ble.publicKey) })
  // Maya can't sign with Ivan's key, but say she had it somehow.
  fromNostr(nostr, maya.nostr!.publicKey, announce(1, { ...maya, nostr: ivan.nostr }))
  t.equal(messenger.contacts.byNostr(ivan.nostr!.publicKey), other, 'still Ivan')
  t.ok(messenger.contacts.get(other.id))
  t.notOk(contact.proofs.some((p) => p.key === ivan.nostr!.publicKey))
})

test('keys: someone unverified who had the key is them, and joins them', (t) => {
  const { nostr, messenger, maya, contact } = setup()
  const fresh = nostrKeys()
  const typed = messenger.addContact({ nostr: [fresh.publicKey] })
  fromNostr(nostr, fresh.publicKey, announce(1, { ...maya, nostr: fresh }))
  t.equal(messenger.contacts.byNostr(fresh.publicKey), contact)
  t.equal(messenger.contacts.get(typed.id), null)
})

test('keys: over Bluetooth, only in a conversation with them', (t) => {
  const { messenger, maya, contact } = setup()
  const fresh = nostrKeys()
  ;(messenger as any)._onkeys(
    null,
    {
      via: 'log',
      from: 'x',
      text: '',
      data: { type: TYPE, body: announce(1, { ...maya, nostr: fresh }) }
    },
    'log'
  )
  t.deepStrictEqual(contact.seqs, {})
})

test('keys: yours go to everyone you met once a path carries them, once', (t) => {
  const { c, nostr, messenger, contact } = setup()
  const me = own()
  messenger.setKeys(me)
  t.equal(contact.told, 0, 'not told yet')

  nostr.relay(true)
  const sent = nostr.sends.at(-1)!
  t.equal(sent.out.data!.type, TYPE)
  const seq = messenger.mine.seq
  t.equal(read(sent.out.data!.body, c.now())!.seq, seq)
  t.equal(contact.told, seq)

  const count = nostr.sends.length
  messenger.setKeys(me)
  nostr.relay(true)
  t.equal(nostr.sends.length, count, 'nothing changed: nothing sent')

  messenger.setKeys({ ...me, irc: { server: 'irc.example.net', account: 'dom', nick: 'dom' } })
  t.ok(read(nostr.sends.at(-1)!.out.data!.body, c.now())!.seq > seq, 'a change goes out')
  const again = nostr.sends.length
  messenger.setKeys({ ...me, irc: { server: 'irc.example.net', account: 'DOM', nick: 'dom' } })
  t.equal(nostr.sends.length, again, 'the account in another case is the same')
})

test('keys: someone met after your last change already has them', (t) => {
  const { nostr, messenger } = setup()
  nostr.relay(true)
  messenger.setKeys(own())
  const count = nostr.sends.length
  const ivan = own()
  const contact = messenger.addContact({
    name: 'Ivan',
    nostr: [ivan.nostr!.publicKey],
    saved: true
  })
  messenger.met(contact, { nostr: ivan.nostr!.publicKey, ble: hex(ivan.ble.publicKey) })
  nostr.relay(true)
  t.equal(nostr.sends.length, count)
})

test('keys: what you announced is kept across a restart', (t) => {
  const { messenger } = setup()
  const me = own()
  messenger.setKeys(me)
  const seq = messenger.mine.seq
  const state = JSON.parse(JSON.stringify(messenger.toJSON()))
  const again = new Messenger({ state })
  again.setKeys(me)
  t.equal(again.mine.seq, seq, 'the same keys: no new announcement')
})

test('keys: a linked device announces nothing', (t) => {
  const { nostr, messenger } = setup()
  nostr.relay(true)
  messenger.mirrored = true
  messenger.setKeys(own())
  t.equal(nostr.sends.length, 0)
})

test('keys: each of their phones speaks only for its own Nostr key', (t) => {
  const { nostr, maya, contact, messenger } = setup()
  // Met again on her laptop, its own install with its own keys.
  const laptop = own()
  messenger.link(contact, { nostr: laptop.nostr!.publicKey, ble: hex(laptop.ble.publicKey) })
  messenger.met(contact, { nostr: laptop.nostr!.publicKey, ble: hex(laptop.ble.publicKey) })
  fromNostr(nostr, maya.nostr!.publicKey, announce(5, maya))
  const kept = contact.proofs.find((p) => p.key === laptop.nostr!.publicKey)!
  t.equal(kept.retired, undefined, "the phone doesn't retire the laptop's key")
  fromNostr(nostr, laptop.nostr!.publicKey, announce(3, laptop))
  t.equal(contact.seqs[hex(laptop.ble.publicKey)], 3, "the laptop's own order")
})

test('keys: meeting again brings a stopped key back, as met', (t) => {
  const { c, nostr, messenger, maya, contact } = setup()
  const old = maya.nostr!.publicKey
  fromNostr(nostr, old, announce(1, { ...maya, nostr: nostrKeys() }))
  c.tick(1000)
  messenger.link(contact, { nostr: old })
  messenger.met(contact, { nostr: old, ble: hex(maya.ble.publicKey) })
  const proof = contact.proofs.find((p) => p.key === old)!
  t.equal(proof.retired, undefined)
  t.equal(proof.how, 'met')
})

test('keys: sent only over a path that reaches them now, the one that does', (t) => {
  const { nostr, messenger, contact } = setup()
  messenger.setKeys(own())
  t.equal(nostr.sends.length, 0, 'nothing reaches them now: nothing sent')
  nostr.relay(true)
  t.equal(nostr.sends.length, 1)
  t.equal(contact.told, messenger.mine.seq)
})
