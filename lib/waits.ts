import { isAsked, machineRelays, nostrKeys, onlyRelay } from './contacts.ts'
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
  name: 'bluetooth' | 'radio' | 'internet'
  up: boolean
  says: string
}

// How each way stands on this device: what keeps Bluetooth, and Bitchat's, from
// working, or null; how the radio stands for this message, null with none;
// whether Nostr is on.
export interface Here {
  bluetooth: string | null
  bitchat?: string | null
  radio?: { up: boolean; says: string } | null
  nostr?: boolean
}

// Said by a message that hasn't gone yet; null for one that's going, or went.
// Only that it waits: that it goes later is taken as read, and why is a tap
// away.
export function waitsFor(msg: Message, { offline, reached }: Reach): string | null {
  if (isWaiting(msg)) return msg.via === 'nostr' && offline() ? 'waiting for internet' : 'waiting'
  return msg.via === 'log' && msg.state === 'sending' && !reached ? 'waiting' : null
}

// The ways it can go by itself, nearest first, for a tap on it: never IRC. One
// that's in their log already goes only where a log does, and one that a relay
// may have, only where they'd know it for the same (`Messenger._privateWay`).
export function waysOut(contact: Contact, msg: Message, reach: Reach, here: Here): Way[] {
  const { bluetooth, bitchat = null, radio = null, nostr = true } = here
  const ways: Way[] = []
  const free = isWaiting(msg) && msg.rumor === undefined
  // Over Bluetooth there's their log, and Bitchat: either will do.
  const near = [
    ...(contact.conversations.length > 0 ? [bluetooth] : []),
    ...(contact.bitchat.length > 0 && free ? [bitchat] : [])
  ]
  if (near.length > 0) {
    const up = near.includes(null)
    ways.push({ name: 'bluetooth', up, says: up ? 'not close by' : near[0]! })
  }
  if (contact.nodes.length > 0 && free && radio !== null) ways.push({ name: 'radio', ...radio })
  const direct = contact.direct?.on === true && contact.direct.theirs?.on === true
  const relays = isWaiting(msg) && (nostrKeys(contact).length > 0 || contact.machine !== null)
  if (!direct && !relays) return ways
  const off = reach.offline() ? 'offline' : !nostr && !direct ? 'nostr is off' : null
  const says = off ?? (relays && nostr ? stuck(contact) : 'not connected to them')
  ways.push({ name: 'internet', up: off === null, says })
  return ways
}

// What keeps it on a working internet. A relay may be out of reach or refuse
// for now, so only that it can't take it.
function stuck(contact: Contact): string {
  if (machineRelays(contact).length > 0) return "its relay can't take it now"
  if (isAsked(contact)) {
    // Someone you didn't save knows you only by your name there.
    if (contact.saved || contact.room === null) return "hasn't added you yet"
    return "can't see your name in " + contact.room
  }
  if (onlyRelay(contact) !== null) return "the relay you both use can't take it now"
  return 'no relay can take it now'
}
