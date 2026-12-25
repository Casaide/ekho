import native from 'bare-native'
import type Ui from './index.ts'
import type { Contact, Message } from '../types.ts'
import { displayName } from '../contacts.ts'
import { heading, level, opens, pictureOf, saying, words } from '../alerts.ts'
import { host, lines, links, site } from '../links.ts'
import type { Preview } from '../links.ts'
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
  cover,
  restyle,
  detach,
  whenUntouched,
  clock,
  dayLabel,
  dayIndex,
  back,
  topBar,
  titled
} from './kit.ts'
import style from './style.ts'

const { Clipboard } = native

// `~/alerts`: an ntfy topic, as a feed of its alerts, the newest at the end, as
// in every chat. There's no message box, as nobody's there to talk to: posting
// to the topic is in its details (contact.ts).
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
  // How many alerts there were, whether the end is what's being read, and if
  // not, the one at the top, with how far below the top it starts: it stays
  // there whatever goes in above it.
  _count: number
  _stick: boolean
  _anchor: { id: number; from: number } | null
  // Where the list was put last, until when that settles, and how often it's
  // still tried.
  _put: number
  _placing: boolean
  _quiet: number
  _tries: number
  _timer: ReturnType<typeof setTimeout> | null
  // Just opened, the first few are drawn at once, and the rest of the page
  // after, above them.
  _laying: ReturnType<typeof setTimeout> | null
  // A tap just opened it: its page shows with nothing in it yet, and this is
  // over the list until there is.
  _opening: boolean
  _cover: any
  _cards: Map<number, any>
  // The pictures shown by themselves, by alert, the newest that fit (`BUDGET`).
  _shows: Map<number, Preview>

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
    this._count = 0
    this._stick = true
    this._anchor = null
    this._put = 0
    this._placing = false
    this._quiet = 0
    this._tries = 0
    this._timer = null
    this._laying = null
    this._opening = false
    this._cover = cover()
    this._cards = new Map()
    this._shows = new Map()

    this._list.on('layout', (frame: { width: number }) => {
      if (this._stick) this._settle()
      if (Math.abs(frame.width - this._width) < 1) return
      this._width = frame.width
      this.ui.schedule()
    })
    this._list.content.on('layout', () => this._settle())
    this._list.on('scroll', ({ y }: { y: number }) => this._scrolled(y))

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
      view({ flex: 1 }, [this._list, this._cover])
    ])
  }

  // Opened anew: at the newest.
  opened(contact: Contact, soon = false): void {
    // The one last here is still drawn, and used again.
    this._opening = soon && (this._topic !== contact.id || this._opening)
    this._topic = null
    if (this._opening) this._unlay()
  }

  // No longer shown anywhere: nothing pending may touch its views.
  close(): void {
    this._unlay()
    this._drop()
  }

  _unlay(): void {
    if (this._laying !== null) clearTimeout(this._laying)
    this._laying = null
  }

  _layLater(wait = LAY): void {
    if (this._laying !== null) return
    this._laying = setTimeout(() => {
      this._laying = null
      const contact = this.ui.selected
      if (this._page >= PAGE || this._list.destroyed) return
      if (this.ui.page !== 'thread' || contact === null || contact.id !== this._topic) return
      if (this._opening) return this._bring(contact)
      if (whenUntouched(() => this._layLater())) return
      this._page = Math.min(PAGE, this._page + FIRST)
      this.render()
      this._layLater(LAY_NEXT)
    }, wait)
  }

  // A few alerts a turn, so the page slides in meanwhile, and seen once the
  // first of them are all there.
  _bring(contact: Contact): void {
    // The last one's list may have moved since: this opens at its end.
    this._stick = true
    this._page += BRING
    this._opening = this._page < Math.min(FIRST, this.ui.messenger.thread(contact).length)
    this._renderAlerts(contact, true)
    if (this._opening) return this._layLater(0)
    restyle(this._cover, { display: 'none' })
    this._layLater()
  }

  render(): void {
    const contact = this.ui.selected
    if (contact === null) return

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
      this._page = this._opening ? 0 : FIRST
      this._open = null
      this._stick = true
    }
    restyle(this._cover, { display: this._opening ? 'flex' : 'none' })
    if (this._opening) return this._layLater(FRAME)
    if (fresh) this._layLater()
    else if (this._page < PAGE) {
      // Left while it was still filling in: on with it.
      this._layLater(LAY_NEXT)
    }
    this._renderAlerts(contact, fresh)
  }

  _renderAlerts(contact: Contact, fresh: boolean): void {
    const { messenger, translator } = this.ui
    const all = messenger.thread(contact)
    // Reading further up, the page grows with what comes, so nothing being
    // read goes off its start, unless that's a great many: Android can hold
    // only so many views.
    const reading = !this._stick
    if (reading && this._page < GROWN) {
      this._page = Math.min(GROWN, this._page + Math.max(0, all.length - this._count))
    }
    this._count = all.length
    // By when they were sent: one missed while ekho was closed can come after
    // a newer one.
    const recent = all.slice(-this._page).sort((a, b) => a.time - b.time)
    const theirs = recent.filter((m) => m.state === 'received')
    translator?.want(theirs.map(spoken))

    this._shows = this._pictures(contact, [...recent].reverse())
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
    const wanted: any[] = more ? [this._earlier] : []
    let day: number | null = null
    recent.forEach((msg, i) => {
      if (dayIndex(msg.time) !== day) {
        day = dayIndex(msg.time)
        const said = style.say('── ' + dayLabel(msg.time, now) + ' ──')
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
          text(style.say('nothing yet. alerts show here as they come.'), {
            color: colors.muted,
            fontSize: 12
          })
        )
      )
    }
    if (!reading) this._anchor = null
    else if (this._anchor === null || !recent.some((msg) => msg.id === this._anchor!.id)) {
      this._anchor = this._reading(this._list.contentOffset.y)
    }
    this._cards = new Map(recent.map((msg, i) => [msg.id, built.get(keys[i])]))
    this._built = built
    this._fill(wanted)
    // The alert being read is put back once it's all laid out anew.
    if (this._stick) this._settle()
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

  // The alert at the top of what's shown, and where it starts from there.
  _reading(offset: number): { id: number; from: number } | null {
    for (const [id, card] of this._cards) {
      const { y, height } = card.measure()
      if (y + height > offset) return { id, from: y - offset }
    }
    return null
  }

  // Laid out again: the end in view, or the alert being read back where it
  // was. The platform's own list can take a moment longer to grow: again until
  // it's there, unless the reader moves on.
  _settle(): void {
    this._drop()
    this._tries = TRIES
    this._place()
  }

  _place(): void {
    this._timer = null
    const reach = Math.max(0, this._reach())
    const card = this._anchor === null ? undefined : this._cards.get(this._anchor.id)
    if (!this._stick && card === undefined) return
    const y = this._stick
      ? reach
      : Math.max(0, Math.min(reach, card.measure().y - this._anchor!.from))
    // Not laid out yet, so not a number, which a Mac's list can't be put at: it
    // comes here again once it is.
    if (Number.isNaN(y)) return
    const there = () => Math.abs(y - this._list.contentOffset.y) < 1
    if (!there()) {
      this._quiet = Date.now() + 300
      // It says so at once, from as far as it could go: not the reader's.
      this._placing = true
      this._list.contentOffset = { y }
      this._placing = false
      this._put = this._list.contentOffset.y
      // As far as it could go for now: drawn where it's going.
      const short = y - this._put
      this._list.nudge(short >= 1 ? short : 0)
    }
    if (!there() && this._tries-- > 0) {
      this._timer = setTimeout(() => this._place(), 50)
      return
    }
    this._list.nudge(0)
    this._anchor = null
    this._stick ||= this._atEnd(this._list.contentOffset.y)
  }

  // By the reader, unless it's where it was just put: from there, then.
  _scrolled(y: number): void {
    if (this._placing || Math.abs(y - this._put) < 1) return
    this._list.nudge(0)
    this._anchor = null
    // Going to the end only ever goes down, so up is the reader's finger.
    if (Date.now() < this._quiet && y > this._put - 4) return
    this._put = y
    this._drop()
    this._stick = this._atEnd(y)
  }

  _atEnd(y: number): boolean {
    return y >= this._reach() - NEAR
  }

  // How far down the list can be scrolled.
  _reach(): number {
    return this._list.content.measure().height - this._list.measure().height
  }

  _drop(): void {
    if (this._timer !== null) clearTimeout(this._timer)
    this._timer = null
  }

  // Those before, above the ones shown, which stay where they are.
  _more(): void {
    this._page = Math.max(PAGE, this._page) + PAGE
    this._stick = false
    this.render()
  }

  // One opened or put away stays under the finger, but for the last, which
  // opens into view.
  _toggle(id: number): void {
    this._open = this._open === id ? null : id
    const last = [...this._cards.keys()].at(-1) === id
    if (!last || !this._stick) {
      const { y } = this._list.contentOffset
      this._anchor = { id, from: this._cards.get(id).measure().y - y }
      this._stick = false
    }
    this.render()
  }

  // Everything an alert's view shows.
  _key(contact: Contact, msg: Message): string {
    const open = this._open === msg.id
    return [
      contact.id,
      msg.id,
      msg.state,
      msg.reason,
      // Opened, it says which day.
      open ? 'open' + dayIndex(this.ui.messenger.now()) : '',
      this._said(msg),
      this._shows.get(msg.id)?.image,
      Math.round(this._width)
    ].join('\u0000')
  }

  // Its words, translated once they are.
  _said(msg: Message): string {
    const said = spoken(msg)
    if (msg.state !== 'received') return said
    const english = this.ui.translator?.translation(said) ?? said
    return this.ui.originals && english !== said ? said + '\n' + english : english
  }

  // The alerts' pictures that are in, newest first, up to what a phone has the
  // memory to draw: the others stay links. None with links not to be loaded.
  _pictures(contact: Contact, recent: Message[]): Map<number, Preview> {
    const found = new Map<number, Preview>()
    const { previews } = this.ui
    if (!this.ui.loadLinks || !previews) return found
    let left = BUDGET
    for (const msg of recent) {
      const url = pictureOf(contact.id, msg.alert)
      if (url === null) continue
      const preview = previews.picture(url)
      if (preview === null || preview.image === null) continue
      left -= preview.bytes!
      if (left < 0) break
      found.set(msg.id, preview)
    }
    return found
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

    const when = style.say(
      [
        ...(loud ? [how] : []),
        ...(mine ? [msg.state === 'sending' ? 'posting…' : 'from you'] : []),
        clock(msg.time)
      ].join(' · ')
    )
    const card = view(
      {
        gap: 6,
        paddingVertical: 12,
        paddingHorizontal: INSIDE,
        borderWidth: 1,
        borderColor: how === 'urgent' ? colors.failed : colors.line,
        borderRadius: Math.max(8, style.corner.panel),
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
    const shows = this._shows.get(msg.id)
    if (shows !== undefined) {
      const width = this._width - 2 * PADDING - 2 * INSIDE - 2
      card.appendChild(
        press(image(shows.image!, shows.turn, width, PICTURE, 'contain'), () =>
          this.ui.actions.openUrl(url!)
        )
      )
    }
    for (const [label, to] of this._links(msg, shows !== undefined)) {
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
    return press(card, () => this._toggle(msg.id))
  }

  // What can be opened from it, each with where it goes: its own link, its
  // file, and those in its words.
  _links(msg: Message, pictured: boolean): [string, string][] {
    const { alert } = msg
    const found = new Map<string, string>()
    if (alert?.click !== undefined && opens(alert.click)) found.set(alert.click, where(alert.click))
    if (alert?.file !== undefined && !pictured && opens(alert.file.url)) {
      found.set(alert.file.url, '📎 ' + site(alert.file.url) + ' · ' + alert.file.name)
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
    const translated = !this.ui.originals && this._said(msg) !== original
    if (translated) card.appendChild(row('original', original))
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
// The most memory the pictures drawn at once may take, in bytes.
const BUDGET = 200_000_000
// Alerts shown at a time.
const PAGE = 40
// Those drawn as one opens, as many as fill a screen, how long after that the
// next are, and each few after them.
const FIRST = 8
const LAY = 150
const LAY_NEXT = 30
// A page a tap opened: the wait for it to show first, then how many a turn.
const FRAME = 16
const BRING = 4
// How near the end counts as there, and how often it's put in place while the
// platform's list grows.
const NEAR = 40
const TRIES = 20
// How many they grow to by themselves, as more come while reading.
const GROWN = 200
