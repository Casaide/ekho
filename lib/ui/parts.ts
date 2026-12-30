import type Ui from './index.ts'
import { low, said } from '../battery.ts'
import {
  colors,
  view,
  text,
  input,
  button,
  chip,
  clear,
  dot,
  spinner,
  status,
  label,
  primary,
  ago,
  pathRow,
  press
} from './kit.ts'
import style from './style.ts'
import { server } from '../setup.ts'
import { NOBODY } from './role.ts'
import { needsCountry } from './radio-setup.ts'
import type { Role } from './role.ts'
import type { Status } from '../messenger.ts'
import type { Found } from '../radio-choice.ts'

// The radio's card: state with a spinner while connecting, what we know of
// the device once it's up, and the one button that fits. Shown on onboarding
// and on the radio screen.
export class DeviceCard {
  ui: Ui
  root: any

  _dot: any
  _title: any
  _role: any
  _state: any
  _wheel: any
  _details: any
  _buttons: any

  constructor(ui: Ui) {
    this.ui = ui

    this._dot = view({})
    this._title = text(style.say('your radio'), {
      color: colors.text,
      fontSize: 16,
      fontWeight: '600',
      flex: 1
    })
    this._role = text('', { color: colors.muted, fontSize: 14 })
    this._state = text('', { color: colors.muted, fontSize: 14 })
    this._wheel = spinner()
    this._details = view({ gap: 6 })
    this._buttons = view({ flexDirection: 'row', flexWrap: 'wrap', gap: 8 })

    this.root = view(
      {
        gap: 10,
        padding: 14,
        borderWidth: 1,
        borderColor: colors.line,
        borderRadius: style.corner.panel,
        backgroundColor: colors.tint
      },
      [
        view({ flexDirection: 'row', alignItems: 'center', gap: 8 }, [
          this._dot,
          this._title,
          this._role
        ]),
        view({ flexDirection: 'row', alignItems: 'center', gap: 8 }, [this._wheel, this._state]),
        this._details,
        this._buttons
      ]
    )
  }

  render(): void {
    const { radio, messenger, choice } = this.ui
    const proxied = this.ui.proxied()
    if (proxied !== null) return this._renderProxied(proxied)
    if (this.ui.choice.asking) return this._renderChoice()

    const info = this.ui.radioInfo
    const on = radio.state === 'on'

    clear(this._dot)
    this._dot.appendChild(dot(on))
    this._title.text =
      on && info.longName ? info.longName : (choice.chosen?.name ?? style.say('your radio'))
    this._roleIs(this.ui.role('lora'))

    const words: Record<string, string> = {
      off: 'not connected',
      connecting: radio.detail || 'connecting',
      on: choice.via === null ? 'connected' : 'connected · ' + choice.via,
      waiting: radio.detail,
      failed: radio.detail
    }
    status(this._state, this._wheel, radio, style.say(words[radio.state]))

    clear(this._details)
    if (on) {
      const battery = this._battery()
      if (battery !== null) this._details.appendChild(battery)
      this._details.appendChild(
        row('its id', (messenger.node ?? '') + (info.shortName ? ' · ' + info.shortName : ''))
      )
      this._details.appendChild(row('radios heard', messenger.heard.count() + ' · last 15m'))
      if (info.region) this._details.appendChild(row('region', info.region + ' · ' + info.preset))
    }

    clear(this._buttons)
    const busy = radio.state === 'connecting' || radio.state === 'waiting'
    if (needsCountry(this.ui)) {
      this._details.appendChild(
        text(style.say("it can't send until you choose your country."), {
          color: colors.text,
          fontSize: 15,
          lineHeight: 21
        })
      )
      const setUp = () => this.ui.setUpRadio('country')
      this._buttons.appendChild(button('set up', setUp, primary()))
    }
    this._buttons.appendChild(
      on
        ? button('disconnect', () => this.ui.actions.disconnectRadio(), chip(colors.muted))
        : busy
          ? button('cancel', () => this.ui.actions.disconnectRadio(), chip(colors.muted))
          : button('connect radio', () => this.ui.actions.connectRadio(), primary())
    )
    if (choice.chosen === null) return
    this._buttons.appendChild(
      button('use another radio', () => this.ui.actions.chooseRadio(), chip(colors.muted))
    )
  }

  // The radios around, to tap the one to use. Nothing is connected
  // meanwhile, as a radio in use can't be found.
  _renderChoice(): void {
    const { radio, choice, actions } = this.ui
    clear(this._dot)
    this._dot.appendChild(dot(false))
    this._title.text = style.say('which radio?')
    this._roleIs('off')
    const none = 'looking… turn your radio on, and disconnect it from the Meshtastic app'
    const looking = choice.found.length === 0 ? none : 'tap yours'
    // Bluetooth off or not allowed: said, as nothing more will turn up.
    const failed = radio.state === 'failed' || radio.state === 'waiting'
    status(this._state, this._wheel, radio, style.say(failed ? radio.detail : looking))

    clear(this._details)
    for (const found of choice.found) this._details.appendChild(this._found(found))

    clear(this._buttons)
    this._buttons.appendChild(button('cancel', () => actions.keepRadio(), chip(colors.muted)))
  }

