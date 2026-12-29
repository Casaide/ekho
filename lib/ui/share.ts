import type Ui from './index.ts'
import type { Contact } from '../types.ts'
import type { Picked } from '../files.ts'
import type { Shared } from '../shared.ts'
import { displayName, onlyInPlaces } from '../contacts.ts'
import { isNear, isPlace, isTopic } from '../messenger.ts'
import { glyph, networkMark } from './icons.ts'
import { size } from '../sizes.ts'
import style from './style.ts'
import {
  colors,
  view,
  text,
  input,
  scroll,
  press,
  clear,
  box,
  label,
  back,
  lock,
  topBar,
  heading
} from './kit.ts'
import { allPrivate, privacy } from './privacy.ts'
import { bridgedPlaces } from './room.ts'
import { holdsKey } from '../channel-link.ts'

// `~/share with`: something shared from another app, or a note of yours, and the
// chats it can go to, pinned ones first, then the most recent. Picking one puts it in that chat's
// message box, where SEND still decides. Chats that can't take it are below,
// with why.
export default class ShareScreen {
  ui: Ui
  root: any

  _what: any
  _find: any
  _list: any
  _shown: Shared | null
  _key: string | null

  constructor(ui: Ui) {
    this.ui = ui
    this._what = view({})
    this._find = input('find a chat')
    this._find.on('change', () => this.render())
    this._list = scroll({ paddingHorizontal: 18, paddingVertical: 10, gap: 4 })
    this._shown = null
    this._key = null
    this.root = view({ flex: 1 }, [
      topBar([back(() => this.ui.goBack()), heading('~/', 'share with')]),
      view({ paddingHorizontal: 18, paddingTop: 14, gap: 10 }, [this._what, this._find]),
      this._list
    ])
  }

  render(): void {
    const { incoming } = this.ui
    if (incoming === null) return
    if (incoming !== this._shown) {
      this._shown = incoming
      this._key = null
      this._find.value = ''
      clear(this._what)
      this._what.appendChild(what(incoming))
    }

    const { messenger } = this.ui
    const typed = this._find.value.trim().toLowerCase()
    const last = (c: Contact) => messenger.thread(c).at(-1)?.time ?? 0
    const pinned = (c: Contact) => Number(this.ui.isPinned(c))
    const rows = messenger.contacts
      .all()
      .filter((c) => this._listed(c))
      .filter((c) => displayName(c).toLowerCase().includes(typed))
      .sort((a, b) => pinned(b) - pinned(a) || last(b) - last(a))
      .map((contact) => ({ contact, why: this._why(contact) }))

    const listed = rows
      .map(({ contact: c, why }) =>
        [c.id, displayName(c), why, this._line(c), this.ui.picture(c)].join('\u0000')
      )
      .join('|')
    const key = typed + '|' + listed
    if (key === this._key) return
    this._key = key
    clear(this._list.content)
    const add = (node: any) => this._list.content.appendChild(node)
    const words = incoming.files.length === 0 && incoming.note !== true
    if (typed === '' && this.ui.keepsNotes && words) add(this._notes())
    const open = rows.filter((r) => r.why === null)
    const shut = rows.filter((r) => r.why !== null)
    for (const { contact } of open) add(this._row(contact, null))
    if (shut.length > 0) add(label(incoming.note === true ? "can't take this" : "can't take files"))
    for (const { contact, why } of shut) add(this._row(contact, why))
    if (rows.length === 0) {
      const words = typed === '' ? 'no chats yet' : 'nothing found'
      add(text(style.say(words), { color: colors.muted, fontSize: 12, paddingVertical: 8 }))
    }
  }

  // Whether what's shared can go to them, for one picked before this opened.
  takes(contact: Contact): boolean {
    return this._listed(contact) && this._why(contact) === null
  }

  _listed(contact: Contact): boolean {
    const { messenger } = this.ui
    return !messenger.isRequest(contact) && !onlyInPlaces(contact) && contact.fleet === null
  }

