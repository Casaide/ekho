import native from 'bare-native'
import type Ui from './index.ts'
import type { Contact, Message } from '../types.ts'
import { displayName } from '../contacts.ts'
import { heading, level, opens, pictureOf, saying, words } from '../alerts.ts'
import { host, lines, links, site } from '../links.ts'
import { icon } from './icons.ts'
import { image } from './image.ts'
import { meaning } from './thread.ts'
import {
  colors,
  view,
  text,
  scroll,
  button,
  chip,
  link,
  press,
  clear,
  detach,
  clock,
  dayLabel,
  dayIndex,
  back,
  topBar,
  titled
} from './kit.ts'

const { Clipboard } = native

// `~/alerts`: an ntfy topic, as a feed of its alerts, newest first. There's no
// message box, as nobody's there to talk to: posting to the topic is in its
// details (contact.ts).
export default class Feed {
  ui: Ui
  root: any

  _back: any
  _title: any
  _sub: any
  _face: any
  _faceKey: string
  _list: any
  _earlier: any
  // The topic last drawn, how many of its latest alerts are shown, and the one
  // opened with a tap.
  _topic: string | null
  _page: number
  _open: number | null
  // Each alert's view by what it shows, reused when the list is rebuilt.
  _built: Map<string, any>
  _shown: string
  _width: number
  // The newest alert drawn, and the list's height before one went in above the
  // reader, who stays where they were: null when nothing did.
  _newest: number | null
  _before: number | null
  _height: number

  constructor(ui: Ui) {
    this.ui = ui
    this._back = back(() => this.ui.back())
    this._title = text('', { color: colors.text, fontSize: 18, fontWeight: 'bold' }, 1)
    this._sub = text('', { color: colors.muted, fontSize: 11 }, 1)
    this._face = view({})
    this._faceKey = ''
    this._list = scroll({ padding: PADDING, gap: 10 })
    this._earlier = link('show earlier alerts', () => this._more(), {
      color: colors.accent,
      fontSize: 12,
      textAlign: 'center'
    })
    this._topic = null
    this._page = PAGE
    this._open = null
    this._built = new Map()
    this._shown = ''
    this._width = 390
    this._newest = null
    this._before = null
    this._height = 0

    this._list.on('layout', (frame: { width: number }) => {
      if (Math.abs(frame.width - this._width) < 1) return
      this._width = frame.width
      this.ui.schedule()
    })
    this._list.content.on('layout', (frame: { height: number }) => {
      this._height = frame.height
      if (this._before === null) return
      const grown = frame.height - this._before
      this._before = null
      this._list.contentOffset = { y: this._list.contentOffset.y + grown }
    })

    this.root = view({ flex: 1 }, [
      topBar([
        this._back,
        press(
          view({ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 12 }, [
            this._face,
            titled(this._title, this._sub)
          ]),
          () => this.ui.toggleInfo()
        ),
        icon('info', () => this.ui.toggleInfo())
      ]),
      this._list
    ])
  }

  // Opened anew: from the newest.
  opened(): void {
    this._topic = null
  }

