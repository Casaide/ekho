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
  ({ machine: null, onlyRelay: null, nostr: [], ...more }) as unknown as Contact
const msg = (via: string, reason: string | null = null, state = 'sending') =>
  ({ via, reason, state }) as Message

test('what a message waits for, without a word of relays by its time', (t: any) => {
  const waits = msg('nostr', 'RELAY_WAIT')
  const [here, away] = [
    { offline: () => false, reached: false },
    { offline: () => true, reached: false }
  ]
  t.equal(waitsFor(waits, away), 'waiting for internet')
  t.equal(waitsFor(waits, here), 'waiting to connect')
  t.equal(waitsFor(msg('nostr'), away), null, 'on its way')
  t.equal(waitsFor(msg('nostr', null, 'sent'), away), null)
  t.equal(waitsFor(msg('log'), away), 'waiting to reach them')
  t.equal(waitsFor(msg('log'), { offline: () => false, reached: true }), null)
  t.equal(waitsFor(msg('log', null, 'delivered'), away), null)

  const machine = contact({ machine: { relays: ['wss://relay.example.net'] } })
  t.ok(waitsWhy(contact(), waits, away, false).includes('back online'))
  t.ok(waitsWhy(contact(), waits, here, false).startsWith('no relay that surely'))
  t.ok(waitsWhy(machine, waits, here, false).startsWith('its relay'))
  t.ok(waitsWhy(contact(), waits, here, true).startsWith('your phone sends it'))
  t.ok(waitsWhy(contact(), msg('log'), here, false).includes('close by'))
})
