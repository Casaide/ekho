import type Ui from './index.ts'
import { displayName } from '../contacts.ts'
import { colors, view, text, scroll, clear, label, back, button, primary } from './kit.ts'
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
    this.root = view({ flex: 1 }, [titleBar(this._back, 'bluetooth'), this._body])
  }

  render(): void {
    const content = this._body.content
    this._back.style = { ...this._back.style, display: this.ui.compact ? 'flex' : 'none' }
    clear(content)

    const on = this.ui.setup.bluetooth
    content.appendChild(
      switchRow(
        'phones close by',
        "talk to contacts in the same room, bus or plane, with no radio or internet. while on, phones near you can tell an ekho phone is here; only your saved contacts' phones link.",
        on,
        () => this.ui.actions.setBluetooth(!on)
      )
    )
    const problem = this.ui.bluetoothProblem()
    if (problem !== null) {
      content.appendChild(
        text(problem + " · turn it on in your phone's settings", {
          color: colors.failed,
          fontSize: 12
        })
      )
    }
    content.appendChild(
      note(
        'ekho looks for phones only while add in person is open. your contacts close by link then too, and stay linked until you move apart. messages for them wait on your phone until then.'
      )
    )

    content.appendChild(label('close by now'))
    const near = this.ui.closeBy()
    if (near.length === 0) {
      content.appendChild(note(on ? 'none of your contacts are linked' : 'bluetooth is off'))
    }
    for (const contact of near) {
      content.appendChild(text(displayName(contact), { color: colors.ble, fontSize: 13 }))
    }

    content.appendChild(label('add someone in person'))
    content.appendChild(
      note('both of you open this, and check that your phones show the same three words.')
    )
    content.appendChild(button('add in person', () => this.ui.lookNearby(), primary()))
  }
}

function note(value: string): any {
  return text(value, { color: colors.muted, fontSize: 11, lineHeight: 16 })
}
