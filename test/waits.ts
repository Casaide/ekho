import tap from 'bare-tap'
import { onNetwork } from '../lib/internet.ts'
import { waitsFor, waitsWhy } from '../lib/waits.ts'
import type { Contact, Message } from '../lib/types.ts'

const { test } = tap

const at = (address: string, internal = false) => [{ address, internal }]

test('on a network by its Wi-Fi or mobile, never by a VPN or itself alone', (t: any) => {
  const own = { lo: at('127.0.0.1', true) }
  t.ok(onNetwork(() => ({ ...own, wlan0: at('192.168.1.7') })))
  t.ok(onNetwork(() => ({ ...own, rmnet_data0: at('2a01:5a8::1') })))
  t.ok(onNetwork(() => ({ ...own, en0: at('10.0.0.4') })))
  t.notOk(onNetwork(() => ({})))
  t.notOk(onNetwork(() => own))
  t.notOk(
    onNetwork(() => ({ ...own, tun0: at('100.64.0.2') })),
    'in airplane mode a VPN stays up'
  )
  t.notOk(onNetwork(() => ({ ...own, utun3: at('100.64.0.2') })))
  t.notOk(onNetwork(() => ({ ...own, wlan0: at('fe80::1'), dummy0: at('fe80::2') })))
  t.notOk(
    onNetwork(() => ({ ...own, en0: at('169.254.3.4') })),
    'one it made up itself'
  )
  t.notOk(onNetwork(() => ({ ...own, tailscale0: at('100.64.0.2') })))
  const fails = () => {
    throw new Error('EMFILE')
  }
  t.ok(onNetwork(fails), 'not known, so nothing is said of it')
  t.equal(typeof onNetwork(), 'boolean', 'as this device is')
})

const contact = (more = {}) =>
  ({
    machine: null,
    nostr: ['b'.repeat(64)],
    far: [],
    bitchat: [],
    conversations: [],
    ...more
  }) as unknown as Contact
const msg = (via: string, reason: string | null = null, state = 'sending') =>
  ({ via, reason, state }) as Message

test('what waits says so in a word, and when it goes in its details', (t: any) => {
  const waits = msg('nostr', 'RELAY_WAIT')
  const [here, away] = [
    { offline: () => false, reached: false },
    { offline: () => true, reached: false }
  ]
  t.equal(waitsFor(waits, away), 'waiting')
  t.equal(waitsFor(waits, here), 'waiting')
  t.equal(waitsFor(msg('nostr'), away), null, 'on its way')
  t.equal(waitsFor(msg('nostr', null, 'sent'), away), null)
  t.equal(waitsFor(msg('log'), away), 'waiting')
  t.equal(waitsFor(msg('log'), { offline: () => false, reached: true }), null)
  t.equal(waitsFor(msg('log', null, 'delivered'), away), null)

  const met = contact({ nostr: [], conversations: [{}] })
  const machine = contact({ nostr: [], machine: { relays: ['wss://relay.example.net'] } })
  const why = (who: Contact, m = waits, reach = here, far = false) => waitsWhy(who, m, reach, far)
  t.ok(why(contact(), waits, away).includes('online'))
  t.ok(why(contact()).endsWith('once it can'))
  t.ok(why(machine).endsWith('once it can'))
  t.ok(why(contact(), waits, here, true).startsWith('your phone sends it'))
  t.ok(why(met, msg('log')).includes('close by'))
  t.ok(why(contact({ conversations: [{}] }), msg('log')).includes('close by'), 'in their log')
  t.ok(why(contact({ nostr: [], bitchat: ['a'] })).includes('close by'))
  t.ok(why(contact({ nostr: [] })).includes('radio'))
  for (const who of [contact(), met, machine]) t.notOk(why(who).includes('relay'))
})
