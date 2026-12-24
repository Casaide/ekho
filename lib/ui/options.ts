import type Ui from './index.ts'
import type { Contact } from '../types.ts'
import { displayName } from '../contacts.ts'
import { languageName } from '../languages.ts'
import { view, text, press, scroll, clear } from './kit.ts'
import style from './style.ts'

type Page = 'options' | 'languages' | 'file' | 'photo'

// What can be sent and chosen for the messages you write in a chat, over the
// conversation just above the message box: a photo, a file, a position, and the language they go
// out in. One line each, saying what it is now, and a tap opens its choices;
// another is another line in `_options`. A tap anywhere else puts it away.
export default class MessageOptions {
  ui: Ui
  root: any
  open: boolean

  _page: Page
  _panel: any
  _list: any
  _key: string

  constructor(ui: Ui) {
    this.ui = ui
    this.open = false
    this._page = 'options'
    this._list = scroll({}, { flex: 1 })
    this._key = ''
    const away = press(view({ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 }), () =>
      this.show(false)
    )
    this._panel = view(style.menu.panel(0), [this._list])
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
    const rows = this._rows(contact)
    const key = [contact.id, this._page, ...rows.map((r) => r.key)].join()
    if (key === this._key) return
    this._key = key
    this._panel.style = style.menu.panel(rows.reduce((sum, r) => sum + (r.tall ?? 1), 0))
    clear(this._list.content)
    for (const { node } of rows) this._list.content.appendChild(node())
  }

  _turn(page: Page): void {
    this._page = page
    this._key = ''
    this._list.contentOffset = { y: 0 }
    this.render()
  }

  _rows(contact: Contact): Row[] {
    if (this._page === 'languages') return this._languages(contact)
    if (this._page === 'photo') {
      return this._direct(contact, 'take a photo', 'open the camera', () =>
        this.ui.sendPhoto(contact)
      )
    }
    if (this._page === 'file') {
      return this._direct(contact, 'send a file', 'choose a file', () => this.ui.sendFile(contact))
    }
    return this._options(contact)
  }

  _options(contact: Contact): Row[] {
    const rows: Row[] = []
    const { attachments } = this.ui
    // In a chat with everyone there's nobody to send it to.
    if (attachments !== null && !contact.channel) {
      const why = attachments.why(contact)
      const sends = (label: string, page: Page, send: () => void) => {
        const go = () => (attachments.connects(contact) ? this._turn(page) : send())
        rows.push(row(label, '›', false, why === null ? go : () => this.ui.say(why)))
      }
      if (attachments.takes) sends('take a photo', 'photo', () => this.ui.sendPhoto(contact))
      sends('send a file', 'file', () => this.ui.sendFile(contact))
    }
    rows.push(row('send a position', '›', false, () => this.ui.choosePosition(contact)))
    if (this.ui.languages === null) return rows
    const code = this.ui.languageOf(contact)
    return [
      ...rows,
      row('translate to', code === null ? 'off ›' : languageName(code) + ' ›', code !== null, () =>
        this._turn('languages')
      )
    ]
  }

  // What sending one shows them, before it's picked or taken.
  _direct(contact: Contact, label: string, go: string, send: () => void): Row[] {
    const name = displayName(contact)
    const words =
      'it goes straight from your phone to ' +
      name +
      "'s, once they say yes. you'll each see the other's internet address."
    return [
      row('‹ ' + label, '', false, () => this._turn('options')),
      {
        key: words,
        tall: 2.2,
        node: () => view(style.menu.note(), [text(words, style.menu.words())])
      },
      row(go, '›', true, send)
    ]
  }

  _languages(contact: Contact): Row[] {
    const chosen = this.ui.languageOf(contact)
    // Those used in any chat first: the list is long.
    const used = new Set(Object.values(this.ui.writesIn))
    const { all } = this.ui.languages!
    const list = [...all.filter((l) => used.has(l.code)), ...all.filter((l) => !used.has(l.code))]
    const choice = (name: string, code: string | null) =>
      row(name, code === chosen ? '✓' : '', code === chosen, () => {
        this.show(false)
        this.ui.writeIn(contact, code)
      })
    return [
      row('‹ translate to', '', false, () => this._turn('options')),
      choice("don't translate", null),
      ...list.map(({ code, name }) => choice(name, code))
    ]
  }
}

interface Row {
  key: string
  // How many lines it takes, when not one.
  tall?: number
  node: () => any
}

function row(label: string, now: string, lit: boolean, onpress: () => void): Row {
  const look = style.menu.row(lit)
  return {
    key: label + now,
    node: () => press(view(look.box, [text(label, look.label, 1), text(now, look.now)]), onpress)
  }
}
