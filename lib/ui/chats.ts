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
  heading,
  avatar,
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

// `~/chats`: how messages go out, a filter, and every conversation, the
// most recent first, each with who, when and the last line.
export default class Chats {
  ui: Ui
  root: any

  _radio: any
  _search: any
  _list: any
  _key: string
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
    this._key = ''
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
    const filter = this._search.value.trim().toLowerCase()
    const last = (c: Contact) => messenger.thread(c).at(-1)?.time ?? 0

    // Swiped away: gone until a newer message comes in.
    const cleared = (c: Contact) => (this.ui.cleared[c.id] ?? -1) >= last(c)
    const contacts = messenger.contacts
      .all()
      .filter((c) => !cleared(c))
      .filter((c) => filter === '' || displayName(c).toLowerCase().includes(filter))
      .sort((a, b) => last(b) - last(a))

    // Rebuild only when a row would look different.
    const key = [
      filter,
      this.ui.selected?.id ?? '',
      Math.floor(messenger.now() / 60_000),
      Object.keys(this.ui.cleared).length,
      ...contacts.map((c) => {
        const msg = messenger.thread(c).at(-1)
        return (
          c.id +
          displayName(c) +
          (msg ? msg.id + msg.state : '') +
          messenger.unread(c) +
          messenger.radioChannel(c)
        )
      })
    ].join('|')
    if (key === this._key) return
    this._key = key

    clear(this._list.content)
    for (const contact of contacts) this._list.content.appendChild(this._row(contact))

    if (contacts.length === 0) {
      this._list.content.appendChild(
        text(filter ? 'nothing matches' : 'no chats yet: start one from contacts', {
          color: colors.muted,
          fontSize: 12,
          padding: 18
        })
      )
    }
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
    const ircOnly = contact.channel && messenger.radioChannel(contact) === null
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
              ircOnly ? mark('irc', colors.irc) : view({}),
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
