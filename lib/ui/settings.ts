import { displayName } from '../contacts.ts'
import { LOADING, NOBODY } from './role.ts'
import type { Role } from './role.ts'
import { said } from '../battery.ts'
import type Ui from './index.ts'
import {
  colors,
  view,
  scroll,
  pathRow,
  clear,
  heading,
  label,
  back,
  topBar,
  titled,
  text,
  press
} from './kit.ts'
import { lookPicker } from './look.ts'
import { Echo } from './echo.ts'
import style from './style.ts'
import { says } from './whats-new.ts'
import { statusEcho, toneColor, isLive } from './status.ts'

// What ekho sends and who sees it. Google Play wants it reachable from the
// app as well as from its listing.
export const PRIVACY = 'https://cassidy.casa/ekho/privacy'

// A way to send as a row, led by the logo: all three arcs lit in use, two
// ready, one while loading, none and faded when off. `names`: those in its
// detail.
function way(
  name: string,
  detail: string,
  state: string,
  color: string,
  onpress: () => void,
  names: string[] = []
): any {
  const echo = new Echo(24)
  const lit =
    state === 'in use'
      ? 3
      : state === 'ready' || state === 'on'
        ? 2
        : state === NOBODY || state === LOADING
          ? 1
          : 0
  echo.paint(lit === 0 ? colors.muted : color, lit, {
    dim: lit === 0 ? 0.6 : 1,
    glow: state === 'in use'
  })
  return pathRow(name, detail, state, color, onpress, echo, names)
}

// `‹ ~/settings`, from the button on chats: every path in the order messages try them, each opening its
// own screen; then your devices, what to do with messages, and help.
export default class Settings {
  ui: Ui
  root: any

  _body: any

  constructor(ui: Ui) {
    this.ui = ui
    this._body = scroll({ padding: 18, gap: 10 })
    // Back to chats, the home screen.
    this.root = view({ flex: 1 }, [
      topBar([back(() => this.ui.goBack()), titled(heading('~/', 'settings'))]),
      this._body
    ])
  }

  // How far down it is, to be put back there when it's built again: tried until
  // it moves, as the system has nowhere to scroll to for a moment after. A
  // page that's shorter now stops at its end.
  get at(): number {
    return this._body.contentOffset.y
  }

  set at(y: number) {
    let tries = 20
    const move = () => {
      if (y === 0 || this._body.destroyed) return
      this._body.contentOffset = { y }
      if (this.at === 0 && tries-- > 0) setTimeout(move, 25)
    }
    move()
  }

  render(): void {
    const content = this._body.content
    clear(content)

    // How messages go out now, said once at the top; a tap does the one
    // thing to do about it, if there is one.
    const line = this.ui.overview()
    const tone = toneColor(line)
    const live = isLive(line)
    const echo = statusEcho(line, this.ui.pathsUp(), 44)
    const tile = view({ ...style.panel(), flexDirection: 'row', alignItems: 'center', gap: 16 }, [
      echo,
      view({ flex: 1, gap: 4 }, [
        // Only what's up now can be said to send.
        text(
          style.say(live && line.loading === undefined ? 'sending over ' + line.head : line.head),
          {
            color: tone,
            fontSize: 15,
            fontWeight: 'bold'
          }
        ),
        text(style.say(line.loading ?? line.why), { color: colors.soft, fontSize: 12 }, 2)
      ]),
      ...(line.action === null ? [] : [text('›', { color: colors.accent, fontSize: 16 })])
    ])
    content.appendChild(
      line.action === null
        ? tile
        : press(tile, () => this.ui.open(line.action === 'setup' ? 'setup' : 'radio'))
    )

    // What your contacts see of you.
    const mine = this.ui.profiling?.profiles.mine ?? null
    content.appendChild(label('you'))
    content.appendChild(
      pathRow(
        'profile',
        mine === null ? 'add a picture and name' : mine.name || 'your picture',
        '›',
        colors.text,
        () => this.ui.open('profile'),
        null,
        [mine?.name ?? '']
      )
    )

    // Top to bottom is the order messages try them; the first that's up
    // takes it.
    content.appendChild(label('ways to send · tried top to bottom'))
    for (const row of this._paths()) content.appendChild(row)

    content.appendChild(label('your devices'))
    content.appendChild(
      pathRow(
        'devices',
        this._devices(),
        '›',
        colors.text,
        () => this.ui.open('devices'),
        null,
        this.ui.linking.devices
      )
    )
    // A linked device shows its phone's: that's the one to back up.
    if (this.ui.backups !== null && this.ui.linking.role !== 'linked') {
      content.appendChild(
        pathRow('backup', 'keep a copy, or bring one back', '›', colors.text, () =>
          this.ui.open('backup')
        )
      )
    }

    content.appendChild(label('messages'))
    const translate = this._translate()
    if (translate !== null) {
      content.appendChild(translate)
      const both = this.ui.originals
      content.appendChild(
        pathRow(
          'original',
          'show it above the English',
          both ? 'shown' : 'hidden',
          both ? colors.accent : colors.muted,
          () => this.ui.showOriginals(!both)
        )
      )
    }
    const loads = this.ui.loadLinks
    content.appendChild(
      pathRow(
        'load links',
        loads
          ? 'previews show by themselves. sites see your internet address'
          : 'each waits for your tap',
        loads ? 'on' : 'off',
        loads ? colors.accent : colors.muted,
        () => this.ui.setLoadLinks(!loads)
      )
    )
    content.appendChild(
      pathRow(
        'mesh',
        'radio channel messages',
        this.ui.setup.mesh ? 'shown' : 'hidden',
        colors.lora,
        () => this.ui.open('radio')
      )
    )

    const muted = this.ui.messenger.muted().length
    content.appendChild(
      pathRow(
        'muted',
        "people you don't hear from",
        muted === 0 ? 'nobody' : String(muted),
        colors.muted,
        () => this.ui.open('muted')
      )
    )

    content.appendChild(label('look'))
    content.appendChild(lookPicker(this.ui))
    const icons = this.ui.networkIcons
    content.appendChild(
      pathRow(
        'icons',
        icons
          ? 'the network someone is on, by their name'
          : 'names show as they come, such as lena|mt',
        icons ? 'on' : 'off',
        icons ? colors.accent : colors.muted,
        () => this.ui.setNetworkIcons(!icons),
        null,
        ['lena|mt']
      )
    )

    if (this.ui.developer) {
      content.appendChild(label('developer'))
      content.appendChild(
        pathRow('log', 'connection log', '›', colors.muted, () => this.ui.open('log'))
      )
    }

    content.appendChild(label('about'))
    content.appendChild(
      pathRow('privacy', 'what ekho sends, and who sees it', '›', colors.muted, () =>
        this.ui.actions.openUrl(PRIVACY)
      )
    )

    const out = this.ui.updates?.out ?? null
    if (out !== null || this.ui.updates?.build.notes) {
      content.appendChild(
        pathRow(
          "what's new",
          out === null ? 'in this version' : says(out),
          '›',
          out === null ? colors.muted : colors.accent,
          () => this.ui.open('whats-new')
        )
      )
    }

    // Tapped seven times, it shows or hides developer options.
    content.appendChild(
      press(
        view({ alignItems: 'center', paddingVertical: 16 }, [
          text(
            'ekho ' +
              (this.ui.version ?? 'test build') +
              (this.ui.developer ? ' · developer options on' : ''),
            {
              color: colors.muted,
              fontSize: 11
            }
          )
        ]),
        () => this.ui.tapName()
      )
    )
  }

