import { displayName } from '../contacts.ts'
import { LOADING, NOBODY } from './role.ts'
import type { Role } from './role.ts'
import { said } from '../battery.ts'
import { find } from '../theme.ts'
import type Ui from './index.ts'
import type { Page } from './index.ts'
import {
  ago,
  colors,
  view,
  scroll,
  pathRow,
  avatar,
  section,
  group,
  clear,
  heading,
  back,
  topBar,
  titled,
  text,
  press
} from './kit.ts'
import { Echo } from './echo.ts'
import { size } from '../sizes.ts'
import type Storage from '../storage.ts'
import style from './style.ts'
import { says } from './whats-new.ts'
import { statusEcho, toneColor, isLive } from './status.ts'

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
// own screen; then the rest, each a screen too.
export default class Settings {
  ui: Ui
  root: any

  _body: any
  // Where it's to be put back to, until it is.
  _to: number | null

  constructor(ui: Ui) {
    this.ui = ui
    this._to = null
    this._body = scroll({ padding: 18, gap: 10 })
    // Back to chats, the home screen.
    this.root = view({ flex: 1 }, [
      topBar([back(() => this.ui.goBack()), titled(heading('~/', 'settings'))]),
      this._body
    ])
  }

  // How far down it is, to be put back there once it's built again and shown.
  get at(): number {
    return this._to ?? this._body.contentOffset.y
  }

  set at(y: number) {
    this._to = y === 0 ? null : y
  }

  // Tried until it moves, as the system has nowhere to scroll to for a moment
  // after it's shown. A page that's shorter now stops at its end.
  _move(tries = 20): void {
    if (this._to === null || this._body.destroyed) return
    this._body.contentOffset = { y: this._to }
    if (this._body.contentOffset.y === 0 && tries > 0) {
      setTimeout(() => this._move(tries - 1), 25)
    } else this._to = null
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
    const profiling = this.ui.profiling
    const mine = profiling?.profiles.mine ?? null
    content.appendChild(
      group([
        pathRow(
          'profile',
          mine === null ? 'add a picture and name' : mine.name || 'your picture',
          '›',
          colors.text,
          () => this.ui.open('profile'),
          avatar(this.ui.ownSeed(), 38, {
            picture: profiling?.mine() ?? null
          }),
          [mine?.name ?? '']
        )
      ])
    )

    // Top to bottom is the order messages try them; the first that's up
    // takes it.
    const proxied = this.ui.proxied() !== null
    content.appendChild(
      section(
        'ways to send',
        proxied ? null : 'tried in this order. the first that reaches someone is used'
      )
    )
    content.appendChild(group(this._paths()))

    content.appendChild(section('more'))
    content.appendChild(group(this._more()))
    this._move()
  }

  // Everything else, each on a screen of its own.
  _more(): any[] {
    const to = (page: Page, detail: string, names: string[] = []) =>
      pathRow(page, detail, '›', colors.text, () => this.ui.open(page), null, names)
    const { linking } = this.ui
    const theme = find(this.ui.theme)
    const out = this.ui.updates?.out ?? null
    return [
      ...(this.ui.proxied() !== null || this.ui.takesMachines()
        ? [to('machines', this._machines())]
        : []),
      to('devices', this._devices(), linking.devices),
      // A linked device shows its phone's: that's the one to back up.
      ...(this.ui.backups !== null && linking.role !== 'linked'
        ? [to('backup', this._backup())]
        : []),
      ...(this.ui.storage === null ? [] : [this._storage(this.ui.storage)]),
      to(
        'messages',
        this.ui.translator === null
          ? "older ones, links, and people you've muted"
          : "translation, older ones, links, and people you've muted"
      ),
      to('look', this.ui.look + ', ' + theme.label),
      to(
        'about',
        out === null ? 'ekho ' + (this.ui.version ?? 'test build') + ' · privacy' : says(out)
      )
    ]
  }

  _backup(): string {
    const newest = this.ui.backupFolder?.newest ?? null
    if (newest === null) return 'keep a copy, or bring one back'
    return 'last one ' + ago(Math.max(0, Date.now() - newest))
  }

  _storage({ sizes }: Storage): any {
    const detail = sizes === null ? 'what ekho takes on this device' : size(sizes.total)
    return pathRow('storage', detail, '›', colors.text, () => this.ui.showStorage())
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
        )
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
    // there's nothing to turn on, only contacts connected to directly.
    const bluetooth = this.ui.nearby !== null
    for (const carrier of messenger.paths.list()) {
      if (remote.some((c) => c.name === carrier.name)) continue
      if (carrier.name === 'log' && !bluetooth && messenger.across.size === 0) continue
      if (carrier.name === 'ntfy-private') continue
      if (carrier.name === 'bitchat' && this.ui.bitchat === null) continue
      rows.push(this._path(carrier.name, carrier.state, linking.keeper))
    }
    return rows
  }

  _machines(): string {
    const n = this.ui.machineContacts().length
    if (n === 0) return 'a server or a script can message you'
    return n + (n === 1 ? ' machine' : ' machines')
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
      // Both carry the conversations kept with a contact, so they're one way.
      const { contacts, across } = this.ui.messenger
      const direct = [...across].map((id) => contacts.get(id)).filter((c) => c !== null)
      const names = [...this.ui.closeBy(), ...direct].map(displayName)
      const near = this.ui.closeBy().length > 0
      const reach =
        direct.length === 0
          ? this._bluetooth()
          : (near || this.ui.bluetoothProblem() !== null ? this._bluetooth() + ' · ' : '') +
            (direct.length === 1 ? displayName(direct[0]) : direct.length + ' contacts') +
            ' connected directly'
      const open = () => this.ui.open('bluetooth')
      const state = direct.length === 0 ? role : 'in use'
      const called = this.ui.nearby === null ? 'direct' : 'bluetooth and direct'
      return way(called, reach, state, colors.ble, open, names)
    }
    if (name === 'bitchat') {
      return way('bitchat', this._bitchat(), role, colors.geo, () => this.ui.open('bitchat'))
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
    if (irc.state === 'off') return via + (irc.detail || 'not logged in')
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

  _bitchat(): string {
    if (!this.ui.setup.bitchat) return 'chat with everyone close by'
    const near = this.ui.bitchat?.people().length ?? 0
    if (near > 0) return near + (near === 1 ? ' person' : ' people') + ' close by'
    return this.ui.bitchatProblem() ?? 'nobody close by'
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
}
