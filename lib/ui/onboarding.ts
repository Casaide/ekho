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
  back,
  pathRow,
  link,
  press,
  phones,
  input
} from './kit.ts'
import { ProfileForm } from './profile.ts'
import { RestoreForm } from './backup.ts'
import { parse } from '../code.ts'
import { mark } from './echo.ts'
import { lookPicker } from './look.ts'
import style from './style.ts'

export type Step =
  'welcome' | 'look' | 'link' | 'restore' | 'you' | 'ways' | 'radio' | 'irc' | 'channels' | 'nearby'

interface Kept {
  step: Step
  profile: ReturnType<ProfileForm['kept']>
  code: string
  // A backup's passphrase.
  words: string
}

// The first run, kept short: what ekho is, how it looks, the ways to reach
// people on one page, you, then adding a friend close by. You come after the ways, as the
// radio or IRC may already have a name for you. Nostr and Bluetooth are on, as
// they need nothing set up; the radio and IRC are off, each set up from the
// ways page on a step of its own that comes back to it. No server is
// suggested and no channel joined unless the user picks it. Every step can
// be skipped, the whole of it too, and changed later in settings. Or, with
// ekho on another device already, this one links to it instead and none of
// the rest is asked: its paths are that device's. A backup brought back leaves
// nothing to ask either.
export default class Onboarding {
  ui: Ui
  root: any
  step: Step

  _header: any
  _count: any
  _skip: any
  _body: any
  _profile: ProfileForm
  // The code from the other device, built once so typing survives a redraw.
  _code: any
  _restore: RestoreForm
  // What the restore step shows, while it's on it.
  _shown: string | null

  constructor(ui: Ui) {
    this.ui = ui
    this.step = 'welcome'
    this._profile = new ProfileForm(ui, { short: true })
    this._restore = new RestoreForm(ui, { first: true })
    this._shown = null
    this._code = input('code from your other device: xxxxx-xxxxx')
    this._code.returnKeyType = 'go'
    this._code.on('submit', () => this.join())

    this._count = text('', { color: colors.muted, fontSize: 12, flex: 1, textAlign: 'center' })
    this._skip = link('skip', () => this.next())
    this._header = view(
      {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 10,
        paddingHorizontal: 18,
        paddingVertical: 12
      },
      [back(() => this.back()), this._count, this._skip]
    )
    this._body = scroll({ paddingHorizontal: 28, paddingVertical: 20, gap: 14 })
    this.root = view({ flex: 1 }, [this._header, this._body, this._profile.pick.root])
  }

  // The pages, in order: the radio's and IRC's steps open from the ways page
  // and aren't among them.
  steps(): Step[] {
    const profiles = this.ui.profiling !== null && !this.ui.profiling.linked
    return [
      'welcome',
      'look',
      'ways',
      // After the radio and IRC, which may already have a name for you.
      ...(profiles ? (['you'] as Step[]) : []),
      // Kept while on it, so Bluetooth refused there still lets it finish.
      ...(this.ui.nearby !== null && (this.ui.setup.bluetooth || this.step === 'nearby')
        ? (['nearby'] as Step[])
        : [])
    ]
  }

  next(): void {
    if (this._within()) return this.goTo('ways')
    const steps = this.steps()
    const at = steps.indexOf(this.step)
    if (at === steps.length - 1) return this.ui.finishOnboarding()
    this.goTo(steps[at + 1])
  }

  // The step before, or false on the first one.
  back(): boolean {
    // Choosing a picture's square: back to the step.
    if (this._profile.pick.cropping) {
      this._profile.pick.cancel()
      return true
    }
    if (this.step === 'link' || this.step === 'restore') {
      this.goTo('welcome')
      return true
    }
    if (this.step === 'channels') {
      this.goTo('irc')
      return true
    }
    if (this._within()) {
      this.goTo('ways')
      return true
    }
    const steps = this.steps()
    const at = steps.indexOf(this.step)
    if (at <= 0) return false
    this.goTo(steps[at - 1])
    return true
  }

  // Where it is and what's been put in, to build it again in another look.
  kept(): Kept {
    return {
      step: this.step,
      profile: this._profile.kept(),
      code: this._code.value,
      words: this._restore.kept()
    }
  }

