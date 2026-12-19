import type Ui from './index.ts'
import type { Contact } from '../types.ts'
import type { Person, Kind, Order } from '../presence.ts'
import { reachedBy, sortPeople, networkOf } from '../presence.ts'
import { displayName, notSeen } from '../contacts.ts'
import {
  colors,
  view,
  text,
  input,
  scroll,
  press,
  clear,
  heading,
  avatar,
  label,
  dot,
  ago,
  button,
  chip
} from './kit.ts'

// Rows shown at first, and added by each "show more": the bridge alone can
// put well over a hundred people on screen.
const PAGE = 40

// What a bridged nick's suffix means, in words.
const BRIDGED: Record<string, string> = {
  meshtastic: 'meshtastic via irc',
  meshcore: 'meshcore via irc',
  bitchat: 'bitchat via irc',
  nostr: 'nostr via irc'
}

// The transports to list people by, as the filter chips name them.
const KINDS: [Kind, string][] = [
  ['all', 'all'],
  ['lora', 'lora'],
  ['meshtastic', 'meshtastic'],
  ['meshcore', 'meshcore'],
  ['bitchat', 'bitchat'],
  ['nostr', 'nostr'],
  ['irc', 'irc']
]

// `~/contacts`: the people the user saved, seen or not, then everyone else
// around right now on every transport, one search over both. Tapping someone
// opens their conversation; saving them is on their page.
export default class People {
  ui: Ui
  root: any

  _summary: any
  _search: any
  _chips: any
  _kind: Kind
  _order: Order
  _list: any
  _limit: number
  _key: string
  _typing: ReturnType<typeof setTimeout> | null

  constructor(ui: Ui) {
    this.ui = ui

    this._summary = text('', { color: colors.muted, fontSize: 12 })
    this._search = input('/ search people and nodes')
    // Filter once typing pauses, not on every key.
    this._typing = null
    this._search.on('change', () => {
      if (this._typing !== null) clearTimeout(this._typing)
      this._typing = setTimeout(() => {
        this._typing = null
        this._limit = PAGE
        this.render()
      }, 250)
    })
    this._limit = PAGE
    this._key = ''
    this._kind = 'all'
    this._order = 'seen'
    // Rebuilt with the list, as their colours follow the choice.
    this._chips = view({ flexDirection: 'row', flexWrap: 'wrap', gap: 6 })
    this._list = scroll({ paddingHorizontal: 18, paddingVertical: 10, gap: 10 })

    this.root = view({ flex: 1 }, [
      view({ paddingHorizontal: 18, paddingTop: 16, gap: 12 }, [
        heading('~/', 'contacts'),
        this._summary,
        this._search,
        this._chips
      ]),
      this._list
    ])
  }

  render(): void {
    const { messenger, presence } = this.ui
    const filter = this._search.value.trim().toLowerCase()
    const matches = (name: string) => filter === '' || name.toLowerCase().includes(filter)

    const people = presence.people()
    const recent = (p: Person) => p.nodes.some((n) => n.heard < messenger.heard.window)
    const onLora = people.filter(recent).length
    const onIrc = people.filter((p) => p.nicks.length > 0).length
    this._summary.text = onLora + ' heard on lora · ' + onIrc + ' on irc'

    const kind = this._kind
    const listed = sortPeople(
      people.filter((p) => reachedBy(p, kind) && matches(nameOf(this.ui, p))),
      this._order,
      kind
    )
    // Saved contacts first, seen or not; everyone else heard is around, to
    // find, message or save.
    const isSaved = (p: Person) => contactOf(this.ui, p)?.saved === true
    const seenSaved = listed.filter(isSaved)
    const online = listed.filter((p) => !isSaved(p))
    // Saved contacts nobody around is, wherever they were seen: not those
    // past "show more" or on a transport the filter hides.
    const unseen = notSeen(messenger.contacts, people).filter(
      (c) => savedBy(c, kind) && matches(displayName(c))
    )

    // Rebuild only when what's listed changed, not for every event.
    const row = (p: Person) =>
      nameOf(this.ui, p) + p.nodes.map((n) => Math.round(n.heard / 60_000)) + p.nicks.length
    const key = [
      filter,
      kind,
      this._order,
      this._limit,
      seenSaved.map(row).join(),
      online.slice(0, this._limit).map(row).join(),
      unseen.map((c) => c.id + displayName(c)).join()
    ].join('|')
    if (key === this._key) return
    this._key = key

    this._renderChips()

    const content = this._list.content
    clear(content)

    content.appendChild(label('saved · ' + (seenSaved.length + unseen.length)))
    for (const person of seenSaved) {
      content.appendChild(personRow(this.ui, person, contactOf(this.ui, person)))
    }
    for (const contact of unseen) {
      content.appendChild(
        personRow(this.ui, { name: displayName(contact), nodes: [], nicks: [] }, contact)
      )
    }
    if (seenSaved.length + unseen.length === 0) {
      content.appendChild(
        text(
          filter === ''
            ? 'nobody saved yet: open someone and tap save to contacts'
            : 'no saved contact matches',
          { color: colors.muted, fontSize: 12 }
        )
      )
    }

    // People seen who aren't saved, under the name they have here.
    content.appendChild(label('around now · ' + online.length))
    for (const person of online.slice(0, this._limit)) {
      content.appendChild(personRow(this.ui, person, contactOf(this.ui, person)))
    }
    if (online.length > this._limit) {
      const more = Math.min(PAGE, online.length - this._limit)
      content.appendChild(
        button(
          'show ' + more + ' more',
          () => {
            this._limit += PAGE
            this.render()
          },
          chip(colors.muted)
        )
      )
    }
  }

