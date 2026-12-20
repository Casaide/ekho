import type Ui from './index.ts'
import {
  colors,
  view,
  text,
  scroll,
  button,
  chip,
  primary,
  clear,
  detach,
  label,
  rule,
  back,
  pathRow
} from './kit.ts'
import { mark } from './echo.ts'

export type Step = 'welcome' | 'paths' | 'radio' | 'irc' | 'channels' | 'nearby' | 'ready'

// The first run: what ekho is, then each choice in turn. The paths turned on
// decide the steps: the radio's, then the IRC server and its channels. No
// server is suggested and no channel joined unless the user picks it; all of
// it can be changed later in settings.
export default class Onboarding {
  ui: Ui
  root: any
  step: Step

  _header: any
  _name: any
  _count: any
  _body: any

  constructor(ui: Ui) {
    this.ui = ui
    this.step = 'welcome'

    this._name = text('', { color: colors.text, fontSize: 15, fontWeight: 'bold', flex: 1 })
    this._count = text('', { color: colors.muted, fontSize: 11 })
    this._header = view({}, [
      view(
        {
          flexDirection: 'row',
          alignItems: 'center',
          gap: 10,
          paddingHorizontal: 14,
          paddingVertical: 10
        },
        [
          back(() => this.back()),
          text('~/setup/', { color: colors.muted, fontSize: 15, fontWeight: 'bold' }),
          this._name,
          this._count
        ]
      ),
      rule()
    ])
    this._body = scroll({ padding: 20, gap: 12 })
    this.root = view({ flex: 1 }, [this._header, this._body])
  }

  // The steps for the paths turned on.
  steps(): Step[] {
    const { lora, irc } = this.ui.setup
    return [
      'welcome',
      'paths',
      ...(lora ? (['radio'] as Step[]) : []),
      ...(irc ? (['irc', 'channels'] as Step[]) : []),
      ...(this.ui.setup.bluetooth ? (['nearby'] as Step[]) : []),
      'ready'
    ]
  }

  next(): void {
    if (this.step === 'ready') return this.ui.finishOnboarding()
    const steps = this.steps()
    this.step = steps[steps.indexOf(this.step) + 1]
    this.ui.render()
  }

  // The step before, or false on the first one.
  back(): boolean {
    const steps = this.steps()
    const at = steps.indexOf(this.step)
    if (at <= 0) return false
    this.step = steps[at - 1]
    this.ui.render()
    return true
  }

  togglePath(name: 'lora' | 'irc'): void {
    const { lora, irc } = this.ui.setup
    this.ui.actions.setPaths({
      lora: name === 'lora' ? !lora : lora,
      irc: name === 'irc' ? !irc : irc
    })
    this.ui.render()
  }

  render(): void {
    const content = this._body.content
    detach(this.ui.device.root)
    detach(this.ui.form.root)
    clear(content)

    const steps = this.steps()
    const at = steps.indexOf(this.step)
    this._header.style = { display: this.step === 'welcome' ? 'none' : 'flex' }
    this._name.text = this.step
    // Counted between the welcome and the summary.
    this._count.text = this.step === 'ready' ? '' : at + '/' + (steps.length - 2)

    if (this.step === 'welcome') this._welcome(content)
    else if (this.step === 'paths') this._paths(content)
    else if (this.step === 'radio') this._radio(content)
    else if (this.step === 'irc') this._irc(content)
    else if (this.step === 'channels') this._channels(content)
    else if (this.step === 'nearby') this._nearby(content)
    else this._ready(content)
  }

  _welcome(content: any): void {
    content.appendChild(view({ flexDirection: 'row', paddingTop: 10 }, [mark()]))
    content.appendChild(
      text('welcome to ekho', { color: colors.text, fontSize: 22, fontWeight: 'bold' })
    )
    content.appendChild(
      say(
        "Message people, not networks. ekho reaches each person the best way it can: your LoRa radio, an IRC server, Nostr or Bluetooth. They don't need ekho."
      )
    )
    content.appendChild(label('nothing public until you choose'))
    content.appendChild(
      note('ekho joins nothing by itself. You choose each server and channel next.')
    )
    content.appendChild(
      buttons([
        button('set up', () => this.next(), primary()),
        button('view log', () => this.ui.open('log'), chip(colors.muted))
      ])
    )
  }

  _paths(content: any): void {
    const { lora, irc } = this.ui.setup
    content.appendChild(
      say(
        "Turn on what you'll use. With both, ekho uses the radio while other radios are heard, and IRC when they aren't."
      )
    )
    content.appendChild(label('paths · tap to turn on or off'))
    content.appendChild(
      pathRow('lora', 'a Meshtastic radio over bluetooth', lora ? 'on' : 'off', colors.lora, () =>
        this.togglePath('lora')
      )
    )
    content.appendChild(
      pathRow('irc', 'a server you choose', irc ? 'on' : 'off', colors.irc, () =>
        this.togglePath('irc')
      )
    )
    if (this.ui.nearby !== null) {
      const on = this.ui.setup.bluetooth
      content.appendChild(
        pathRow(
          'bluetooth',
          'phones close by, no internet needed',
          on ? 'on' : 'off',
          colors.ble,
          () => {
            this.ui.actions.setBluetooth(!on)
            this.ui.render()
          }
        )
      )
    }
    content.appendChild(label('coming later'))
    content.appendChild(pathRow('sound', 'short notes, speaker to mic', 'soon', colors.muted))
    if (!lora && !irc) content.appendChild(note('With no path on, nothing can be sent.'))
    content.appendChild(buttons([button('next', () => this.next(), primary())]))
  }

