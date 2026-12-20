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
    developer: true,
    cleared: { '#mesh': 3 },
    pinned: ['#mesh']
  }
  t.deepStrictEqual(clean(state), { state, dropped: [] })
})

test('parts of the wrong shape are dropped and named, the rest kept', (t) => {
  const { state, dropped } = clean({
    setup: 5,
    onboarded: true,
    messenger: { contacts: 'nobody', threads: {} },
    link: { version: 2, hub: 'nope' },
    theme: 7,
    wanted: { radio: 'yes' },
    developer: 'yes',
    pinned: [1]
  })
  t.deepStrictEqual(state, { onboarded: true })
  t.deepStrictEqual(dropped, [
    'setup',
    'messenger',
    'link',
    'theme',
    'wanted',
    'developer',
    'pinned'
  ])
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