  restore({ step, profile, code, words }: Kept): void {
    this.step = step
    this._profile.restore(profile)
    this._code.value = code
    this._restore.fill(words)
  }

  goTo(step: Step): void {
    this.step = step
    this.ui.render()
  }

  // Straight to chats, everything left as it is.
  skipAll(): void {
    this.ui.finishOnboarding()
  }

  // The radio or IRC turned on and its step opened, from the ways page.
  setUp(name: 'lora' | 'irc'): void {
    const { lora, irc } = this.ui.setup
    this.ui.actions.setPaths({ lora: lora || name === 'lora', irc: irc || name === 'irc' })
    this.goTo(name === 'lora' ? 'radio' : 'irc')
  }

  // The radio or IRC off again: nothing of it runs.
  turnOff(name: 'lora' | 'irc'): void {
    const { lora, irc } = this.ui.setup
    this.ui.actions.setPaths({ lora: lora && name !== 'lora', irc: irc && name !== 'irc' })
    this.goTo('ways')
  }

  // Whether the step is the radio's or IRC's, opened from the ways page.
  _within(): boolean {
    return this.step === 'radio' || this.step === 'irc' || this.step === 'channels'
  }

  render(): void {
    const content = this._body.content
    // Nothing new: left alone, so typing the passphrase isn't cut short.
    const shown = this.step === 'restore' ? this.ui.backups!.shown : null
    if (shown !== null && shown === this._shown) return
    this._shown = shown
    detach(this.ui.device.root)
    detach(this.ui.form.root)
    detach(this._profile.root)
    detach(this._code)
    detach(this._restore.root)
    clear(content)
    if (this._profile.pick.show(this._body)) return

    const steps: Step[] = this.steps().filter((s) => s !== 'welcome')
    const at = steps.indexOf(this.step)
    this._header.style = {
      ...this._header.style,
      display: this.step === 'welcome' ? 'none' : 'flex'
    }
    this._count.text = at < 0 ? '' : at + 1 + ' of ' + steps.length
    this._skip.style = {
      ...this._skip.style,
      display: this._within() || this.step === 'link' || this.step === 'restore' ? 'none' : 'flex'
    }

    if (this.step === 'welcome') this._welcome(content)
    else if (this.step === 'look') this._look(content)
    else if (this.step === 'link') this._link(content)
    else if (this.step === 'restore') this._bringBack(content)
    else if (this.step === 'you') this._you(content)
    else if (this.step === 'ways') this._ways(content)
    else if (this.step === 'radio') this._radio(content)
    else if (this.step === 'irc') this._irc(content)
    else if (this.step === 'channels') this._channels(content)
    else this._nearby(content)
  }

  _welcome(content: any): void {
    content.appendChild(view({ height: 120 }))
    content.appendChild(view({ flexDirection: 'row' }, [mark(48)]))
    content.appendChild(text('ekho', { color: colors.text, fontSize: 30, fontWeight: 'bold' }))
    content.appendChild(
      big('Message people, not networks. Radio, internet or Bluetooth: ekho finds the way.')
    )
    content.appendChild(view({ height: 60 }))
    content.appendChild(wide(button('get started', () => this.next(), primary())))
    content.appendChild(wide(button('skip setup', () => this.skipAll(), chip(colors.muted))))
    content.appendChild(view({ height: 10 }))
    content.appendChild(note('ekho on another device already?', 'center'))
    content.appendChild(
      view({ flexDirection: 'row', justifyContent: 'center' }, [
        link('link this one to it ›', () => this.goTo('link'))
      ])
    )
    if (this.ui.backups?.picks !== true) return
    content.appendChild(note('have a backup?', 'center'))
    content.appendChild(
      view({ flexDirection: 'row', justifyContent: 'center' }, [
        link('restore it ›', () => this.goTo('restore'))
      ])
    )
  }

  // The look and the colour, each put on as it's tapped.
  _look(content: any): void {
    content.appendChild(title('how should ekho look?'))
    content.appendChild(lookPicker(this.ui))
    content.appendChild(note('You can change this later in settings.'))
    content.appendChild(view({ height: 10 }))
    content.appendChild(wide(button('next', () => this.next(), primary())))
  }

