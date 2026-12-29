import tap from 'bare-tap'
import b4a from 'b4a'
import { seedOf, nameSeed, roomSeed, keysSeed } from '../lib/sigil.ts'
import Contacts from '../lib/contacts.ts'

const { test } = tap

test('a person is drawn from their phone key, else their Nostr key, else their nick', (t) => {
  const contacts = new Contacts()
  const met = contacts.add({ name: 'Lena', nick: 'Lena', ble: ['aa11'], nostr: 'bb22' })
  t.equal(seedOf(met), 'key:aa11', 'the phone met in person')

  const nostr = contacts.add({ name: 'Noor', nick: 'noor', nostr: 'cc33' })
  t.equal(seedOf(nostr), 'key:cc33')

  const nick = contacts.add({ name: 'ana', nick: 'Ana|mt' })
  t.equal(seedOf(nick), nameSeed('ana'), 'a bridged nick as its radio, any case')
  t.notEqual(seedOf(nick), seedOf(contacts.add({ name: 'Lena', nick: 'lena2' })))

  const radio = contacts.add({ name: 'R7', node: '!a1b2c3d4' })
  t.equal(seedOf(radio), nameSeed('!a1b2c3d4'))
})

test('someone using a met contact’s nick is drawn differently', (t) => {
  const contacts = new Contacts()
  const real = contacts.add({ name: 'Lena', nick: 'lena', ble: ['aa11'] })
  t.notEqual(seedOf(real), nameSeed('lena'))
})

test('a room is drawn from its name, joined or not', (t) => {
  const contacts = new Contacts()
  const channel = contacts.add({ name: '#Mesh', nick: '#Mesh', channel: true })
  t.equal(seedOf(channel), roomSeed('#mesh'))
})

test('a card is drawn as its contact will be once saved', (t) => {
  const contacts = new Contacts()
  const card = { name: 'Lena', node: null, nick: 'lena', nostr: 'bb22', ble: 'aa11' }
  const saved = contacts.add({
    name: card.name,
    nick: card.nick,
    nostr: card.nostr,
    ble: [card.ble]
  })
  t.equal(keysSeed(card), seedOf(saved))
  t.equal(keysSeed({ name: 'Ana', nick: null }), nameSeed('ana'))
})
