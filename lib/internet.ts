import os from 'bare-os'

// Never the way to the internet by themselves: this phone alone, and what a VPN
// makes, which stays up in airplane mode.
const INSIDE =
  /^(lo|tun|utun|tap|wg|ipsec|ppp|tailscale|zt|nordlynx|proton|dummy|docker|veth|br-|bridge|virbr|vmnet)/

interface Address {
  address: string
  internal: boolean
}

// Whether this device is on a network at all: Wi-Fi, mobile or a cable. It can
// be on one that leads nowhere, so this only ever says why there's no way out;
// where it can't be told, it is.
export function onNetwork(read: () => Record<string, Address[]> = os.networkInterfaces): boolean {
  let all: Record<string, Address[]>
  try {
    all = read()
  } catch {
    return true
  }
  return Object.entries(all).some(
    ([name, addresses]) => !INSIDE.test(name) && addresses.some((a) => !a.internal && given(a))
  )
}

// Which networks this device is on, by its addresses there: other words once it
// moves to another.
export function whichNetwork(read: () => Record<string, Address[]> = os.networkInterfaces): string {
  try {
    return Object.entries(read())
      .flatMap(([name, all]) => all.filter(given).map((a) => name + ' ' + a.address))
      .sort()
      .join(', ')
  } catch {
    return ''
  }
}

// Given by a network, not one the device made up with nobody there.
function given({ address }: Address): boolean {
  return !/^(fe[89ab][0-9a-f]:|169\.254\.)/i.test(address)
}
