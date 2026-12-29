import type Ui from './index.ts'
import type { Contact, Message } from '../types.ts'
import type { Photo } from '../photos.ts'
import type { Preview } from '../links.ts'
import type { SharedLink } from '../gallery.ts'
import { gallery } from '../gallery.ts'
import { displayName } from '../contacts.ts'
import { holdsKey } from '../channel-link.ts'
import { fileName, media, site } from '../links.ts'
import { size } from '../sizes.ts'
import { glyph, icon } from './icons.ts'
import { image } from './image.ts'
import style from './style.ts'
import {
  colors,
  view,
  text,
  scroll,
  press,
  link,
  clear,
  detach,
  back,
  topBar,
  titled,
  placeholder,
  when,
  clock,
  dayLabel,
  dayIndex
} from './kit.ts'

type Kind = 'photos' | 'files' | 'links'
const KINDS: Kind[] = ['photos', 'files', 'links']

interface Shown {
  // Null for one still to come from the phone, on a linked device.
  photos: { msg: Message; photo: Photo | null }[]
  files: Message[]
  links: SharedLink[]
}

// What was shared with someone, sorted as it's shown: a photo that can't be
// drawn, or isn't here yet, is a file.
export function sharedWith(ui: Ui, contact: Contact): Shown {
  const { files, links } = gallery(ui.messenger.thread(contact))
  const shown: Shown = { photos: [], files: [], links }
  for (const msg of files) {
    // Asked of the phone only once it's drawn.
    const coming = ui.attachments?.coming(msg) === true
    const photo = coming ? null : (ui.attachments?.photo(msg) ?? null)
    if (photo === null && !coming) shown.files.push(msg)
    else shown.photos.push({ msg, photo })
  }
  return shown
}

// The photos, files and links in a chat with someone, the latest first. A tap
// opens one; the bubble beside it leads to its message.
export default class GalleryScreen {
  ui: Ui
  root: any

  _who: any
  _tabs: any
  _list: any
  _more: any
  // Which is shown: null for the first there is any of.
  _kind: Kind | null
  // How many of them.
  _page: number
  _width: number
  _drawnTabs: string
  // Each row's view, by what it shows: reused, so a preview coming in draws
  // its own row and no other.
  _rows: Map<string, any>

  constructor(ui: Ui) {
    this.ui = ui
    this._who = text('', { color: colors.muted, fontSize: 11 }, 1)
    this._tabs = view({ flexDirection: 'row' })
    this._list = scroll({ padding: PADDING, gap: GAP })
    this._more = link('show earlier', () => this._earlier(), {
      color: colors.accent,
      textAlign: 'center'
    })
    this._kind = null
    this._page = PAGE
    this._width = 390
    this._drawnTabs = ''
    this._rows = new Map()
    this._list.on('layout', ({ width }: { width: number }) => {
      if (Math.abs(width - this._width) < 1) return
      this._width = width
      this.ui.schedule()
    })

    const title = { color: colors.text, fontSize: 18, fontWeight: 'bold' }
    this.root = view({ flex: 1 }, [
      topBar([
        back(() => this.ui.back()),
        titled(text(style.say('photos, files and links'), title, 1), this._who)
      ]),
      this._tabs,
      this._list
    ])
  }

  // Opened anew, not come back to.
  opened(): void {
    // On a phone it has it all: right from the first, with no jump after.
    if (this.ui.compact) this._width = this.ui.width
    this._kind = null
    this._page = PAGE
    this._list.contentOffset = { y: 0 }
  }

  // Not looked at now: its pictures take memory.
  left(): void {
    if (this._rows.size === 0) return
    this._rows = new Map()
    this._fill([])
  }

