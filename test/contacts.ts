import tap from 'bare-tap'
import Contacts from '../lib/contacts.ts'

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