  // Linked to a phone, one path: the phone, which holds the rest.
  _paths(): any[] {
    const { messenger, linking } = this.ui
    const proxied = this.ui.proxied()
    if (proxied !== null) {
      // What to follow is chosen here as well; the phone follows it.
      const { places, ntfy } = this.ui.setup
      const count = (n: number, one: string, many: string) => n + ' ' + (n === 1 ? one : many)
      return [
        pathRow(
          'phone',
          'messages go through your phone · ' + proxied.state,
          proxied.on ? 'on' : 'off',
          colors.accent,
          () => this.ui.open('devices')
        ),
        pathRow(
          'places',
          places.length === 0
            ? 'public chat by area, with bitchat'
            : count(places.length, 'place', 'places'),
          '›',
          colors.geo,
          () => this.ui.open('places')
        ),
        pathRow(
          'ntfy',
          ntfy.length === 0 ? 'follow a topic' : count(ntfy.length, 'topic', 'topics'),
          '›',
          colors.ntfy,
          () => this.ui.open('ntfy')
        ),
        this._machines()
      ]
    }

    // In the order anypath tries them, each opening its own screen.
    const rows: any[] = []
    // A linked device's IRC (`irc via pi`) is not a path of its own: its
    // messages still go over IRC, so it shows on the IRC row.
    const remote = messenger.paths.carriers.filter(
      (c) => (c as { network?: string }).network === 'irc'
    )
    // Bluetooth needs this device to have it (Android, macOS): elsewhere
    // its logs still replicate, but there's nothing to turn on.
    const bluetooth = this.ui.nearby !== null
    for (const carrier of messenger.paths.list()) {
      if (remote.some((c) => c.name === carrier.name)) continue
      if (carrier.name === 'log' && !bluetooth) continue
      if (carrier.name === 'ntfy-private') continue
      rows.push(this._path(carrier.name, carrier.state, linking.keeper))
    }
    if (this.ui.takesMachines()) rows.push(this._machines())
    return rows
  }

  _machines(): any {
    const n = this.ui.machineContacts().length
    const detail =
      n === 0 ? 'a server or a script can message you' : n + (n === 1 ? ' machine' : ' machines')
    return pathRow('machines', detail, '›', colors.ntfy, () => this.ui.open('machines'))
  }

