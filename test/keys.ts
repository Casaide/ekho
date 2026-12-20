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

test('keys: an announcement reads back only when every key signed it', (t) => {
  const me = own({ irc: { server: 'irc.example.net', account: 'maya', nick: 'maya' } })
  const body = announce(3, me, [])
  const a = read(body)!
  t.equal(a.seq, 3)
  t.equal(a.anchor, hex(me.ble.publicKey))
  t.deepStrictEqual(
    a.nostr.map((s) => s.key),
    [me.nostr!.publicKey]
  )
  t.deepStrictEqual(a.irc, [{ server: 'irc.example.net', account: 'maya', nick: 'maya' }])

  // Someone else's key, claimed without its signature.
  const other = nostrKeys()
  const forged = JSON.parse(body)
  forged.nostr[0].key = other.publicKey
  t.equal(read(JSON.stringify(forged)), null, 'a key that did not sign is refused')
  t.equal(read('not json'), null)
  t.equal(read(JSON.stringify({ ...JSON.parse(body), seq: 0 })), null)
})

test('keys: a new Nostr key from someone you met is taken, and said in the conversation', (t) => {
  const { nostr, messenger, maya, contact } = setup()
  const fresh = nostrKeys()
  fromNostr(nostr, maya.nostr!.publicKey, announce(1, { ...maya, nostr: fresh }, []))

  t.ok(contact.nostr.includes(fresh.publicKey), 'reachable on it')
  const added = contact.proofs.find((p) => p.key === fresh.publicKey)!
  t.equal(added.path, 'nostr')
  t.equal(added.how, 'sent')
  const notice = messenger.thread(contact).at(-1)!
  t.equal(notice.notice, true)
  t.ok(notice.text.includes('a new Nostr key'), notice.text)
  t.equal(messenger.unread(contact), 0, 'never unread')
  t.equal(messenger.trust(notice), null)

  // Their messages signed by it are proven now.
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
  const body = announce(2, maya, [])
  fromNostr(nostr, maya.nostr!.publicKey, body)
  const length = messenger.thread(contact).length
  fromNostr(nostr, maya.nostr!.publicKey, announce(1, { ...maya, nostr: nostrKeys() }, []))
  t.equal(contact.keysSeq, 2)
  t.equal(messenger.thread(contact).length, length, 'nothing new')
})

test('keys: only over a key you got from them, never one a path handed you', (t) => {
  const { nostr, messenger, maya, contact } = setup()
  // A Nostr key linked to her but never proven: its word counts for nothing.
  const typed = nostrKeys()
  messenger.link(contact, { nostr: typed.publicKey })
  fromNostr(nostr, typed.publicKey, announce(1, { ...maya, nostr: typed }, []))
  t.equal(contact.keysSeq, 0)
  t.notOk(contact.proofs.some((p) => p.key === typed.publicKey))
})

test("keys: someone else's phone key as the anchor is refused", (t) => {
  const { nostr, maya, contact } = setup()
  // Signed by her Nostr key, but anchored to a phone she never showed you.
  const body = announce(1, { ...maya, ble: crypto.keyPair() }, [])
  fromNostr(nostr, maya.nostr!.publicKey, body)
  t.equal(contact.keysSeq, 0)
})

test('keys: a stranger announcing keys starts nothing', (t) => {
  const { nostr, messenger } = setup()
  const before = messenger.contacts.all().length
  const stranger = own()
  fromNostr(nostr, stranger.nostr!.publicKey, announce(1, stranger, []))
  t.equal(messenger.contacts.all().length, before)
})

test('keys: a retired Nostr key stops proving their messages', (t) => {
  const { nostr, messenger, maya, contact } = setup()
  const fresh = nostrKeys()
  const old = maya.nostr!.publicKey
  fromNostr(nostr, old, announce(1, { ...maya, nostr: fresh }, [{ path: 'nostr', key: old }]))
  t.notOk(contact.proofs.some((p) => p.key === old))
  t.ok(messenger.thread(contact).at(-1)!.text.includes('stopped using a Nostr key'))
  nostr.emit('message', { via: 'nostr', from: old, text: 'hi', proof: { kind: 'key', key: old } })
  t.equal(messenger.trust(messenger.thread(contact).at(-1)!), 'unproven')
})

test('keys: their IRC login sent later is kept', (t) => {
  const { nostr, maya, contact } = setup()
  const irc = { server: 'irc.example.net', account: 'maya', nick: 'maya' }
  fromNostr(nostr, maya.nostr!.publicKey, announce(1, { ...maya, irc }, []))
  t.deepStrictEqual(
    contact.logins.map((l) => [l.server, l.account]),
    [['irc.example.net', 'maya']]
  )
})

test('keys: yours go to everyone you met once a path carries them, once', (t) => {
  const { nostr, messenger, contact } = setup()
  const me = own()
  messenger.setKeys(me)
  t.equal(nostr.sends.length, 1, 'tried while the relay is off')
  t.equal(contact.told, 0, 'not told yet')

  nostr.relay(true)
  const sent = nostr.sends.at(-1)!
  t.equal(sent.out.data!.type, TYPE)
  t.equal(read(sent.out.data!.body)!.seq, 1)
  t.equal(contact.told, 1)

  const count = nostr.sends.length
  messenger.setKeys(me)
  nostr.relay(true)
  t.equal(nostr.sends.length, count, 'nothing changed: nothing sent')

  messenger.setKeys({ ...me, irc: { server: 'irc.example.net', account: 'dom', nick: 'dom' } })
  t.equal(read(nostr.sends.at(-1)!.out.data!.body)!.seq, 2, 'a change goes out')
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
  const state = JSON.parse(JSON.stringify(messenger.toJSON()))
  const again = new Messenger({ state })
  again.setKeys(me)
  t.equal(again.toJSON().mine!.seq, 1, 'the same keys: no new announcement')
})
