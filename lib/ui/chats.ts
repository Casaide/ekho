import type Ui from './index.ts'
import type { Contact } from '../types.ts'
import { displayName } from '../contacts.ts'
import { isPlace, isTopic } from '../messenger.ts'
import Find from './find.ts'
import {
  colors,
  view,
  text,
  input,
  scroll,
  button,
  chip,
  press,
  clear,
  detach,
  heading,
  avatar,
  box,
  when
} from './kit.ts'

// What colour each tone of the status line takes.
// A small boxed word after a name: `irc` on a channel only IRC reaches.
function mark(word: string, color: string): any {
  return view({ borderWidth: 1, borderColor: color, borderRadius: 3, paddingHorizontal: 4 }, [
    text(word, { color, fontSize: 10 })
  ])
}

// How many are unread, on a chat's row.
function badge(count: number): any {
  return view(
    { backgroundColor: colors.accent, borderRadius: 9, paddingHorizontal: 6, paddingVertical: 1 },
    [text(String(count), { color: colors.ground, fontSize: 10, fontWeight: 'bold' })]
  )
}

const TONES = {
  lora: colors.lora,
  irc: colors.irc,
  busy: colors.muted,
  off: colors.failed
}

// `~/chats`, the home screen: how messages go out, one search over every
// path, and every conversation, the most recent first, each with who, when
// and the last line. Settings opens from the header.
export default class Chats {
  ui: Ui
  root: any

  _radio: any
  _search: any
  // Until search is tapped, a button that looks like the field: a real
  // field would take the window's first focus and open search by itself.
  _tap: any
  _cancel: any
  _list: any
  _find: Find
  // Showing search results instead of conversations: the search field was
  // tapped, until cancelled.
  searching: boolean
  // Each row by what it shows, to reuse; and what shows when there are none.
  _rows: Map<string, any>
  _empty: any
  // Showing message requests instead of chats.
  requests: boolean
  // The row leading to requests, or back from them, and what it shows.
  _requestsRow: any
  _requestsKey: string
  _typing: ReturnType<typeof setTimeout> | null

  constructor(ui: Ui) {
    this.ui = ui

    this._radio = view({})
    this._search = input('/ search people and rooms')
    this.searching = false
    this._find = new Find(ui)
    // Tapping the field shows who's close by; typing searches once it pauses.
    this._typing = null
    this._search.on('change', () => {
      if (this._typing !== null) clearTimeout(this._typing)
      this._typing = setTimeout(() => {
        this._typing = null
        this._find.reset()
        this.searching = true
        this.render()
      }, 250)
    })
    this._cancel = button('cancel', () => this.search(false), chip(colors.muted))
    this._tap = press(
      view({ ...box(), cursor: 'pointer' }, [
        text('/ search people and rooms', { color: colors.muted, fontSize: 13 })
      ]),
      () => this.search(true)
    )
    this._rows = new Map()
    this.requests = false
    this._requestsRow = view({})
    this._requestsKey = ''
    this._empty = text('', { color: colors.muted, fontSize: 12, padding: 18 })
    this._list = scroll({ paddingTop: 6 })

    this.root = view({ flex: 1 }, [
      view({ paddingHorizontal: 18, paddingTop: 16, gap: 14 }, [
        view({ flexDirection: 'row', alignItems: 'center' }, [
          view({ flex: 1 }, [heading('~/', 'chats')]),
          button('settings', () => this.ui.open('settings'), chip(colors.muted))
        ]),
        this._radio,
        view({ flexDirection: 'row', alignItems: 'center', gap: 8 }, [
          view({ flex: 1 }, [this._tap, this._search]),
          this._cancel
        ])
      ]),
      this._list,
      this._find.root
    ])
  }