  _renderChips(): void {
    clear(this._chips)
    for (const [kind, name] of KINDS) {
      const on = this._kind === kind
      this._chips.appendChild(
        button(name, () => this._choose(kind, this._order), chip(on ? colors.accent : colors.muted))
      )
    }
    const next: Order = this._order === 'seen' ? 'name' : 'seen'
    this._chips.appendChild(
      button(
        this._order === 'seen' ? '↓ last seen' : '↓ name',
        () => this._choose(this._kind, next),
        chip(colors.text)
      )
    )
  }

  _choose(kind: Kind, order: Order): void {
    this._kind = kind
    this._order = order
    this._limit = PAGE
    this.render()
  }
}

// A saved contact reachable that way, for the list of those not seen.
function savedBy(contact: Contact, kind: Kind): boolean {
  if (kind === 'all') return true
  if (kind === 'lora') return contact.nodes.length > 0
  return contact.nicks.some((nick) => networkOf(nick) === kind)
}

// Someone seen, with where: tapping opens their conversation, starting one
// if there wasn't one.
export function personRow(ui: Ui, person: Person, contact: Contact | null): any {
  const { messenger } = ui
  const name = contact !== null ? displayName(contact) : person.name
  const heardRecently = person.nodes.some((n) => n.heard < messenger.heard.window)
  const lines: any[] = []

  for (const node of person.nodes) {
    lines.push(
      text(
        'lora · ' +
          node.id +
          ' · ' +
          (node.heard === Infinity ? 'not heard yet' : 'heard ' + ago(node.heard)),
        {
          color: node.heard < messenger.heard.window ? colors.lora : colors.muted,
          fontSize: 11
        },
        1
      )
    )
  }
  for (const nick of person.nicks) {
    lines.push(
      text(
        (BRIDGED[nick.network] ?? 'irc') + ' · ' + nick.nick + ' · ' + nick.channels.join(' '),
        { color: colors.irc, fontSize: 11 },
        1
      )
    )
  }
  if (lines.length === 0) lines.push(text('not seen', { color: colors.muted, fontSize: 11 }))

  return press(
    view(
      {
        flexDirection: 'row',
        gap: 12,
        paddingVertical: 8,
        cursor: 'pointer'
      },
      [
        avatar(name),
        view({ flex: 1, gap: 3 }, [
          view({ flexDirection: 'row', alignItems: 'center', gap: 8 }, [
            text(name, { color: colors.text, fontSize: 14, fontWeight: 'bold' }, 1),
            dot(
              heardRecently || person.nicks.length > 0,
              heardRecently ? colors.accent : colors.irc
            )
          ]),
          ...lines
        ])
      ]
    ),
    () => ui.select(contact ?? addPerson(ui, person))
  )
}

function nameOf(ui: Ui, person: Person): string {
  const contact = contactOf(ui, person)
  return contact !== null ? displayName(contact) : person.name
}

export function contactOf(ui: Ui, person: Person): Contact | null {
  return ui.messenger.contacts.of(person)
}

// Someone tapped with no conversation yet: start one, with every address
// we've seen them on. It doesn't save them to contacts.
export function addPerson(ui: Ui, person: Person): Contact {
  return ui.messenger.addContact({
    name: person.name,
    nodes: person.nodes.map((n) => n.id),
    nicks: person.nicks.map((n) => n.nick)
  })
}
