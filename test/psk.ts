import tap from 'bare-tap'
import b4a from 'b4a'
import { isPrivate, radioChannel } from '../lib/psk.ts'

const { test } = tap

test('only a key of the owner’s own makes a channel private', (t) => {
  t.equal(isPrivate(null), false, 'no key')
  t.equal(isPrivate(b4a.alloc(0)), false, 'no encryption')
  t.equal(isPrivate(b4a.from([1])), false, 'the default key, AQ==')
  t.equal(isPrivate(b4a.from([5])), false, 'a simple key')
  t.equal(isPrivate(b4a.alloc(16, 7)), true, 'AES-128')
  t.equal(isPrivate(b4a.alloc(32, 7)), true, 'AES-256')
})

test('the key itself is never kept', (t) => {
  const kept = radioChannel({ index: 0, name: 'Home', role: 1, psk: b4a.alloc(32, 7) })
  t.deepStrictEqual(kept, { index: 0, name: 'Home', role: 1, private: true })
})

test('the radio page says a private channel stays off IRC, and leaves out disabled slots', async (t) => {
  const { pairing, channelName } = await import('../lib/ui/radio.ts')
  const home = { index: 0, name: 'Home', role: 1, private: true }
  const bansko = { index: 1, name: 'Bansko', role: 2, private: false }

  t.equal(pairing(home, null), 'private · stays off irc')
  t.equal(pairing(bansko, '#bansko'), '↔ #bansko')
  t.equal(pairing(bansko, null), '↔ #bansko (not joined)')
  t.equal(pairing({ index: 0, name: '', role: 1, private: false }, null), '')
  t.equal(channelName({ index: 0, name: '', role: 1, private: false }), 'primary')
})