  render(): void {
    this._renderRadio()
    this._cancel.style = { ...this._cancel.style, display: this.searching ? 'flex' : 'none' }
    this._search.style = { ...this._search.style, display: this.searching ? 'flex' : 'none' }
    this._tap.style = { ...this._tap.style, display: this.searching ? 'none' : 'flex' }
    this._list.style = { ...this._list.style, display: this.searching ? 'none' : 'flex' }
    this._find.root.style = {
      ...this._find.root.style,
      display: this.searching ? 'flex' : 'none'
    }
    if (this.searching) this._find.render(this._search.value)
    else this._renderList()
  }

  // Into search, showing who's close by; or out of it, cleared, back to
  // the conversations.
  search(on: boolean): void {
    this.searching = on
    this._find.reset()
    if (!on) {
      this._search.value = ''
      this._search.blur()
    }
    this.render()
    if (on) this._search.focus()
  }

  // How messages go out, once for the whole app: `● irc · radio off   connect ›`.
  // Coloured by the path; opens the radio screen, or IRC setup when that's
  // what's missing.
  _renderRadio(): void {
    const line = this.ui.overview()
    clear(this._radio)
    const color = TONES[line.tone]
    const children = [
      view({
        width: 7,
        height: 7,
        borderRadius: 4,
        borderWidth: 1,
        borderColor: line.tone === 'busy' ? colors.muted : color,
        backgroundColor: line.tone === 'lora' || line.tone === 'irc' ? color : colors.panel
      }),
      text(line.head, { color, fontSize: 12 }),
      text('· ' + line.why, { color: colors.muted, fontSize: 12, flex: 1 }, 1)
    ]
    if (line.action !== null) {
      children.push(
        text(line.action === 'setup' ? 'set up irc ›' : 'connect ›', {
          color: colors.text,
          fontSize: 12
        })
      )
    }
    this._radio.appendChild(
      press(
        view(
          {
            flexDirection: 'row',
            alignItems: 'center',
            gap: 8,
            paddingVertical: 10,
            paddingHorizontal: 12,
            backgroundColor: colors.panel,
            borderWidth: 1,
            borderColor: colors.line,
            borderRadius: 6,
            cursor: 'pointer'
          },
          children
        ),
        () => this.ui.open(line.action === 'setup' ? 'setup' : 'radio')
      )
    )
  }

  _renderList(): void {
    const { messenger } = this.ui
    const last = (c: Contact) => messenger.thread(c).at(-1)?.time ?? 0

    // Swiped away: gone until a newer message comes in.
    const cleared = (c: Contact) => (this.ui.cleared[c.id] ?? -1) >= last(c)
    // Requests wait apart, behind one row; chats are everyone else.
    const asked = messenger.requests()
    const contacts = messenger.contacts
      .all()
      .filter((c) => messenger.isRequest(c) === this.requests)
      .filter((c) => !cleared(c))
      .sort((a, b) => last(b) - last(a))

    // Each row is rebuilt only when it would look different, so a busy
    // channel redraws its own row and not every other under a finger.
    const rows = new Map<string, any>()
    const wanted = contacts.map((c) => {
      const key = this._rowKey(c)
      const row = this._rows.get(key) ?? this._row(c)
      rows.set(key, row)
      return row
    })
    if (this.requests || asked.length > 0) {
      this._renderRequestsRow(asked.length)
      wanted.unshift(this._requestsRow)
    }
    if (contacts.length === 0) {
      this._empty.text = this.requests
        ? 'no message requests'
        : 'no chats yet: search for someone to start one'
      wanted.push(this._empty)
    }
    this._rows = rows

    const content = this._list.content
    const keep = new Set(wanted)
    for (const child of [...content.children]) {
      if (keep.has(child)) continue
      if (child === this._empty || child === this._requestsRow) detach(child)
      else child.destroy()
    }
    wanted.forEach((node, i) => {
      if (content.children[i] !== node) content.insertChild(node, i)
    })
  }

