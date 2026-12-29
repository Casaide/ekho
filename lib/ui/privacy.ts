import type Messenger from '../messenger.ts'
import { isNear } from '../messenger.ts'
import type { Contact, Message, Via } from '../types.ts'
import type { Unlocked } from '../radio-lock.ts'
import { displayName, waysTo } from '../contacts.ts'
import { saysPrivate } from '../radio-rooms.ts'
import { roomOf } from './room.ts'

// Whether a message on a path is encrypted so only the people it's for can
// read it: a lock on a message and one at the top of the chat, a word under it,
// and who can read it in one plain sentence on tap.
export interface Privacy {
  locked: boolean
  // `private` or `not private`, under the lock; `can't tell yet` before our
  // radio has said.
  word: string
  says: string
  // Its two parts: who can read it, and more about that, or nothing.
  who: string
  more: string
}

// The lock a line carries, or null: the lock at the top of the chat says it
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
  if (msg.via === 'lora' && keyOf(messenger, contact, msg) === null) return null
  return privacyOf(messenger, contact, msg).locked
}

type Line = Pick<Message, 'via' | 'also' | 'key'> & Partial<Pick<Message, 'address'>>

// Who can read a message, as it went. One that came both ways (`also`) is
// only as private as the open one.
export function privacyOf(messenger: Messenger, contact: Contact, msg: Line): Privacy {
  const key = keyOf(messenger, contact, msg)
  const first = path(contact, msg.via, key, asWent(key), nicksOf(contact, msg.address))
  if (msg.also === undefined || !first.locked) return first
  // Which nick the copy was with isn't kept, so any of theirs.
  const second = path(contact, msg.also, key, asWent(key), contact.nicks)
  if (second.locked) return first
  return open('the same words also came over ' + msg.also + ': ' + second.says)
}

// Who could read what's sent on a path now.
export function privacy(messenger: Messenger, contact: Contact, via: Via): Privacy {
  const key = keyNow(messenger, contact)
  return path(contact, via, key, messenger.radioLock(contact), nicksOf(contact))
}

// How a radio message to one person went, from what was kept with it.
function asWent(key: Key): Lock {
  if (key === null) return 'unsaid'
  return key === 'private' ? 'locked' : 'channel'
}

// Whether every way a chat has is private, so whatever is said in it is: a
// lock beside its name in chats.
export function allPrivate(messenger: Messenger, contact: Contact): boolean {
  const ways: Via[] = contact.channel
    ? roomOf(messenger, contact).paths.map(
        (p) => (p.network === 'bitchat' && !isNear(contact) ? 'geo' : p.network) as Via
      )
    : waysTo(contact)
  // Before the radio says its channels, a private one's chat has none. Once
  // it has, one without isn't on it, or not under that key any more.
  if (ways.length === 0) return saysPrivate(contact) && !messenger.channelsKnown
  return ways.every((via) => privacy(messenger, contact, via).locked)
}

type Key = 'private' | 'public' | null

// By radio to one person: locked to their radio, or why not. One that went
// is `channel`, under a channel's key, or `unsaid`, from before that was kept.
type Lock = 'locked' | 'channel' | 'unsaid' | Unlocked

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

function path(contact: Contact, via: Via, key: Key, lock: Lock, nicks: string[]): Privacy {
  if (via === 'nostr' || via === 'log') {
    const says = 'only you and ' + displayName(contact) + ' can read it.'
    if (via === 'log') return locked(says)
    return locked(says, "the relay passing it on sees who it's for, not what it says.")
  }
  if (via === 'ntfy-private') {
    return locked(
      'only you and ' + displayName(contact) + ' can read it.',
      'the ntfy server passing it on sees that something was sent, not what.'
    )
  }
  if (via === 'lora') {
    if (!contact.channel) return byRadio(displayName(contact), lock)
    if (key === 'private') return locked("only people with this channel's key can read it.")
    if (key === 'public') return open('anyone with a radio nearby can read it.')
    return open('anyone with a radio nearby may be able to read it.')
  }
  if (via === 'irc') {
    return open(
      contact.channel
        ? 'everyone in the channel can read it, and so can the server.'
        : 'the irc server can read it' + gateway(nicks) + '.'
    )
  }
  if (via === 'bitchat') {
    if (contact.channel) return open('anyone close by can read it.')
    return locked(
      'only you and ' + displayName(contact) + ' can read it.',
      'phones between you pass it on without reading it.'
    )
  }
  if (via === 'ntfy') return open('anyone following this topic can read it, and so can the server.')
  return open('anyone following this place can read it.')
}

// The nick a message by IRC was with, or goes to: the first of theirs.
function nicksOf(contact: Contact, address: string | null = null): string[] {
  return address === null ? contact.nicks.slice(0, 1) : [address]
}

// Someone on another network shows on IRC under a nick with a mark of it, and
// whoever passes messages on between the two reads them.
function gateway(nicks: string[]): string {
  const marks = nicks.map((nick) => /.\|(mt|mc|bc|ns)$/i.exec(nick)?.[1].toLowerCase())
  const mark = marks.find((m) => m !== undefined)
  if (mark === undefined) return ''
  const other = mark === 'bc' ? 'bitchat' : mark === 'ns' ? 'their network' : 'their radio'
  return ', and so can the gateway between irc and ' + other
}

function byRadio(name: string, lock: Lock): Privacy {
  if (lock === 'locked') {
    return locked(
      'only you and ' + name + ' can read it.',
      "it's locked with the key of their radio."
    )
  }
  if (lock === 'unknown') {
    return {
      locked: false,
      word: "can't tell yet",
      says: 'ekho says who can read it once your radio is connected.',
      who: 'ekho says who can read it once your radio is connected.',
      more: ''
    }
  }
  if (lock === 'unsaid') {
    return open("ekho didn't note whether this one was locked to a radio.")
  }
  return open('others on the same radio channel can read it.', WHY[lock].replaceAll('NAME', name))
}

const WHY: Record<Exclude<Lock, 'locked' | 'unknown' | 'unsaid'>, string> = {
  channel: "it wasn't locked to one radio.",
  ours: "your radio has no key: it runs an old version of meshtastic, from before 2.5, or its region isn't set.",
  ham: 'your radio is set up for licensed (ham) use, which is always open.',
  'their-ham': "NAME's radio is set up for licensed (ham) use, which is always open.",
  old: "NAME's radio looks to be on an old version of meshtastic, as it sent no key. from 2.5 on, it can be private.",
  key: "your radio doesn't have the key of NAME's radio yet. it comes once yours hears it say who it is, if it has meshtastic 2.5 or later.",
  refused: "your radio couldn't use the key it has for NAME's radio."
}

function locked(who: string, more = ''): Privacy {
  return { locked: true, word: 'private', says: said(who, more), who, more }
}

// Why comes first where it's all said at once.
function open(who: string, more = ''): Privacy {
  return { locked: false, word: 'not private', says: said(more, who), who, more }
}

function said(...parts: string[]): string {
  return parts.filter((part) => part !== '').join(' ')
}
