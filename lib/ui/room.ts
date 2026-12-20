import { level } from 'anypath/geohash'
import type Messenger from '../messenger.ts'
import { isPlace, isTopic } from '../messenger.ts'
import type { Contact } from '../types.ts'
import { colors } from './kit.ts'

// A channel's paths, said one way everywhere: the mark in chats, the line
// under its name, its info and why messages go the way they do. Places are
// Bitchat's, topics ntfy's, and the rest the radio's, IRC's or both.
export interface Room {
  // In chats, beside the name: only a channel the radio can't reach.
  tag: { name: string; color: string } | null
  // Under the name, in the conversation.
  reach: string
  // Under the name in its info.
  info: string
  // Its info's paths, in the order tried.
  paths: { network: string; address: string; color: string }[]
  // After `via …` above the message box, when the radio can't reach it.
  why: string
}

export function roomOf(messenger: Messenger, contact: Contact): Room {
  if (isPlace(contact)) {
    const cell = contact.id.slice(contact.id.indexOf(':') + 1)
    const size = level(cell)
    return {
      tag: { name: 'bitchat', color: colors.geo },
      reach: 'bitchat location channel' + (size === null ? '' : ' · ' + size),
      info: '#' + cell + ' · bitchat location channel · public',
      paths: [{ network: 'bitchat', address: '#' + cell, color: colors.geo }],
      why: 'public chat in a place'
    }
  }
  if (isTopic(contact)) {
    const host = contact.id.replace(/^https?:\/\//, '').replace(/\/.*$/, '')
    return {
      tag: { name: 'ntfy', color: colors.ntfy },
      reach: 'ntfy topic · ' + host,
      info: contact.id + ' · ntfy topic · the server reads it',
      paths: [{ network: 'ntfy', address: contact.id, color: colors.ntfy }],
      why: 'ntfy topic'
    }
  }

  const index = messenger.radioChannel(contact)
  const irc = contact.nicks.length > 0
  const paths: Room['paths'] = []
  if (index !== null) {
    paths.push({ network: 'lora', address: 'radio channel ' + index, color: colors.lora })
  }
  if (irc) paths.push({ network: 'irc', address: contact.id, color: colors.irc })
  // Places a bridge copies into this channel: read here, reached through it.
  for (const cell of contact.places) {
    paths.push({ network: 'bitchat', address: placeName(messenger, cell), color: colors.geo })
  }
  const bridged = contact.places.length === 0 ? '' : ' · bitchat too'
  // Neither yet: the mesh channel before the radio says its channels, or
  // when none of them can be paired.
  const reach =
    index !== null && irc
      ? 'lora and irc'
      : index !== null
        ? 'lora only'
        : irc
          ? 'irc only'
          : 'not on the radio yet'
  const ircOnly = index === null && irc
  return {
    tag: ircOnly ? { name: 'irc', color: colors.irc } : null,
    reach: reach + bridged,
    info: (contact.alias === null ? '' : contact.id + ' · ') + 'channel · ' + reach + bridged,
    paths,
    why: ircOnly ? 'irc-only channel' : index !== null && !irc ? 'radio channel only' : ''
  }
}

// A place as the user knows it: the name they gave it, else its code.
export function placeName(messenger: Messenger, cell: string): string {
  const place = messenger.contacts.get('geo:' + cell)
  return place?.alias ?? '#' + cell
}

// Where a bridge copies a linked room's messages, said plainly: `the
// bitchat place #sx2ty`, or `the bitchat places #sx2ty and #sx2wn`.
export function bridgedPlaces(messenger: Messenger, contact: Contact): string {
  const names = contact.places.map((cell) => placeName(messenger, cell))
  if (names.length === 1) return 'the bitchat place ' + names[0]
  return 'the bitchat places ' + names.slice(0, -1).join(', ') + ' and ' + names.at(-1)
}