  // In chats, `requests · 2 >`; in requests, `< chats` to go back.
  _renderRequestsRow(count: number): void {
    const key = this.requests + ':' + count
    if (key === this._requestsKey) return
    this._requestsKey = key
    clear(this._requestsRow)
    this._requestsRow.appendChild(
      press(
        view(
          {
            flexDirection: 'row',
            alignItems: 'center',
            gap: 8,
            paddingHorizontal: 18,
            paddingVertical: 12,
            cursor: 'pointer'
          },
          this.requests
            ? [
                text('‹ chats', { color: colors.text, fontSize: 13 }),
                text('· message requests · ' + count, { color: colors.muted, fontSize: 13 })
              ]
            : [
                text('message requests · ' + count, { color: colors.text, fontSize: 13, flex: 1 }),
                text('›', { color: colors.muted, fontSize: 13 })
              ]
        ),
        () => this.ui.showRequests(!this.requests)
      )
    )
    this._requestsRow.appendChild(view({ height: 1, backgroundColor: colors.faint }))
  }

  // Everything a row shows.
  _rowKey(contact: Contact): string {
    const { messenger } = this.ui
    const msg = messenger.thread(contact).at(-1)
    return [
      contact.id,
      displayName(contact),
      msg ? msg.id + msg.state + msg.via + when(msg.time, messenger.now()) : '',
      messenger.unread(contact),
      this.ui.selected?.id === contact.id,
      messenger.radioChannel(contact)
    ].join('\u0000')
  }

  _row(contact: Contact): any {
    const { messenger } = this.ui
    const msg = messenger.thread(contact).at(-1) ?? null
    const unread = messenger.unread(contact)
    const selected = this.ui.selected !== null && this.ui.selected.id === contact.id
    const name = displayName(contact)

    const preview =
      msg === null ? '' : (msg.from && contact.channel ? msg.from + ': ' : '') + msg.text
    // Only what differs from the status line is marked: a channel the radio
    // can't reach, and a last message that didn't go.
    const tag = pathTag(contact, messenger.radioChannel(contact) === null)
    const failed = msg !== null && msg.state === 'failed'

    return press(
      view(
        {
          flexDirection: 'row',
          gap: 12,
          paddingHorizontal: 18,
          paddingTop: 12,
          backgroundColor: selected ? colors.panel : colors.ground,
          cursor: 'pointer'
        },
        [
          avatar(contact.channel ? '#' : name),
          view({ flex: 1, gap: 4, paddingBottom: 12 }, [
            view({ flexDirection: 'row', alignItems: 'center', gap: 8 }, [
              text(name, { color: colors.text, fontSize: 14, fontWeight: 'bold' }, 1),
              tag === null ? view({}) : mark(tag.name, tag.color),
              view({ flex: 1 }),
              text(msg ? when(msg.time, messenger.now()) : '', {
                color: colors.muted,
                fontSize: 11
              })
            ]),
            view({ flexDirection: 'row', alignItems: 'center', gap: 8 }, [
              view({ flex: 1, flexDirection: 'row' }, [
                failed ? text('failed · ', { color: colors.failed, fontSize: 13 }) : view({}),
                text(preview, { color: colors.soft, fontSize: 13, flex: 1 }, 1)
              ]),
              unread > 0 ? badge(unread) : view({})
            ]),
            view({ height: 1, backgroundColor: colors.faint, marginTop: 8 })
          ])
        ]
      ),
      () => this.ui.select(contact),
      undefined,
      () => this.ui.clear(contact)
    )
  }
}

// The path a channel the radio can't reach goes by: a place is Bitchat's,
// a topic ntfy's, the rest IRC's. Null for the rest, which go the way the
// status line says.
function pathTag(contact: Contact, offRadio: boolean): { name: string; color: string } | null {
  if (!contact.channel || !offRadio) return null
  if (isPlace(contact)) return { name: 'bitchat', color: colors.geo }
  if (isTopic(contact)) return { name: 'ntfy', color: colors.ntfy }
  return { name: 'irc', color: colors.irc }
}
