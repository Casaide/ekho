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
  pathRow,
  avatar,
  link,
  input
} from './kit.ts'
import { ProfileForm } from './profile.ts'
import { parse } from '../code.ts'
import { mark } from './echo.ts'

export type Step =
  'welcome' | 'link' | 'you' | 'paths' | 'radio' | 'irc' | 'channels' | 'nearby' | 'ready'

// The first run: what ekho is, how your saved contacts see you, then each
// choice in turn. The paths turned on decide the steps: the radio's, then the
// IRC server and its channels. Private messages over Nostr are on unless
// turned off; no server is suggested and no channel joined unless the user
// picks it. All of it can be skipped and changed later in settings. Or,
// with ekho on another device already, this one links to it instead and
// none of the rest is asked: its paths are that device's.
export default class Onboarding {
  ui: Ui
  root: any
  step: Step

  _header: any
  _name: any
  _count: any
  _body: any
  _profile: ProfileForm
  // The code from the other device, built once so typing survives a redraw.
  _code: any
  // The step to come back to after editing one from the summary.
  _return: Step | null

  constructor(ui: Ui) {
    this.ui = ui
    this.step = 'welcome'
    this._profile = new ProfileForm(ui)
    this._return = null
    this._code = input('code from your other device: xxxxx-xxxxx')
    this._code.returnKeyType = 'go'
    this._code.on('submit', () => this.join())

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
    const profiles = this.ui.profiling !== null && !this.ui.profiling.linked
    return [
      'welcome',
      ...(profiles ? (['you'] as Step[]) : []),
      'paths',
      ...(lora ? (['radio'] as Step[]) : []),
      ...(irc ? (['irc', 'channels'] as Step[]) : []),
      ...(this.ui.setup.bluetooth ? (['nearby'] as Step[]) : []),
      'ready'
    ]
  }

  next(): void {
    if (this.step === 'ready') return this.ui.finishOnboarding()
    if (this._return !== null) return this.goTo(this._return)
    const steps = this.steps()
    this.step = steps[steps.indexOf(this.step) + 1]
    this.ui.render()
  }

  // The step before, or false on the first one.
  back(): boolean {
    if (this.step === 'link') {
      this.goTo('welcome')
      return true
    }
    if (this._return !== null) {
      this.goTo(this._return)
      return true
    }
    const steps = this.steps()
    const at = steps.indexOf(this.step)
    if (at <= 0) return false
    this.step = steps[at - 1]
    this.ui.render()
    return true
  }

  goTo(step: Step): void {
    this._return = step === 'you' && this.step === 'ready' ? 'ready' : null
    this.step = step
    this.ui.render()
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
    detach(this._profile.root)
    detach(this._code)
    clear(content)

    const steps = this.steps()
    const at = steps.indexOf(this.step)
    this._header.style = { display: this.step === 'welcome' ? 'none' : 'flex' }
    this._name.text = this.step
    // Counted between the welcome and the summary.
    this._count.text = this.step === 'ready' || at === -1 ? '' : at + '/' + (steps.length - 2)

    if (this.step === 'welcome') this._welcome(content)
    else if (this.step === 'link') this._link(content)
    else if (this.step === 'you') this._you(content)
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
    if (this.ui.messenger.nostr !== null) {
      content.appendChild(label('private messages are on'))
      content.appendChild(
        note(
          "Messages to people you save who use ekho or Nostr go privately over the internet, through Nostr relays. Turn it off on the next steps if you'd rather not."
        )
      )
    }
    content.appendChild(label('nothing public until you choose'))
    content.appendChild(note('ekho joins no server or channel by itself.'))
    content.appendChild(
      buttons([
        button('set up', () => this.next(), primary()),
        button('view log', () => this.ui.open('log'), chip(colors.muted))
      ])
    )
    content.appendChild(label('ekho on another device already?'))
    content.appendChild(link('link this one to it ›', () => this.goTo('link')))
  }

  // Linking to a device that has ekho set up: its code, typed here. Once
  // linked, setup is done; everything goes through that device.
  _link(content: any): void {
    const { linking } = this.ui
    content.appendChild(
      say(
        'On the device that has ekho set up, open settings, then devices, and tap link a device. Type the code it shows.'
      )
    )
    content.appendChild(
      note('Messages then come and go through that device, by its radio and its other paths.')
    )
    content.appendChild(this._code)
    content.appendChild(
      linking.joining
        ? note('linking… keep ekho open on the other device')
        : buttons([button('link', () => this.join(), primary())])
    )
    if (linking.error !== null) {
      content.appendChild(text(linking.error, { color: colors.failed, fontSize: 12 }))
    }
  }

