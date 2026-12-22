import type Ui from './index.ts'
import type { Contact } from '../types.ts'
import { languageName } from '../languages.ts'
import { colors, view, text, press, scroll, clear } from './kit.ts'
import style from './style.ts'

// The languages a chat's messages can go out in, over the conversation just
// above the message box: as you type it, or one of them, picked with a tap.
// A tap anywhere else puts it away.
export default class LanguageMenu {
  ui: Ui
  root: any
  open: boolean

  _panel: any
  _list: any
  _key: string

  constructor(ui: Ui) {
    this.ui = ui
    this.open = false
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
    if (on) this.ui.languages!.load()
    this._key = ''
    this.render()
  }

  render(): void {
    const contact = this.ui.selected
    if (!this.open || contact === null) return
    const chosen = this.ui.languageOf(contact)
    // Those used in any chat first: the list is long.
    const used = new Set(Object.values(this.ui.writesIn))
    const { all } = this.ui.languages!
    const list = [...all.filter((l) => used.has(l.code)), ...all.filter((l) => !used.has(l.code))]
    const key = [contact.id, chosen, ...list.map((l) => l.code)].join()
    if (key === this._key) return
    this._key = key
    this._panel.style = style.menu.panel(list.length + 1)
    const content = this._list.content
    clear(content)
    content.appendChild(this._row(contact, 'as typed', null, chosen))
    for (const { code, name } of list) content.appendChild(this._row(contact, name, code, chosen))
  }

  _row(contact: Contact, name: string, code: string | null, chosen: string | null): any {
    const look = style.menu.row(code === chosen)
    return press(
      view(look.box, [
        text(name, look.label, 1),
        text(code === chosen ? '✓' : '', { color: colors.accent, fontSize: 14 })
      ]),
      () => {
        this.show(false)
        this.ui.writeIn(contact, code)
      }
    )
  }
}

// What the box says it does now: `as typed`, or the language's name.
export function written(code: string | null): string {
  return code === null ? 'as typed' : languageName(code)
}