  render(): void {
    const contact = this.ui.selected
    if (contact === null) return
    this._who.text = displayName(contact)
    const shown = sharedWith(this.ui, contact)
    const has = KINDS.filter((kind) => shown[kind].length > 0)
    const kind = this._kind !== null && has.includes(this._kind) ? this._kind : (has[0] ?? null)
    this._renderTabs(shown, has, kind)

    const rows = new Map<string, any>()
    const row = (key: string, make: () => any) => rows.set(key, this._rows.get(key) ?? make())
    if (kind === null) row('none', () => note('nothing shared here now'))
    if (kind === 'photos') {
      // By when they came: a clock set back puts the chat's out of order.
      const photos = shown.photos.sort((a, b) => b.msg.time - a.msg.time)
      this._photos(photos.slice(0, this._page), row)
    }
    if (kind === 'files') {
      for (const msg of shown.files.slice(0, this._page)) this._file(msg, row)
    }
    if (kind === 'links') {
      let left = BUDGET
      for (const shared of shown.links.slice(0, this._page)) {
        // Only what the chat got before: opening this asks no site.
        const { previews } = this.ui
        const preview = previews === null ? null : previews.held(shared.url)
        left -= preview?.bytes ?? 0
        this._link(contact, shared, preview, left > 0, row)
      }
    }
    this._rows = rows
    const more = kind !== null && shown[kind].length > this._page
    this._fill([...rows.values(), ...(more ? [this._more] : [])])
  }

  // The list's children made `wanted`, touching only what differs.
  _fill(wanted: any[]): void {
    const { content } = this._list
    const keep = new Set(wanted)
    for (const child of [...content.children]) {
      if (keep.has(child)) continue
      if (child === this._more) detach(child)
      else child.destroy()
    }
    wanted.forEach((node, i) => {
      if (content.children[i] !== node) content.insertChild(node, i)
    })
  }

  _earlier(): void {
    this._page += PAGE
    this.render()
  }

  _renderTabs(shown: Shown, has: Kind[], now: Kind | null): void {
    const drawn = now + has.map((kind) => kind + shown[kind].length).join()
    if (drawn === this._drawnTabs) return
    this._drawnTabs = drawn
    clear(this._tabs)
    for (const kind of has) {
      this._tabs.appendChild(
        tab(kind + ' · ' + shown[kind].length, kind === now, () => {
          this._kind = kind
          this._page = PAGE
          this._list.contentOffset = { y: 0 }
          this.render()
        })
      )
    }
  }

  // Squares, as many across as fit, under the day they came, each with its
  // time.
  _photos(photos: Shown['photos'], row: Row): void {
    const now = this.ui.messenger.now()
    const across = Math.max(3, Math.floor(this._width / TILE))
    const side = Math.floor((this._width - PADDING * 2 - APART * (across - 1)) / across)
    let left = BUDGET
    let i = 0
    while (i < photos.length) {
      const { time } = photos[i].msg
      const day = dayIndex(time)
      if (i === 0 || dayIndex(photos[i - 1].msg.time) !== day) {
        const named = dayLabel(time, now)
        row(['day', day, named].join('\u0000'), () => dayHeading(named))
      }
      const some = photos.slice(i, i + across).filter(({ msg }) => dayIndex(msg.time) === day)
      i += some.length
      for (const { msg, photo } of some) {
        if (photo === null) this.ui.attachments!.photo(msg)
        else left -= photo.width * photo.height * 4
      }
      const drawn = left > 0
      row(
        ['photos', side, drawn, ...some.map(({ msg, photo }) => photo?.file ?? msg.id)].join(
          '\u0000'
        ),
        () =>
          view(
            { flexDirection: 'row', gap: APART, paddingBottom: APART },
            some.map(({ msg, photo }) =>
              press(
                view({ width: side, gap: 4, cursor: 'pointer' }, [
                  view({ width: side, height: side }, [
                    drawn && photo !== null
                      ? image(photo.file, 0, side, side, 'cover')
                      : lead(glyph('camera', colors.soft), side),
                    view({ ...EDGE, width: side, height: side, borderColor: colors.border })
                  ]),
                  text(
                    style.say((msg.state === 'received' ? '' : 'you · ') + clock(msg.time)),
                    { color: colors.muted, fontSize: 11 },
                    1
                  )
                ]),
                () => (photo === null ? this.ui.showMessage(msg) : this.ui.showPhoto(msg, photo)),
                () => this.ui.showMessage(msg)
              )
            )
          )
      )
    }
  }

  // Opens what's on this phone; any other is dealt with in the chat.
  _file(msg: Message, row: Row): void {
    const { attachments, messenger } = this.ui
    const { size: bytes, voice } = msg.file!
    const name = voice === undefined ? msg.file!.name : msg.text
    const record = attachments?.of(msg) ?? null
    const here =
      voice === undefined && record !== null && record.way === 'in' && record.saved !== null
    const about = [
      ...(messenger.mirrored
        ? ['on your phone']
        : record !== null && record.way === 'in' && record.saved === null
          ? ['not downloaded']
          : []),
      ...(bytes > 0 ? [size(bytes)] : []),
      when(msg.time, messenger.now())
    ].join(' · ')
    row(['file', msg.id, name, about, here].join('\u0000'), () =>
      this._row(
        lead(glyph('file', colors.soft)),
        name,
        about,
        msg,
        here ? () => this.ui.openFile(record) : () => this.ui.showMessage(msg)
      )
    )
  }

