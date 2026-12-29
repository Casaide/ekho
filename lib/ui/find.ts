import type Ui from './index.ts'
import type { Person } from '../presence.ts'
import type { Contact } from '../types.ts'
import search from '../search.ts'
import type { Found, Room } from '../search.ts'
import { displayName } from '../contacts.ts'
import { nearRow } from './near.ts'
import { personRow, contactOf, howHeard, isNear } from './people.ts'
import { roomOf, codeOf } from './room.ts'
import { roomSeed } from '../sigil.ts'
import { parseLink } from '../radio-link.ts'
import { parseChannels } from '../channel-link.ts'
import { named } from './node.ts'
import { npub, shortNpub, toKey } from '../npub.ts'
import { colors, view, text, scroll, press, clear, avatar, label, button, chip } from './kit.ts'
import { mark } from './echo.ts'
import style from './style.ts'

// Rows of people shown at first, and added by each "show more": the bridge
// alone can put well over a hundred people on screen.
const PAGE = 40

// The results of the search on chats, in place of the conversations while
// searching: close by first before typing, then rooms and people on every
// path. Tapping someone opens their conversation; a room opens, joining it
// first if need be.
export default class Find {
  ui: Ui
  root: any

  _limit: number
  _key: string

  constructor(ui: Ui) {
    this.ui = ui
    this._limit = PAGE
    this._key = ''
    this.root = scroll({ paddingHorizontal: 18, paddingVertical: 10, gap: 10 })
  }

  // A new query starts from the first page again.
  reset(): void {
    this._limit = PAGE
    this._key = ''
  }

  found(query: string): Found {
    const { messenger, presence } = this.ui
    return search(query, {
      people: presence.people(),
      saved: messenger.contacts.all().filter((c) => c.saved && !c.channel),
      rooms: this.rooms(),
      near: (node) => isNear(this.ui, node),
      window: messenger.heard.window,
      contactOf: (p) => contactOf(this.ui, p),
      nameOf: (p) => {
        const contact = contactOf(this.ui, p)
        return contact !== null ? displayName(contact) : p.name
      }
    })
  }

  // The rooms there are: the server's channels and the ones you're in, each
  // marked if your radio shares it.
  rooms(): Room[] {
    const { messenger } = this.ui
    return this.ui.channels().map((c) => ({
      ...c,
      radio: messenger.radioChannelOf(c.name) !== null
    }))
  }

