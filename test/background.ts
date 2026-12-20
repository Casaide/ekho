import tap from 'bare-tap'
import { background } from '../lib/background.ts'

const { test } = tap

test('nothing wanted, nothing kept running', (t) => {
  t.equal(background({ radio: false, irc: false }, { radio: 'off', irc: 'off' }), null)
})

test('the notification says the radio, never IRC', (t) => {
  const kept = background({ radio: true, irc: true }, { radio: 'on', irc: 'waiting' })
  t.equal(kept?.body, 'radio connected')
  t.equal(
    background({ radio: true, irc: false }, { radio: 'connecting', irc: 'off' })?.body,
    'radio connecting'
  )
  t.equal(background({ radio: false, irc: true }, { radio: 'off', irc: 'off' })?.body, '')
})

test('kept awake only while IRC is wanted, so its pings get answered', (t) => {
  t.equal(background({ radio: true, irc: false }, { radio: 'on', irc: 'off' })?.awake, false)
  t.equal(background({ radio: false, irc: true }, { radio: 'off', irc: 'on' })?.awake, true)
})

test('says how to start again if it stops', (t) => {
  const kept = background({ radio: false, irc: true }, { radio: 'off', irc: 'on' })
  t.equal(kept?.stopped, 'Stopped listening for messages. Tap to start again.')
})

test('not kept awake for IRC while another device keeps it and wakes this one', (t) => {
  const wanted = { radio: true, irc: true }
  const kept = background(wanted, { radio: 'on', irc: 'off' }, { woken: true })
  t.equal(kept?.awake, false)
  t.equal(
    kept?.stopped,
    'Stopped listening to the radio. IRC still reaches you. Tap to start again.'
  )
  t.equal(
    background(wanted, { radio: 'on', irc: 'on' }, { woken: true })?.awake,
    true,
    'awake again once this phone holds IRC itself'
  )
})

test('kept running for bluetooth alone, so contacts close by stay linked', (t) => {
  const none = { radio: false, irc: false }
  const kept = background(none, { radio: 'off', irc: 'off' }, { bluetooth: true })
  t.ok(kept !== null)
  t.equal(kept?.body, 'bluetooth on')
  t.equal(kept?.awake, false, 'no staying awake for bluetooth')
  t.equal(background(none, { radio: 'off', irc: 'off' }, { bluetooth: false }), null)
})

test('kept running for Nostr or ntfy alone, so their messages still arrive', (t) => {
  const none = { radio: false, irc: false }
  const kept = background(none, { radio: 'off', irc: 'off' }, { relays: true })
  t.ok(kept !== null, 'without it Android freezes ekho and nothing arrives')
  t.equal(kept?.body, '')
  t.equal(kept?.awake, true, 'awake, so the relays still reach a sleeping phone')
  t.equal(background(none, { radio: 'off', irc: 'off' }, { relays: false }), null)
})
