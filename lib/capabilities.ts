import crypto from 'hypercore-crypto'
import b4a from 'b4a'
import type { Contact, Message, RadioChannel, Via } from './types.ts'
import type { Through } from './hops.ts'
import type { Battery } from './battery.ts'
import { isRadioRoom, isPrivateRoom } from './radio-rooms.ts'
import { heading, saying, level, opens, pictureOf } from './alerts.ts'
import { arrivedAt, isTopic } from './messenger.ts'
import { doubted } from './trust.ts'

// What ekho answers when Boldly (or another app the person trusts) asks, by
// the verbs in android/res/raw/boldly.json: what the radio hears and what's
// said in public chats, only as anyone in those chats can read it. The verbs in
// PRIVATE give what's yours, who's around and what saved contacts, machines and
// topics wrote to you: Boldly's launcher asks the person first, and only it may
// ask. Never a channel with its own key, a stranger's message or anything hidden
// as spam. Sending is a verb for later. See Casaide/boldly docs/android.md.

// What only the launcher may ask, as it's what asks the person. Its terminal is
// signed with the same key and runs whatever is typed in it, so it gets these
// only through the launcher, by the same yes.
export const PRIVATE = ['nearby.list', 'message.since', 'message.read']
const LAUNCHER = 'casa.cassidy.boldly'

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
  unread(contact: Contact): number
  // Read up to that message, by its id.
  markReadTo(contact: Contact, id: number): void
  // An id made at random with these chats.
  chats: string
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
  // Our radio's battery, null until it says.
  battery(): Battery | null
}

// A verb that can't be answered: `code` as Boldly reads it (unknown, denied, failed).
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
  opts: { caller: string; now?: number }
): unknown {
  const { caller, now = Date.now() } = opts
  if (caller !== LAUNCHER && PRIVATE.includes(verb)) {
    throw new Refused('denied', 'only the launcher can ask for ' + verb)
  }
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
      const code = places(source).find((c) => same(c, wanted))
      const named = places(source).filter((c) => same(source.placeName(c), wanted))
      // Areas side by side can be in one county.
      if (code === undefined && named.length > 1) {
        throw new Refused('failed', 'which one: ' + named.map((c) => '#' + c).join(', ') + '?')
      }
      const cell = code ?? named[0]
      const chat = cell === undefined ? null : source.placeChat(cell)
      if (chat === null) throw new Refused('failed', 'not following ' + wanted)
      // One linked into a channel is that channel's, where both are one chat.
      const where = chat.id.startsWith(PLACE) ? source.placeName(cell!) : chat.nicks[0]
      const lines = open(source.thread(chat)).map((m) => line(m, where))
      return { messages: newest(lines, count(params.limit, LIMIT, 200)) }
    }
    case 'nearby.list':
      return {
        people: nearby(source, names, around, count(params.minutes, 15, 1440), now)
          .slice(0, 200)
          .map((p) => ({ ...p, how: p.ways.map((w) => WAYS[w]).join(', ') }))
      }
    case 'message.since': {
      const limit = count(params.limit, LIMIT, 200)
      const after = text(params.after)
      const got = forYou(source)
      if (after === null) {
        const last = got.slice(-limit).map(told)
        const messages = fits(last.reverse()).reverse()
        return { messages, more: false }
      }
      // By when each was taken in, not its sender's date: a late one is still
      // new, and one since removed still says where to go on from. The oldest
      // first, so that asking again after the last gives the rest.
      const from = placeIn(after)
      if (from === null) throw new Refused('failed', 'no such message')
      const since = got.filter((g) => order(g.m, from) > 0)
      const messages = fits(since.slice(0, limit).map(told))
      return { messages, more: messages.length < since.length }
    }
    case 'message.read': {
      const wanted = text(params.id)
      const it = forYou(source).find((g) => idOf(g.m) === wanted)
      if (it === undefined) throw new Refused('failed', 'no such message')
      // Up to it, as the person was shown it: what came since stays unread.
      source.markReadTo(it.c, it.m.id)
      return { read: true }
    }
    default:
      throw new Refused('unknown', 'ekho has no ' + verb)
  }
}