  render(query: string): void {
    const found = this.found(query)
    const typed = query.trim() !== ''

    // Rebuild only when what's listed changed, not for every event.
    const row = (c: Contact) => c.id + Object.values(this.ui.called(c)).join()
    const person = (p: Person) => {
      const contact = contactOf(this.ui, p)
      const heard = p.nodes.map((n) => Math.round(n.heard / 60_000))
      const how = p.nodes.map((n) => howHeard(this.ui, n.id))
      return [p.name, heard, how, p.nicks.map((n) => n.nick), contact && row(contact)].join()
    }
    const near = this.ui.closeBy()
    const strangers = (this.ui.bitchat?.people() ?? []).filter((p) => {
      const known = this.ui.messenger.contacts.byBitchat(p.address)
      return known === null || !near.includes(known)
    })
    const key = [
      query,
      this._limit,
      found.close.map(person).join(),
      found.heard.slice(0, this._limit).map(person).join(),
      this.ui.closeBy().map(row).join(),
      strangers.map((p) => p.address + p.name).join(),
      found.people.slice(0, this._limit).map(person).join(),
      found.saved.map(row).join(),
      this.ui.networkIcons,
      found.rooms.map((r) => r.name + r.users + r.joined).join()
    ].join('|')
    if (key === this._key) return
    this._key = key

    const content = this.root.content
    clear(content)

    if (!typed) {
      // The way to add someone, first and plain to see.
      if (this.ui.nearby !== null) {
        const look = style.action()
        content.appendChild(
          press(
            view(look.box, [mark(28), text(style.say('+ add someone in person'), look.label)]),
            () => this.ui.lookNearby()
          )
        )
      }
      if (this.ui.swapKey() !== null) {
        content.appendChild(
          view({ flexDirection: 'row' }, [
            button('+ add someone far away', () => this.ui.openSwap(''), chip(colors.nostr))
          ])
        )
      }
      if (this.ui.setup.lora && this.ui.messenger.relay === null) {
        content.appendChild(
          view({ flexDirection: 'row' }, [
            button(
              '+ new private radio channel',
              () => this.ui.openChannels(null),
              chip(colors.lora)
            )
          ])
        )
      }
      // Phones in the room first, then radios heard. Only the phone knows how
      // near those are, so a linked device says nothing of it.
      const known =
        !this.ui.messenger.mirrored || found.close.length + near.length + strangers.length > 0
      if (known) content.appendChild(label('close by now'))
      for (const c of near) content.appendChild(this._saved(c))
      for (const p of strangers) content.appendChild(nearRow(this.ui, p))
      const radio = (p: Person) =>
        personRow(this.ui, p, contactOf(this.ui, p), howHeard(this.ui, p.nodes[0].id))
      for (const p of found.close) content.appendChild(radio(p))
      if (known && found.close.length + near.length + strangers.length === 0) {
        content.appendChild(note('nobody close by'))
      }
      const here = strangers.map((p) => p.address)
      const saved = found.saved.filter(
        (c) => !near.includes(c) && !c.bitchat.some((key) => here.includes(key))
      )
      if (saved.length > 0) content.appendChild(label('saved contacts'))
      for (const c of saved) content.appendChild(this._saved(c))
      if (found.rooms.length > 0) content.appendChild(label('your rooms'))
      for (const room of found.rooms) content.appendChild(this._room(room))
      if (found.heard.length > 0) content.appendChild(label('also heard by your radio'))
      for (const p of found.heard.slice(0, this._limit)) content.appendChild(radio(p))
      if (found.heard.length > this._limit) content.appendChild(this._more(query, found.heard))
      content.appendChild(
        view({ flexDirection: 'row' }, [
          button('public chats on the map', () => this.ui.open('map'), chip(colors.geo))
        ])
      )
      content.appendChild(note('type a name to find people or rooms.'))
      return
    }

    // Someone's key, pasted.
    const pasted = this.ui.swapKey() === null ? null : toKey(query)
    if (pasted !== null) {
      content.appendChild(label('a key'))
      content.appendChild(
        view({ flexDirection: 'row' }, [
          button('add ' + shortNpub(pasted) + ' ›', () => this.ui.openSwap(npub(pasted)), {
            ...chip(colors.nostr),
            names: [shortNpub(pasted)]
          })
        ])
      )
      return
    }

    // A radio channel's link, pasted.
    const channels = parseChannels(query)
    if (channels !== null) {
      content.appendChild(label('a radio channel'))
      content.appendChild(
        view({ flexDirection: 'row' }, [
          button(channels.map((c) => c.name).join(', ') + ' ›', () => this.ui.openLink(query), {
            ...chip(colors.lora),
            exact: true
          })
        ])
      )
      return
    }

    // A radio's link, pasted.
    const radio = parseLink(query)
    if (radio !== null) {
      content.appendChild(label('a radio'))
      content.appendChild(
        view({ flexDirection: 'row' }, [
          button(named(radio) + ' ›', () => this.ui.openLink(query), {
            ...chip(colors.lora),
            exact: true
          })
        ])
      )
      return
    }

    if (found.rooms.length > 0) content.appendChild(label('rooms'))
    for (const room of found.rooms) content.appendChild(this._room(room))

    if (found.people.length + found.saved.length > 0) content.appendChild(label('people'))
    for (const p of found.people.slice(0, this._limit)) {
      content.appendChild(personRow(this.ui, p, contactOf(this.ui, p)))
    }
    if (found.people.length > this._limit) {
      content.appendChild(this._more(query, found.people))
    }
    for (const c of found.saved) content.appendChild(this._saved(c))

    if (found.rooms.length + found.people.length + found.saved.length === 0) {
      content.appendChild(note('nothing found'))
    }
  }

  _more(query: string, all: Person[]): any {
    const more = Math.min(PAGE, all.length - this._limit)
    return button(
      'show ' + more + ' more',
      () => {
        this._limit += PAGE
        this.render(query)
      },
      chip(colors.muted)
    )
  }

  // A saved contact as seen now, on IRC say, or not seen.
  _saved(contact: Contact): any {
    const seen = this.ui.presence.people().find((p) => contactOf(this.ui, p)?.id === contact.id)
    return personRow(this.ui, seen ?? { name: displayName(contact), nodes: [], nicks: [] }, contact)
  }

  // `# #hikers · 4 here · radio and irc`, or `join` for one you're not in.
  // One you're in says its paths as it does everywhere: a place `bitchat
  // only`, a topic `ntfy topic`.
  _room(room: Room): any {
    const lower = room.name.toLowerCase()
    const joined =
      this.ui.messenger.contacts.all().find((c) => c.channel && c.id.toLowerCase() === lower) ??
      null
    const reach = joined !== null ? roomOf(this.ui.messenger, joined) : null
    const name = joined !== null ? displayName(joined) : room.name
    const color = reach?.tag?.color ?? (room.radio ? colors.lora : colors.irc)
    const paths = reach !== null ? reach.reach : room.radio ? 'radio and irc' : 'irc'
    const code = joined !== null ? codeOf(joined) : ''
    const where = [code, room.users > 0 ? room.users + ' here' : '', paths]
      .filter(Boolean)
      .join(' · ')
    return press(
      view(
        {
          flexDirection: 'row',
          alignItems: 'center',
          gap: 12,
          paddingVertical: 8,
          cursor: 'pointer'
        },
        [
          joined !== null ? this.ui.face(joined) : avatar(roomSeed(room.name), 38, { color }),
          view({ flex: 1, gap: 3 }, [
            text(name, { color: colors.text, fontSize: 14, fontWeight: 'bold' }, 1),
            text(style.say(where, [code]), { color, fontSize: 11 }, 1)
          ]),
          text(room.joined ? '' : style.say('join'), { color: colors.irc, fontSize: 12 })
        ]
      ),
      () => this.ui.openChannel(room.name)
    )
  }
}

function note(value: string): any {
  return text(style.say(value), { color: colors.muted, fontSize: 12, lineHeight: 18 })
}
