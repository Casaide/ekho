import tap from 'bare-tap'
import Heard from '../lib/heard.ts'
import Presence from '../lib/presence.ts'
import Contacts, { notSeen } from '../lib/contacts.ts'
import { clock } from './helpers.ts'

const { test } = tap

test('a contact is someone seen, by any node or nick of theirs', (t) => {
  const contacts = new Contacts()
  const ivan = contacts.add({ name: 'Ivan', nodes: ['!a7c3e91f'], nicks: ['ivan'] })

  t.equal(contacts.of({ nodes: [{ id: '!a7c3e91f' }], nicks: [] }), ivan)
  t.equal(contacts.of({ nodes: [], nicks: [{ nick: 'IVAN' }] }), ivan)
  t.equal(contacts.of({ nodes: [{ id: '!5b0d2c44' }], nicks: [{ nick: 'georgi' }] }), null)
})

test('saved contacts not seen leaves out everyone around, however many there are', (t) => {
  const presence = new Presence(new Heard({ now: clock().now }))
  const crowd = Array.from({ length: 120 }, (_, i) => 'user' + String(i).padStart(3, '0'))
  presence.names('#bulgaria', crowd)
  presence.names('#sofia', ['zora'])
  presence.node({ id: '!a7c3e91f', longName: 'Ivan Petrov', shortName: 'IP' })

  const contacts = new Contacts()
  // Last by name in a busy channel, alone in a quiet one, and on the radio.
  contacts.add({ nicks: ['user119'], saved: true })
  contacts.add({ nicks: ['zora'], saved: true })
  contacts.add({ name: 'Ivan', nodes: ['!a7c3e91f'], saved: true })
  const gone = contacts.add({ nicks: ['away'], saved: true })
  // Someone with a conversation, not saved, and a channel: not contacts.
  contacts.add({ nicks: ['passing'] })
  contacts.add({ name: '#bulgaria', nick: '#bulgaria', channel: true })

  t.deepStrictEqual(notSeen(contacts, presence.people()), [gone])
})
