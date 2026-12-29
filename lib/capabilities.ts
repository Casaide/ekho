import type { Contact, Message, RadioChannel, Via } from './types.ts'
import type { Through } from './hops.ts'
import { isRadioRoom, isPrivateRoom } from './radio-rooms.ts'

// What ekho answers when Boldly (or another app the person trusts) asks, by
// the verbs in android/res/raw/boldly.json: what the radio hears and what's
// said in public chats. Only what anyone in those chats can read: never a
// private message, a channel with its own key, or anything hidden as spam.
// Private chats and sending are verbs for later, each with its own approval
// in Boldly. See Casaide/boldly docs/android.md.

// The slice of Messenger this reads.
export interface Source {
  contacts: { all(): Contact[] }
  heard: { toJSON(): Record<string, number>; through(node: string): Through | null }
  thread(contact: { id: string }): Message[]
  status(): { radio: boolean; irc: boolean; heard: number; route: Via; live?: Via[] }
  radioRooms(): { id: string; name: string; channel: RadioChannel | null }[]
}

// The slice of Presence this reads: the radio's names for its nodes.
export interface Names {
  self: { node: string | null }
  nodeName(id: string): string | null
  shortName(id: string): string | null
}

// A verb that can't be answered: `code` as Boldly reads it (unknown, failed).
export class Refused extends Error {
  code: string
  constructor(code: string, message: string) {
    super(message)
    this.code = code
  }
}

const MINUTE = 60_000
// A Bitchat place's conversation (Messenger's isPlace, without loading it).
const isPlace = (c: Contact) => c.channel && c.id.startsWith('geo:')
const LIMIT = 30

export function answer(
  source: Source,
  names: Names,
  verb: string,
  params: Record<string, unknown>,
  now = Date.now()
): unknown {
  switch (verb) {
    case 'lora.status': {
      const { radio, irc, heard, route, live } = source.status()
      return { radio, irc, heard, route, live: live ?? [] }
    }
    case 'lora.heard': {
      const minutes = count(params.minutes, 15, 1440)
      const nodes = Object.entries(source.heard.toJSON())
        .filter(([id, at]) => id !== names.self.node && now - at <= minutes * MINUTE)
        .sort((a, b) => b[1] - a[1])
        .map(([id, at]) => ({
          id,
          name: names.nodeName(id) ?? id,
          short: names.shortName(id),
          heard: at,
          hops: source.heard.through(id)?.hops ?? null
        }))
      return { nodes }
    }
    case 'lora.channels':
      return {
        channels: radioChannels(source).map((c) => ({ id: c.id, name: c.name, way: 'lora' }))
      }
    case 'lora.recent': {
      const wanted = text(params.channel)
      const rooms = radioChannels(source).filter((c) => wanted === null || same(c.name, wanted))
      if (wanted !== null && rooms.length === 0) {
        throw new Refused('failed', 'no public radio channel ' + wanted)
      }
      const lines = rooms.flatMap((room) =>
        open(source.thread(room))
          .filter((m) => m.via === 'lora')
          .map((m) => line(m, room.name))
      )
      return { messages: newest(lines, count(params.limit, LIMIT, 200)) }
    }
    case 'irc.channels':
      return {
        channels: ircChannels(source).map((c) => ({ id: c.id, name: c.nicks[0], way: 'irc' }))
      }
    case 'irc.recent': {
      const wanted = text(params.channel)
      if (wanted === null) throw new Refused('failed', 'which channel?')
      const channel = ircChannels(source).find((c) => c.nicks.some((n) => same(n, wanted)))
      if (channel === undefined) throw new Refused('failed', 'not in ' + wanted)
      const lines = open(source.thread(channel)).map((m) => line(m, channel.nicks[0]))
      return { messages: newest(lines, count(params.limit, LIMIT, 200)) }
    }
    case 'place.recent': {
      const wanted = text(params.place)
      if (wanted === null) throw new Refused('failed', 'which place?')
      const place = source.contacts
        .all()
        .find((c) => isPlace(c) && (same(c.alias ?? '', wanted) || same(c.name, wanted)))
      if (place === undefined) throw new Refused('failed', 'not following ' + wanted)
      const lines = open(source.thread(place)).map((m) => line(m, place.alias ?? place.name))
      return { messages: newest(lines, count(params.limit, LIMIT, 200)) }
    }
    default:
      throw new Refused('unknown', 'ekho has no ' + verb)
  }
}

// The radio's channels on a published key, each with its conversation.
function radioChannels(source: Source): { id: string; name: string }[] {
  const contacts = new Map(source.contacts.all().map((c) => [c.id, c]))
  return source
    .radioRooms()
    .filter((r) => r.channel !== null && !r.channel.private)
    .filter((r) => {
      const c = contacts.get(r.id)
      return c !== undefined && !isPrivateRoom(c)
    })
}

// IRC channels joined: a channel conversation named by its #channel.
function ircChannels(source: Source): Contact[] {
  return source.contacts
    .all()
    .filter((c) => c.channel && !isRadioRoom(c) && c.nicks.some((n) => n.startsWith('#')))
}

// What anyone there could read: words, not notices, and none that went
// under a key of their own.
function open(thread: Message[]): Message[] {
  return thread.filter((m) => m.notice !== true && m.key !== 'private' && m.hidden === undefined)
}

function line(m: Message, where: string) {
  return {
    id: m.origin ?? m.rumor ?? String(m.packet ?? (m.id || m.time)),
    from: m.from ?? 'me',
    text: m.text,
    where,
    via: m.via,
    at: m.time
  }
}

function newest<T extends { at: number }>(lines: T[], limit: number): T[] {
  return lines.sort((a, b) => a.at - b.at).slice(-limit)
}

function count(value: unknown, fallback: number, most: number): number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 1
    ? Math.min(value, most)
    : fallback
}

function text(value: unknown): string | null {
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : null
}

function same(a: string, b: string): boolean {
  return a.toLowerCase() === b.toLowerCase()
}
