import { write } from 'anypath/mentions'
import type { Mentioned, Part } from 'anypath/mentions'
import type Messenger from './messenger.ts'
import { isTopic } from './messenger.ts'
import type Presence from './presence.ts'
import type { Contact, Message } from './types.ts'
import { displayName, isPassing } from './contacts.ts'
import { bare, unmarked } from './nicks.ts'

// Who can be mentioned in a chat, and `@name` as it's typed turned into what
// the path writes (anypath/mentions): the message box keeps the name as the
// user knows it, and only what goes out has the node or the nick.

// How far back those who wrote are looked for, and how many are offered.
const BACK = 500
const OFFERED = 5

export interface Somebody {
  // What the box says after the `@`, one person each: as the user knows
  // them. Never sent: `who` has only what they call themselves.
  label: string
  who: Mentioned
}

// Everyone in a channel or a place: those who wrote, latest first, then
// whoever else is there. Nobody in a private chat or a topic.
export function mentionable(
  messenger: Messenger,
  presence: Presence,
  contact: Contact
): Somebody[] {
  if (!contact.channel || isTopic(contact)) return []
  const ours = new Set(ourNames(messenger, presence).map(unmarked))
  const taken = new Set<string>()
  const found: Somebody[] = []

  const add = (who: Mentioned, person: Contact | null) => {
    const known = person !== null && !isPassing(person) ? person : null
    const keys = [who.node, who.nick?.toLowerCase(), known?.id].filter((key) => !!key) as string[]
    const seen = keys.some((key) => taken.has(key))
    for (const key of keys) taken.add(key)
    if (seen) return
    if (who.node && who.node === presence.self.node) return
    if (who.nick && ours.has(unmarked(who.nick))) return
    const label = known === null ? (who.name ?? bare(who.nick!)) : displayName(known)
    if (label.trim() !== '') found.push({ label: label.replace(/\s+/g, ' ').trim(), who })
  }

  const people = presence.people()
  const nickOf = new Map(people.flatMap((p) => p.nodes.map((n) => [n.id, p.nicks[0]?.nick])))
  for (const msg of messenger.thread(contact).slice(-BACK).reverse()) {
    if (msg.state !== 'received' || msg.from === null || msg.notice === true) continue
    if (messenger.isMuted(msg)) continue
    const person = messenger.sender(msg)
    add(whoSent(msg, person, presence, nickOf), person)
  }

  const radio = messenger.radioChannel(contact) !== null
  const here = contact.id.toLowerCase()
  for (const person of people) {
    const node = radio ? (person.nodes[0]?.id ?? null) : null
    const nick = person.nicks.find((n) => n.channels.some((c) => c.toLowerCase() === here))?.nick
    if (node === null && nick === undefined) continue
    // One that takes no messages, a relay on a hill, has nobody to call.
    if (node !== null && messenger.radio?.users?.get(node)?.takes === false) continue
    const saved =
      (node === null ? null : messenger.contacts.byNode(node)) ??
      (nick === undefined ? null : messenger.contacts.byNick(nick))
    add({ node, nick, name: person.name }, saved)
  }

  return apart(found)
}

function whoSent(
  msg: Message,
  person: Contact | null,
  presence: Presence,
  nickOf: Map<string, string | undefined>
): Mentioned {
  if (msg.via === 'lora') {
    const node = msg.address!
    return { node, nick: nickOf.get(node) ?? person?.nicks[0], name: msg.from }
  }
  const node = presence.nodeOf(msg.from!) ?? person?.nodes[0] ?? null
  const name = node === null ? null : presence.nodeName(node)
  return { node, nick: msg.from, name }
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
    .filter(({ label, who }) => starts(label) || starts(who.nick) || starts(who.name))
    .slice(0, OFFERED)
}

// The box's text with the one being typed taken as `label`.
export function pick(text: string, label: string): string {
  return text.slice(0, text.length - typing(text)!.length) + label + ' '
}

function typing(text: string): string | null {
  if (text.startsWith('/') && !/^\/(me |\/)/i.test(text)) return null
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
