import type Messenger from '../messenger.ts'
import { isNear, isPlace, isTopic } from '../messenger.ts'
import type { Contact } from '../types.ts'
import { saysPrivate, isRadioRoom } from '../radio-rooms.ts'
import { busyLine } from '../busy.ts'
import { displayName } from '../contacts.ts'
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
  // Why it goes the way it does, said on tapping the lock at the
  // top of the chat, when the radio can't reach it.
  why: string
}

export function roomOf(messenger: Messenger, contact: Contact): Room {
  if (isNear(contact)) {
    return {
      tag: { name: 'bitchat', color: colors.geo },
      reach: 'everyone close by',
      info: 'everyone close by with bitchat · over bluetooth · anyone near can read it',
      paths: [{ network: 'bitchat', address: 'bluetooth', color: colors.geo }],
      why: 'sent over bluetooth, from phone to phone.'
    }
  }
  if (isPlace(contact)) {
    const cell = cellOf(contact)
    const busy = messenger.busy(cell)
    return {
      tag: { name: 'bitchat', color: colors.geo },
      reach: (busy && busyLine(busy, messenger.now())) || 'bitchat place',
      info: [
        messenger.towns?.where(cell),
        across(cell),
        '#' + cell + ' in bitchat',
        'public chat for this area · anyone can read it'
      ]
        .filter((part) => part !== null && part !== undefined)
        .join(' · '),
      paths: [{ network: 'bitchat', address: '#' + cell, color: colors.geo }],
      why: 'a public chat for this area.'
    }
  }
  if (isTopic(contact)) {
    const host = contact.id.replace(/^https?:\/\//, '').replace(/\/.*$/, '')
    return {
      tag: { name: 'ntfy', color: colors.ntfy },
      reach: 'ntfy topic',
      info: 'ntfy topic on ' + host + ' · the server reads it',
      paths: [{ network: 'ntfy', address: contact.id, color: colors.ntfy }],
      why: 'sent to this ntfy topic.'
    }
  }

  const index = messenger.radioChannel(contact)
  if (isRadioRoom(contact)) {
    const priv =
      index === null
        ? saysPrivate(contact) && !messenger.channelsKnown
        : messenger.radioChannelKey(index) === 'private'
    const reach =
      index !== null
        ? 'radio only'
        : messenger.channelsKnown && !messenger.mirrored
          ? 'not on your radio'
          : 'waiting for your radio'
    return {
      tag: null,
      reach,
      info: index === null ? reach : priv ? 'private radio channel' : 'radio channel',
      paths:
        index === null
          ? []
          : [{ network: 'lora', address: 'radio channel ' + index, color: colors.lora }],
      why: 'this channel is only on your radio.'
    }
  }
  const irc = contact.nicks.length > 0
  const paths: Room['paths'] = []
  if (index !== null) {
    paths.push({ network: 'lora', address: 'radio channel ' + index, color: colors.lora })
  }
  if (irc) paths.push({ network: 'irc', address: contact.id, color: colors.irc })
  // Places a bridge copies into this channel: read here, reached through it.
  for (const cell of contact.places) {
    paths.push({ network: 'bitchat', address: messenger.placeName(cell), color: colors.geo })
  }
  // Neither yet: none of the radio's can be paired.
  const names = paths
    .map((p) => (p.network === 'lora' ? 'radio' : p.network))
    .filter((n, i, all) => all.indexOf(n) === i)
  const reach =
    names.length === 0
      ? 'waiting for your radio'
      : names.length === 1
        ? names[0] + ' only'
        : names.slice(0, -1).join(', ') + ' and ' + names.at(-1)
  const ircOnly = index === null && irc
  return {
    tag: ircOnly ? { name: 'irc', color: colors.irc } : null,
    reach,
    info: (contact.alias === null ? '' : contact.id + ' · ') + 'channel · ' + reach,
    paths,
    why: ircOnly
      ? "this channel isn't on your radio, so it goes over irc."
      : index !== null && !irc
        ? 'this channel is only on your radio.'
        : ''
  }
}

// What a room is, in a few words, under its name while nobody wrote in it:
// an area and a channel can have the same name.
export function kindOf(messenger: Messenger, contact: Contact): string {
  if (!contact.channel || contact.fleet !== null) return ''
  if (isPlace(contact)) return 'public chat for this area'
  if (isTopic(contact)) return 'alerts'
  if (isRadioRoom(contact)) return roomOf(messenger, contact).info
  return contact.nicks.length > 0 ? 'irc channel' : ''
}

// A place's code as Bitchat shows it, to go beside its name; empty for
// anything else, or when the code is its name.
export function codeOf(contact: Contact): string {
  if (!isPlace(contact)) return ''
  const code = '#' + cellOf(contact)
  return displayName(contact) === code ? '' : code
}

function cellOf(contact: Contact): string {
  return contact.id.slice(contact.id.indexOf(':') + 1)
}

// Where a bridge passes a linked room's messages on, said plainly:
// `bitchat bansko`, or `bitchat bansko and razlog`.
export function bridgedPlaces(messenger: Messenger, contact: Contact): string {
  const names = contact.places.map((cell) => messenger.placeName(cell))
  if (names.length === 1) return 'bitchat ' + names[0]
  return 'bitchat ' + names.slice(0, -1).join(', ') + ' and ' + names.at(-1)
}

// How big a place is, by its code's length, said as a distance.
export function across(cell: string): string {
  return 'about ' + ACROSS[Math.min(cell.length, ACROSS.length - 1)] + ' across'
}

const ACROSS = ['', '5000 km', '1000 km', '150 km', '40 km', '5 km', '1 km', '150 m', '40 m', '5 m']
