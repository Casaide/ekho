import tap from 'bare-tap'
import { listenFor } from '../lib/listening.ts'

const { test } = tap

const pub = 'ab'.repeat(32)
const on = {
  onboarded: true,
  linked: false,
  nostr: true,
  pub,
  relays: ['wss://relay.example.org', 'wss://other.example.net']
}

test('listening: the key and relays, sorted so a reorder changes nothing', (t) => {
  t.deepStrictEqual(listenFor(on), {
    pub,
    relays: ['wss://other.example.net', 'wss://relay.example.org']
  })
})

test('listening: off without Nostr, relays, set-up, or on a linked device', (t) => {
  t.equal(listenFor({ ...on, nostr: false }), null)
  t.equal(listenFor({ ...on, relays: [] }), null)
  t.equal(listenFor({ ...on, onboarded: false }), null)
  t.equal(listenFor({ ...on, linked: true }), null)
  t.equal(listenFor({ ...on, pub: null }), null)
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
