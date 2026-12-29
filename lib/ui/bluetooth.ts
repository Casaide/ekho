import type Ui from './index.ts'
import { displayName } from '../contacts.ts'
import { colors, view, text, scroll, clear, label, back, button, primary } from './kit.ts'
import style from './style.ts'
import { titleBar, switchRow } from './radio.ts'

// `~/settings/bluetooth`: phones close by. The switch, who of your contacts
// is in range now, and adding someone in person.
export default class BluetoothScreen {
  ui: Ui
  root: any

  _back: any
  _body: any

  constructor(ui: Ui) {
    this.ui = ui
    this._back = back(() => this.ui.goBack())
    this._body = scroll({ padding: 18, gap: 10 })
    this.root = view({ flex: 1 }, [titleBar(this._back, 'bluetooth and direct'), this._body])
  }

  render(): void {
    const content = this._body.content
    this._back.style = { ...this._back.style, display: this.ui.compact ? 'flex' : 'none' }
    clear(content)

    // A device without Bluetooth has only direct connections here.
    const bluetooth = this.ui.nearby !== null
    if (bluetooth) this._near(content)

    // The other way to a contact's phone, turned on for each of them.
    content.appendChild(label('connected directly'))
    const { contacts, across } = this.ui.messenger
    const direct = [...across].map((id) => contacts.get(id)).filter((c) => c !== null)
    if (direct.length === 0) {
      content.appendChild(note("nobody connected. turn it on from a contact's info."))
    }
    for (const contact of direct) {
      content.appendChild(text(displayName(contact), { color: colors.ble, fontSize: 15 }))
    }

    if (!bluetooth) return
    content.appendChild(label('add someone in person'))
    content.appendChild(note('both open this, then check the three words match.'))
    content.appendChild(button('add in person', () => this.ui.lookNearby(), primary()))
  }

  // Phones close by: the switch, what stops it, and who is.
  _near(content: any): void {
    const on = this.ui.setup.bluetooth
    content.appendChild(
      switchRow(
        'phones close by',
        'message saved contacts close by, with no radio or internet. phones near you can tell you use ekho.',
        on,
        () => this.ui.actions.setBluetooth(!on)
      )
    )
    const problem = this.ui.bluetoothProblem()
    if (problem !== null) {
      content.appendChild(
        text(style.say(problem + " · turn it on in your phone's settings"), {
          color: colors.failed,
          fontSize: 14
        })
      )
    }
    content.appendChild(note('looks for contacts every few minutes while ekho is running.'))

    content.appendChild(label('close by now'))
    const near = this.ui.closeBy()
    if (near.length === 0) {
      content.appendChild(note(on ? 'no contacts close by' : 'bluetooth is off'))
    }
    for (const contact of near) {
      content.appendChild(text(displayName(contact), { color: colors.ble, fontSize: 15 }))
    }
  }
}

function note(value: string): any {
  return text(style.say(value), { color: colors.muted, fontSize: 13, lineHeight: 19 })
}