  render(): void {
    const contact = this.ui.selected
    if (contact === null) return
    const { messenger, translator } = this.ui

    this._back.style = { ...this._back.style, display: this.ui.compact ? 'flex' : 'none' }
    this._title.text = displayName(contact)
    this._sub.text = host(contact.id)
    const faceKey = contact.id + (this.ui.picture(contact) ?? '')
    if (this._faceKey !== faceKey) {
      this._faceKey = faceKey
      clear(this._face)
      this._face.appendChild(this.ui.face(contact, 36))
    }

    const fresh = this._topic !== contact.id
    if (fresh) {
      this._topic = contact.id
      this._page = PAGE
      this._open = null
    }

    const all = messenger.thread(contact)
    // By when they were sent: one missed while ekho was closed can come after
    // a newer one.
    const recent = all.slice(-this._page).sort((a, b) => b.time - a.time)
    const theirs = recent.filter((m) => m.state === 'received')
    translator?.want(theirs.map(spoken))

    const now = messenger.now()
    const keys = recent.map((msg) => this._key(contact, msg))
    const more = all.length > recent.length
    const shown = [contact.id, dayIndex(now), more, ...keys].join('|')
    if (shown === this._shown && !fresh) return
    this._shown = shown

    const built = new Map<string, any>()
    const reuse = (key: string, make: () => any) => {
      const node = this._built.get(key) ?? make()
      built.set(key, node)
      return node
    }
    const wanted: any[] = []
    let day: number | null = null
    recent.forEach((msg, i) => {
      if (dayIndex(msg.time) !== day) {
        day = dayIndex(msg.time)
        const said = '── ' + dayLabel(msg.time, now) + ' ──'
        wanted.push(
          reuse('day\u0000' + day + said, () =>
            text(said, { color: colors.muted, fontSize: 11, textAlign: 'center' })
          )
        )
      }
      wanted.push(reuse(keys[i], () => this._alert(contact, msg)))
    })
    if (recent.length === 0) {
      wanted.push(
        reuse('none', () =>
          text('nothing yet. alerts show here as they come.', { color: colors.muted, fontSize: 12 })
        )
      )
    }
    if (more) wanted.push(this._earlier)

    // Reading further down, a new one goes in above without moving that.
    const newest = recent[0]?.id ?? null
    const reading = !fresh && this._list.contentOffset.y > 4
    this._before = reading && newest !== this._newest ? this._height : null
    this._newest = newest

    this._built = built
    this._fill(wanted)
    if (fresh) this._list.contentOffset = { y: 0 }
  }

  _fill(wanted: any[]): void {
    const { content } = this._list
    const keep = new Set(wanted)
    for (const child of [...content.children]) {
      if (keep.has(child)) continue
      if (child === this._earlier) detach(child)
      else child.destroy()
    }
    wanted.forEach((node, i) => {
      if (content.children[i] !== node) content.insertChild(node, i)
    })
  }

  _more(): void {
    this._page += PAGE
    this.render()
  }

  // Everything an alert's view shows.
  _key(contact: Contact, msg: Message): string {
    const url = pictureOf(contact.id, msg.alert)
    return [
      contact.id,
      msg.id,
      msg.state,
      msg.reason,
      this._open === msg.id,
      this._said(msg),
      url === null ? '' : this._picture(url),
      Math.round(this._width)
    ].join('\u0000')
  }

  // Its words, translated once they are.
  _said(msg: Message): string {
    const said = spoken(msg)
    if (msg.state !== 'received' || this.ui.originals) return said
    return this.ui.translator?.translation(said) ?? said
  }

  // The file of its picture once it's in: null before, or with links not to
  // be loaded, or when there's none to show.
  _picture(url: string): string | null {
    if (!this.ui.loadLinks) return null
    return this.ui.previews?.get(url)?.image ?? null
  }

  _alert(contact: Contact, msg: Message): any {
    const { alert } = msg
    const how = level(alert)
    const loud = how === 'urgent' || how === 'high'
    const mine = msg.state !== 'received'
    const title = alert === undefined ? null : heading(alert)
    const said = this._said(msg)
    const first = title ?? said
    const open = this._open === msg.id

    const when = [
      ...(loud ? [how] : []),
      ...(mine ? [msg.state === 'sending' ? 'posting…' : 'from you'] : []),
      clock(msg.time)
    ].join(' · ')
    const card = view(
      {
        gap: 6,
        paddingVertical: 12,
        paddingHorizontal: INSIDE,
        borderWidth: 1,
        borderColor: how === 'urgent' ? colors.failed : colors.line,
        borderRadius: 8,
        backgroundColor: colors.panel,
        cursor: 'pointer'
      },
      [
        view({ flexDirection: 'row', alignItems: 'baseline', gap: 10 }, [
          text(first, {
            color: how === 'low' ? colors.muted : colors.text,
            fontSize: 14,
            lineHeight: 20,
            flex: 1,
            ...(title === null ? {} : { fontWeight: 'bold' })
          }),
          text(when, { color: loud ? colors.failed : colors.muted, fontSize: 11 })
        ])
      ]
    )
    if (title !== null && said !== '') {
      card.appendChild(
        text(said, {
          color: how === 'low' ? colors.muted : colors.soft,
          fontSize: 13,
          lineHeight: 19
        })
      )
    }

    const url = pictureOf(contact.id, alert)
    const shows = url === null ? null : this._picture(url)
    if (shows !== null) {
      const { turn } = this.ui.previews!.get(url!)!
      const width = this._width - 2 * PADDING - 2 * INSIDE - 2
      card.appendChild(
        press(image(shows, turn, width, PICTURE, 'contain'), () => this.ui.actions.openUrl(url!))
      )
    }
    for (const [label, to] of this._links(msg, shows !== null)) {
      card.appendChild(
        press(
          view({ cursor: 'pointer', paddingVertical: 4 }, [
            text(label + ' ›', { color: colors.accent, fontSize: 12 }, 1)
          ]),
          () => this.ui.openLink(to, contact, false)
        )
      )
    }
    if (msg.state === 'failed') {
      card.appendChild(text(meaning(msg), { color: colors.failed, fontSize: 11 }))
      card.appendChild(
        button('post again', () => this.ui.messenger.send(contact, msg.text), chip(colors.text))
      )
    }
    if (open) this._details(card, msg)
    return press(card, () => {
      this._open = open ? null : msg.id
      this.render()
    })
  }

