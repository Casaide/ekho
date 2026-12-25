import type Ui from './index.ts'
import type { Contact } from '../types.ts'
import { languageName } from '../languages.ts'
import { view, text, press, scroll, clear, detach, button, primary, colors } from './kit.ts'
import { glyph, chevron, quiet } from './icons.ts'
import type { Kind } from './icons.ts'
import type { Unsendable } from './unsendable.ts'
import style from './style.ts'

type Page = 'options' | 'languages' | Sent
// What can be sent to one person: photos they have, one taken now, any file.
type Sent = 'photos' | 'camera' | 'file'

// What's over what each opens, and what goes on from there.
const NAMES = {
  photos: 'send photos',
  camera: 'take a photo',
  file: 'send a file',
  languages: 'translate to'
}
const GOES = { photos: 'choose photos', camera: 'open the camera', file: 'choose a file' }

// What can be sent and chosen for the messages you write in a chat, over the
// conversation just above the message box. What's sent most is one button,
// nearest the thumb that opened this: photos, or a file where there are no
// photos to choose apart. The rest are drawings beside it, in the order
// they're used. Where nothing can be sent so, it's a line each, the first
// saying that, and why on a tap. A tap anywhere else puts it all away.
export default class MessageOptions {
  ui: Ui
  root: any
  open: boolean

  _page: Page
  _panel: any
  _top: any
  _frame: any
  _list: any
  _foot: any
  _words: any
  _key: string

  constructor(ui: Ui) {
    this.ui = ui
    this.open = false
    this._page = 'options'
    this._top = view({ flexShrink: 0 })
    this._list = scroll({}, { flex: 1 })
    this._frame = view({ display: 'none' }, [this._list])
    this._foot = view({ flexShrink: 0 })
    this._words = view({ flexShrink: 1 })
    this._key = ''
    const away = press(view({ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 }), () =>
      this.show(false)
    )
    this._panel = view(style.menu.panel(), [this._top, this._words, this._frame, this._foot])
    this.root = view({ ...style.menu.over(0), display: 'none' }, [away, this._panel])
  }

  // `above`: how much of the bottom the message box takes.
  show(on: boolean, above = 0): void {
    this.open = on
    this.root.style = { ...style.menu.over(above), display: on ? 'flex' : 'none' }
    if (on) this.ui.languages?.load()
    this._turn('options')
  }

  // One step back: from a line's choices to the lines, then away.
  back(): void {
    if (this._page === 'options') this.show(false)
    else this._turn('options')
  }

  render(): void {
    const contact = this.ui.selected
    if (!this.open || contact === null) return
    const { top, words, list, foot, wide = false } = this._parts(contact)
    const key = [
      contact.id,
      this._page,
      ...[...top, ...words, ...list, ...foot].map((p) => p.key)
    ].join()
    if (key === this._key) return
    this._key = key
    this._panel.style = style.menu.panel(wide)
    clear(this._top)
    clear(this._words)
    clear(this._list.content)
    clear(this._foot)
    for (const { node } of top) this._top.appendChild(node())
    for (const { node } of list) this._list.content.appendChild(node())
    for (const { node } of foot) this._foot.appendChild(node())
    this._scrolls(style.menu.list(list.length))
    if (words.length > 0) this._say(words[0].node())
  }

  _scrolls(look: { height: number }): void {
    this._frame.style = { ...look, display: look.height === 0 ? 'none' : 'flex' }
  }

  // Words with no room for them all, as with the keyboard up, scroll, so what's
  // to tap under them stays in reach. That's known once they're laid out, at
  // the end of this turn.
  _say(node: any): void {
    this._words.appendChild(node)
    queueMicrotask(() => {
      if (node.destroyed || this._words.destroyed) return
      const { height } = node.measure()
      if (!(height > this._words.measure().height + 1)) return
      detach(node)
      this._list.content.appendChild(node)
      this._scrolls({ ...style.menu.list(1), height })
    })
  }

  _turn(page: Page): void {
    this._page = page
    this._key = ''
    this._list.contentOffset = { y: 0 }
    this.render()
  }

  // What's over it all, the words or the list under that, and what's to tap below.
  _parts(contact: Contact): Parts {
    const page = this._page
    if (page === 'options') return { top: [], words: [], ...this._options(contact) }
    const shut = page !== 'languages' && this.ui.whyNoFile(contact) !== null
    const name = shut ? 'photos and files' : NAMES[page]
    const head = heading(name, () => this._turn('options'))
    if (page === 'languages') {
      return { top: [head], words: [], list: this._languages(contact), foot: [] }
    }
    return { top: [head], list: [], ...this._before(contact, page) }
  }

  _options(contact: Contact): { list: Part[]; foot: Part[]; wide: boolean } {
    const { attachments } = this.ui
    const rows: Part[] = []
    const does: Doing[] = []
    // In a chat with everyone, or with a machine, there's nobody to send it to.
    if (attachments !== null && !contact.channel && contact.machine === null) {
      const why = this.ui.whyNoFile(contact)
      if (why === null) {
        if (attachments.chooses) does.push(this._sends(contact, 'photos'))
        if (attachments.takes) does.push(this._sends(contact, 'camera'))
        does.push(this._sends(contact, 'file'))
      } else {
        const onpress = () => this._turn('file')
        rows.push(row('photos and files', { icon: 'camera', shut: why.short, onpress }))
      }
    }
    const position = () => this.ui.choosePosition(contact)
    const languages = () => this._turn('languages')
    // Off, it's one more; on, it's lit and says which.
    const code = this.ui.languageOf(contact)
    const lit = code !== null
    const now = code === null ? '' : languageName(code)
    if (does.length > 0) {
      does.push({ icon: 'map', word: 'position', go: position })
      if (this.ui.languages !== null) {
        does.push({ icon: 'language', word: now || 'translate', lit, go: languages })
      }
      return { list: [], foot: [side(does)], wide: true }
    }
    rows.push(row('send a position', { icon: 'map', onpress: position }))
    if (this.ui.languages !== null) {
      const opts = { icon: 'language', now, lit, more: true, onpress: languages } as const
      rows.push(row(NAMES.languages, opts))
    }
    return { list: rows, foot: [], wide: false }
  }

