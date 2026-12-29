import tap from 'bare-tap'
import { listenFor } from '../lib/listening.ts'
import { notificationId } from '../lib/notifier.ts'
import type { Contact } from '../lib/types.ts'

const { test } = tap

const pub = 'ab'.repeat(32)
const secret = 'cd'.repeat(32)
const on = {
  onboarded: true,
  linked: false,
  nostr: true,
  pub,
  secret,
  relays: ['wss://relay.example.org', 'wss://other.example.net'],
  contacts: [] as Contact[],
  muted: [] as string[]
}

function contact(fields: Partial<Contact>): Contact {
  return {
    id: 'x',
    name: 'x',
    alias: null,
    nodes: [],
    nicks: [],
    nostr: [],
    ble: [],
    far: [],
    conversations: [],
    channel: false,
    places: [],
    placeNames: {},
    saved: true,
    verified: null,
    proofs: [],
    ...fields
  } as Contact
}

test('listening: the key, its secret and relays, sorted so a reorder changes nothing', (t) => {
  t.deepStrictEqual(listenFor(on), {
    pub,
    secret,
    relays: ['wss://other.example.net', 'wss://relay.example.org'],
    names: {},
    chats: {},
    muted: [],
    offered: []
  })
})

test('listening: off without Nostr, relays, set-up, or on a linked device', (t) => {
  t.equal(listenFor({ ...on, nostr: false }), null)
  t.equal(listenFor({ ...on, relays: [] }), null)
  t.equal(listenFor({ ...on, onboarded: false }), null)
  t.equal(listenFor({ ...on, linked: true }), null)
  t.equal(listenFor({ ...on, pub: null }), null)
  t.equal(listenFor({ ...on, secret: null }), null)
})

test('listening: only WebSocket relays, each once', (t) => {
  t.deepStrictEqual(
    listenFor({
      ...on,
      relays: ['https://relay.example.org', 'wss://a.example', 'wss://a.example', 'ws://b.example']
    })?.relays,
    ['ws://b.example', 'wss://a.example']
  )
  t.equal(listenFor({ ...on, relays: ['https://relay.example.org'] }), null)
})

test('listening: saved contacts by name, never strangers or channels; muted strangers apart', (t) => {
  const a = '01'.repeat(32)
  const b = '02'.repeat(32)
  const c = '03'.repeat(32)
  const d = '04'.repeat(32)
  const e = '05'.repeat(32)
  const f = '06'.repeat(32)
  const config = listenFor({
    ...on,
    contacts: [
      contact({ name: 'Ana', alias: 'Mum', nostr: [b, a] }),
      contact({ name: 'Stranger', saved: false, nostr: [c] }),
      contact({ name: '#mesh', channel: true, nostr: [d] }),
      contact({ name: 'Ivo', nostr: [d] }),
      contact({ saved: false, far: [{ by: f, key: e, signed: true, told: d, at: 0 }] })
    ],
    muted: ['nostr:' + c, 'nostr:' + d, 'irc:someone', 'bitchat:' + f]
  })
  // A saved contact muted in a public chat still has their direct messages.
  t.deepStrictEqual(config?.names, { [a]: 'Mum', [b]: 'Mum', [d]: 'Ivo' })
  t.deepStrictEqual(config?.muted, [c, e])
  t.deepStrictEqual(Object.keys(config!.names), [a, b, d], 'sorted by key')
})

test('listening: each contact told as ekho tells of them, a conversation only by a key got in person', (t) => {
  const a = '01'.repeat(32)
  const b = '02'.repeat(32)
  const c = '03'.repeat(32)
  const d = '04'.repeat(32)
  const config = listenFor({
    ...on,
    contacts: [
      // Met, with a key from then, one since retired and one only added.
      contact({
        id: 'ana',
        verified: 1,
        nostr: [a, b, c],
        proofs: [
          { path: 'nostr', key: a },
          { path: 'nostr', key: b, retired: 5 }
        ] as Contact['proofs']
      }),
      contact({ id: 'ivo', nostr: [d], proofs: [{ path: 'nostr', key: d }] as Contact['proofs'] })
    ],
    picture: (who) => '/pictures/' + who.id
  })
  const apart = notificationId('ana unproven')
  t.deepStrictEqual(config?.chats, {
    [a]: {
      id: notificationId('ana'),
      person: 'ana',
      picture: '/pictures/ana',
      called: [],
      files: true
    },
    [b]: { id: apart, person: null, picture: null, called: [], files: false },
    [c]: { id: apart, person: null, picture: null, called: [], files: false },
    [d]: { id: notificationId('ivo'), person: null, picture: null, called: [], files: true }
  })
})

test('listening: files ekho has already, the newest of many', (t) => {
  const offered = Array.from({ length: 600 }, (_, i) => String(i))
  t.deepStrictEqual(listenFor({ ...on, offered })?.offered, offered.slice(100))
})