  _found(found: Found): any {
    const { choice, actions } = this.ui
    const mine = choice.isChosen(found)
    // What a port is called says little, but tells two apart.
    const name = found.via === 'usb' ? found.id.replace('/dev/', '') : found.name
    const how = found.via === 'usb' ? 'plugged in over usb' : 'bluetooth'
    return press(
      view(
        {
          gap: 2,
          paddingHorizontal: 12,
          paddingVertical: 10,
          borderWidth: 1,
          borderColor: mine ? colors.accent : colors.line,
          borderRadius: 4,
          cursor: 'pointer'
        },
        [
          text(name ?? style.say('radio with no name'), { color: colors.text, fontSize: 16 }, 1),
          text(style.say(mine ? how + ' · used last' : how), { color: colors.muted, fontSize: 13 })
        ]
      ),
      () => actions.pickRadio(found)
    )
  }

  // The radio's battery, red when it's low; null when it never said. When it
  // last said only once that's a while ago: it says about every minute.
  _battery(): any {
    const battery = this.ui.battery
    if (battery === null) return null
    const old = Date.now() - battery.at
    return row(
      'battery',
      said(battery) +
        (low(battery) ? ' · charge it soon' : '') +
        (old > STALE ? ' · ' + ago(old) : ''),
      low(battery) ? colors.failed : colors.text
    )
  }

  _roleIs(role: Role): void {
    this._role.text = style.say(role)
    this._role.style = { color: role === 'in use' ? colors.accent : colors.muted, fontSize: 14 }
  }

  // Linked to a phone: its radio, IRC and nodes heard, and nothing to press.
  _renderProxied(proxied: { on: boolean; state: string }): void {
    const status = this.ui.messenger.status()
    clear(this._dot)
    this._dot.appendChild(dot(proxied.on))
    this._title.text = style.say('via your phone')
    const remote = this.ui.messenger.remote
    this._roleIs(remoteRole(remote))
    this._wheel.animating = false
    this._wheel.style = { ...this._wheel.style, display: 'none' }
    this._state.text = style.say(proxied.state)

    clear(this._details)
    if (this.ui.linking.online) {
      this._details.appendChild(
        row('radio', style.say(status.radio ? 'connected' : 'not connected'))
      )
      const battery = this._battery()
      if (status.radio && battery !== null) this._details.appendChild(battery)
      this._details.appendChild(row('irc', style.say(status.irc ? 'connected' : 'not connected')))
      this._details.appendChild(row('radios heard', status.heard + ' · last 15m'))
      this._details.appendChild(
        row('route', style.say(status.route === 'lora' ? 'radio' : status.route))
      )
    }
    clear(this._buttons)
  }
}

// What stops Bluetooth and the button that puts it right, or null while
// nothing does: off in ekho, off on the phone, or not allowed.
export function bluetoothFix(ui: Ui): any {
  const said = ui.setup.bluetooth ? ui.bluetoothProblem() : 'bluetooth is off in ekho'
  if (ui.nearby === null || said === null) return null
  const { setBluetooth, phoneSettings } = ui.actions
  const denied = ui.nearby.radio === 'unauthorized'
  const fix = !ui.setup.bluetooth
    ? () => setBluetooth(true)
    : phoneSettings && (() => phoneSettings(denied ? 'app' : 'bluetooth'))
  return view({ gap: 10 }, [
    text(style.say(said), { color: colors.text, fontSize: 15, lineHeight: 21 }),
    ...(fix ? [button(denied ? 'allow it' : 'turn on bluetooth', fix, primary())] : [])
  ])
}

// What to do about no radio, beside whatever needs one.
export function radioFix(ui: Ui): any {
  const connect = () => {
    ui.open('radio')
    if (ui.radio.state === 'off') ui.actions.connectRadio()
  }
  return button('connect radio', connect, primary())
}

// The same with Nostr off.
export function nostrFix(ui: Ui): any {
  return button('turn on nostr', () => ui.actions.setNostr(true), primary())
}

// After this long, a battery's reading says how old it is.
const STALE = 20 * 60_000

function row(name: string, value: string, color = colors.text): any {
  return view({ flexDirection: 'row' }, [
    text(style.say(name), { color: colors.muted, fontSize: 14, width: 110 }),
    text(value, { color, fontSize: 14, flex: 1 })
  ])
}

// What the phone's radio is doing, in the words `Ui.role` has for ours.
function remoteRole(remote: Status | null): Role {
  if (remote === null || !remote.radio) return 'off'
  if (remote.heard === 0) return NOBODY
  return remote.route === 'lora' ? 'in use' : 'ready'
}

// An IRC login as typed.
type Typed = { host: string; port: string; nick: string; password: string; tls: boolean }

