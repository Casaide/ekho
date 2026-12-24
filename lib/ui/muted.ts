import type Ui from './index.ts'
import type { Sender } from '../messenger.ts'
import { colors, view, text, scroll, button, chip, clear, label, back } from './kit.ts'
import style from './style.ts'

// `~/muted`: people hidden in public chats, or from a private channel whose
// private messages are dropped, each with unmute, and people in
// places always shown, each with stop.
export default class MutedScreen {
  ui: Ui
  root: any

  _list: any

  constructor(ui: Ui) {
    this.ui = ui
    this._list = scroll({ padding: 18, gap: 10 })
    this.root = view({ flex: 1 }, [
      view(
        {
          flexDirection: 'row',
          alignItems: 'center',
          gap: 10,
          paddingHorizontal: 14,
          paddingVertical: 10
        },
        [
          back(() => this.ui.back()),
          text(style.path('~/') + style.say('muted'), {
            color: colors.text,
            fontSize: 15,
            fontWeight: 'bold',
            flex: 1
          })
        ]
      ),
      this._list
    ])
  }

  render(): void {
    const { messenger } = this.ui
    const content = this._list.content
    clear(content)

    content.appendChild(label('muted'))
    const muted = messenger.muted()
    if (muted.length === 0) {
      content.appendChild(note('nobody. tap a line in a chat, then details, to mute who wrote it.'))
    }
    for (const sender of muted) {
      content.appendChild(row(sender, 'unmute', () => messenger.unmute(sender.key)))
    }

    const always = messenger.alwaysShown()
    if (always.length === 0) return
    content.appendChild(label('always shown in places'))
    for (const sender of always) {
      content.appendChild(row(sender, 'stop', () => messenger.stopAlways(sender.key)))
    }
  }
}

function row(sender: Sender, action: string, onpress: () => void): any {
  return view({ flexDirection: 'row', alignItems: 'center', gap: 10 }, [
    text(sender.name + '  ' + path(sender.key), { color: colors.text, fontSize: 13, flex: 1 }, 1),
    button(action, onpress, chip(colors.muted))
  ])
}

function note(value: string): any {
  return text(style.say(value), { color: colors.muted, fontSize: 12 })
}

// Where they were muted: the path, in words.
function path(key: string): string {
  const via = key.slice(0, key.indexOf(':'))
  if (via === 'nostr') return 'in private chats'
  return via === 'geo' ? 'in places' : via === 'lora' ? 'on the radio' : 'on irc'
}
