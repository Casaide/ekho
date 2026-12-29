import native from 'bare-native'
import type Ui from './index.ts'
import type { Code } from '../qr-image.ts'
import { npub, shortNpub, toKey } from '../npub.ts'
import {
  colors,
  view,
  text,
  scroll,
  redraw,
  input,
  label,
  back,
  button,
  chip,
  primary,
  topBar,
  titled
} from './kit.ts'
import type { Content } from './kit.ts'
import { picture } from './radio.ts'
import style from './style.ts'

const { Clipboard } = native

// Adding someone who isn't here: your key for them, and theirs for you. Nobody
// gets through until both have added each other, so each of you does it.
export default class SwapScreen {
  ui: Ui
  root: any

  _body: any
  _key: any
  _name: any
  _wrong: string | null
  _code: { key: string; code: Code | null } | null

  constructor(ui: Ui) {
    this.ui = ui
    this._wrong = null
    this._code = null
    this._key = input('their key (npub1…)', { exact: ['npub1'] })
    this._key.returnKeyType = 'next'
    this._key.on('submit', () => this._name.focus())
    this._name = input('their name')
    this._name.returnKeyType = 'done'
    this._name.on('submit', () => this._add())
    this._body = scroll({ padding: 18, gap: 12 })
    this.root = view({ flex: 1 }, [
      topBar([
        back(() => this.ui.back()),
        titled(
          text(style.say('swap keys'), { color: colors.text, fontSize: 18, fontWeight: 'bold' })
        )
      ]),
      this._body
    ])
  }

  // With a key pasted somewhere else, or none.
  opened(key: string): void {
    this._wrong = null
    this._key.value = key
    this._name.value = ''
  }

  render(): void {
    redraw(this._body.content, [this._key, this._name], (content) => this._draw(content))
  }

  _draw(content: Content): void {
    const own = this.ui.swapKey()
    if (own === null) {
      content.appendChild(says('add people by key on your phone.'))
      return
    }
    if (!this.ui.setup.nostr) {
      content.appendChild(says('this needs nostr.'))
      content.appendChild(row([button('turn on nostr', () => this._turnOn(), primary())]))
      return
    }
    content.appendChild(says('you can write once you both add each other.', colors.soft))
    content.appendChild(label('your key'))
    if (this._code?.key !== own) this._code = { key: own, code: this.ui.code(npub(own)) }
    if (this._code.code !== null) content.appendChild(picture(this._code.code))
    content.appendChild(text(shortNpub(own), { color: colors.nostr, fontSize: 13 }, 1))
    const copy = () => Clipboard.setString(npub(own))
    content.appendChild(row([button('copy your key', copy, chip(colors.accent))]))

    content.appendChild(label('theirs'))
    content.appendChild(this._key)
    content.appendChild(this._name)
    if (this._wrong !== null) content.appendChild(says(this._wrong, colors.failed))
    content.appendChild(row([button('add', () => this._add(), primary())]))
  }

  _turnOn(): void {
    this.ui.actions.setNostr(true)
    this.render()
  }

  _add(): void {
    const key = toKey(this._key.value)
    if (key === null) this._wrong = "that isn't a key. it starts with npub1."
    else if (key === this.ui.swapKey()) this._wrong = "that's your own key. paste theirs."
    else {
      const contact = this.ui.messenger.addByKey(key, this._name.value.trim())
      this.opened('')
      // Theirs in its place: there's nothing here to come back to.
      this.ui.back()
      return this.ui.showInfo(contact)
    }
    this.render()
  }
}

function row(children: any[]): any {
  return view({ flexDirection: 'row' }, children)
}

function says(words: string, color: string = colors.muted): any {
  return text(style.say(words, ['npub1']), { color, fontSize: 12, lineHeight: 18 })
}
