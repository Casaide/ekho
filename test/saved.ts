import tap from 'bare-tap'
import { clean } from '../lib/saved.ts'

const { test } = tap

test('a saved state of the right shape comes through whole', (t) => {
  const state = {
    setup: { nick: 'tester' },
    wanted: { radio: true, irc: false },
    onboarded: true,
    open: '!a7c3e91f',
    messenger: { contacts: [], threads: {} },
    nostr: 'ab'.repeat(32),
    theme: 'lumen',
    look: 'calm',
    before: { look: 'signal', theme: 'phosphor' },
    developer: true,
    cleared: { '#mesh': 3 },
    pinned: ['#mesh'],
    writesIn: { '#mesh': 'bg' }
  }
  t.deepStrictEqual(clean(state), { state, dropped: [] })
})

test('a part whose inside is missing is dropped, never thrown on', (t) => {
  t.deepStrictEqual(clean({ fleets: { words: 'x', places: null } }).dropped, ['fleets'])
  t.deepStrictEqual(clean({ fleets: { words: 'x', places: { a: null } } }).dropped, ['fleets'])
  const missing = { a: { epoch: 'e', since: 4, missing: { b: 2 } } }
  t.deepStrictEqual(clean({ fleets: { words: 'x', places: missing } }).dropped, [])
})

test('parts of the wrong shape are dropped and named, the rest kept', (t) => {
  const { state, dropped } = clean({
    setup: 5,
    onboarded: true,
    messenger: { contacts: 'nobody', threads: {} },
    link: { version: 2, hub: 'nope' },
    theme: 7,
    look: 7,
    before: { look: 7 },
    wanted: { radio: 'yes' },
    developer: 'yes',
    pinned: [1],
    writesIn: { '#mesh': 4 },
    inBulgarian: { '#mesh': 'yes' }
  })
  t.deepStrictEqual(state, { onboarded: true })
  t.deepStrictEqual(dropped, [
    'setup',
    'messenger',
    'link',
    'theme',
    'look',
    'before',
    'wanted',
    'developer',
    'pinned',
    'writesIn',
    'inBulgarian'
  ])
})

test('chats sent in Bulgarian before there was a choice of language still are', (t) => {
  const { state } = clean({ inBulgarian: { '#mesh': true, '#hills': false } })
  t.deepStrictEqual(state, { writesIn: { '#mesh': 'bg' } })
})

test('nulls and missing parts are fine', (t) => {
  t.deepStrictEqual(clean({ setup: null, messenger: null }), {
    state: { setup: null, messenger: null },
    dropped: []
  })
})

test('a state that is not an object is no state', (t) => {
  t.deepStrictEqual(clean([1, 2]), { state: null, dropped: ['everything'] })
  t.deepStrictEqual(clean('x'), { state: null, dropped: ['everything'] })
  t.deepStrictEqual(clean(null), { state: null, dropped: [] })
})

test('parts it does not know are kept as they are', (t) => {
  t.deepStrictEqual(clean({ later: [1] }), { state: { later: [1] }, dropped: [] })
})

test("nostr's seen wraps come through, and a damaged copy is dropped on its own", (t) => {
  const seen = { since: 1_700_000_000, seen: [['ab'.repeat(32), 1_700_000_100]] }
  t.deepStrictEqual(clean({ nostrSeen: seen }), { state: { nostrSeen: seen }, dropped: [] })
  t.deepStrictEqual(clean({ nostrSeen: { since: null, seen: [] } }).dropped, [])
  t.deepStrictEqual(clean({ onboarded: true, nostrSeen: { since: 'x', seen: 5 } }), {
    state: { onboarded: true },
    dropped: ['nostrSeen']
  })
  t.deepStrictEqual(clean({ nostrSeen: { since: 1.5, seen: [] } }).dropped, ['nostrSeen'])
  t.deepStrictEqual(clean({ nostrSeen: { since: null, seen: [['a', 'b']] } }).dropped, [
    'nostrSeen'
  ])
})

test('what was taken from Bitchat comes through, and a damaged copy goes alone', (t) => {
  const good = { taken: [['a', 5]], told: [], signers: [['a', 'b']] }
  t.deepStrictEqual(clean({ bitchatSeen: good }), { state: { bitchatSeen: good }, dropped: [] })
  t.deepStrictEqual(clean({ bitchatSeen: {} }).dropped, [])
  for (const bad of [{ taken: 5 }, { told: [null] }, { signers: [['a']] }, { signers: [null] }]) {
    t.deepStrictEqual(clean({ onboarded: true, bitchatSeen: bad }), {
      state: { onboarded: true },
      dropped: ['bitchatSeen']
    })
  }
})

test('how far ntfy was read comes through, and a damaged copy is dropped on its own', (t) => {
  const server = {
    since: 1_700_000_000,
    topics: { alerts: 1_690_000_000, pi: null },
    seen: [['a', 5]]
  }
  const good = { 'https://ntfy.example.org': server }
  t.deepStrictEqual(clean({ ntfySeen: good }), { state: { ntfySeen: good }, dropped: [] })
  t.deepStrictEqual(clean({ ntfySeen: {} }).dropped, [])
  for (const bad of [
    { x: null },
    { x: { ...server, since: 'x' } },
    { x: { ...server, topics: null } },
    { x: { ...server, topics: { alerts: 'x' } } },
    { x: { ...server, seen: [['a']] } }
  ]) {
    t.deepStrictEqual(clean({ ntfySeen: bad }).dropped, ['ntfySeen'])
  }
})
