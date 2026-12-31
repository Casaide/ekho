import type Ui from './index.ts'
import type { Entry } from '../log.ts'
import { channelName } from '../server-channels.ts'
import {
  colors,
  view,
  text,
  scroll,
  press,
  input,
  button,
  chip,
  label,
  link,
  back,
  topBar,
  titled,
  crumbs,
  redraw
} from './kit.ts'
import type { Content } from './kit.ts'
import { inPlace, leftRow } from './left.ts'
import style from './style.ts'

// How many lines of the IRC log the screen shows.
const LOG_LINES = 8

// `~/settings/irc`: what IRC is for here, the always-on device keeping it, the login, what the server and
// NickServ said, and the channels you're in, with a field to join one by name
// and the server's to pick from (lib/ui/find-channels.ts).
export default class Setup {
  ui: Ui
  root: any

  _back: any
  _body: any
  // What's listed, in order: those you're in, and those you left lately.
  _rows: string[]
  _name: any
  // What's wrong with the name typed.
  _problem: any

  constructor(ui: Ui) {
    this.ui = ui
    this._rows = []

    this._back = back(() => this.ui.back())
    this._name = input('+ join a channel by name')
    this._name.returnKeyType = 'done'
    this._name.on('submit', () => this._join())
    this._name.on('change', () => this._say(''))
    this._problem = text('', { color: colors.failed, fontSize: 14, display: 'none' })
    this._body = scroll({ padding: 18, gap: 14 })

    this.root = view({ flex: 1 }, [topBar([this._back, titled(crumbs('irc'))]), this._body])
  }

  render(): void {
    this._back.style = { ...this._back.style, display: this.ui.compact ? 'flex' : 'none' }

    redraw(this._body.content, [this.ui.form.root, this._name, this._problem], (content) =>
      this._draw(content)
    )
  }

  _draw(content: Content): void {
    // The login is the phone's own.
    if (this.ui.linking.role === 'linked') return this._channels(content)

    content.appendChild(
      text(
        "Any IRC server you like, for when your radio can't reach someone. Some need a registered nick: register once, and ekho logs you in.",
        { color: colors.soft, fontSize: 15, lineHeight: 21 }
      )
    )

    const keeper = this.ui.linking.keeper
    if (keeper !== null) {
      content.appendChild(
        text(style.say('kept by ' + keeper + ': stays on irc while this phone sleeps.', [keeper]), {
          color: colors.irc,
          fontSize: 14,
          lineHeight: 20
        })
      )
    }

    content.appendChild(this.ui.form.root)

    if (this.ui.developer) {
      content.appendChild(label('log'))
      content.appendChild(this._log())
    }

    this._channels(content)
  }

  _channels(content: Content): void {
    const mine = this.ui.ircChannels()
    const left = new Map(this.ui.messenger.parted().map((one) => [one.id, one]))
    const gone = [...left.keys()].filter((id) => id.startsWith('#') && !mine.includes(id))
    this._rows = inPlace(this._rows, [...mine, ...gone])
    content.appendChild(label('channels'))
    for (const name of this._rows) {
      content.appendChild(mine.includes(name) ? this._row(name) : leftRow(this.ui, left.get(name)!))
    }
    content.appendChild(this._name)
    content.appendChild(this._problem)
    // Only whoever is logged in can ask the server.
    if (this.ui.serverList === null && !this.ui.canList()) return
    content.appendChild(
      view({ flexDirection: 'row' }, [
        button('find channels', () => this.ui.findChannels(), chip(colors.text))
      ])
    )
  }

  // One you're in, opened with a tap on its name.
  _row(name: string): any {
    const radio = this.ui.messenger.radioChannelOf(name) !== null
    return view({ flexDirection: 'row', alignItems: 'center', gap: 10 }, [
      press(
        view({ flex: 1, gap: 2, paddingVertical: 4, cursor: 'pointer' }, [
          text(name, { color: colors.text, fontSize: 16 }, 1),
          ...(radio
            ? [text(style.say('on your radio too'), { color: colors.muted, fontSize: 13 })]
            : [])
        ]),
        () => this.ui.openChannel(name)
      ),
      link('leave', () => this.ui.actions.toggleChannel(name))
    ])
  }

  // The name being typed, kept when the look changes.
  get typed(): string {
    return this._name.value
  }

  set typed(value: string) {
    this._name.value = value
  }

  _join(): void {
    if (this._name.value.trim() === '') return
    const name = channelName(this._name.value)
    if (name === null) return this._say('a name is one word, such as #hiking', ['#hiking'])
    const mine = this.ui.inChannel(name)
    if (mine !== null) return this._say("you're in " + mine + ' already', [mine])
    this._name.value = ''
    this._say('')
    this.ui.actions.toggleChannel(name)
    this.ui.render()
  }

  _say(value: string, names: string[] = []): void {
    this._problem.text = style.say(value, names)
    this._problem.style = { ...this._problem.style, display: value === '' ? 'none' : 'flex' }
  }

  // The last few IRC lines, terminal style.
  _log(): any {
    const lines = this.ui.log.entries.filter(ircLine).slice(-LOG_LINES)
    const box = view(
      {
        gap: 4,
        padding: 12,
        borderWidth: 1,
        borderColor: colors.line,
        borderRadius: style.corner.panel,
        backgroundColor: colors.tint
      },
      []
    )
    if (lines.length === 0) {
      box.appendChild(text('> nothing yet', { color: colors.muted, fontSize: 13 }))
    }
    for (const entry of lines) {
      box.appendChild(
        text(
          '> ' + entry.text.replace(/^irc:? ?/, ''),
          {
            color:
              entry.level === 'error'
                ? colors.failed
                : entry.text.includes('NickServ')
                  ? colors.irc
                  : colors.soft,
            fontSize: 13
          },
          2
        )
      )
    }
    return box
  }
}

// Lines about IRC: our own steps, and NickServ's notices from the server.
function ircLine(entry: Entry): boolean {
  if (entry.text.startsWith('irc: ')) return true
  return entry.text.startsWith('irc <') && entry.text.includes('NickServ')
}