  _sends(contact: Contact, page: Sent): Doing {
    // Asked at the tap: they may have walked out of reach since it was drawn.
    const go = () => {
      const asks = this.ui.whyNoFile(contact) !== null || this.ui.attachments!.connects(contact)
      if (asks) this._turn(page)
      else this._send(contact, page)
    }
    return { icon: page === 'camera' ? 'camera' : 'file', word: page, go }
  }

  _send(contact: Contact, page: Sent): void {
    if (page === 'photos') this.ui.sendPhotos(contact)
    else if (page === 'camera') this.ui.sendPhoto(contact)
    else this.ui.sendFile(contact)
  }

  // Before one is picked or taken: why it can't go to them and what to do
  // about it, or what sending it shows them.
  _before(contact: Contact, page: Sent): Note {
    const why = this.ui.whyNoFile(contact)
    if (why !== null) return this._why(why)
    const { name } = this.ui.called(contact)
    const connects = this.ui.attachments!.connects(contact)
    const words =
      'it goes straight from your phone to ' +
      name +
      "'s, once they say yes." +
      (connects ? " you'll each see the other's internet address." : '')
    const onpress = () => {
      // Out of reach since: what that means is said first.
      if (!connects && this.ui.attachments!.connects(contact)) this.render()
      else this._send(contact, page)
    }
    return note(words, [name], { label: GOES[page], onpress })
  }

  _why({ words, names, action }: Unsendable): Note {
    if (action === null) return note(words, names, null)
    const all = words + ' ' + action.about
    const onpress = () => {
      action.go()
      if (action.done) this.show(false)
      else this._turn('options')
    }
    return note(all.trim(), names, { label: action.label, id: action.id, onpress })
  }

  _languages(contact: Contact): Part[] {
    const chosen = this.ui.languageOf(contact)
    // Those used in any chat first: the list is long.
    const used = new Set(Object.values(this.ui.writesIn))
    const { all } = this.ui.languages!
    const list = [...all.filter((l) => used.has(l.code)), ...all.filter((l) => !used.has(l.code))]
    const choice = (name: string, code: string | null) =>
      row(name, {
        now: code === chosen ? '✓' : '',
        lit: code === chosen,
        onpress: () => {
          this.show(false)
          this.ui.writeIn(contact, code)
        }
      })
    return [choice("don't translate", null), ...list.map(({ code, name }) => choice(name, code))]
  }
}

interface Part {
  key: string
  node: () => any
}

interface Note {
  words: Part[]
  foot: Part[]
}

// Something to do: its drawing and the word under it.
interface Doing {
  icon: Kind
  word: string
  lit?: boolean
  go: () => void
}

interface Parts extends Note {
  top: Part[]
  list: Part[]
  wide?: boolean
}

interface RowOptions {
  icon?: Kind
  // What it is now, on its right.
  now?: string
  lit?: boolean
  // Why it can't be done here, in a word or two.
  shut?: string
  // Whether it opens a list to choose from.
  more?: boolean
  onpress: () => void
}

function row(label: string, opts: RowOptions): Part {
  const { icon, now = '', lit = false, shut, more = false, onpress } = opts
  const look = style.menu.row(lit, shut !== undefined)
  const right = shut === undefined ? now : style.say(shut)
  return {
    key: label + right,
    node: () =>
      press(
        view(look.box, [
          ...(icon === undefined ? [] : [glyph(icon, look.icon)]),
          text(style.say(label), look.label, 1),
          ...(right === '' ? [] : [text(right, look.now)]),
          ...(more ? [chevron(look.icon)] : [])
        ]),
        onpress
      )
  }
}

// Side by side: the first a button, the rest drawings.
function side([first, ...rest]: Doing[]): Part {
  const look = style.menu.does()
  return {
    key: [first, ...rest].map(({ word }) => word).join(),
    node: () =>
      view(look.row, [
        button(first.word, first.go, { ...primary(), ...look.main }),
        ...rest.map(({ icon, word, lit = false, go }) => quiet(icon, word, go, { on: lit }))
      ])
  }
}

function heading(label: string, onpress: () => void): Part {
  const look = style.menu.head()
  const line = () => [chevron(colors.soft, true), text(style.say(label), look.label, 1)]
  return {
    key: label,
    node: () => view({}, [press(view(look.box, line()), onpress), view(look.line)])
  }
}

// Words, however many, and the way on under them.
function note(
  words: string,
  names: string[],
  action: { label: string; id?: number; onpress: () => void } | null
): Note {
  const said = () => text(style.say(words, names), style.menu.words())
  const note = { key: words, node: () => view(style.menu.note(), [said()]) }
  if (action === null) return { words: [note], foot: [] }
  const { label, id, onpress } = action
  const node = () => view(style.menu.action(), [button(label, onpress, primary())])
  return { words: [note], foot: [{ key: [label, id].join(), node }] }
}
