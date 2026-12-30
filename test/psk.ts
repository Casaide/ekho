import tap from 'bare-tap'
import b4a from 'b4a'
import { roomName } from '../lib/radio-rooms.ts'
import { isPrivate, radioChannel } from '../lib/psk.ts'

const { test } = tap

test('only a key of the owner’s own makes a channel private', (t) => {
  t.equal(isPrivate(null), false, 'no key')
  t.equal(isPrivate(b4a.alloc(0)), false, 'no encryption')
  t.equal(isPrivate(b4a.from([1])), false, 'the default key, AQ==')
  t.equal(isPrivate(b4a.from([5])), false, 'a simple key')
  const known = 'd4f1bb3a20290759f0bcffabcf4e6901'
  t.equal(isPrivate(b4a.from(known, 'hex')), false, 'the default key written out')
  t.equal(isPrivate(b4a.alloc(16, 7)), true, 'AES-128')
  t.equal(isPrivate(b4a.alloc(32, 7)), true, 'AES-256')
})

test('the key itself is never kept', (t) => {
  const kept = radioChannel({ index: 0, name: 'Home', role: 1, psk: b4a.alloc(32, 7) })
  const { print, ...rest } = kept
  t.deepStrictEqual(rest, { index: 0, name: 'Home', role: 1, private: true })
  // Eight bytes of a hash: enough to tell two apart, and no way back to it.
  t.equal(print!.length, 16)
  t.notOk(b4a.toString(b4a.alloc(32, 7), 'hex').includes(print!))
  const other = radioChannel({ index: 0, name: 'Home', role: 1, psk: b4a.alloc(32, 8) })
  t.notEqual(other.print, print)
})

test('the radio page says a private channel stays on the radio, and leaves out disabled slots', async (t) => {
  const { pairing } = await import('../lib/ui/radio.ts')
  const home = { index: 0, name: 'Home', role: 1, private: true }
  const bansko = { index: 1, name: 'Bansko', role: 2, private: false }

  t.equal(pairing(home, null), 'private · only on the radio')
  t.equal(pairing(home, '#home'), 'private · only on the radio', 'whatever is paired')
  t.equal(pairing(bansko, '#bansko'), 'one chat with irc #bansko')
  t.equal(pairing(bansko, null), 'only on the radio')
  t.equal(roomName({ index: 0, name: '', role: 1, private: false }), 'primary')
})