// Everyone around now, one entry each: saved contacts by every way that
// reaches them close by or live (their radio, phone, Bitchat, IRC nick), then
// radios and Bitchat people not saved. Nearest first: linked, then by hops.
export function nearby(
  source: Source,
  names: Names,
  around: Around,
  minutes = 15,
  now = Date.now()
) {
  const heard = Object.entries(source.heard.toJSON()).filter(
    ([id, at]) => id !== names.self.node && now - at <= minutes * MINUTE
  )
  const linked = new Set(around.linked())
  const near = around.bitchat()
  const nicks = new Set(around.nicks().map((n) => n.toLowerCase()))
  const people: Person[] = []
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
      id: hidden(source, c),
      name: cut(c.alias ?? c.name, NAME),
      saved: true,
      ways,
      here: phone || bitchat.some((p) => p.linked) || radios.some(([id]) => straight(source, id)),
      heard: radio?.[1] ?? null,
      hops: radio === undefined ? null : hopsOf(source, radio[0])
    })
  }
  for (const radio of heard) {
    if (taken.has(radio[0])) continue
    const name = names.nodeName(radio[0]) ?? names.shortName(radio[0]) ?? radio[0]
    people.push({
      id: radio[0],
      name: cut(name, NAME),
      saved: false,
      ways: ['lora'],
      here: straight(source, radio[0]),
      heard: radio[1],
      hops: hopsOf(source, radio[0])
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
  const rank = (p: { here: boolean; hops: number | null }) => (p.here ? -1 : (p.hops ?? 99))
  return people.sort((a, b) => rank(a) - rank(b) || Number(b.saved) - Number(a.saved))
}

// Someone around: `here` with nothing in between, `ways` as the keys of WAYS.
interface Person {
  id: string
  name: string
  saved: boolean
  ways: string[]
  here: boolean
  heard: number | null
  hops: number | null
}

function hopsOf(source: Source, node: string): number | null {
  return source.heard.through(node)?.hops ?? null
}

// Heard by our radio itself: not passed on by another, nor over the internet.
function straight(source: Source, node: string): boolean {
  const through = source.heard.through(node)
  return through !== null && through.hops === 0 && !through.internet
}

// A saved contact's id for Boldly: always the same for them, and saying nothing
// of the address or key ekho knows them by.
function hidden(source: Source, c: Contact): string {
  const name = b4a.from(source.chats + '/' + c.id)
  return b4a.toString(crypto.hash(name), 'hex').slice(0, 32)
}

interface Got {
  c: Contact
  m: Message
  read: boolean
}

// What saved contacts, machines and topics wrote to you, in the order it was
// taken in. Never another channel, a notice, anyone not saved, or anything hidden.
function forYou(source: Source): Got[] {
  return source.contacts
    .all()
    .filter(writesToYou)
    .flatMap((c) => {
      const thread = source.thread(c)
      const last = source.lastRead(c)
      // An emoji shown on a message is no line to read, so nothing marks it.
      const all = source.unread(c) === 0
      const read = last === null ? -1 : thread.findIndex((m) => m.id === last)
      return thread.flatMap((m, i) =>
        cameToYou(m)
          ? [{ c, m, read: all || (i <= read && m.unseen !== true && m.later !== true) }]
          : []
      )
    })
    .sort((a, b) => order(a.m, [arrivedAt(b.m), b.m.id]))
}

// A message's id for Boldly: its place in the order they were taken in, which
// says nothing of who it's from and still counts once the message is gone.
function idOf(m: Message): string {
  return arrivedAt(m) + '-' + m.id
}

function placeIn(id: string): [number, number] | null {
  const parts = /^(\d{1,16})-(\d{1,10})$/.exec(id)
  return parts === null ? null : [Number(parts[1]), Number(parts[2])]
}

function order(m: Message, [at, id]: [number, number]): number {
  return arrivedAt(m) - at || m.id - id
}

// One message for you, with what an alert says of itself: its title, how
// urgent, a picture only from its own server and a link only to a web page,
// as ekho's own screen shows them (lib/alerts.ts).
function told({ c, m, read }: Got) {
  const l = line(m, 'direct')
  const alert = m.alert
  const picture = alert === undefined || !isTopic(c) ? null : pictureOf(c.id, alert)
  const click = alert?.click
  return {
    ...l,
    id: idOf(m),
    from: cut(c.alias ?? c.name, NAME),
    read,
    // Something says it isn't from them, as their chat says too.
    ...(!c.channel && doubted(c, m) ? { doubted: true } : {}),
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

// Whose messages `message.since` gives: a saved contact or machine, or an ntfy
// topic followed, never another channel, a room to control, or anyone not
// saved, a machine removed included.
export function writesToYou(c: Contact): boolean {
  if (c.channel) return isTopic(c)
  return c.fleet === null && c.saved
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
  return fits(last.reverse()).reverse()
}

// As many from the front as Android carries.
function fits<T>(lines: T[]): T[] {
  let left = ANSWER
  const end = lines.findIndex((l) => (left -= JSON.stringify(l).length) < 0)
  return end === -1 ? lines : lines.slice(0, end)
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
