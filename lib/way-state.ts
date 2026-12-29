import type Link from './link.ts'
import type { WayState } from './steady.ts'

// How each way to send or be seen stands (lib/steady.ts): what's wanted and
// not up yet is on its way. Read afresh each time it's asked.
export interface Ways {
  // Linked to a phone: everything comes from it. `coming`: what it says is
  // still on its way there; null until it has said how it stands.
  phone: { online: boolean; coming: string[] | null } | null
  // `here`: whether its radio is attached. `asking`: which radio to use.
  lora: { link: Link; here: boolean; asking: boolean }
  // `up`: through any device. `waiting`: to hear from another one first.
  irc: { link: Link; up: boolean; waiting: boolean }
  nostr: Relays
  geo: Relays
  ntfy: { up: boolean; wanted: boolean }
  // Bluetooth, and direct connections: `on` if either is.
  near: { on: boolean; starting: boolean }
  // Bitchat's Bluetooth chat: `up` with someone near.
  bitchat: { up: boolean; starting: boolean }
}

interface Relays {
  up: boolean
  links: Iterable<Link>
}

export function wayState(way: string, ways: Ways): WayState {
  const { phone } = ways
  if (phone !== null) {
    if (!phone.online || phone.coming === null) return 'coming'
    return phone.coming.includes(way) ? 'coming' : 'up'
  }
  switch (way) {
    case 'lora': {
      const { link, here, asking } = ways.lora
      if (link.state === 'on') return here ? 'up' : 'coming'
      return link.settling && !asking ? 'coming' : 'down'
    }
    case 'irc':
      if (ways.irc.up) return 'up'
      return ways.irc.waiting || onItsWay(ways.irc.link) ? 'coming' : 'down'
    case 'nostr':
    case 'geo': {
      const { up, links } = ways[way]
      if (up) return 'up'
      return [...links].some(onItsWay) ? 'coming' : 'down'
    }
    case 'ntfy':
      if (ways.ntfy.up) return 'up'
      return ways.ntfy.wanted ? 'coming' : 'down'
    case 'near':
    case 'log':
      if (!ways.near.on) return 'down'
      return ways.near.starting ? 'coming' : 'up'
    case 'bitchat':
      if (ways.bitchat.up) return 'up'
      return ways.bitchat.starting ? 'coming' : 'down'
    default:
      return 'down'
  }
}

// On already but not up: IRC's just closed, or a relay yet to answer.
function onItsWay(link: Link): boolean {
  return link.settling || link.state === 'on'
}