  _radio(content: any): void {
    const on = this.ui.radio.state === 'on'
    content.appendChild(
      say('Disconnect it from the Meshtastic app first: it pairs with one phone at a time.')
    )
    content.appendChild(this.ui.device.root)
    content.appendChild(label('channels on the radio · tap to show or hide'))
    content.appendChild(meshRow(this.ui))
    content.appendChild(note('Direct messages to you always arrive.'))
    content.appendChild(
      buttons([
        button(on ? 'next' : 'later', () => this.next(), on ? primary() : chip(colors.muted))
      ])
    )
  }

  _irc(content: any): void {
    const on = this.ui.irc.state === 'on'
    content.appendChild(
      say(
        "Any IRC server works. Some pass messages on to the radios, so they reach people when your radio can't."
      )
    )
    content.appendChild(this.ui.form.root)
    content.appendChild(
      buttons([
        button(on ? 'next' : 'later', () => this.next(), on ? primary() : chip(colors.muted))
      ])
    )
  }

  _channels(content: any): void {
    if (this.ui.irc.state !== 'on') {
      content.appendChild(say("Log in on the step before to see the server's channels."))
      content.appendChild(buttons([button('next', () => this.next(), chip(colors.muted))]))
      return
    }
    content.appendChild(
      say(
        'Channels are public: join only the ones you want. You can message people without joining any.'
      )
    )
    content.appendChild(
      note('ekho leaves any channel the server puts you in, unless you join it here.')
    )
    content.appendChild(label('channels · tap to join or leave'))
    content.appendChild(this.ui.channelChips())
    const joined = this.ui.messenger.contacts.all().filter((c) => c.channel && c.nicks.length > 0)
    content.appendChild(
      buttons([
        button(
          'done · ' + (joined.length === 0 ? 'none' : joined.length) + ' joined',
          () => this.next(),
          primary()
        )
      ])
    )
  }

  // Adding a friend now, phone to phone, if they're next to you.
  _nearby(content: any): void {
    content.appendChild(
      say(
        'Is a friend with ekho next to you? Add each other now, and you can chat over Bluetooth with no internet.'
      )
    )
    content.appendChild(
      buttons([
        button('add in person', () => this.ui.lookNearby(), primary()),
        button('later', () => this.next(), chip(colors.muted))
      ])
    )
  }

  _ready(content: any): void {
    const { setup, radio, irc, messenger } = this.ui
    content.appendChild(say("That's everything. Change it any time in settings."))
    content.appendChild(label('ways to send'))
    if (setup.lora) {
      const name = this.ui.radioInfo.longName
      content.appendChild(
        pathRow(
          'lora',
          (radio.state === 'on' && name ? name : 'not connected yet') +
            ' · radio channels ' +
            (setup.mesh ? 'shown' : 'hidden'),
          radio.state === 'on' ? 'on' : 'off',
          colors.lora
        )
      )
    }
    if (setup.irc) {
      const joined = messenger.contacts.all().filter((c) => c.channel && c.nicks.length > 0)
      content.appendChild(
        pathRow(
          'irc',
          irc.state === 'on'
            ? (messenger.irc?.nick ?? setup.nick) +
                ' on ' +
                setup.server.host +
                ' · ' +
                (joined.length === 0 ? 'no channels' : joined.map((c) => c.id).join(' '))
            : 'not logged in yet',
          irc.state === 'on' ? 'on' : 'off',
          colors.irc
        )
      )
    }
    if (setup.bluetooth) {
      content.appendChild(pathRow('bluetooth', 'phones close by', 'on', colors.ble))
    }
    content.appendChild(
      pathRow('sound', 'short notes, speaker to mic · coming later', 'soon', colors.muted)
    )
    content.appendChild(buttons([button('start messaging', () => this.next(), primary())]))
  }
}

// The radio's channels, shown in the mesh channel or hidden. The radio can't
// yet say which channel a message came on, so it's all of them or none.
export function meshRow(ui: Ui): any {
  return pathRow(
    'mesh',
    ui.setup.mesh
      ? "what anyone in range says on the radio's channels shows in one conversation, mesh"
      : "the radio's channels are hidden: only messages sent to you arrive",
    ui.setup.mesh ? 'shown · tap to hide' : 'hidden · tap to show',
    colors.lora,
    () => ui.toggleMesh()
  )
}

function say(value: string): any {
  return text(value, { color: colors.soft, fontSize: 13, lineHeight: 20 })
}

function note(value: string): any {
  return text(value, { color: colors.muted, fontSize: 12, lineHeight: 17 })
}

function buttons(children: any[]): any {
  return view({ flexDirection: 'row', gap: 8, paddingTop: 8 }, children)
}
