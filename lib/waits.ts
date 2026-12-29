import { isWaiting } from './messenger.ts'
import type { Contact, Message } from './types.ts'

export interface Reach {
  // This device is on no network, as in airplane mode.
  offline: () => boolean
  // One of their devices is linked now, close by or directly.
  reached: boolean
}

// By a message that hasn't gone yet; null for one that's going, or went. What
// it takes is in its details (`waitsWhy`).
export function waitsFor(msg: Message, { reached }: Reach): string | null {
  const inLog = msg.via === 'log' && msg.state === 'sending' && !reached
  return inLog || isWaiting(msg) ? 'waiting' : null
}

// When it goes, for its details. No names of ours for what's in between: a
// relay means nothing to whoever only wants to know when. `far`: it's on
// another device of ours, which sends it.
export function waitsWhy(contact: Contact, msg: Message, reach: Reach, far: boolean): string {
  if (far) return 'your phone sends it by itself'
  const written = !isWaiting(msg)
  const internet = contact.nostr.length + contact.far.length > 0 || contact.machine !== null
  if (internet && !written) {
    return reach.offline() ? "goes by itself once you're online" : 'goes by itself once it can'
  }
  if (contact.conversations.length > 0) {
    return "goes by itself once they're close by or connected to you"
  }
  if (contact.bitchat.length > 0) return "goes by itself once they're close by"
  return 'goes by itself once your radio can send it privately'
}
