import tap from 'bare-tap'
import {
  background,
  stopNotice,
  CHECK_MINUTES,
  STOPPED,
  STOPPED_LISTENING
} from '../lib/background.ts'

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
  t.equal(kept?.stopped, STOPPED)
  t.ok(STOPPED.includes('messages can’t reach you'), 'says what it means, plainly')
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
  t.equal(kept?.awake, false, 'no staying awake for relays')
  t.equal(background(none, { radio: 'off', irc: 'off' }, { relays: false }), null)
})

test('relays get a short wake every few minutes, to notice a dropped connection', (t) => {
  const none = { radio: false, irc: false }
  const off = { radio: 'off' as const, irc: 'off' as const }
  t.equal(background(none, off, { relays: true })?.check, CHECK_MINUTES)
  t.equal(background(none, off, { bluetooth: true })?.check, 10, 'to look for whoever came close')
  t.equal(
    background({ radio: false, irc: true }, { radio: 'off', irc: 'on' }, { relays: true })?.check,
    0,
    'none while kept awake for IRC anyway'
  )
  t.equal(
    background({ radio: false, irc: true }, off, { relays: true, woken: true })?.check,
    CHECK_MINUTES,
    'but wakes again while another device keeps IRC'
  )
})

test('once open again: says why messages waited, and what helps', (t) => {
  const at = 1_766_000_000_000
  t.equal(stopNotice(null, false), null, 'nothing when it never stopped')
  t.equal(stopNotice({ reason: 'boot', at }, false), null, 'a restart is no fault')
  t.equal(stopNotice({ reason: 'update', at }, false), null)

  const killed = stopNotice({ reason: 'killed', at }, false)
  t.equal(killed?.action, 'battery', 'battery limits: the button lifts them')
  t.ok(killed?.text.includes('without battery limits'))

  t.equal(
    stopNotice({ reason: 'killed', at }, true)?.action,
    'how',
    'already unrestricted: the phone maker’s own killer'
  )

  const swiped = stopNotice({ reason: 'swiped', at }, false)
  t.equal(swiped?.action, null)
  t.ok(swiped?.text.includes('swiped away'))
})

test('says what still reaches you once ekho is gone, with the listener on', (t) => {
  const kept = background(
    { radio: false, irc: false },
    { radio: 'off', irc: 'off' },
    { relays: true, listening: true }
  )
  t.equal(kept?.stopped, STOPPED_LISTENING)
})
