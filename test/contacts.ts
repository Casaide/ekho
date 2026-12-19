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
