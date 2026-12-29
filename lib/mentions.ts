import { write } from 'anypath/mentions'
import type { Mentioned, Part } from 'anypath/mentions'
import type Messenger from './messenger.ts'
import { isTopic } from './messenger.ts'
import type Presence from './presence.ts'
import type { Contact } from './types.ts'
import { displayName, isPassing } from './contacts.ts'
import { bare, unmarked } from './nicks.ts'
import { ircLower } from './irc.ts'
import { goesOut } from './commands.ts'

// Who can be mentioned in a chat, and `@name` as it's typed turned into what
// the path writes (anypath/mentions): the message box keeps the name, and only
// what goes out has the node or the nick.

// How far back those who wrote are looked for, and how many are offered.
const BACK = 500
const OFFERED = 8

export interface Somebody {
  // What the box says after the `@`, one person each: only ever what they
  // call themselves, as the box's words go out if nobody there has the name.
  label: string
  // What you call them, where that's something else: to find them by.
  known: string | null
  who: Mentioned
}

// Everyone in a channel or a place: those who wrote, latest first, then
// whoever else is there. Nobody in a private chat or a topic. Each by the
// address they're here with, never another you know them by: others may not,
// so someone you joined from two is here as both.
export function mentionable(
  messenger: Messenger,
  presence: Presence,
  contact: Contact
): Somebody[] {
  if (!contact.channel || isTopic(contact)) return []
  const ours = new Set(ourNames(messenger, presence).map(unmarked))
  const taken = new Map<string, Somebody | null>()
  const found: Somebody[] = []

  const add = (who: Mentioned, person: Contact | null) => {
    const saved = person !== null && !isPassing(person) ? person : null
    const keys = [who.node, who.nick?.toLowerCase()].filter((key) => !!key) as string[]
    const before = keys.map((key) => taken.get(key)).find((one) => one !== undefined)
    if (before !== undefined) {
      // Here by radio and on IRC both: each path has its own way to them.
      if (before !== null && !inPlace(before.who.nick) && !inPlace(who.nick)) {
        before.who.node ??= who.node
        before.who.nick ??= who.nick
      }
      for (const key of keys) taken.set(key, before)
      return
    }
    const label = (who.name ?? bare(who.nick!)).replace(/\s+/g, ' ').trim()
    const us = who.node
      ? who.node === presence.self.node
      : !inPlace(who.nick) && ours.has(unmarked(who.nick!))
    const skip = us || label === '' || (saved !== null && messenger.isBridge(saved))
    const known = saved === null || displayName(saved) === label ? null : displayName(saved)
    const one = skip ? null : { label, known, who: { ...who } }
    for (const key of keys) taken.set(key, one)
    if (one !== null) found.push(one)
  }

  const people = presence.people()
  const nickOf = new Map(people.flatMap((p) => p.nodes.map((n) => [n.id, p.nicks[0]?.nick])))
  const nodeOf = new Map(
    people.flatMap((p) => p.nicks.map((n) => [n.nick.toLowerCase(), p.nodes[0]?.id]))
  )
  for (const msg of messenger.thread(contact).slice(-BACK).reverse()) {
    if (msg.state !== 'received' || msg.from === null || msg.notice === true) continue
    if (messenger.isMuted(msg)) continue
    if (msg.via === 'lora') {
      const node = msg.address!
      // A line can have only their short name, or their node.
      const name = presence.nodeName(node) ?? msg.from
      add({ node, nick: nickOf.get(node), name }, messenger.sender(msg))
    } else {
      const nick = msg.from.toLowerCase()
      // Known by name still, where IRC no longer says who's there.
      if (!nodeOf.has(nick)) nodeOf.set(nick, presence.nodeOf(msg.from) ?? undefined)
      const node = nodeOf.get(nick)
      const name = node === undefined ? null : presence.nodeName(node)
      add({ node, nick: msg.from, name }, messenger.sender(msg))
    }
  }

  const radio = messenger.radioChannel(contact) !== null
  const muted = new Set(messenger.muted().map((sender) => sender.key))
  const here = contact.id.toLowerCase()
  for (const person of people) {
    const node = radio ? person.nodes[0]?.id : undefined
    const nick = person.nicks.find((n) => n.channels.some((c) => c.toLowerCase() === here))?.nick
    if (node === undefined && nick === undefined) continue
    // One that takes no messages, a relay on a hill, has nobody to call.
    if (node !== undefined && messenger.radio?.users?.get(node)?.takes === false) continue
    if (node !== undefined && muted.has('lora:' + node)) continue
    if (nick !== undefined && muted.has('irc:' + ircLower(nick))) continue
    const saved =
      (node === undefined ? null : messenger.contacts.byNode(node)) ??
      (nick === undefined ? null : messenger.contacts.byNick(nick))
    add({ node, nick, name: person.name }, saved)
  }

  return apart(found)
}

function inPlace(nick: string | null | undefined): boolean {
  return !!nick && /#[0-9a-f]{4}$/i.test(nick)
}

// Two who go by one name are told apart by their nick or node.
function apart(found: Somebody[]): Somebody[] {
  const count = new Map<string, number>()
  for (const { label } of found) {
    count.set(label.toLowerCase(), (count.get(label.toLowerCase()) ?? 0) + 1)
  }
  return found.map((one) => {
    if (count.get(one.label.toLowerCase()) === 1) return one
    return { ...one, label: one.who.nick ?? one.who.node ?? one.label }
  })
}

