import tap from 'bare-tap'
import crypto from 'hypercore-crypto'
import NoiseWrap from 'hyperdht/lib/noise-wrap.js'
import constants from 'hyperdht/lib/constants.js'
import { handshake, shareable } from '../lib/addresses.ts'

const { test } = tap
const { FIREWALL } = constants

const at = (address: string) => [{ address }]
const list = (hosts: string[]) => hosts.map((host) => ({ host, port: 1 }))
const told = (networks: Record<string, { address: string }[]>, read: any = () => networks) => {
  const hosts = Object.values(networks).flatMap((all) => all.map((a) => a.address))
  return shareable(list(hosts), null, read).map((a) => a.host)
}

test('a contact is told this Wi-Fi’s address, and no other network’s', (t) => {
  const phone = {
    wlan0: at('192.168.1.5'),
    tun0: at('10.8.0.2'),
    ap_br_wlan2: at('192.168.43.1'),
    rmnet_data1: at('10.45.3.2'),
    'v4-rmnet_data0': at('192.0.0.4')
  }
  t.deepStrictEqual(told(phone), ['192.168.1.5', '192.168.43.1'])
  const computer = {
    en0: at('172.16.0.4'),
    utun3: at('10.9.0.2'),
    feth1234: at('10.147.0.2'),
    home: at('10.10.0.2'),
    docker0: at('172.17.0.1')
  }
  t.deepStrictEqual(told(computer), ['172.16.0.4'])
})

test('never one of Tailscale’s, whatever its network is called', (t) => {
  t.deepStrictEqual(told({ eth0: at('100.64.0.2'), eth1: at('100.127.255.1') }), [])
})

// With a VPN on, the internet sees the VPN's.
test('never the real one behind a VPN, though the Wi-Fi gave a public one', (t) => {
  t.deepStrictEqual(told({ wlan0: at('203.0.113.9'), tun0: at('10.8.0.2') }), [])
})

test('where networks can’t be told apart, none goes', (t) => {
  const fails = () => {
    throw new Error('not allowed')
  }
  t.deepStrictEqual(told({ wlan0: at('192.168.1.5'), tun0: at('10.8.0.2') }, fails), [])
})

test('either end’s handshake carries only those', (t) => {
  const phone = () => ({ wlan0: at('192.168.1.5'), tun0: at('100.64.0.2') })
  const hosts = (p: any) => p.addresses4.map((x: any) => x.host)
  const shake = (firewall: number, addresses: string[]) => {
    const [a, b] = [crypto.keyPair(), crypto.keyPair()]
    const payload: any = {
      error: 0,
      firewall,
      holepunch: null,
      addresses4: list(addresses),
      addresses6: [],
      udx: null,
      secretStream: null,
      relayThrough: null
    }
    const dials = handshake(phone)(a, b.publicKey)
    const answers = handshake(phone)(b, null)
    const heard = [
      hosts(answers.recv(dials.send(payload))),
      hosts(dials.recv(answers.send(payload)))
    ]
    t.ok(dials.final().hash.equals(answers.final().hash), 'HyperDHT’s own otherwise')
    t.ok(dials instanceof NoiseWrap)
    return heard
  }

  const wifi = ['192.168.1.5']
  t.deepStrictEqual(shake(FIREWALL.UNKNOWN, ['192.168.1.5', '100.64.0.2']), [wifi, wifi])
  const open = ['203.0.113.9', '192.168.1.5']
  t.deepStrictEqual(
    shake(FIREWALL.OPEN, ['203.0.113.9', '192.168.1.5', '203.0.113.9', '100.64.0.2']),
    [open, open],
    'and first the one the internet sees, where that is the way in'
  )
  t.deepStrictEqual(shake(FIREWALL.UNKNOWN, []), [[], []])
})
