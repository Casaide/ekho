import type Ui from './index.ts'
import { colors, view, text, scroll, clear, detach, rule, label, back } from './kit.ts'
import { titleBar } from './radio.ts'

// `~/settings/devices`: linking a laptop or another device to this phone,
// and the always-on device that keeps IRC while the phone sleeps.
export default class Devices {
  ui: Ui
  root: any

  _back: any
  _body: any

  constructor(ui: Ui) {
    this.ui = ui
    this._back = back(() => this.ui.back())
    this._body = scroll({ padding: 18, gap: 10 })
    this.root = view({ flex: 1 }, [titleBar(this._back, 'devices'), rule(), this._body])
  }

  render(): void {
    const { linking } = this.ui
    const content = this._body.content
    this._back.style = { ...this._back.style, display: this.ui.compact ? 'flex' : 'none' }

    // Built once and kept: out before the rest is cleared away.
    detach(this.ui.linkCard.root)
    clear(content)

    this.ui.linkCard.render()
    content.appendChild(this.ui.linkCard.root)

    if (linking.role === 'linked') return

    content.appendChild(label('always-on device'))
    content.appendChild(
      text(
        linking.keeper === null
          ? 'none yet: a computer that stays on, such as a pi, keeps irc while this phone sleeps, so no message is missed.'
          : 'always-on ' +
              linking.keeper +
              ': keeps irc while this phone sleeps, so no message is missed.',
        {
          color: linking.keeper === null ? colors.muted : colors.soft,
          fontSize: 12,
          lineHeight: 18
        }
      )
    )
  }
}
