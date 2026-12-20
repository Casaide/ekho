import tap from 'bare-tap'
import b4a from 'b4a'
import crypto from 'hypercore-crypto'
import { open, seal } from '../lib/seal.ts'

const { test } = tap

test('only the device it is sealed to opens it', (t) => {
  const pi = crypto.keyPair()
  const mac = crypto.keyPair()
  const sealed = seal(b4a.toString(pi.publicKey, 'hex'), { password: 'hunter2' })
  t.notOk(sealed.includes('hunter2'), 'nothing in the clear')
  t.deepStrictEqual(open(pi, sealed), { password: 'hunter2' })
  t.equal(open(mac, sealed), null, 'another device opens nothing')
  t.equal(open(pi, 'AAAA'), null, 'nor does junk')
})
