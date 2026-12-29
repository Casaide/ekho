import { machineRelays, onlyRelay } from './contacts.ts'
import { isWaiting } from './messenger.ts'
import type { Contact, Message } from './types.ts'

export interface Reach {
  // This device is on no network, as in airplane mode.
  offline: () => boolean
  // One of their devices is linked now, close by or directly.
  reached: boolean
}

// What a message that hasn't gone yet waits for, in words by its time; null for
// one that's going, or went. No names of ours for what's in between: a relay
// means nothing to whoever only wants to know when it goes.
export function waitsFor(msg: Message, { offline, reached }: Reach): string | null {
  if (msg.via === 'log') {
    return msg.state === 'sending' && !reached ? 'waiting to reach them' : null
  }
  if (!isWaiting(msg)) return null
  return offline() ? 'waiting for internet' : 'waiting to connect'
}

// The same in full, for its details: what it takes, and that there's nothing to
// do. `far`: it's on another device of ours, which sends it.
export function waitsWhy(contact: Contact, msg: Message, reach: Reach, far: boolean): string {
  if (msg.via === 'log') {
    return 'it goes by itself once one of their devices is close by with bluetooth on, or connected to yours'
  }
  if (far) return 'your phone sends it by itself once it can connect'
  if (reach.offline()) return "it goes by itself once you're back online"
  if (machineRelays(contact).length > 0) {
    return "its relay can't take it now. it goes by itself once it can"
  }
  if (onlyRelay(contact) !== null) {
    return "the relay you two keep to can't take it now. it goes by itself once it can"
  }
  return 'no relay that surely reaches them can take it now. relays pass private messages on over the internet. it goes by itself once one can'
}
