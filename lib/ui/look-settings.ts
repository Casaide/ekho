import type Ui from './index.ts'
import { colors, view, scroll, pathRow, group, clear, back } from './kit.ts'
import { lookPicker } from './look.ts'
import { titleBar } from './radio.ts'

// `~/settings/look`: the look and its colour, and how names show.
export default class LookSettings {
  ui: Ui
  root: any

  _body: any

  constructor(ui: Ui) {
    this.ui = ui
    this._body = scroll({ padding: 18, gap: 18 })
    this.root = view({ flex: 1 }, [
      titleBar(
        back(() => this.ui.goBack()),
        'look'
      ),
      this._body
    ])
  }

  render(): void {
    const content = this._body.content
    clear(content)
    content.appendChild(lookPicker(this.ui))
    const icons = this.ui.networkIcons
    content.appendChild(
      group([
        pathRow(
          'icons',
          icons
            ? 'the network someone is on, by their name'
            : 'names show as they come, such as lena|mt',
          icons ? 'on' : 'off',
          colors.text,
          () => this.ui.setNetworkIcons(!icons),
          null,
          ['lena|mt']
        )
      ])
    )
  }
}
