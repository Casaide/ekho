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
// working, or null.
export function waysOut(
  contact: Contact,
  msg: Message,
  reach: Reach,
  bluetooth: string | null
): Way[] {
  const ways: Way[] = []
  if (contact.conversations.length > 0) {
    ways.push({ name: 'bluetooth', up: bluetooth === null, says: bluetooth ?? 'not close by' })
  }
  const direct = contact.direct?.on === true && contact.direct.theirs?.on === true
  if (msg.via === 'log' && !direct) return ways
  const offline = reach.offline()
  const says = offline
    ? 'offline'
    : msg.via === 'log'
      ? 'not connected to them'
      : machineRelays(contact).length > 0
        ? "can't reach its relay"
        : onlyRelay(contact) !== null
          ? "can't reach the relay you both use"
          : "can't reach a relay"
  ways.push({ name: 'internet', up: !offline, says })
  return ways
}
