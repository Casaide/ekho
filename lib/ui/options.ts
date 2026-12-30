import type Ui from './index.ts'
import type { Contact } from '../types.ts'
import { isNear } from '../messenger.ts'
import { languageName } from '../languages.ts'
import { view, text, press, scroll, clear, detach, button, primary, colors } from './kit.ts'
import { glyph, chevron } from './icons.ts'
import type { Kind } from './icons.ts'
import type { Unsendable } from './unsendable.ts'
import style from './style.ts'

type Page = 'options' | 'languages' | Sent
// What can be sent to one person: photos they have, one taken now, any
// file, a voice note.
type Sent = 'photos' | 'photo' | 'file' | 'voice'

// What each is called, on its line and over what that opens.
const NAMES = {
  photos: 'send photos',
  photo: 'take a photo',
  file: 'send a file',
  voice: 'record a voice note',
  position: 'send a position',
  languages: 'translate to'
}
const GOES = {
  photos: 'choose photos',
  photo: 'open the camera',
  file: 'choose a file',
  voice: 'start recording'
}

// What can be sent and chosen for the messages you write in a chat, over the
// conversation just above the message box: photos, a file, a position, and
// the language they go out in. One line each, and another is another line in
// `_options`. Only one that opens a list has an arrow. One that can't be done
// here says so on its line, and why on a tap. A tap anywhere else puts it all
// away.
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

  // Straight to what's said before a voice note, as from the microphone.
  ask(above: number): void {
    this.show(true, above)
    this._turn('voice')
  }

  // One step back: from a line's choices to the lines, then away.
  back(): void {
    if (this._page === 'options') this.show(false)
    else this._turn('options')
  }

  render(): void {
    const contact = this.ui.selected
    if (!this.open || contact === null) return
    const { top, words, list, foot } = this._parts(contact)
    const key = [
      contact.id,
      this._page,
      ...[...top, ...words, ...list, ...foot].map((p) => p.key)
    ].join()
    if (key === this._key) return
    this._key = key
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
    if (page === 'options') return { top: [], words: [], list: this._options(contact), foot: [] }
    const head = heading(NAMES[page], () => this._turn('options'))
    if (page === 'languages') {
      return { top: [head], words: [], list: this._languages(contact), foot: [] }
    }
    return { top: [head], list: [], ...this._before(contact, page) }
  }

  _options(contact: Contact): Part[] {
    const rows: Part[] = []
    const { attachments } = this.ui
    // In a chat with everyone, or with a machine, there's nobody to send it to.
    const everyone = contact.channel && !isNear(contact)
    if (attachments !== null && !everyone && contact.machine === null) {
      const why = this.ui.whyNoFile(contact)
      const sends = (page: Sent, icon: Kind) => {
        // Asked at the tap: they may have walked out of reach since it was drawn.
        const onpress = () => {
          const asks = this.ui.whyNoFile(contact) !== null || attachments.connects(contact)
          if (asks || contact.channel) this._turn(page)
          else this._send(contact, page)
        }
        rows.push(row(NAMES[page], { icon, shut: why?.short, onpress }))
      }
      if (attachments.chooses) sends('photos', 'photos')
      if (attachments.takes) sends('photo', 'camera')
      sends('file', 'file')
      if (this.ui.records) sends('voice', 'mic')
    }
    rows.push(row(NAMES.position, { icon: 'map', onpress: () => this.ui.choosePosition(contact) }))
    if (this.ui.languages === null) return rows
    // Off, it's one more plain line; on, it's lit and says which.
    const code = this.ui.languageOf(contact)
    return [
      ...rows,
      row(NAMES.languages, {
        icon: 'language',
        now: code === null ? '' : languageName(code),
        lit: code !== null,
        more: true,
        onpress: () => this._turn('languages')
      })
    ]
  }

  _send(contact: Contact, page: Sent): void {
    if (page === 'photos') this.ui.sendPhotos(contact)
    else if (page === 'photo') this.ui.sendPhoto(contact)
    else if (page === 'voice') this.ui.recordNote(contact)
    else this.ui.sendFile(contact)
  }

  // Before one is picked or taken: why it can't go to them and what to do
  // about it, or what sending it shows them.
  _before(contact: Contact, page: Sent): Note {
    const why = this.ui.whyNoFile(contact)
    if (why !== null) return this._why(why)
    const { name } = this.ui.called(contact)
    const connects = this.ui.attachments!.connects(contact)
    if (this.ui.attachments!.goesNear(contact)) return this._over(contact, page)
    const words = this.ui.attachments!.byRelay(contact)
      ? 'goes through your relay, encrypted. it waits there until they download it.'
      : 'goes straight to ' +
        name +
        "'s phone once they accept." +
        (connects ? " you'll see each other's internet address." : '')
    const onpress = () => {
      // Out of reach since: what that means is said first.
      if (!connects && this.ui.attachments!.connects(contact)) this.render()
      else this._go(contact, page, connects)
    }
    return note(words, [name], { label: this._goes(contact, page), onpress })
  }

  // A voice note recorded already only has to go.
  _goes(contact: Contact, page: Sent): string {
    return this._recorded(contact, page) ? 'send voice note' : GOES[page]
  }

  _recorded(contact: Contact, page: Sent): boolean {
    return page === 'voice' && this.ui.recording!.on(contact)
  }

  // `told`: this page said that it means connecting directly.
  _go(contact: Contact, page: Sent, told: boolean): void {
    if (this._recorded(contact, page)) this.ui.recording!.agreed(told)
    else if (page === 'voice') this.ui.recordNote(contact, told)
    else this._send(contact, page)
  }

  // Over Bitchat, where it goes at once. To everyone there, that's said first.
  _over(contact: Contact, page: Sent): Note {
    const words = contact.channel
      ? 'everyone close by with bitchat gets it.'
      : 'sent over bluetooth, with bitchat.'
    return note(words, [], {
      label: this._goes(contact, page),
      onpress: () => this._go(contact, page, false)
    })
  }

  _why({ words, names, action }: Unsendable): Note {
    if (action === null) return note(words, names, null)
    const all = words + ' ' + action.about
    const onpress = () => {
      action.go()
      if (action.done) this.show(false)
      else this.render()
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

interface Parts extends Note {
  top: Part[]
  list: Part[]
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