// The IRC login: server, nick and password while logged out, the state, and
// the buttons that fit. Shown on onboarding and on the IRC setup screen. No
// server is filled in until the user names one.
export class IrcForm {
  ui: Ui
  root: any
  host: any
  port: any
  tls: boolean
  nick: any
  password: any
  // What's wrong with what was typed, until it's fixed; '' when nothing.
  problem: string

  _fields: any
  _tls: any
  _state: any
  _wheel: any
  _buttons: any
  _notice: any

  constructor(ui: Ui) {
    this.ui = ui
    const { server, nick, password } = ui.setup

    this.host = input('irc.example.net')
    this.host.value = server.host
    this.port = input('6697')
    this.port.value = String(server.port)
    this.port.style = { ...this.port.style, width: 96 }
    this.tls = server.tls
    this.nick = input('your nick')
    this.nick.value = nick
    this.password = input('kept on this device', {
      secureTextEntry: true
    })
    this.password.value = password
    this.problem = ''

    this._tls = view({ flex: 1 })
    this._fields = view({ gap: 8 }, [
      label('server'),
      this.host,
      view({ flexDirection: 'row', alignItems: 'center', gap: 8 }, [this.port, this._tls]),
      label('nick'),
      this.nick,
      label('password'),
      this.password
    ])
    this._state = text('', { color: colors.muted, fontSize: 14 })
    this._wheel = spinner()
    this._buttons = view({ flexDirection: 'row', gap: 8 })
    this._notice = text('', { color: colors.muted, fontSize: 13 })

    this.root = view({ gap: 10 }, [
      this._fields,
      view({ flexDirection: 'row', alignItems: 'center', gap: 8 }, [this._wheel, this._state]),
      this._buttons,
      this._notice
    ])
  }

  // What's typed, to build it again in another look.
  kept(): Typed {
    const { host, port, nick, password } = this
    return {
      host: host.value,
      port: port.value,
      nick: nick.value,
      password: password.value,
      tls: this.tls
    }
  }

  restore({ host, port, nick, password, tls }: Typed): void {
    this.host.value = host
    this.port.value = port
    this.nick.value = nick
    this.password.value = password
    this.tls = tls
  }

  notice(value: string): void {
    this._notice.text = 'NickServ: ' + value
  }

  render(): void {
    const irc = this.ui.irc
    const nick = this.ui.messenger.irc?.nick ?? ''
    // A linked device holding the nick for us: ours stays off on purpose.
    const via = irc.state === 'off' ? this.ui.ircVia() : null
    const setup = this.ui.setup

    const words: Record<string, string> = {
      off:
        via !== null
          ? 'logged in via ' + via + ' as ' + setup.nick + ' on ' + setup.server.host
          : irc.detail === 'paused'
            ? 'paused in the background'
            : irc.detail || 'not logged in',
      connecting: irc.detail || 'connecting',
      on: 'logged in as ' + nick + ' on ' + this.ui.setup.server.host,
      waiting: irc.detail,
      failed: irc.detail
    }
    const names = [via ?? '', setup.nick, nick, setup.server.host]
    status(this._state, this._wheel, irc, style.say(words[irc.state], names))
    if (this.problem !== '' && irc.state === 'off') {
      this._state.text = style.say(this.problem)
      this._state.style = { ...this._state.style, color: colors.failed }
    }

    // Held by another device, and tried again by itself.
    const held = irc.state === 'off' && irc.detail !== '' && irc.detail !== 'paused'
    const loggedOut = (irc.state === 'off' && via === null && !held) || irc.state === 'failed'
    this._fields.style = { gap: 8, display: loggedOut ? 'flex' : 'none' }

    clear(this._tls)
    this._tls.appendChild(
      pathRow('tls', 'encrypted', this.tls ? 'on' : 'off', colors.soft, () => {
        this.tls = !this.tls
        this.render()
      })
    )

    clear(this._buttons)
    if (loggedOut) {
      this._buttons.appendChild(button('log in', () => this.connect(false), chip(colors.text)))
      this._buttons.appendChild(button('register', () => this.connect(true), chip(colors.irc)))
    } else {
      this._buttons.appendChild(
        button(
          irc.state === 'on' || via !== null ? 'log out' : 'cancel',
          () => this.ui.actions.logOutIrc(),
          chip(colors.muted)
        )
      )
    }
  }

  // Log in, or register the nick first, with what's typed; or say what's
  // missing.
  connect(register: boolean): void {
    const chosen = server(this.host.value, Number(this.port.value.trim()), this.tls)
    const nick = this.nick.value.trim()
    this.problem =
      chosen === null
        ? 'enter a server, such as irc.example.net, and its port'
        : nick === ''
          ? 'enter a nick'
          : ''
    if (this.problem !== '') return this.render()

    this.ui.actions.connectIrc({
      server: chosen!,
      nick,
      password: this.password.value,
      register
    })
  }
}
