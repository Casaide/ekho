import type Messenger from '../messenger.ts'
import type { Contact, Message, Via } from '../types.ts'
import { displayName, waysTo } from '../contacts.ts'
import { saysPrivate } from '../radio-rooms.ts'
import { roomOf } from './room.ts'

// Whether a message on a path is encrypted so only the people it's for can
// read it: a lock on a message and one by the message box, a word beside it,
// and who can read it in one plain sentence on tap.
export interface Privacy {
  locked: boolean
  // `private` or `not private`, beside the lock.
  word: string
  says: string
}

// The lock a line carries, or null: the lock by the message box says it
// for the whole chat (`chat`, the way it goes now), so a line shows its own
// only when it differs, a private line in an open chat or the other way.
export function lineLock(
  messenger: Messenger,
  contact: Contact,
  msg: Line,
  chat: Via
): boolean | null {
  const locked = wentPrivate(messenger, contact, msg)
  return locked === privacy(messenger, contact, chat).locked ? null : locked
}

// Whether a message went privately. Null is not known: nothing is claimed
// either way about one from before its key was kept.
export function wentPrivate(messenger: Messenger, contact: Contact, msg: Line): boolean | null {
  if (msg.via === 'lora' && contact.channel && keyOf(messenger, contact, msg) === null) return null
  return privacyOf(messenger, contact, msg).locked
}

type Line = Pick<Message, 'via' | 'also' | 'key'>

// Who can read a message, as it went. One that came both ways (`also`) is
// only as private as the open one.
export function privacyOf(messenger: Messenger, contact: Contact, msg: Line): Privacy {
  const key = keyOf(messenger, contact, msg)
  const first = path(contact, msg.via, key)
  if (msg.also === undefined || !first.locked) return first
  const second = path(contact, msg.also, key)
  if (second.locked) return first
  return open('the same words also came over ' + msg.also + ': ' + second.says)
}

// Who could read what's sent on a path now.
export function privacy(messenger: Messenger, contact: Contact, via: Via): Privacy {
  return path(contact, via, keyNow(messenger, contact))
}

// Whether every way a chat has is private, so whatever is said in it is: a
// lock beside its name, in chats and once it's open.
export function allPrivate(messenger: Messenger, contact: Contact): boolean {
  const ways: Via[] = contact.channel
    ? roomOf(messenger, contact).paths.map(
        (p) => (p.network === 'bitchat' ? 'geo' : p.network) as Via
      )
    : waysTo(contact)
  // Before the radio says its channels, a private one's chat has none. Once
  // it has, one without isn't on it, or not under that key any more.
  if (ways.length === 0) return saysPrivate(contact) && !messenger.channelsKnown
  return ways.every((via) => privacy(messenger, contact, via).locked)
}

type Key = 'private' | 'public' | null

// Whether a radio channel has a key of its own now, null if not known.
function keyNow(messenger: Messenger, contact: Contact): Key {
  const index = messenger.radioChannel(contact)
  if (index !== null) return messenger.radioChannelKey(index)
  // Before the radio says its channels, a private one's conversation knows.
  return saysPrivate(contact) && !messenger.channelsKnown ? 'private' : null
}

// The same when a message went. The key is the channel's to change, so for
// one that doesn't say, only what can't have been otherwise: a private
// channel's conversation is only ever that channel's.
function keyOf(messenger: Messenger, contact: Contact, msg: Line): Key {
  if (msg.key !== undefined) return msg.key
  const now = keyNow(messenger, contact)
  return now === 'private' && !saysPrivate(contact) ? null : now
}

function path(contact: Contact, via: Via, key: Key): Privacy {
  if (via === 'nostr' || via === 'log') {
    const says = 'only you and ' + displayName(contact) + ' can read it.'
    if (via === 'log') return locked(says)
    return locked(says + " the relay passing it on sees who it's for, not what it says.")
  }
  if (via === 'ntfy-private') {
    return locked(
      'only you and ' +
        displayName(contact) +
        ' can read it. the ntfy server passing it on sees that something was sent, not what.'
    )
  }
  if (via === 'lora') {
    if (!contact.channel) {
      // An older radio at either end uses the channel's key instead, and
      // the radio doesn't say which it was: no lock on what isn't known.
      return open(
        'radios nearby may be able to read it, unless both of yours run meshtastic 2.5 or later.'
      )
    }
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
