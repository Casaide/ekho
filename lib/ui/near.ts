import type Ui from './index.ts'
import type { Near } from '../bitchat-near.ts'
import {
  colors,
  view,
  text,
  scroll,
  input,
  label,
  back,
  button,
  primary,
  press,
  avatar,
  dot,
  redraw
} from './kit.ts'
import type { Content } from './kit.ts'
import { networkMark } from './icons.ts'
import { nameSeed } from '../sigil.ts'
import { titleBar, switchRow } from './radio.ts'
import style from './style.ts'

const HERE = 20

// `~/settings/bitchat`: Bitchat's own Bluetooth chat, with whoever is near.
// The switch, the name others see, and who's near now.
export default class NearScreen {
  ui: Ui
  root: any

  _back: any
  _body: any
  _name: any

  constructor(ui: Ui) {
    this.ui = ui
    this._back = back(() => this.ui.back())
    this._name = input('')
    this._name.value = ui.setup.bitchatName
    this._name.returnKeyType = 'done'
    this._name.on('submit', () => this._called())
    this._name.on('blur', () => this._called())
    this._body = scroll({ padding: 18, gap: 10 })
    this.root = view({ flex: 1 }, [titleBar(this._back, 'bitchat'), this._body])
  }

  render(): void {
    this._back.style = { ...this._back.style, display: this.ui.compact ? 'flex' : 'none' }
    this._name.placeholder = this.ui.nearName()
    redraw(this._body.content, [this._name], (content) => this._draw(content))
  }

  _draw(content: Content): void {
    const on = this.ui.setup.bitchat
    content.appendChild(
      switchRow(
        'chat with everyone close by',
        'over bluetooth, with no internet, passed on from phone to phone. people with the bitchat app are there too. phones near you can see your name.',
        on,
        () => this.ui.actions.setBitchat(!on)
      )
    )
    const problem = this.ui.bitchatProblem()
    if (problem !== null) {
      content.appendChild(text(style.say(problem), { color: colors.failed, fontSize: 12 }))
    }

    if (on && this.ui.bitchat?.links.refused === true) {
      content.appendChild(note("other phones can't find yours right now. yours still finds them."))
    }

    content.appendChild(label('your name there'))
    content.appendChild(this._name)
    if (!on) return

    content.appendChild(button('open the chat', () => this.ui.openNear(), primary()))
    nearList(this.ui, content)
    content.appendChild(
      note(
        'tap someone to write to them alone: only the two of you can read it, while you are both close by.'
      )
    )
  }

  _called(): void {
    const name = this._name.value.trim()
    if (name !== this.ui.setup.bitchatName) this.ui.actions.nameBitchat(name)
  }
}

// Who's near now with Bitchat, each a tap from a chat with them.
export function nearList(ui: Ui, content: Content): void {
  const people = ui.bitchat?.people() ?? []
  content.appendChild(label('here now · ' + (people.length === 0 ? 'nobody' : people.length)))
  for (const near of people.slice(0, HERE)) content.appendChild(nearRow(ui, near))
  if (people.length > HERE) content.appendChild(note('and ' + (people.length - HERE) + ' more'))
}

export function nearRow(ui: Ui, near: Near): any {
  const contact = ui.messenger.contacts.byBitchat(near.address)
  const name =
    contact === null ? ui.messenger.nearName(near.name, near.address) : ui.called(contact).name
  const open = () => ui.goTo(ui.messenger.nearPerson(near.address, near.name))
  return press(
    view({ flexDirection: 'row', gap: 12, paddingVertical: 8, cursor: 'pointer' }, [
      contact === null ? avatar(nameSeed(near.name), 38) : ui.face(contact),
      view({ flex: 1, gap: 3 }, [
        view({ flexDirection: 'row', alignItems: 'center', gap: 8 }, [
          view({ flexShrink: 1 }, [
            text(name, { color: colors.text, fontSize: 14, fontWeight: 'bold' }, 1)
          ]),
          networkMark('bitchat'),
          dot(true)
        ]),
        text(style.say('close by'), { color: colors.accent, fontSize: 11 }, 1)
      ])
    ]),
    open
  )
}

function note(value: string): any {
  return text(style.say(value), { color: colors.muted, fontSize: 11, lineHeight: 16 })
}
