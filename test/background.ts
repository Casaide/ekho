import tap from 'bare-tap'
import { background } from '../lib/background.ts'

const { test } = tap

test('nothing wanted, nothing kept running', (t) => {
  t.equal(background({ radio: false, irc: false }, { radio: 'off', irc: 'off' }), null)
})

test('the notification says each wanted link and its state', (t) => {
  const kept = background({ radio: true, irc: true }, { radio: 'on', irc: 'waiting' })
  t.equal(kept?.body, 'radio connected · irc waiting')
  t.equal(
    background({ radio: true, irc: false }, { radio: 'connecting', irc: 'off' })?.body,
    'radio connecting'
  )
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
