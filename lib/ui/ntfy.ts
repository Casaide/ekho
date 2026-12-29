import type Ui from './index.ts'
import { topic } from '../setup.ts'
import { colors, view, text, scroll, input, label, back, link, redraw } from './kit.ts'
import type { Content } from './kit.ts'
import { titleBar } from './radio.ts'
import { inPlace, leftRow } from './left.ts'
import style from './style.ts'

// `~/settings/ntfy`: the ntfy topics you follow, each a feed of alerts. None is
// followed for you.
export default class NtfyScreen {
  ui: Ui
  root: any

  _back: any
  _body: any
  // What's listed, in order: what you follow, and what you left lately.
  _rows: string[]
  _topic: any

  constructor(ui: Ui) {
    this.ui = ui
    this._rows = []
    this._back = back(() => this.ui.back())
    this._topic = input('+ follow a topic (https://…/topic)')
    this._topic.returnKeyType = 'done'
    this._topic.on('submit', () => this._addTopic())
    this._body = scroll({ padding: 18, gap: 10 })
    this.root = view({ flex: 1 }, [titleBar(this._back, 'ntfy'), this._body])
  }

  render(): void {
    this._back.style = { ...this._back.style, display: this.ui.compact ? 'flex' : 'none' }

    redraw(this._body.content, [this._topic], (content) => this._draw(content))
  }

  _draw(content: Content): void {
    content.appendChild(
      text(
        style.say(
          'topics on your own ntfy server or ntfy.sh, each a feed of alerts, notified off screen too. not private: the server reads them.'
        ),
        { color: colors.soft, fontSize: 12, lineHeight: 18 }
      )
    )

    const topics = this.ui.setup.ntfy
    const left = new Map(this.ui.messenger.parted().map((one) => [one.id, one]))
    const gone = [...left.keys()].filter((id) => /^https?:/.test(id))
    this._rows = inPlace(this._rows, [...topics, ...gone])
    content.appendChild(label('topics'))
    if (this._rows.length === 0) {
      content.appendChild(
        text(style.say('follow a topic to get it here'), {
          color: colors.muted,
          fontSize: 12,
          lineHeight: 18
        })
      )
    }
    for (const url of this._rows) {
      if (!topics.includes(url)) {
        content.appendChild(leftRow(this.ui, left.get(url)!))
        continue
      }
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