  // Everything as it was on another phone, or before ekho was removed: none
  // of the rest is asked.
  _bringBack(content: any): void {
    content.appendChild(title('restore a backup'))
    this._restore.render(this.ui.backups!)
    content.appendChild(this._restore.root)
  }

  // Linking to a device that has ekho set up: its code, typed here. Once
  // linked, setup is done; everything goes through that device.
  _link(content: any): void {
    const { linking } = this.ui
    content.appendChild(title('link to your other device'))
    content.appendChild(
      big('On the device that has ekho, open settings, devices, link a device. Type its code here.')
    )
    content.appendChild(this._code)
    content.appendChild(
      linking.joining
        ? note('linking… keep ekho open on the other device')
        : wide(button('link', () => this.join(), primary()))
    )
    if (linking.error !== null) {
      content.appendChild(text(linking.error, { color: colors.failed, fontSize: 12 }))
    }
    content.appendChild(note('Messages then come and go through that device, on all its paths.'))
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

  // How your saved contacts and private channels see you: a picture and a name.
  _you(content: any): void {
    content.appendChild(title('you'))
    this._profile.render()
    content.appendChild(this._profile.root)
    content.appendChild(
      note('Only people you save, and people in your private channels, see this.', 'center')
    )
    content.appendChild(wide(button('next', () => this.saveProfile(), primary())))
  }

  // Saves the profile, if anything was put in, and moves on.
  saveProfile(): void {
    // Something put in, or a saved profile cleared.
    const saved = this.ui.profiling!.profiles.mine !== null
    if ((this._profile.filled || saved) && !this._profile.save()) return
    this.next()
  }

  // Every way to reach people on one page: those that need nothing set up
  // switch on and off; the radio and IRC open their own step.
  _ways(content: any): void {
    const { setup, messenger, nearby } = this.ui
    content.appendChild(title('ways to reach people'))
    if (messenger.nostr !== null) {
      content.appendChild(
        toggle('internet', 'private messages · nostr', colors.nostr, setup.nostr, () =>
          this.ui.actions.setNostr(!setup.nostr)
        )
      )
      content.appendChild(
        note(
          setup.nostr
            ? 'Relays pass messages on. They see your internet address, not what you say.'
            : "Off: messages sent to you over nostr wait until it's back on."
        )
      )
    }
    if (nearby !== null) {
      content.appendChild(
        toggle('bluetooth', 'phones close by, no internet', colors.ble, setup.bluetooth, () =>
          this.ui.actions.setBluetooth(!setup.bluetooth)
        )
      )
      const problem = this.ui.bluetoothProblem()
      if (problem !== null) content.appendChild(note(problem + '. Turn it on to use it.'))
    }

    content.appendChild(label('if you have them'))
    const radio = this.ui.radioInfo.longName
    content.appendChild(
      setUp(
        'lora radio',
        setup.lora
          ? this.ui.radio.state === 'on' && radio
            ? radio
            : 'not connected yet'
          : 'a Meshtastic radio · off',
        colors.lora,
        setup.lora,
        () => this.setUp('lora'),
        [radio ?? '']
      )
    )
    content.appendChild(
      setUp(
        'irc',
        setup.irc
          ? this.ui.irc.state === 'on'
            ? setup.nick + ' on ' + setup.server.host
            : 'not logged in yet'
          : 'a server you choose · off',
        colors.irc,
        setup.irc,
        () => this.setUp('irc'),
        [setup.nick, setup.server.host]
      )
    )
    content.appendChild(view({ height: 10 }))
    content.appendChild(wide(button('next', () => this.next(), primary())))
  }

  _radio(content: any): void {
    const on = this.ui.radio.state === 'on'
    content.appendChild(title('lora radio'))
    content.appendChild(
      note('Disconnect it from the Meshtastic app first: it pairs with one phone at a time.')
    )
    content.appendChild(this.ui.device.root)
    content.appendChild(label('channels on the radio · tap to show or hide'))
    content.appendChild(meshRow(this.ui))
    content.appendChild(
      wide(button('done', () => this.next(), on ? primary() : chip(colors.muted)))
    )
    content.appendChild(wide(button('turn off', () => this.turnOff('lora'), chip(colors.muted))))
  }

  _irc(content: any): void {
    const on = this.ui.irc.state === 'on'
    content.appendChild(title('irc'))
    content.appendChild(this.ui.form.root)
    content.appendChild(
      wide(
        button(
          on ? 'next' : 'done',
          () => (on ? this.goTo('channels') : this.next()),
          on ? primary() : chip(colors.muted)
        )
      )
    )
    content.appendChild(wide(button('turn off', () => this.turnOff('irc'), chip(colors.muted))))
  }

  _channels(content: any): void {
    content.appendChild(title('channels'))
    content.appendChild(note('Public. Join only the ones you want; you can skip this.'))
    content.appendChild(this.ui.channelChips())
    const joined = this.ui.messenger.contacts.all().filter((c) => c.channel && c.nicks.length > 0)
    content.appendChild(
      wide(
        button(
          'done · ' + (joined.length === 0 ? 'none' : joined.length) + ' joined',
          () => this.next(),
          primary()
        )
      )
    )
  }

  // Adding a friend now, phone to phone, if they're next to you.
  _nearby(content: any): void {
    content.appendChild(view({ height: 60 }))
    content.appendChild(phones())
    content.appendChild(title('add a friend', 'center'))
    content.appendChild(big('Both open ekho and tap add. Check the three words match.', 'center'))
    content.appendChild(view({ height: 40 }))
    content.appendChild(wide(button('add someone', () => this.ui.lookNearby(), primary())))
    content.appendChild(wide(button('later', () => this.next(), chip(colors.muted))))
  }
}

// The radio's channels, shown or hidden. Each can be hidden on its own later.
export function meshRow(ui: Ui): any {
  return pathRow(
    'mesh',
    ui.setup.mesh
      ? "what anyone in range says on the radio's channels shows, a chat for each"
      : "the radio's channels are hidden: only messages sent to you arrive",
    ui.setup.mesh ? 'shown · tap to hide' : 'hidden · tap to show',
    colors.lora,
    () => ui.toggleMesh()
  )
}

function title(value: string, align = 'left'): any {
  return text(style.say(value), {
    color: colors.text,
    fontSize: 24,
    fontWeight: 'bold',
    textAlign: align
  })
}

function big(value: string, align = 'left'): any {
  return text(value, { color: colors.soft, fontSize: 15, lineHeight: 22, textAlign: align })
}

function note(value: string, align = 'left'): any {
  return text(value, { color: colors.muted, fontSize: 12, lineHeight: 17, textAlign: align })
}

function wide(child: any): any {
  return view({ alignSelf: 'stretch', alignItems: 'stretch' }, [child])
}

// A way to reach people that needs nothing set up: its name, what it is,
// and on or off.
function toggle(name: string, what: string, color: string, on: boolean, flip: () => void): any {
  return press(
    row(
      name,
      what,
      color,
      text(style.say(on ? 'on' : 'off'), { color: on ? colors.accent : colors.muted })
    ),
    flip
  )
}

// A way that needs setting up: off, "set up ›"; on, how it's doing.
function setUp(
  name: string,
  what: string,
  color: string,
  on: boolean,
  open: () => void,
  names: string[]
): any {
  return press(
    row(
      name,
      what,
      color,
      text(style.say(on ? 'on ›' : 'set up ›'), {
        color: on ? colors.accent : colors.text,
        fontSize: 14
      }),
      names
    ),
    open
  )
}

function row(name: string, what: string, color: string, end: any, names: string[] = []): any {
  return view({ cursor: 'pointer' }, [
    view({ flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 14 }, [
      view({ flex: 1, gap: 2 }, [
        text(style.say(name), { color, fontSize: 15, fontWeight: 'bold' }),
        text(style.say(what, names), { color: colors.muted, fontSize: 12 }, 1)
      ]),
      end
    ]),
    view({ height: 1, backgroundColor: colors.faint })
  ])
}