// Who could be meant by the `@` being typed at the end of the box: with
// nothing after it, whoever wrote last.
export function suggest(text: string, people: () => Somebody[]): Somebody[] {
  const typed = typing(text)
  if (typed === null) return []
  const query = typed.toLowerCase()
  const starts = (name: string | null | undefined) =>
    !!name && (' ' + name.toLowerCase()).includes(' ' + query)
  return people()
    .filter((one) => [one.label, one.known, one.who.nick].some(starts))
    .slice(0, OFFERED)
}

// Whoever Return takes: the first offered, once a letter is typed. Nobody when
// a name is there in full, so the message goes.
export function nearest(text: string, offered: Somebody[]): Somebody | null {
  const query = typing(text)?.toLowerCase()
  const inFull = ({ label, who }: Somebody) =>
    label.toLowerCase() === query || who.nick?.toLowerCase() === query
  if (!query || offered.some(inFull)) return null
  return offered[0] ?? null
}

// The box's text with the one being typed taken as `label`.
export function pick(text: string, label: string): string {
  return text.slice(0, text.length - typing(text)!.length) + label + ' '
}

function typing(text: string): string | null {
  if (!goesOut(text)) return null
  return /(?:^|[\s(])@([^\s@]*)$/.exec(text)?.[1] ?? null
}

// Text as it goes out by `via`: each `@name` of someone in the chat, picked or
// typed in full, as that path writes a mention.
export function fill(text: string, people: () => Somebody[], via: string): string {
  if (!text.includes('@')) return text
  return split(text, people())
    .map((part) => (typeof part === 'string' ? part : write(part.who, via) || '@' + part.label))
    .join('')
}

// The mentions a text starts with, apart from its words: those aren't for a
// translator, which would change the names. `@lena, ` is all of one.
export function lead(text: string, people: () => Somebody[]): [string, string] {
  if (!text.startsWith('@')) return ['', text]
  let at = 0
  for (const part of split(text, people())) {
    if (typeof part === 'string') {
      const between = /^[:,]?\s*/.exec(part)![0]
      if (at > 0) at += between.length
      if (at === 0 || between !== part) break
    } else {
      at += part.label.length + 1
    }
  }
  return [text.slice(0, at), text.slice(at)]
}

// Where a text's mentions stand.
export interface Spot {
  start: number
  end: number
}

// Those in the box to show as mentions while it's typed: whole names, once
// there's something after them, as until then it may be a longer one.
export function spots(text: string, people: () => Somebody[]): Spot[] {
  if (!text.includes('@')) return []
  let end = 0
  const found = split(text, people()).flatMap((part) => {
    const start = end
    end += typeof part === 'string' ? part.length : part.label.length + 1
    return typeof part === 'string' ? [] : [{ start, end }]
  })
  return found.filter((spot) => spot.end < text.length)
}

// Those in it, by their labels.
export function labels(text: string, people: () => Somebody[]): string[] {
  if (!text.includes('@')) return []
  return split(text, people()).flatMap((part) => (typeof part === 'string' ? [] : [part.label]))
}

function split(text: string, people: Somebody[]): (string | Somebody)[] {
  const longest = [...people].sort((a, b) => b.label.length - a.label.length)
  const parts: (string | Somebody)[] = []
  let from = 0
  let at = text.indexOf('@')
  while (at !== -1) {
    const before = at === 0 || /[\s([{"'«„“,;:]/.test(text[at - 1])
    const found = before ? longest.find(({ label }) => follows(text, at + 1, label)) : undefined
    if (found === undefined) {
      at = text.indexOf('@', at + 1)
      continue
    }
    if (at > from) parts.push(text.slice(from, at))
    parts.push(found)
    from = at + 1 + found.label.length
    at = text.indexOf('@', from)
  }
  if (from < text.length) parts.push(text.slice(from))
  return parts
}

// Whether a name stands there whole: `@al` isn't in `@alan`, nor `@lena` in
// `@lena|mt`, who may be someone else.
function follows(text: string, at: number, label: string): boolean {
  const end = at + label.length
  if (text.slice(at, end).toLowerCase() !== label.toLowerCase()) return false
  return !/^[\p{L}\p{N}_|#-]/u.test(text.slice(end, end + 2))
}

// The names a bare `@name` can be of, to draw it as a mention: theirs who are
// in the chat, and ours.
export function namesIn(
  messenger: Messenger,
  presence: Presence,
  contact: Contact,
  people: Somebody[]
): (name: string) => boolean {
  const names = new Set(
    [
      ...ourNames(messenger, presence),
      ...contact.nicks,
      ...people.flatMap(({ who }) => [who.nick, who.name])
    ]
      .filter((name) => !!name)
      .map((name) => unmarked(name!))
  )
  // A bridge's nick, or a name in a place, is one by its shape.
  return (name) => /.(#[0-9a-f]{4}|\|(mt|mc|bc|ns))$/i.test(name) || names.has(unmarked(name))
}

// Every name we go by, wherever it's known from.
export function ourNames(messenger: Messenger, presence: Presence): string[] {
  const names = [presence.self.nick, messenger.irc?.nick, messenger.geo?.nick, ...messenger.names()]
  return names.filter((name) => !!name) as string[]
}

// What a mention shows as: who it is as the user knows them.
export function shownAs(
  part: Part,
  contacts: Messenger['contacts'],
  nodeName: (node: string) => string | null
): string {
  const person = part.node === null ? contacts.byNick(part.name!) : contacts.byNode(part.node)
  if (person !== null && !isPassing(person)) return displayName(person)
  return part.node === null ? bare(part.name!) : (nodeName(part.node) ?? part.node)
}
