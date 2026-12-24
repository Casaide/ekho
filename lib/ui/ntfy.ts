import type Ui from './index.ts'
import { topic } from '../setup.ts'
import { colors, view, text, scroll, input, clear, detach, label, back, link } from './kit.ts'
import { titleBar } from './radio.ts'
import style from './style.ts'

// `~/settings/ntfy`: the ntfy topics you follow, each a feed of alerts. None is
// followed for you.
export default class NtfyScreen {
  ui: Ui
  root: any

  _back: any
  _body: any
  _topic: any

  constructor(ui: Ui) {
    this.ui = ui
    this._back = back(() => this.ui.back())
    this._topic = input('+ follow a topic (https://…/topic)')
    this._topic.returnKeyType = 'done'
    this._topic.on('submit', () => this._addTopic())
    this._body = scroll({ padding: 18, gap: 10 })
    this.root = view({ flex: 1 }, [titleBar(this._back, 'ntfy'), this._body])
  }

  render(): void {
    const content = this._body.content
    this._back.style = { ...this._back.style, display: this.ui.compact ? 'flex' : 'none' }

    // Built once, so typing survives a redraw.
    detach(this._topic)
    clear(content)

    content.appendChild(
      text(
        style.say(
          'topics on your own ntfy server or ntfy.sh, each a feed of alerts, notified off screen too. not private: the server reads them.'
        ),
        { color: colors.soft, fontSize: 12, lineHeight: 18 }
      )
    )

    const topics = this.ui.setup.ntfy
    content.appendChild(label('topics'))
    if (topics.length === 0) {
      content.appendChild(
        text(style.say('follow a topic to get it here'), {
          color: colors.muted,
          fontSize: 12,
          lineHeight: 18
        })
      )
    }
    for (const url of topics) {
      content.appendChild(
        view({ flexDirection: 'row', alignItems: 'center', gap: 10 }, [
          text(url, { color: colors.ntfy, fontSize: 12, flex: 1 }, 1),
          link('unfollow', () => this.ui.actions.unfollowTopic(url))
        ])
      )
    }
    content.appendChild(this._topic)
  }

  _addTopic(): void {
    const url = topic(this._topic.value)
    if (url === null) return
    this._topic.value = ''
    this.ui.actions.followTopic(url)
  }
}
