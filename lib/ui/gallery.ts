import type Ui from './index.ts'
import type { Contact, Message } from '../types.ts'
import type { Photo } from '../photos.ts'
import type { Preview } from '../links.ts'
import type { SharedLink } from '../gallery.ts'
import { gallery } from '../gallery.ts'
import { displayName } from '../contacts.ts'
import { holdsKey } from '../channel-link.ts'
import { fileName, links, media, site } from '../links.ts'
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
  when
} from './kit.ts'

type Kind = 'photos' | 'files' | 'links'
const KINDS: Kind[] = ['photos', 'files', 'links']

interface Shown {
  photos: { msg: Message; photo: Photo }[]
  files: Message[]
  links: SharedLink[]
}

// What was shared with someone, sorted as it's shown: a photo that can't be
// drawn, or isn't here yet, is a file.
export function sharedWith(ui: Ui, contact: Contact): Shown {
  const { files, links } = gallery(ui.messenger.thread(contact))
  const shown: Shown = { photos: [], files: [], links }
  for (const msg of files) {
    const photo = ui.attachments?.photo(msg) ?? null
    if (photo === null) shown.files.push(msg)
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
    if (kind === 'photos') this._photos(shown.photos.slice(0, this._page), row)
    if (kind === 'files') {
      for (const msg of shown.files.slice(0, this._page)) this._file(msg, row)
    }
    if (kind === 'links') {
      let left = BUDGET
      for (const shared of shown.links.slice(0, this._page)) {
        const preview = this._preview(contact, shared)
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

  // Squares, as many across as fit.
  _photos(photos: Shown['photos'], row: Row): void {
    const across = Math.max(3, Math.floor(this._width / TILE))
    const side = Math.floor((this._width - PADDING * 2 - GAP * (across - 1)) / across)
    let left = BUDGET
    for (let i = 0; i < photos.length; i += across) {
      const some = photos.slice(i, i + across)
      for (const { photo } of some) left -= photo.width * photo.height * 4
      const drawn = left > 0
      row(['photos', side, drawn, ...some.map(({ photo }) => photo.file)].join('\u0000'), () =>
        view(
          { flexDirection: 'row', gap: GAP },
          some.map(({ msg, photo }) =>
            press(
              view({ cursor: 'pointer' }, [
                drawn
                  ? image(photo.file, 0, side, side, 'cover')
                  : lead(glyph('camera', colors.soft), side)
              ]),
              () => this.ui.showPhoto(msg, photo),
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
    const { name, size: bytes } = msg.file!
    const record = attachments?.of(msg) ?? null
    const here = record !== null && record.way === 'in' && record.saved !== null
    const about = [
      ...(messenger.mirrored
        ? ['on your phone']
        : record !== null && record.way === 'in' && !here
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

  // What a link's page says of itself, where its preview would show in the
  // chat too: asking for it tells the site where we are.
  _preview(contact: Contact, { url, msg }: SharedLink): Preview | null {
    return this._asks(contact, { url, msg }) ? (this.ui.previews?.get(url) ?? null) : null
  }

  // As in the chat, where a message has cards for its first two links.
  _asks(contact: Contact, { url, msg }: SharedLink): boolean {
    const carded = links(msg.text).slice(0, 2).includes(url)
    return carded && media(url) === null && this._opens(contact, msg)
  }

  _opens(contact: Contact, msg: Message): boolean {
    return this.ui.loadLinks && this.ui.messenger.opensLinks(contact, msg)
  }

  // One whose links wait for a yes leads to its message, where that's given.
  _link(
    contact: Contact,
    { url, msg }: SharedLink,
    preview: Preview | null,
    pictured: boolean,
    row: Row
  ): void {
    const opens = this._opens(contact, msg)
    const { previews } = this.ui
    const coming = this._asks(contact, { url, msg }) && previews !== null && !previews.tried(url)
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
function tab(label: string, on: boolean, onpress: () => void): any {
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

const PADDING = 18
const GAP = 4
// About how wide a photo is, and how many of anything show at a time.
const TILE = 130
const PAGE = 30
// The most memory the pictures drawn at once may take, in bytes: past it, a
// photo is a square to tap.
const BUDGET = 200_000_000
