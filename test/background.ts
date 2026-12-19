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