  // Kept, not sent to anyone.
  _notes(): any {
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
          view({ width: 40, height: 40, alignItems: 'center', justifyContent: 'center' }, [
            glyph('note')
          ]),
          view({ flex: 1, gap: 3 }, [
            text(style.say('notes'), { color: colors.text, fontSize: 14, fontWeight: 'bold' }, 1),
            text(style.say('only you can read them'), { color: colors.muted, fontSize: 11 }, 1)
          ])
        ]
      ),
      () => this.ui.shareToNotes()
    )
  }

  // How they're reached; for a note, which only you could read until now, who
  // could read it there.
  _line(contact: Contact): string {
    const { messenger } = this.ui
    if (this.ui.incoming!.note !== true) return this.ui.reachLine(contact)
    if (allPrivate(messenger, contact) && contact.channel) return 'only people in it can read it'
    // Those two go no other way, connected yet or not.
    const only = isNear(contact)
      ? 'bitchat'
      : isPlace(contact)
        ? 'geo'
        : isTopic(contact)
          ? 'ntfy'
          : null
    const via = only ?? messenger.routeFor(contact)
    const { who } = privacy(messenger, contact, via)
    // A gateway carries it on to those reading in the places linked to it.
    const on = contact.places.length > 0 && via !== 'geo'
    if (on) return who + ' the gateway passes it on to ' + bridgedPlaces(messenger, contact) + '.'
    return who.replace(/\.$/, '')
  }

  // Why it can't go to them, or null. Words can go to anyone, but for a note
  // that lets whoever reads it into a private radio channel.
  _why(contact: Contact): string | null {
    const { files, note, text: words } = this.ui.incoming!
    if (note === true && holdsKey(words) && !allPrivate(this.ui.messenger, contact)) {
      return "it has a private channel in it, which goes only where others can't read it"
    }
    if (files.length === 0) return null
    return this.ui.whyNoFile(contact)?.short ?? null
  }

  _row(contact: Contact, why: string | null): any {
    const { name, network } = this.ui.called(contact)
    const row = view({ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 8 }, [
      this.ui.face(contact),
      view({ flex: 1, gap: 3 }, [
        view({ flexDirection: 'row', alignItems: 'center', gap: 8 }, [
          view({ flexShrink: 1 }, [
            text(name, { color: colors.text, fontSize: 14, fontWeight: 'bold' }, 1)
          ]),
          ...(network === null ? [] : [networkMark(network)]),
          ...(allPrivate(this.ui.messenger, contact) ? [lock(true, 11)] : [])
        ]),
        // Who could read a note is said whole.
        text(
          style.say(why ?? this._line(contact), [name, displayName(contact)]),
          { color: colors.muted, fontSize: 11 },
          this.ui.incoming!.note === true ? 0 : 1
        )
      ])
    ])
    if (why !== null) {
      row.style = { ...row.style, opacity: 0.5 }
      return row
    }
    row.style = { ...row.style, cursor: 'pointer' }
    return press(row, () => this.ui.shareWith(contact))
  }
}

// Its words, its files, and what of it was left out.
function what({ text: words, cut, files, left }: Shared): any {
  const line = (value: string, color: string, lines = 1) =>
    text(value, { color, fontSize: 12, lineHeight: 17 }, lines)
  return view({ ...box(), gap: 4 }, [
    ...(files.length === 0 ? [] : [line(filesLine(files), colors.text)]),
    ...(words === '' ? [] : [line(words, colors.soft, 3)]),
    ...(cut
      ? [
          line(
            style.say('only the start of it: the rest is too long for a message'),
            colors.muted,
            2
          )
        ]
      : []),
    ...(left === 0 ? [] : [line(style.say(missing(left)), colors.muted, 2)])
  ])
}

function missing(left: number): string {
  return (left === 1 ? '1 file' : left + ' files') + " left out: can't be opened, or too many"
}

// `trip.jpg · 3.4 MB`, or `4 files · 12 MB`; no size when an app didn't say.
export function filesLine(files: Picked[]): string {
  const known = files.every((f) => f.size !== null)
  const total = files.reduce((sum, f) => sum + (f.size ?? 0), 0)
  const name = files.length === 1 ? files[0].name : files.length + ' files'
  return name + (known ? ' · ' + size(total) : '')
}
