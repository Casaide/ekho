import type Ui from './index.ts'
import { parse } from '../code.ts'
import { colors, view, text, input, button, chip, primary, label, box, redraw } from './kit.ts'
import type { Content } from './kit.ts'
import style from './style.ts'

// Where linking stands, as the app tells the UI.
export interface LinkState {
  // On its own, holding the radio and IRC with devices linked to it, or
  // linked to such a device.
  role: 'alone' | 'hub' | 'linked'
  // The code open for another device to type, as the hub.
  code: string | null
  // It's for an always-on device, not one to read and write on.
  codeKeeps?: boolean
  // Devices linked to this one, by name.
  devices: string[]
  // The linked device that keeps IRC while this one sleeps, by name.
  keeper: string | null
  // Typing a code in: sent and waiting.
  joining: boolean
  // As a linked device: connected to the phone right now.
  online: boolean
  error: string | null
}

// Linking another device, such as a Mac, to the phone that holds the radio
// and IRC: the phone shows a code, the other device types it. On the
// devices screen. The code field is built once, so typing survives a redraw.
export class LinkCard {
  ui: Ui
  root: any

  _code: any

  constructor(ui: Ui) {
    this.ui = ui
    this.root = view({ gap: 10 })
    this._code = input('code from your phone: xxxxx-xxxxx')
    this._code.returnKeyType = 'go'
    this._code.on('submit', () => this._join())
  }

  render(): void {
    redraw(this.root, [this._code], (content) => this._draw(content))
  }

  _draw(content: Content): void {
    const { linking } = this.ui

    if (linking.role === 'linked') {
      content.appendChild(note('linked to your phone. messages go through it.'))
      content.appendChild(button('unlink', () => this.ui.actions.unlink(), chip(colors.muted)))
      return
    }

    if (linking.code !== null) {
      content.appendChild(
        view({ ...box(), alignItems: 'center', gap: 6 }, [
          text(linking.code, {
            color: colors.accent,
            fontSize: 26,
            fontWeight: '600',
            letterSpacing: 2
          }),
          text(
            style.say(
              linking.codeKeeps
                ? 'for your always-on device · works for 10 minutes'
                : 'type this on your other device · works for 10 minutes'
            ),
            {
              color: colors.muted,
              fontSize: 13
            }
          )
        ])
      )
      content.appendChild(button('cancel', () => this.ui.actions.closeLink(), chip(colors.muted)))
    } else {
      content.appendChild(
        note(
          'all your messages on another device, such as a mac. link only your own. others can see your internet address.'
        )
      )
      content.appendChild(
        button('link a device ›', () => this.ui.actions.openLink(), chip(colors.accent))
      )
    }

    for (const name of linking.devices) {
      content.appendChild(
        view({ flexDirection: 'row', alignItems: 'center', gap: 10 }, [
          text(name, { color: colors.text, fontSize: 15, flex: 1 }),
          button('forget', () => this.ui.actions.forgetDevice(name), chip(colors.muted))
        ])
      )
    }

    if (linking.devices.length > 0) {
      content.appendChild(note('a device you forget keeps what it has, but gets nothing new.'))
    }
    if (linking.keeper !== null) {
      content.appendChild(
        note('an always-on device has your irc login. change that password if you lose it.')
      )
      content.appendChild(
        note(
          "it also passes photos and files on where your phone and a contact's can't connect. it can't open them. those you connect to directly can see its internet address."
        )
      )
    }

    // A device with others linked to it is the one holding the radio, not
    // one to link to another.
    if (linking.devices.length > 0 || linking.code !== null) return

    content.appendChild(label('or link this device to your phone'))
    content.appendChild(this._code)
    content.appendChild(
      linking.joining
        ? note('linking… keep ekho open on your phone')
        : button('link', () => this._join(), primary())
    )
    if (linking.error !== null) {
      content.appendChild(text(style.say(linking.error), { color: colors.failed, fontSize: 14 }))
    }
  }

  _join(): void {
    const code = parse(this._code.value)
    if (code === null) {
      this.ui.linking = { ...this.ui.linking, error: 'a code is ten letters and numbers' }
      this.ui.render()
      return
    }
    this._code.value = ''
    this.ui.actions.joinLink(code)
  }
}

function note(value: string): any {
  return text(style.say(value), { color: colors.soft, fontSize: 14, lineHeight: 20 })
}
