import tap from 'bare-tap'
import sigil, { COLUMNS, ROWS, seedOf, nameSeed, roomSeed, keysSeed } from '../lib/sigil.ts'
import Contacts from '../lib/contacts.ts'

const { test } = tap

const rows = (cells: number[]) =>
  Array.from({ length: ROWS }, (_, r) => cells.slice(r * COLUMNS, (r + 1) * COLUMNS).join(''))

test('the same seed draws the same signal in every version', (t) => {
  // Pinned: a change here changes everyone's picture.
  t.deepStrictEqual(rows(sigil('key:7f3ac21e9b')), [
    '00000',
    '00000',
    '03030',
    '33030',
    '22220',
    '11110'
  ])
  t.deepStrictEqual(rows(sigil('name:ana')), ['30300', '23330', '13232', '02121', '01010', '00000'])
  t.deepStrictEqual(rows(sigil('room:#mesh')), [
    '02033',
    '01233',
    '00122',
    '00011',
    '00000',
    '00000'
  ])
})

test('each column is a bright head under a fading tail, and most columns are lit', (t) => {
  for (let i = 0; i < 100; i++) {
    const cells = sigil('name:someone' + i)
    let lit = 0
    for (let c = 0; c < COLUMNS; c++) {
      const column = Array.from({ length: ROWS }, (_, r) => cells[r * COLUMNS + c])
      const on = column.map((v, r) => (v > 0 ? r : -1)).filter((r) => r >= 0)
      if (on.length === 0) continue
      lit++
      const head = on.at(-1)!
      t.equal(on.length, head - on[0] + 1, 'one unbroken run')
      t.equal(column[head], 1, 'the head is brightest')
      t.ok(
        on.every((r) => column[r] === Math.min(head - r + 1, 3)),
        'fading 100, 60 then 30% up from it'
      )
    }
    t.ok(lit >= 3, 'never more than two dark columns')
  }
})

test('different seeds mostly draw different signals', (t) => {
  const seen = new Set<string>()
  for (let i = 0; i < 500; i++) seen.add(sigil('name:' + i).join(''))
  t.ok(seen.size > 490, seen.size + ' different of 500')
})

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