  _path(name: string, state: string, keeper: string | null): any {
    const role = this.ui.role(name)
    if (name === 'lora') {
      const names = [this.ui.radioInfo.longName ?? '']
      return way('radio', this._radio(), role, colors.lora, () => this.ui.open('radio'), names)
    }
    if (name === 'irc') {
      const { messenger, setup } = this.ui
      const names = [keeper ?? '', setup.server.host, messenger.irc?.nick ?? setup.nick]
      const open = () => this.ui.open('setup')
      return way('irc', this._irc(keeper), this._ircRole(), colors.irc, open, names)
    }
    if (name === 'nostr') {
      const relays = this.ui.setup.relays.length
      const detail = !this.ui.setup.nostr
        ? 'private messages over the internet'
        : relays === 0
          ? 'add a relay to start'
          : relays + (relays === 1 ? ' relay' : ' relays')
      return way('nostr', detail, this.ui.setup.nostr ? role : 'off', colors.nostr, () =>
        this.ui.open('nostr')
      )
    }
    if (name === 'log') {
      const names = this.ui.closeBy().map(displayName)
      const open = () => this.ui.open('bluetooth')
      return way('bluetooth', this._bluetooth(), role, colors.ble, open, names)
    }
    if (name === 'ntfy') {
      const topics = this.ui.setup.ntfy.length
      const detail =
        topics === 0 ? 'follow a topic to start' : topics + (topics === 1 ? ' topic' : ' topics')
      return way('ntfy', detail, role, colors.ntfy, () => this.ui.open('ntfy'))
    }
    if (name === 'geo') {
      const places = this.ui.setup.places.length
      const detail =
        places === 0
          ? 'public chat by area, with bitchat'
          : places + (places === 1 ? ' place' : ' places')
      return way('places', detail, role, colors.geo, () => this.ui.open('places'))
    }
    return pathRow(name, state, role, colors.text)
  }

  // The radio by its name once connected, with how many it hears.
  _radio(): string {
    const { radio, messenger } = this.ui
    if (this.ui.choice.asking) return 'choose your radio'
    if (radio.state === 'off') return 'not connected'
    if (radio.state !== 'on') return radio.detail || radio.state
    const name = this.ui.radioInfo.longName ?? 'connected'
    const { battery } = this.ui
    return (
      name +
      ' · ' +
      messenger.heard.count() +
      ' heard' +
      (battery === null ? '' : ' · battery ' + said(battery))
    )
  }

  // The server and nick, and the always-on device it goes through, if one
  // keeps it.
  _irc(keeper: string | null): string {
    const { irc, messenger, setup } = this.ui
    const via = keeper === null ? '' : 'via ' + keeper + ' · '
    if (irc.state === 'on' || keeper !== null) {
      return via + setup.server.host + ' · as ' + (messenger.irc?.nick ?? setup.nick)
    }
    if (irc.state === 'off' && setup.server.host === '') return via + 'not set up'
    if (irc.state === 'off') return via + 'not logged in'
    return via + (irc.detail || irc.state)
  }

  // Who's close by, or why nobody can be: the phone's Bluetooth off, or
  // ekho not allowed it.
  _bluetooth(): string {
    if (!this.ui.setup.bluetooth) return 'phones close by, no radio or internet'
    const near = this.ui.closeBy()
    if (near.length === 1) return displayName(near[0]) + ' close by'
    if (near.length > 1) return near.length + ' contacts close by'
    const state = this.ui.nearby?.bt.state ?? 'on'
    // Also while the phone's radio is starting up or resetting.
    if (state === 'waiting') return "is your phone's bluetooth on?"
    if (state === 'unauthorized') return 'not allowed in android settings'
    if (state === 'unsupported') return "this device can't"
    if (state === 'starting' || state === 'off') return 'starting'
    return 'none of your contacts close by'
  }

  // In use or ready through this device's IRC or a linked device's.
  _ircRole(): string {
    const roles = this.ui.messenger.paths.carriers
      .filter((c) => c.name === 'irc' || (c as { network?: string }).network === 'irc')
      .map((c) => this.ui.role(c.name))
    const role = ['in use', 'ready', LOADING].find((r) => roles.includes(r as Role)) ?? 'off'
    return role === 'off' && this.ui.setup.server.host === '' ? 'set up ›' : role
  }

  _devices(): string {
    const { linking } = this.ui
    if (linking.role === 'linked') return 'linked to your phone'
    if (linking.devices.length === 0) return 'link a laptop, or an always-on device'
    return linking.devices
      .map((name) => (name === linking.keeper ? 'always-on ' + name : name))
      .join(' · ')
  }

  // Translating messages, on this device: tap to turn on, which fetches the
  // model once, or off.
  _translate(): any {
    const translator = this.ui.translator
    if (translator === null) return null
    const states: Record<string, string> = {
      off: 'off',
      downloading: Math.round(translator.progress * 100) + '%',
      loading: 'loading',
      on: 'on',
      failed: 'failed'
    }
    const detail =
      translator.state === 'failed'
        ? 'failed: ' + translator.error + ' · tap to retry'
        : translator.state === 'off'
          ? 'translate messages · downloads ~30 MB once'
          : translator.state === 'downloading'
            ? 'translate messages · downloading the model'
            : 'translate messages · on this device'
    return pathRow('translate', detail, states[translator.state], colors.accent, () =>
      this.ui.actions.toggleTranslate()
    )
  }
}
