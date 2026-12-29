import type { Contact } from './types.ts'
import type { Person } from './presence.ts'
import { sortPeople } from './presence.ts'
import { displayName } from './contacts.ts'

// A room to find: a channel you're in or one the server lists, and whether
// your radio shares it.
export interface Room {
  name: string
  users: number
  joined: boolean
  radio: boolean
}

export interface Found {
  // Before typing: those near on the radio, the last heard first, and the
  // others it heard within the window, through other radios or the internet.
  close: Person[]
  heard: Person[]
  // Saved contacts: all those not close by before typing; those that match
  // and aren't seen, after.
  saved: Contact[]
  // After typing: everyone seen who matches, closest first.
  people: Person[]
  rooms: Room[]
}

export interface Sources {
  people: Person[]
  saved: Contact[]
  rooms: Room[]
  // Whether a node is near, and how long ago the others may have been heard.
  near: (node: string) => boolean
  window: number
  contactOf: (person: Person) => Contact | null
  nameOf: (person: Person) => string
}

// One search over every path. Empty, it shows who's close by first, then saved contacts and your rooms; typed, it finds rooms and people on every
// path by name, nick or node. A saved contact who is seen shows once, as
// the person seen.
export default function search(query: string, from: Sources): Found {
  const q = query.trim().toLowerCase()
  const byName = (a: Contact, b: Contact) => displayName(a).localeCompare(displayName(b))

  if (q === '') {
    const all = sortPeople(
      from.people.filter((p) => p.nodes.some((n) => n.heard < from.window)),
      'seen',
      'lora'
    )
    const near = (p: Person) => p.nodes.some((n) => from.near(n.id))
    const close = all.filter(near)
    const shown = new Set(close.map((p) => from.contactOf(p)?.id))
    return {
      close,
      // One you saved is among those, near or not.
      heard: all.filter((p) => !near(p) && from.contactOf(p)?.saved !== true),
      saved: from.saved.filter((c) => !shown.has(c.id)).sort(byName),
      people: [],
      rooms: from.rooms.filter((r) => r.joined)
    }
  }

  const has = (value: string) => value.toLowerCase().includes(q)
  const people = sortPeople(
    from.people.filter(
      (p) =>
        has(from.nameOf(p)) ||
        has(p.name) ||
        p.nicks.some((n) => has(n.nick)) ||
        p.nodes.some((n) => has(n.id))
    ),
    'seen',
    'lora'
  )
  const seen = new Set(people.map((p) => from.contactOf(p)?.id))
  const saved = from.saved
    .filter((c) => !seen.has(c.id))
    .filter(
      (c) =>
        has(displayName(c)) ||
        c.nicks.some(has) ||
        c.nodes.some(has) ||
        c.geo.some((g) => has(g.name))
    )
    .sort(byName)
  const rooms = from.rooms
    .filter((r) => has(r.name))
    .sort((a, b) => Number(b.joined) - Number(a.joined) || b.users - a.users)

  return { close: [], heard: [], saved, people, rooms }
}
