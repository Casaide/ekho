import type { Contact, Message, RadioChannel, Via } from './types.ts'
import type { Through } from './hops.ts'
import type { Battery } from './battery.ts'
import type { Spot } from './where.ts'
import { isRadioRoom, isPrivateRoom } from './radio-rooms.ts'
import { heading, saying, level, opens, pictureOf } from './alerts.ts'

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
  placeName(cell: string): string
  placeChat(cell: string): Contact | null
  radioRooms(): { id: string; name: string; channel: RadioChannel | null }[]
  // The message last read in a conversation, by its id.
  lastRead(contact: Contact): number | null
  markRead(contact: Contact): void
}

// The slice of Presence this reads: the radio's names for its nodes.
export interface Names {
  self: { node: string | null }
  nodeName(id: string): string | null
  shortName(id: string): string | null
}

// Who else is around, beyond the radio: each as ekho already knows it. None
// of these starts a search.
export interface Around {
  // Phones linked over Bluetooth now, by identity key.
  linked(): string[]
  // People near with Bitchat, while it's on.
  bitchat(): { address: string; name: string; linked: boolean }[]
  // Every nick in our IRC channels.
  nicks(): string[]
  // Where a radio last said it was.
  spot(node: string): Spot | null
  // Our radio's battery, null until it says.
  battery(): Battery | null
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
const WAYS: Record<string, string> = {
  bluetooth: 'Bluetooth',
  bitchat: 'Bitchat',
  lora: 'radio',
  irc: 'IRC'
}
const PLACE = 'geo:'
const LIMIT = 30
// Android carries only so much in one answer (half its 1 MB, two bytes a
// letter), and drops a bigger one unsaid. Anyone in a place can write long
// lines, so each is cut, and the oldest are left out past this many letters.
const LINE = 2000
const NAME = 100
const ANSWER = 100_000

export function answer(
  source: Source,
  names: Names,
  around: Around,
  verb: string,
  params: Record<string, unknown>,
  now = Date.now()
): unknown {
  switch (verb) {
    case 'lora.status': {
      const { radio, irc, heard, route, live } = source.status()
      const battery = around.battery()
      return {
        radio,
        irc,
        heard,
        route,
        live: live ?? [],
        battery: battery === null ? null : battery.level,
        plugged: battery?.plugged ?? false
      }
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
      const cell = places(source).find((c) => same(c, wanted) || same(source.placeName(c), wanted))
      const chat = cell === undefined ? null : source.placeChat(cell)
      if (chat === null) throw new Refused('failed', 'not following ' + wanted)
      // One linked into a channel is that channel's, where both are one chat.
      const where = chat.id.startsWith(PLACE) ? source.placeName(cell!) : chat.nicks[0]
      const lines = open(source.thread(chat)).map((m) => line(m, where))
      return { messages: newest(lines, count(params.limit, LIMIT, 200)) }
    }
    case 'nearby.list':
      return { people: nearby(source, names, around, count(params.minutes, 15, 1440), now) }
    case 'message.since': {
      const lines = forYou(source)
      const after = text(params.after)
      const from = after === null ? undefined : lines.find((l) => l.id === after)
      const since = from === undefined ? lines : lines.filter((l) => l.at > from.at)
      return { messages: newest(since, count(params.limit, LIMIT, 200)) }
    }
    case 'message.read': {
      const wanted = text(params.id)
      const contact = source.contacts.all().find((c) => wanted?.startsWith(c.id + '/'))
      if (wanted === null || contact === undefined || !writesToYou(contact)) {
        throw new Refused('failed', 'no such message')
      }
      // Read as a tap on its notification reads it: the whole chat, and its
      // notification goes.
      source.markRead(contact)
      return { read: true }
    }
    default:
      throw new Refused('unknown', 'ekho has no ' + verb)
  }
}

// Everyone around now, one entry each: saved contacts by every way that
// reaches them close by or live (their radio, phone, Bitchat, IRC nick), then
// radios and Bitchat people not saved. Nearest first: linked, then by hops.
function nearby(source: Source, names: Names, around: Around, minutes: number, now: number) {
  const heard = Object.entries(source.heard.toJSON()).filter(
    ([id, at]) => id !== names.self.node && now - at <= minutes * MINUTE
  )
  const linked = new Set(around.linked())
  const near = around.bitchat()
  const nicks = new Set(around.nicks().map((n) => n.toLowerCase()))
  const people = []
  const taken = new Set<string>()
  for (const c of source.contacts.all()) {
    if (!c.saved || c.channel || c.machine !== null || c.fleet !== null) continue
    const radios = heard.filter(([id]) => c.nodes.includes(id))
    const phone = c.ble.some((k) => linked.has(k))
    const bitchat = near.filter((p) => c.bitchat.includes(p.address))
    const nick = c.nicks.some((n) => nicks.has(n.toLowerCase()))
    for (const [id] of radios) taken.add(id)
    for (const p of bitchat) taken.add(p.address)
    const ways = [
      ...(phone ? ['bluetooth'] : []),
      ...(bitchat.length > 0 ? ['bitchat'] : []),
      ...(radios.length > 0 ? ['lora'] : []),
      ...(nick ? ['irc'] : [])
    ]
    if (ways.length === 0) continue
    const radio = radios.sort((a, b) => b[1] - a[1])[0]
    people.push({
      id: c.id,
      name: cut(c.alias ?? c.name, NAME),
      saved: true,
      ways,
      here: phone || bitchat.some((p) => p.linked),
      ...(radio === undefined ? { heard: null, hops: null } : radioOf(source, around, radio))
    })
  }
  for (const radio of heard) {
    if (taken.has(radio[0])) continue
    const name = names.nodeName(radio[0]) ?? names.shortName(radio[0]) ?? radio[0]
    const it = radioOf(source, around, radio)
    people.push({
      id: radio[0],
      name: cut(name, NAME),
      saved: false,
      ways: ['lora'],
      here: it.hops === 0,
      ...it
    })
  }
  for (const p of near) {
    if (taken.has(p.address)) continue
    const name = cut(p.name || 'someone', NAME)
    people.push({
      id: p.address,
      name,
      saved: false,
      ways: ['bitchat'],
      here: p.linked,
      heard: null,
      hops: null
    })
  }
  for (const p of people) Object.assign(p, { how: p.ways.map((w) => WAYS[w]).join(', ') })
  const rank = (p: { here: boolean; hops: number | null }) => (p.here ? -1 : (p.hops ?? 99))
  return people.sort((a, b) => rank(a) - rank(b) || Number(b.saved) - Number(a.saved)).slice(0, 200)
}

// A radio heard: when, how far, and where it said it was, to about ten metres.
function radioOf(source: Source, around: Around, [id, at]: [string, number]) {
  const hops = source.heard.through(id)?.hops ?? null
  const spot = around.spot(id)
  const short = (n: number) => Math.round(n * 1e4) / 1e4
  return {
    heard: at,
    hops,
    ...(spot === null ? {} : { lat: short(spot.lat), lon: short(spot.lon), about: spot.about })
  }
}

// What saved contacts and machines wrote to you, oldest first. Never a
// channel, a notice, anyone not saved, or anything hidden.
function forYou(source: Source) {
  return source.contacts
    .all()
    .filter(writesToYou)
    .flatMap((c) => {
      const thread = source.thread(c)
      const last = source.lastRead(c)
      const read = last === null ? -1 : thread.findIndex((m) => m.id === last)
      return thread.flatMap((m, i) => (cameToYou(m) ? [told(c, m, i <= read)] : []))
    })
    .sort((a, b) => a.at - b.at)
}

// One message for you, with what an alert says of itself: its title, how
// urgent, a picture only from its own server and a link only to a web page,
// as ekho's own screen shows them (lib/alerts.ts).
function told(c: Contact, m: Message, read: boolean) {
  const l = line(m, 'direct')
  const alert = m.alert
  const picture = alert === undefined || !isTopic(c) ? null : pictureOf(c.id, alert)
  const click = alert?.click
  return {
    ...l,
    id: c.id + '/' + l.id,
    from: cut(c.alias ?? c.name, NAME),
    read,
    ...(alert === undefined
      ? {}
      : {
          title: cut(heading(alert) ?? '', NAME) || null,
          text: cut(saying(alert), LINE),
          level: level(alert),
          picture,
          link: click !== undefined && opens(click) ? click : null
        }),
    ...(m.source === undefined ? {} : { source: cut(m.source, NAME) })
  }
}

// Whose messages `message.since` gives: a saved contact, a machine or an ntfy
// topic followed, never another channel, a room to control, or someone not saved.
export function writesToYou(c: Contact): boolean {
  if (c.channel) return isTopic(c)
  return c.fleet === null && (c.saved || c.machine !== null)
}

// An ntfy topic's conversation: a channel known by its URL.
function isTopic(c: Contact): boolean {
  return c.channel && /^https?:\/\//.test(c.id)
}

// Which of theirs: what came, not a notice or anything hidden.
export function cameToYou(m: Message): boolean {
  return m.state === 'received' && m.notice !== true && m.hidden === undefined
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

// The places followed, by cell: each a chat of its own, or in a channel's.
function places(source: Source): string[] {
  return source.contacts
    .all()
    .flatMap((c) =>
      c.channel && c.id.startsWith(PLACE) ? [c.id.slice(PLACE.length)] : (c.places ?? [])
    )
}

// What anyone there could read: words, not notices, that went out. By radio
// only what's known to have gone under a published key: a channel's can change.
function open(thread: Message[]): Message[] {
  return thread.filter(
    (m) =>
      m.notice !== true &&
      m.hidden === undefined &&
      m.state !== 'failed' &&
      m.state !== 'sending' &&
      (m.via === 'lora' ? m.key === 'public' : m.key !== 'private')
  )
}

function line(m: Message, where: string) {
  return {
    id: m.origin ?? m.rumor ?? String(m.packet ?? (m.id || m.time)),
    from: cut(m.from ?? 'me', NAME),
    text: cut(m.text, LINE),
    where,
    via: m.via,
    at: m.time
  }
}

function newest<T extends { at: number }>(lines: T[], limit: number): T[] {
  const last = lines.sort((a, b) => a.at - b.at).slice(-limit)
  let left = ANSWER
  const from = last.findLastIndex((l) => (left -= JSON.stringify(l).length) < 0)
  return last.slice(from + 1)
}

function cut(words: string, most: number): string {
  return words.length <= most ? words : words.slice(0, most - 1) + '…'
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
