import type Ui from './index.ts'
import { colors, view, text, scroll, pathRow, group, clear, back, press } from './kit.ts'
import { titleBar } from './radio.ts'

// What ekho sends and who sees it. Google Play wants it reachable from the
// app as well as from its listing.
export const PRIVACY = 'https://cassidy.casa/ekho/privacy'

// `~/settings/about`: the privacy policy, and which ekho this is.
export default class About {
  ui: Ui
  root: any

  _back: any
  _body: any

  constructor(ui: Ui) {
    this.ui = ui
    this._back = back(() => this.ui.back())
    this._body = scroll({ padding: 18, gap: 10 })
    this.root = view({ flex: 1 }, [titleBar(this._back, 'about'), this._body])
  }

  render(): void {
    const content = this._body.content
    this._back.style = { ...this._back.style, display: this.ui.compact ? 'flex' : 'none' }
    clear(content)
    content.appendChild(
      group([
        pathRow('privacy', 'what ekho sends, and who sees it', '›', colors.text, () =>
          this.ui.actions.openUrl(PRIVACY)
        ),
        ...(this.ui.developer
          ? [pathRow('log', 'connection log', '›', colors.text, () => this.ui.open('log'))]
          : [])
      ])
    )

    // Tapped seven times, it shows or hides developer options.
    content.appendChild(
      press(
        view({ alignItems: 'center', paddingVertical: 16 }, [
          text(
            'ekho ' +
              (this.ui.version ?? 'test build') +
              (this.ui.developer ? ' · developer options on' : ''),
            { color: colors.muted, fontSize: 12 }
          )
        ]),
        () => this.ui.tapName()
      )
    )
  }
}
