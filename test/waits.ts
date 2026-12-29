import tap from 'bare-tap'
import { onNetwork } from '../lib/internet.ts'
import { waitsFor, waysOut } from '../lib/waits.ts'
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
    onlyRelay: null,
    direct: null,
    conversations: [],
    nostr: ['b'.repeat(64)],
    far: [],
    bitchat: [],
    ...more
  }) as unknown as Contact
const msg = (via: string, reason: string | null = null, state = 'sending') =>
  ({ via, reason, state }) as Message

const away = { offline: () => true, reached: false }
const here = { offline: () => false, reached: false }

test('by its time a message only says that it waits', (t: any) => {
  const waits = msg('nostr', 'RELAY_WAIT')
  t.equal(waitsFor(waits, away), 'waiting')
  t.equal(waitsFor(waits, here), 'waiting')
  t.equal(waitsFor(msg('nostr'), away), null, 'on its way')
  t.equal(waitsFor(msg('nostr', null, 'sent'), away), null)
  t.equal(waitsFor(msg('log'), away), 'waiting')
  t.equal(waitsFor(msg('log'), { offline: () => false, reached: true }), null)
  t.equal(waitsFor(msg('log', null, 'delivered'), away), null)
})

test('a tap says each way out, nearest first, and what keeps it from going', (t: any) => {
  const waits = msg('nostr', 'RELAY_WAIT')
  const met = { conversations: [{}] }
  const agreed = { direct: { on: true, theirs: { on: true } } }
  const says = (
    more: object,
    m: Message,
    reach = here,
    bluetooth: string | null = null,
    nostr = true
  ) => waysOut(contact(more), m, reach, bluetooth, nostr).map((w) => [w.name, w.up, w.says])

  t.deepStrictEqual(says({}, waits, away), [['internet', false, 'offline']])
  t.deepStrictEqual(says({}, waits), [['internet', true, 'no relay can take it now']])
  t.deepStrictEqual(says({ machine: { relays: ['wss://relay.example.net'] } }, waits), [
    ['internet', true, "its relay can't take it now"]
  ])
  t.deepStrictEqual(says({}, waits, here, null, false), [['internet', false, 'nostr is off']])
  t.deepStrictEqual(says(met, waits, away), [
    ['bluetooth', true, 'not close by'],
    ['internet', false, 'offline']
  ])
  t.deepStrictEqual(
    says(met, msg('log')),
    [['bluetooth', true, 'not close by']],
    'the internet is no way out until both agreed to connect'
  )
  t.deepStrictEqual(says({ ...met, ...agreed }, msg('log'), here, 'off in ekho'), [
    ['bluetooth', false, 'off in ekho'],
    ['internet', true, 'not connected to them']
  ])
})
