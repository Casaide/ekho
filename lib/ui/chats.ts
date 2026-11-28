import type Ui from './index.ts'
import type { Contact } from '../types.ts'
import { displayName } from '../contacts.ts'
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
  dot,
  when
} from './kit.ts'

// `~/chats`: the radio at a glance, a filter, and every conversation, the
// most recent first, each with who, when, the last line and the path it took.
export default class Chats {
  ui: Ui
  root: any

  _radio: any
  _search: any
  _list: any
  // Each row by what it shows, to reuse; and what shows when there are none.
  _rows: Map<string, any>
  _empty: any
  _typing: ReturnType<typeof setTimeout> | null

  constructor(ui: Ui) {
    this.ui = ui

    this._radio = view({})
    this._search = input('/ filter')
    // Filter once typing pauses, not on every key.
    this._typing = null
    this._search.on('change', () => {
      if (this._typing !== null) clearTimeout(this._typing)
      this._typing = setTimeout(() => {
        this._typing = null
        this.render()
      }, 250)
    })
    this._rows = new Map()
    this._empty = text('', { color: colors.muted, fontSize: 12, padding: 18 })
    this._list = scroll({ paddingTop: 6 })

    this.root = view({ flex: 1 }, [
      view({ paddingHorizontal: 18, paddingTop: 16, gap: 14 }, [
        view({ flexDirection: 'row', alignItems: 'center' }, [
          view({ flex: 1 }, [heading('~/', 'chats')]),
          button('+ new', () => this.ui.open('contacts'), chip(colors.muted))
        ]),
        this._radio,
        this._search
      ]),
      this._list
    ])
  }

  render(): void {
    this._renderRadio()
    this._renderList()
  }

  // `● t1000-e · ble        nodes heard 5`; opens the radio screen.
  // Linked to the phone, it's the phone's: `● via your phone · radio`.
  _renderRadio(): void {
    const { radio, messenger } = this.ui
    clear(this._radio)
    const proxied = this.ui.proxied()
    const on = proxied === null ? radio.state === 'on' : proxied.on
    const state =
      proxied !== null
        ? proxied.state
        : on
          ? 'connected'
          : radio.state === 'off'
            ? 'not connected'
            : radio.state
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
          [
            dot(on),
            text((proxied === null ? 't1000-e · ' : 'via your phone · ') + state, {
              color: colors.text,
              fontSize: 12,
              flex: 1
            }),
            text('nodes heard ', { color: colors.muted, fontSize: 12 }),
            text(String(messenger.status().heard), { color: colors.accent, fontSize: 12 })
          ]
        ),
        () => this.ui.open('radio')
      )
    )
  }

  _renderList(): void {
    const { messenger } = this.ui
    const filter = this._search.value.trim().toLowerCase()
    const last = (c: Contact) => messenger.thread(c).at(-1)?.time ?? 0

    // Swiped away: gone until a newer message comes in.
    const cleared = (c: Contact) => (this.ui.cleared[c.id] ?? -1) >= last(c)
    const contacts = messenger.contacts
      .all()
      .filter((c) => !cleared(c))
      .filter((c) => filter === '' || displayName(c).toLowerCase().includes(filter))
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
    if (contacts.length === 0) {
      this._empty.text = filter ? 'nothing matches' : 'no chats yet: start one from contacts'
      wanted.push(this._empty)
    }
    this._rows = rows

    const content = this._list.content
    const keep = new Set(wanted)
    for (const child of [...content.children]) {
      if (keep.has(child)) continue
      if (child === this._empty) detach(child)
      else child.destroy()
    }
    wanted.forEach((node, i) => {
      if (content.children[i] !== node) content.insertChild(node, i)
    })
  }

  // Everything a row shows.
  _rowKey(contact: Contact): string {
    const { messenger } = this.ui
    const msg = messenger.thread(contact).at(-1)
    return [
      contact.id,
      displayName(contact),
      msg ? msg.id + msg.state + msg.via + when(msg.time, messenger.now()) : '',
      messenger.unread(contact) > 0,
      this.ui.selected?.id === contact.id,
      this.ui.pathOf(contact, msg ?? null).label
    ].join('\u0000')
  }

  _row(contact: Contact): any {
    const { messenger } = this.ui
    const msg = messenger.thread(contact).at(-1) ?? null
    const unread = messenger.unread(contact) > 0
    const selected = this.ui.selected !== null && this.ui.selected.id === contact.id
    const name = displayName(contact)

    const preview =
      msg === null ? '' : (msg.from && contact.channel ? msg.from + ': ' : '') + msg.text
    const path = this.ui.pathOf(contact, msg)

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
              unread ? dot(true) : view({}),
              view({ flex: 1 }),
              text(msg ? when(msg.time, messenger.now()) : '', {
                color: colors.muted,
                fontSize: 11
              })
            ]),
            text(preview, { color: colors.soft, fontSize: 13 }, 1),
            text('[' + path.label + ']', { color: path.color, fontSize: 11 }),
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
