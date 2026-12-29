import tap from 'bare-tap'
import search from '../lib/search.ts'
import type { Room } from '../lib/search.ts'
import type { Person } from '../lib/presence.ts'
import type { Contact } from '../lib/types.ts'

const { test } = tap

const WINDOW = 15 * 60_000

function contact(name: string, own: Partial<Contact> = {}): Contact {
  return {
    id: name,
    name,
    alias: null,
    nodes: [],
    nicks: [],
    nostr: [],
    bitchat: [],
    channel: false,
    saved: true,
    geo: [],
    ...own
  }
}

const teo: Person = { name: 'Teo', nodes: [{ id: '!a1', heard: 2 * 60_000 }], nicks: [] }
const river: Person = { name: 'river-base', nodes: [{ id: '!b2', heard: 30_000 }], nicks: [] }
const old: Person = { name: 'Oldie', nodes: [{ id: '!c3', heard: 2 * 3600_000 }], nicks: [] }
const kit: Person = {
  name: 'kit',
  nodes: [],
  nicks: [{ nick: 'kit', network: 'irc', channels: ['#help'] }]
}
const jo: Person = {
  name: 'HikerJo',
  nodes: [{ id: '!d4', heard: 40 * 60_000 }],
  nicks: [{ nick: 'HikerJo|mt', network: 'meshtastic', channels: ['#hikers'] }]
}

const rooms: Room[] = [
  { name: '#help', users: 12, joined: true, radio: false },
  { name: '#hikers', users: 4, joined: true, radio: true },
  { name: '#hiking', users: 23, joined: false, radio: false },
  { name: '#offtopic', users: 80, joined: false, radio: false }
]

function opts(saved: Contact[] = []) {
  return {
    people: [teo, river, old, kit, jo],
    saved,
    rooms,
    window: WINDOW,
    near: (node: string) => node !== '!a1',
    contactOf: (p: Person) => (p === kit ? (saved.find((c) => c.name === 'kit') ?? null) : null),
    nameOf: (p: Person) => p.name
  }
}

test('before typing: who is close by, nearest heard first, then saved contacts, then your rooms', (t) => {
  const ana = contact('Ana', { nodes: ['!e5'] })
  const kitSaved = contact('kit', { nicks: ['kit'] })
  const found = search('', opts([ana, kitSaved]))

  t.deepStrictEqual(
    found.close.map((p) => p.name),
    ['river-base'],
    'heard straight, in the window; not those heard long ago or only on irc'
  )
  t.deepStrictEqual(
    found.heard.map((p) => p.name),
    ['Teo'],
    'one heard through others is not close by'
  )
  t.deepStrictEqual(
    found.saved.map((c) => c.name),
    ['Ana', 'kit'],
    'every saved contact not already close by'
  )
  t.deepStrictEqual(
    found.rooms.map((r) => r.name),
    ['#help', '#hikers'],
    'only the rooms you are in'
  )
  t.deepStrictEqual(found.people, [])
})

test('typing searches rooms and people on every path, rooms first, joined before not', (t) => {
  const found = search('hik', opts())
  t.deepStrictEqual(
    found.rooms.map((r) => r.name),
    ['#hikers', '#hiking']
  )
  t.deepStrictEqual(
    found.people.map((p) => p.name),
    ['HikerJo'],
    'by name or by nick'
  )
  t.deepStrictEqual(found.close, [])
})

test('people match by name, nick or node, closest first', (t) => {
  t.deepStrictEqual(
    search('!b2', opts()).people.map((p) => p.name),
    ['river-base'],
    'by node'
  )
  t.deepStrictEqual(
    search('mt', opts()).people.map((p) => p.name),
    ['HikerJo'],
    'by bridged nick'
  )
  t.deepStrictEqual(
    search('e', opts()).people.map((p) => p.name),
    ['river-base', 'Teo', 'HikerJo', 'Oldie'],
    'most recently heard first'
  )
})

test('saved contacts nobody can see right now still turn up when typed', (t) => {
  const ana = contact('Ana', { alias: 'Ana B', nodes: ['!e5'] })
  const found = search('ana b', opts([ana]))
  t.deepStrictEqual(
    found.saved.map((c) => c.id),
    ['Ana'],
    'by the name you gave them'
  )
  t.deepStrictEqual(search('zz', opts([ana])), {
    close: [],
    heard: [],
    saved: [],
    people: [],
    rooms: []
  })
})

test('a saved contact who is seen shows once, as the person seen', (t) => {
  const kitSaved = contact('kit', { nicks: ['kit'] })
  const found = search('kit', opts([kitSaved]))
  t.deepStrictEqual(
    found.people.map((p) => p.name),
    ['kit']
  )
  t.deepStrictEqual(found.saved, [], 'not listed again as saved')
})

test('in a busy channel, a saved contact far down the list still shows once', (t) => {
  const crowd: Person[] = Array.from({ length: 120 }, (_, i) => {
    const nick = 'user' + String(i).padStart(3, '0')
    return { name: nick, nodes: [], nicks: [{ nick, network: 'irc', channels: ['#busy'] }] }
  })
  const saved = contact('user119', { nicks: ['user119'] })
  const found = search('user1', {
    ...opts([saved]),
    people: crowd,
    contactOf: (p: Person) => (p.name === 'user119' ? saved : null)
  })
  t.equal(found.people.length, 20)
  t.deepStrictEqual(found.saved, [], 'seen, so not again as saved')
})
