import { machineRelays, onlyRelay } from './contacts.ts'
import { isWaiting } from './messenger.ts'
import type { Contact, Message } from './types.ts'

export interface Reach {
  // This device is on no network, as in airplane mode.
  offline: () => boolean
  // One of their devices is linked now, close by or directly.
  reached: boolean
}

// A way a waiting message can go, and what keeps it from going now. `up`: it
// works on this device, so what's missing is further off.
export interface Way {
  name: 'bluetooth' | 'internet'
  up: boolean
  says: string
}

// Said by a message that hasn't gone yet; null for one that's going, or went.
// Only that it waits: that it goes later is taken as read, and why is a tap
// away.
export function waitsFor(msg: Message, { offline, reached }: Reach): string | null {
  if (msg.via === 'log') return msg.state === 'sending' && !reached ? 'waiting' : null
  if (!isWaiting(msg)) return null
  return offline() ? 'waiting for internet' : 'waiting'
}

// The ways it can go, nearest first, for a tap on it. Never the radio or IRC:
// what waits goes by neither. `bluetooth` is what keeps Bluetooth itself from
// working, or null; `nostr`, whether Nostr is on.
export function waysOut(
  contact: Contact,
  msg: Message,
  reach: Reach,
  bluetooth: string | null,
  nostr = true
): Way[] {
  const ways: Way[] = []
  if (contact.conversations.length > 0) {
    ways.push({ name: 'bluetooth', up: bluetooth === null, says: bluetooth ?? 'not close by' })
  }
  const direct = contact.direct?.on === true && contact.direct.theirs?.on === true
  if (msg.via === 'log' && !direct) return ways
  const off = reach.offline() ? 'offline' : msg.via !== 'log' && !nostr ? 'nostr is off' : null
  ways.push({ name: 'internet', up: off === null, says: off ?? stuck(contact, msg) })
  return ways
}

// What keeps it on a working internet. A relay may be out of reach or refuse
// for now, so only that it can't take it.
function stuck(contact: Contact, msg: Message): string {
  if (msg.via === 'log') return 'not connected to them'
  if (machineRelays(contact).length > 0) return "its relay can't take it now"
  if (onlyRelay(contact) !== null) return "the relay you both use can't take it now"
  return 'no relay can take it now'
}
