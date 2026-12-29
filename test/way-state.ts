import tap from 'bare-tap'
import Link from '../lib/link.ts'
import type { LinkState } from '../lib/link.ts'
import { wayState } from '../lib/way-state.ts'
import type { Ways } from '../lib/way-state.ts'

const { test } = tap

function link(state: LinkState): Link {
  const l = new Link('any', () => new Promise(() => {}))
  l.state = state
  return l
}

// Nothing on, with any part changed.
function ways(own: Partial<Ways> = {}): Ways {
  return {
    phone: null,
    lora: { link: link('off'), here: false, asking: false },
    irc: { link: link('off'), up: false, waiting: false },
    nostr: { up: false, links: [] },
    geo: { up: false, links: [] },
    ntfy: { up: false, wanted: false },
    near: { on: false, starting: false },
    bitchat: { up: false, starting: false },
    ...own
  }
}

test('what is off is down, at once', (t) => {
  for (const way of [
    'lora',
    'irc',
    'nostr',
    'geo',
    'ntfy',
    'near',
    'log',
    'bitchat',
    'ntfy-private'
  ]) {
    t.equal(wayState(way, ways()), 'down', way)
  }
})

test('the radio is on its way while connecting, not while asking which', (t) => {
  const lora = (state: LinkState, here = false, asking = false) =>
    wayState('lora', ways({ lora: { link: link(state), here, asking } }))
  t.equal(lora('connecting'), 'coming')
  t.equal(lora('connecting', false, true), 'down')
  t.equal(lora('on', true), 'up')
  t.equal(lora('on'), 'coming', 'just gone, before its link says so')
  t.equal(lora('failed'), 'down')
})

test('irc is up through any device, and coming while ours waits for another', (t) => {
  const irc = (own: Partial<Ways['irc']>) =>
    wayState('irc', ways({ irc: { link: link('off'), up: false, waiting: false, ...own } }))
  t.equal(irc({ up: true }), 'up')
  t.equal(irc({ waiting: true }), 'coming')
  t.equal(irc({ link: link('on') }), 'coming', 'just closed, before its link says so')
  t.equal(irc({ link: link('waiting') }), 'coming')
})

test('relays are coming until one has answered', (t) => {
  const nostr = (up: boolean, ...links: Link[]) => wayState('nostr', ways({ nostr: { up, links } }))
  t.equal(nostr(false, link('on')), 'coming')
  t.equal(nostr(true, link('on')), 'up')
  t.equal(nostr(false, link('failed')), 'down')
})

test('linked, everything stands as the phone does, and as it says', (t) => {
  const at = (phone: Ways['phone']) => wayState('lora', ways({ phone }))
  t.equal(at({ online: false, coming: [] }), 'coming')
  t.equal(at({ online: true, coming: null }), 'coming')
  t.equal(at({ online: true, coming: ['lora'] }), 'coming')
  t.equal(at({ online: true, coming: ['irc'] }), 'up')
})
