import type Messenger from '../messenger.ts'
import type { Contact, Via } from '../types.ts'
import { isPrivateRoom } from '../radio-rooms.ts'
import { roomOf } from './room.ts'

// Whether a message on a path is encrypted so only the people it's for can
// read it: a lock on each message and on the line above the message box,
// one word beside it, and who can read it in one plain sentence on tap.
export interface Privacy {
  locked: boolean
  // `private` or `not private`, beside the lock.
  word: string
  says: string
}

// The lock a line carries, or null: the lock above the message box says it
// for the whole chat (`chat`, the way it goes now), so a line shows its own
// only when it differs, a private line in an open chat or the other way.
export function lineLock(
  messenger: Messenger,
  contact: Contact,
  msg: { via: Via; also?: Via },
  chat: Via
): boolean | null {
  const locked = privacy(messenger, contact, msg.via, msg.also).locked
  return locked === privacy(messenger, contact, chat).locked ? null : locked
}

// A message that came both ways (`also`) is only as private as the open one.
export function privacy(messenger: Messenger, contact: Contact, via: Via, also?: Via): Privacy {
  const first = path(messenger, contact, via)
  if (also === undefined || !first.locked) return first
  const second = path(messenger, contact, also)
  if (second.locked) return first
  return open('the same words also came over ' + also + ': ' + second.says)
}

// Every way a chat has, whether or not it can be used now.
function waysTo(messenger: Messenger, contact: Contact): Via[] {
  if (contact.channel) {
    return roomOf(messenger, contact).paths.map(
      (p) => (p.network === 'bitchat' ? 'geo' : p.network) as Via
    )
  }
  return [
    ...(contact.conversations.length > 0 ? ['ble' as const] : []),
    ...(contact.nodes.length > 0 ? ['lora' as const] : []),
    ...(contact.nostr.length > 0 ? ['nostr' as const] : []),
    ...(contact.nicks.length > 0 ? ['irc' as const] : [])
  ]
}

// The way a chat goes now, as the line by the message box says it. With no
// way to someone up, one they have, never one that couldn't reach them: so
// the lock there and the one by their name can't disagree.
export function wayNow(messenger: Messenger, contact: Contact): Via {
  const via = messenger.routeFor(contact)
  if (contact.channel) return via
  const ways = waysTo(messenger, contact)
  return ways.length === 0 || ways.includes(via) ? via : ways[0]
}

// Whether every way a chat has is private, so whatever is said in it is: a
// lock beside its name, in chats and once it's open.
export function allPrivate(messenger: Messenger, contact: Contact): boolean {
  const ways = waysTo(messenger, contact)
  // Before the radio says its channels, a private one's chat has none. Once
  // it has, one without isn't on it, or not under that key any more.
  if (ways.length === 0) return isPrivateRoom(contact) && !messenger.channelsKnown
  return ways.every((via) => path(messenger, contact, via).locked)
}

function path(messenger: Messenger, contact: Contact, via: Via): Privacy {
  if (via === 'nostr' || via === 'ble') {
    return locked('only the two of you can read it.')
  }
  if (via === 'lora') {
    if (!contact.channel) {
      // An older radio at either end uses the channel's key instead, and
      // the radio doesn't say which it was: no lock on what isn't known.
      return open(
        'radios nearby may be able to read it, unless both of yours run meshtastic 2.5 or later.'
      )
    }
    const index = messenger.radioChannel(contact)
    // Before the radio says its channels, its own conversation knows.
    const kept = isPrivateRoom(contact) ? 'private' : null
    const key = index === null ? kept : messenger.radioChannelKey(index)
    if (key === 'private') return locked("only people with this channel's key can read it.")
    if (key === 'public') return open('anyone with a radio nearby can read it.')
    return open('anyone with a radio nearby may be able to read it.')
  }
  if (via === 'irc') {
    return open(
      contact.channel
        ? 'everyone in the channel can read it, and so can the server.'
        : 'the server, and any bridge on the way, can read it.'
    )
  }
  if (via === 'ntfy') return open('anyone following this topic can read it, and so can the server.')
  return open('anyone following this place can read it.')
}

function locked(says: string): Privacy {
  return { locked: true, word: 'private', says }
}

function open(says: string): Privacy {
  return { locked: false, word: 'not private', says }
}
