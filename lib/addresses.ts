import os from 'bare-os'
import NoiseWrap from 'hyperdht/lib/noise-wrap.js'
import constants from 'hyperdht/lib/constants.js'

const { FIREWALL } = constants

type Interfaces = () => Record<string, { address: string }[]>

interface Address {
  host: string
  port: number
}

interface Payload {
  firewall: number
  addresses4: Address[] | null
}

// Wi-Fi, a phone's own hotspot and a cable, as Android, macOS and Linux name
// them. VPNs and mobile networks go by other names.
const NEAR = /^(wlan|swlan|wl|softap|ap\d|ap_br_|en|eth|em\d)/

// 100.64.0.0/10 isn't among them: it's Tailscale's.
const PRIVATE = /^(10\.|172\.(1[6-9]|2\d|3[01])\.|192\.168\.)/

// The addresses to tell a contact as we connect, of all HyperDHT would: it
// lists every one this device has, a VPN's and a private network's (Tailscale)
// among them. `seen` is the one the internet sees us by, where that's the way
// in. Besides it, only this Wi-Fi's own, as two on the same one connect by it.
export function shareable(
  addresses: Address[],
  seen: Address | null,
  read: Interfaces = os.networkInterfaces
): Address[] {
  const near = new Set<string>()
  try {
    for (const [name, all] of Object.entries(read())) {
      if (NEAR.test(name)) for (const { address } of all) near.add(address)
    }
  } catch {
    // Which are the Wi-Fi's can't be told, so none goes.
  }
  return addresses.filter(
    (address) =>
      address === seen ||
      address.host.startsWith('127.') ||
      (near.has(address.host) && PRIVATE.test(address.host))
  )
}

// HyperDHT's own handshake, for either end of a connection to a contact, with
// only those in it. The one the internet sees is there only when nothing is in
// the way of it, and then first; else the DHT's nodes tell it.
export function handshake(read?: Interfaces) {
  return (keyPair: object, remote: Uint8Array | null) => {
    const noise = new NoiseWrap(keyPair, remote)
    const send = noise.send
    noise.send = (payload: Payload) => {
      const all = payload.addresses4 ?? []
      const seen = payload.firewall === FIREWALL.OPEN ? (all[0] ?? null) : null
      return send.call(noise, { ...payload, addresses4: shareable(all, seen, read) })
    }
    return noise
  }
}