  // What can be opened from it, each with where it goes: its own link, its
  // file, and those in its words.
  _links(msg: Message, pictured: boolean): [string, string][] {
    const { alert } = msg
    const found = new Map<string, string>()
    if (alert?.click !== undefined && opens(alert.click)) found.set(alert.click, where(alert.click))
    if (alert?.file !== undefined && !pictured && opens(alert.file.url)) {
      found.set(alert.file.url, '📎 ' + alert.file.name + ' · ' + site(alert.file.url))
    }
    for (const url of links(spoken(msg))) if (!found.has(url)) found.set(url, where(url))
    return [...found].slice(0, LINKS).map(([url, label]) => [label, url])
  }

  // The rest, once tapped: when, its tags, its whole addresses, and copying it.
  _details(card: any, msg: Message): void {
    const { alert } = msg
    const row = (name: string, value: string) =>
      view({ flexDirection: 'row', gap: 10 }, [
        text(name, { color: colors.muted, fontSize: 12, width: 56 }),
        text(value, { color: colors.text, fontSize: 12, flex: 1 })
      ])
    const fits = Math.max(12, Math.floor((this._width - 2 * PADDING - 2 * INSIDE - 68) / 7.3) - 1)
    const address = (name: string, url: string) => row(name, lines(url, fits).join('\n'))

    const now = this.ui.messenger.now()
    card.appendChild(view({ height: 1, backgroundColor: colors.line }))
    card.appendChild(row('when', dayLabel(msg.time, now) + ' ' + clock(msg.time)))
    const tags = alert === undefined ? [] : words(alert)
    if (tags.length > 0) card.appendChild(row('tags', tags.join(', ')))
    if (alert?.click !== undefined) card.appendChild(address('link', alert.click))
    if (alert?.file !== undefined) card.appendChild(address('file', alert.file.url))
    const original = spoken(msg)
    if (this._said(msg) !== original) card.appendChild(row('original', original))
    if (alert?.buttons !== undefined) {
      card.appendChild(
        row('buttons', "it has some, which ekho doesn't offer: they can act on your network")
      )
    }
    card.appendChild(button('copy', () => Clipboard.setString(msg.text), chip(colors.muted)))
  }
}

// An alert's own words. Ones from before ekho kept its parts have only text.
function spoken(msg: Message): string {
  return msg.alert === undefined ? msg.text : saying(msg.alert)
}

// An address with its site first, so what's cut off is never whose it is.
function where(url: string): string {
  return site(url) + url.replace(/^https?:\/\/[^/\\?#]*/i, '').replace(/^\/$/, '')
}

const PADDING = 16
const INSIDE = 14
// How tall a picture is, and the most links under an alert.
const PICTURE = 180
const LINKS = 4
// Alerts shown at a time.
const PAGE = 40