  _opens(contact: Contact, msg: Message): boolean {
    return this.ui.loadLinks && this.ui.messenger.opensLinks(contact, msg)
  }

  // One whose links wait for a yes leads to its message, where that's given.
  _link(
    contact: Contact,
    { url, msg }: SharedLink,
    // Undefined while it's looked up.
    preview: Preview | null | undefined,
    pictured: boolean,
    row: Row
  ): void {
    const opens = this._opens(contact, msg)
    const coming = preview === undefined
    // A channel's holds its key.
    const path = holdsKey(url) ? '' : url.replace(/^https?:\/\/[^/\\?#]*/i, '').replace(/^\/$/, '')
    const named = media(url) === null ? site(url) + path : fileName(url)
    const title = preview?.title ?? named
    const about = [site(url), when(msg.time, this.ui.messenger.now())].join(' · ')
    const picture = pictured ? (preview?.image ?? null) : null
    row(['link', url, msg.id, opens, coming, title, picture, about].join('\u0000'), () =>
      this._row(
        coming
          ? placeholder(LEAD)
          : picture !== null
            ? image(picture, preview!.turn, LEAD.width, LEAD.height, 'cover')
            : lead(text('↗', { color: colors.soft, fontSize: 17 })),
        title,
        about,
        msg,
        opens ? () => this.ui.actions.openUrl(url) : () => this.ui.showMessage(msg)
      )
    )
  }

  // The way to its message is beside it, not in it, so a tap there is only
  // that.
  _row(first: any, name: string, about: string, msg: Message, open: () => void): any {
    const words = view({ flex: 1, gap: 3 }, [
      text(name, { color: colors.text, fontSize: 14, fontWeight: 'bold' }, 1),
      text(style.say(about), { color: colors.muted, fontSize: 12 }, 1)
    ])
    const to = () => this.ui.showMessage(msg)
    return view({ flexDirection: 'row', alignItems: 'center', gap: 4 }, [
      press(
        view(
          {
            flex: 1,
            flexDirection: 'row',
            alignItems: 'center',
            gap: 12,
            paddingVertical: 6,
            cursor: 'pointer'
          },
          [first, words]
        ),
        open,
        to
      ),
      icon('message', to, colors.soft)
    ])
  }
}

type Row = (key: string, make: () => any) => void

// One of them, an equal share of the width, with a line under the one shown.
export function tab(label: string, on: boolean, onpress: () => void): any {
  const words = {
    color: on ? colors.text : colors.muted,
    fontSize: 14,
    fontWeight: on ? 'bold' : 'normal',
    textAlign: 'center'
  }
  return press(
    view({ flex: 1, cursor: 'pointer' }, [
      view({ paddingVertical: 14 }, [text(style.say(label), words, 1)]),
      view({ height: 2, backgroundColor: on ? colors.accent : colors.line })
    ]),
    onpress
  )
}

// The square a row begins with.
const LEAD = { width: 44, height: 44, borderRadius: 4 }

function lead(inside: any, side = LEAD.width): any {
  const box = { ...LEAD, width: side, height: side, alignItems: 'center', justifyContent: 'center' }
  return view({ ...box, backgroundColor: colors.panel }, [inside])
}

function note(words: string): any {
  return text(style.say(words), { color: colors.muted, fontSize: 13 })
}

// Over the photos of a day.
function dayHeading(words: string): any {
  const look = { color: colors.soft, fontSize: 13, fontWeight: 'bold', paddingVertical: 8 }
  return text(style.say(words), look)
}

const PADDING = 18
const GAP = 4
// Between photos.
const APART = 8
// Round a photo, over it: a dark one, as of a screen, would run into the page.
const EDGE = { position: 'absolute', left: 0, top: 0, borderWidth: 1, borderRadius: 4 }
// About how wide a photo is, and how many of anything show at a time.
const TILE = 130
const PAGE = 30
// The most memory the pictures drawn at once may take, in bytes: past it, a
// photo is a square to tap.
const BUDGET = 200_000_000