  join(): void {
    const code = parse(this._code.value)
    if (code === null) {
      this.ui.linking = { ...this.ui.linking, error: 'a code is ten letters and numbers' }
      this.ui.render()
      return
    }
    this._code.value = ''
    this.ui.actions.joinLink(code)
  }

  // How your saved contacts see you: a picture, a name, a line.
  _you(content: any): void {
    content.appendChild(say('How people you save see you. Skip it if you like.'))
    this._profile.render()
    content.appendChild(this._profile.root)
    content.appendChild(
      note('Only people you save see this. Public chats see your nick or radio name.')
    )
    content.appendChild(
      buttons([
        button('next', () => this.saveProfile(), primary()),
        button('skip', () => this.next(), chip(colors.muted))
      ])
    )
  }

  // Saves the profile, if anything was put in, and moves on.
  saveProfile(): void {
    // Something put in, or a saved profile cleared.
    const saved = this.ui.profiling!.profiles.mine !== null
    if ((this._profile.filled || saved) && !this._profile.save()) return
    this.next()
  }

  _paths(content: any): void {
    const { lora, irc } = this.ui.setup
    content.appendChild(say("Turn on what you'll use. ekho picks the best one for each person."))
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
    if (this.ui.messenger.nostr !== null) this._nostr(content)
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
    const { nostr, bluetooth } = this.ui.setup
    if (!lora && !irc && !(nostr && this.ui.messenger.nostr !== null) && !bluetooth) {
      content.appendChild(note('With no path on, nothing can be sent.'))
    }
    content.appendChild(buttons([button('next', () => this.next(), primary())]))
  }

  // Nostr, on from the start: what it is, and what's lost without it.
  _nostr(content: any): void {
    const { nostr, relays, irc } = this.ui.setup
    content.appendChild(
      pathRow(
        'nostr',
        'private messages over the internet' +
          (nostr ? ' · ' + relays.length + (relays.length === 1 ? ' relay' : ' relays') : ''),
        nostr ? 'on' : 'off',
        colors.nostr,
        () => this.ui.actions.setNostr(!nostr)
      )
    )
    if (nostr) {
      content.appendChild(
        note("Relays pass messages on but can't read them. Choose your own in settings.")
      )
      return
    }
    content.appendChild(
      view({ gap: 6, padding: 12, borderWidth: 1, borderColor: colors.irc, borderRadius: 6 }, [
        text('without nostr', { color: colors.irc, fontSize: 12, fontWeight: 'bold' }),
        note('· messages sent to you over nostr wait until you turn it back on'),
        note(
          irc
            ? "· far from your radio, you reach people only over IRC, which isn't private"
            : "· far from your radio, you can't reach people you save"
        ),
        note(
          "· your picture and name reach people you save only when they're close by, with Bluetooth on"
        ),
        link('turn it back on', () => this.ui.actions.setNostr(true))
      ])
    )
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
    const { setup, radio, irc, messenger, profiling } = this.ui
    content.appendChild(say("That's everything. Change any of it in settings."))
    const mine = profiling !== null && !profiling.linked ? profiling.profiles.mine : null
    if (mine !== null && profiling !== null) {
      content.appendChild(label('you'))
      content.appendChild(
        view(
          {
            flexDirection: 'row',
            alignItems: 'center',
            gap: 10,
            padding: 12,
            borderWidth: 1,
            borderColor: colors.line,
            borderRadius: 6
          },
          [
            avatar(this.ui.ownSeed(), 36, { picture: profiling.mine() }),
            view({ flex: 1 }, [
              text(mine.name, { color: colors.text, fontSize: 13 }, 1),
              ...(mine.about ? [text(mine.about, { color: colors.soft, fontSize: 12 }, 1)] : [])
            ]),
            link('edit', () => this.goTo('you'))
          ]
        )
      )
    }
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
    if (messenger.nostr !== null) {
      const n = setup.relays.length
      content.appendChild(
        pathRow(
          'nostr',
          setup.nostr ? 'private · ' + n + (n === 1 ? ' relay' : ' relays') : 'off',
          setup.nostr ? 'on' : 'off',
          colors.nostr
        )
      )
    }
    if (this.ui.nearby !== null) {
      content.appendChild(
        pathRow('bluetooth', 'phones close by', setup.bluetooth ? 'on' : 'off', colors.ble)
      )
    }
    content.appendChild(label('more in settings'))
    content.appendChild(note('places near you, ntfy alerts, themes'))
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
