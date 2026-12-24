import tap from 'bare-tap'
import Contacts, { onlyRelay, otherNames } from '../lib/contacts.ts'

const { test } = tap

test('a contact is someone seen, by any node or nick of theirs', (t) => {
  const contacts = new Contacts()
  const ivan = contacts.add({ name: 'Ivan', nodes: ['!a7c3e91f'], nicks: ['ivan'] })

  t.equal(contacts.of({ nodes: [{ id: '!a7c3e91f' }], nicks: [] }), ivan)
  t.equal(contacts.of({ nodes: [], nicks: [{ nick: 'IVAN' }] }), ivan)
  t.equal(contacts.of({ nodes: [{ id: '!5b0d2c44' }], nicks: [{ nick: 'georgi' }] }), null)
})

test('what was agreed about connecting directly loads, and damaged it is as if never', (t) => {
  const direct = {
    on: true,
    no: 0,
    said: { on: true, key: 0, by: 'c'.repeat(64), at: 5, wish: 5 },
    sent: 5,
    seen: 5,
    owed: false,
    has: 0,
    theirs: { on: true, at: 6, wish: 6, by: 'a'.repeat(64), key: 'b'.repeat(64) }
  }
  const load = (value: unknown) => new Contacts([{ nick: 'ana', direct: value as never }]).all()[0]
  t.deepStrictEqual(load(direct).direct, direct)
  t.equal(load(undefined).direct, null)
  t.equal(load({ ...direct, said: null }).direct, null)
  t.equal(load({ ...direct, theirs: { on: true } }).direct, null)
  t.equal(load('yes').direct, null)
})

test('keeping to one relay loads, and damaged it is as if never', (t) => {
  const side = { on: true, url: 'wss://ours.test', here: true, at: 5 }
  const kept = {
    on: true,
    url: 'wss://ours.test',
    key: 'a'.repeat(64),
    no: 0,
    doubt: false,
    was: 'wss://ours.test',
    said: side,
    sent: 5,
    seen: 5,
    owed: false,
    left: [],
    others: {},
    theirs: { ...side, written: 5 }
  }
  const load = (value: unknown) =>
    new Contacts([{ nostr: 'a'.repeat(64), onlyRelay: value as never }]).all()[0]
  t.deepStrictEqual(load(kept).onlyRelay, kept)
  t.equal(onlyRelay(load(kept)), 'wss://ours.test')
  const only = (change: object) => onlyRelay(load({ ...kept, ...change }))
  t.equal(only({ doubt: true }), null, 'until they answer')
  t.equal(only({ seen: 4 }), null, 'until they have heard us through it')
  t.equal(only({ key: 'b'.repeat(64) }), null, 'agreed with another key')
  t.equal(load(undefined).onlyRelay, null)
  t.equal(load({ ...kept, url: null }).onlyRelay, null)
  t.equal(load({ ...kept, said: null }).onlyRelay, null)
  t.equal(load({ ...kept, theirs: { on: true } }).onlyRelay, null)
  t.equal(load(7).onlyRelay, null)
})

test('what else someone goes by, each with where, without the name already said', (t) => {
  const contacts = new Contacts()
  const maya = contacts.add({
    name: 'Maya K',
    nodes: ['!a7c3e91f'],
    nicks: ['maya', 'maya_'],
    nostr: 'a'.repeat(64)
  })
  t.deepStrictEqual(otherNames(maya, 'maya'), ['maya_ on irc', '!a7c3e91f on the radio', 'nostr'])

  maya.alias = 'Sis'
  t.deepStrictEqual(otherNames(maya, 'maya_'), [
    'Maya K',
    'maya on irc',
    '!a7c3e91f on the radio',
    'nostr'
  ])
  t.deepStrictEqual(otherNames(contacts.add({ nick: 'ivan' }), 'ivan'), [])
})
