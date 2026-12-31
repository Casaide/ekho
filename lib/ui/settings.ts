import { displayName } from '../contacts.ts'
import { low, said } from '../battery.ts'
import { find } from '../theme.ts'
import type Ui from './index.ts'
import type { Page } from './index.ts'
import {
  FACE,
  ago,
  avatar,
  back,
  clear,
  colors,
  heading,
  label,
  press,
  scroll,
  text,
  tile,
  titled,
  view,
  ruled
} from './kit.ts'
import Banner from './banner.ts'
import { chevron } from './icons.ts'
import { toggle } from './toggle.ts'
import { PAPERS } from '../cards/traits.ts'
import type { Drawn } from '../cards/icons.ts'
import { size } from '../sizes.ts'
import type Storage from '../storage.ts'
import style from './style.ts'
import { says } from './whats-new.ts'
import {
  bitchatSays,
  directly,
  ircRole,
  ircSays,
  linkedSays,
  nostrSays,
  radioSays
} from './paths.ts'

const FOLLOWED = ['places', 'alerts']

// The colours of each one's square, by its place among the papers.
const PAPER: Record<string, number> = {
  bluetooth: 11,
  bitchat: 14,
  radio: 0,
  internet: 13,
  irc: 3,
  places: 6,
  alerts: 10,
  machines: 4,
  devices: 2,
  backup: 8,
  storage: 9,
  messages: 5,
  day: 7,
  about: 15
}

interface Row {
  // Its name, and what it's drawn as.
  name: string
  icon: Drawn
  paper: number
  detail: string
  page: () => void
  // Null where there's nothing to turn on or off.
  on?: boolean | null
  flip?: () => void
  // Those in what it says, as they are.
  names?: string[]
}

// One of ekho's own things: a coloured square, its name and how it is. The row
// opens its page; a switch at its end turns it on or off there and then.
function row({ name, icon, paper, detail, page, on = null, flip, names = [] }: Row): any {
  const words = view(
    {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 14,
      paddingLeft: 18,
      paddingVertical: 7,
      cursor: 'pointer'
    },
    [
      tile(icon, PAPERS[paper], FACE, FACE),
      view({ flex: 1, gap: 2 }, [
        text(style.say(name), { color: colors.text, fontSize: 17 }, 1),
        ...(detail === ''
          ? []
          : [text(style.say(detail, names), { color: colors.muted, fontSize: 14 }, 2)])
      ])
    ]
  )
  const end =
    on === null || flip === undefined
      ? press(view({ paddingHorizontal: 18 }, [chevron(colors.muted)]), page)
      : press(view({ paddingHorizontal: 18, paddingVertical: 18 }, [toggle(on)]), flip)
  const node = ruled(
    view({ flexDirection: 'row', alignItems: 'center' }, [press(words, page), end])
  )
  node.state = on
  return node
}

// Settings: you, every way your messages go in the order they're tried, what you
// follow, then the rest, each opening a page of its own.
export default class Settings {
  ui: Ui
  root: any

  _body: any
  _banner: Banner
  // Where it's to be put back to, until it is.
  _to: number | null

  constructor(ui: Ui) {
    this.ui = ui
    this._to = null
    this._body = scroll({ paddingBottom: 24 })
    // Back to chats, the home screen.
    this._banner = new Banner([back(() => this.ui.goBack()), titled(heading('settings'))])
    this.root = view({ flex: 1 }, [this._banner.root, this._body])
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

    this._banner.wear(this.ui.ownSeed(), this.ui.compact ? this.ui.width : 320, false, 1, true)

    // What your contacts see of you.
    const profiling = this.ui.profiling
    const mine = profiling?.profiles.mine ?? null
    content.appendChild(this._you(mine, profiling?.mine() ?? null))

    // Top to bottom is the order messages try them; the first that's up
    // takes it.
    const proxied = this.ui.proxied() !== null
    const ways = this._paths()
    const lists = proxied ? ways.slice(1) : ways.filter(({ name }) => FOLLOWED.includes(name))
    const sends = ways.filter((one) => !lists.includes(one))
    this._list(proxied ? 'how your messages go' : 'how your messages go, in order', sends)
    this._list('what you follow', lists)
    this._list('ekho', this._more())
    this._move()
  }

  _list(name: string, rows: Row[]): void {
    if (rows.length === 0) return
    const over = view({ paddingHorizontal: 18, paddingTop: 12, paddingBottom: 6 }, [label(name)])
    this._body.content.appendChild(over)
    for (const one of rows) this._body.content.appendChild(row(one))
  }

  // Your card, as those you saved have it.
  _you(mine: { name: string; about?: string } | null, picture: string | null): any {
    const name = mine?.name ?? ''
    return press(
      ruled(
        view(
          {
            flexDirection: 'row',
            alignItems: 'center',
            gap: 14,
            paddingLeft: 18,
            paddingVertical: 8,
            cursor: 'pointer'
          },
          [
            avatar(this.ui.ownSeed(), FACE, { picture }),
            view({ flex: 1, gap: 2 }, [
              name === ''
                ? text(style.say('your card'), {
                    color: colors.text,
                    fontSize: 17,
                    fontWeight: '600'
                  })
                : text(name, { color: colors.text, fontSize: 17, fontWeight: '600' }, 1),
              text(
                mine?.about || style.say('add a photo and a few words'),
                { color: colors.muted, fontSize: 14 },
                1
              )
            ]),
            view({ paddingHorizontal: 18 }, [chevron(colors.muted)])
          ]
        )
      ),
      () => this.ui.open('profile')
    )
  }

  // Everything else, each on a screen of its own.
  _more(): Row[] {
    const { ui } = this
    const to = (
      name: string,
      icon: Drawn,
      page: Page,
      detail: string,
      names: string[] = []
    ): Row => ({
      name,
      icon,
      paper: PAPER[page] ?? PAPER.about,
      detail,
      names,
      page: () => ui.open(page)
    })
    const { linking } = ui
    const out = ui.updates?.out ?? null
    return [
      ...(ui.proxied() !== null || ui.takesMachines()
        ? [to('machines', 'machines', 'machines', this._machines())]
        : []),
      to('devices', 'devices', 'devices', this._devices(), linking.devices),
      // A linked device shows its phone's: that's the one to back up.
      ...(ui.backups !== null && linking.role !== 'linked'
        ? [to('backup', 'backup', 'backup', this._backup())]
        : []),
      ...(ui.storage === null ? [] : [this._storage(ui.storage)]),
      to('messages', 'messages', 'messages', ''),
      ...(ui.streets === null ? [] : [this._streets()]),
      {
        ...to('day and night', 'night', 'look', find(ui.theme).label),
        paper: PAPER.day
      },
      to(
        'about',
        'about',
        'about',
        out === null ? 'ekho ' + (ui.version ?? 'test build') : says(out)
      )
    ]
  }

  _backup(): string {
    const newest = this.ui.backupFolder?.newest ?? null
    if (newest === null) return 'keep a copy, or bring one back'
    return 'last one ' + ago(Math.max(0, Date.now() - newest))
  }

  // The map's streets, which come from a server that sees who asks.
  _streets(): Row {
    const { streets } = this.ui.setup
    const flip = () => this.ui.actions.setStreets(!streets)
    return {
      name: 'street map',
      icon: 'map',
      paper: PAPER.places,
      detail: streets ? 'its server sees your IP address' : 'only the map inside ekho',
      page: flip,
      on: streets,
      flip
    }
  }

  _storage({ sizes }: Storage): Row {
    const detail = sizes === null ? 'what ekho takes on this device' : size(sizes.total)
    const page = () => this.ui.showStorage()
    return { name: 'storage', icon: 'storage', paper: PAPER.storage, detail, page }
  }

  // Linked to a phone, one path: the phone, which holds the rest.
  _paths(): Row[] {
    const { messenger, linking } = this.ui
    const proxied = this.ui.proxied()
    if (proxied !== null) {
      // What to follow is chosen here as well; the phone follows it.
      const { places, ntfy } = this.ui.setup
      const count = (n: number, one: string, many: string) => n + ' ' + (n === 1 ? one : many)
      return [
        {
          name: 'phone',
          icon: 'devices',
          paper: PAPER.devices,
          detail:
            'through your phone · ' +
            proxied.state +
            (low(this.ui.battery) ? ' · radio battery ' + said(this.ui.battery!) : ''),
          page: () => this.ui.open('devices')
        },
        {
          name: 'irc',
          icon: 'irc',
          paper: PAPER.irc,
          detail: count(this.ui.ircChannels().length, 'channel', 'channels'),
          page: () => this.ui.open('setup')
        },
        this._places(places.length === 0 ? '' : count(places.length, 'place', 'places')),
        this._alerts(ntfy.length === 0 ? '' : count(ntfy.length, 'topic', 'topics'))
      ]
    }

    // In the order anypath tries them, each opening its own screen.
    const rows: Row[] = []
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
      const row = this._path(carrier.name, linking.keeper)
      if (row !== null) rows.push(row)
    }
    return rows
  }

  _machines(): string {
    const n = this.ui.machineContacts().length
    if (n === 0) return ''
    return n + (n === 1 ? ' machine' : ' machines')
  }

  _places(detail: string): Row {
    const page = () => this.ui.open('places')
    return { name: 'places', icon: 'map', paper: PAPER.places, detail, page }
  }

  _alerts(detail: string): Row {
    const page = () => this.ui.open('ntfy')
    return { name: 'alerts', icon: 'alerts', paper: PAPER.alerts, detail, page }
  }

  _path(name: string, keeper: string | null): Row | null {
    const { ui } = this
    const { actions, messenger, setup } = ui
    if (name === 'lora') {
      const on = ui.radio.wanted || ui.radio.state === 'on'
      return {
        name: 'radio',
        icon: 'radio',
        paper: PAPER.radio,
        detail: radioSays(ui),
        names: [ui.radioInfo.longName ?? ''],
        page: () => ui.open('radio'),
        on,
        flip: () => (on ? actions.disconnectRadio() : actions.connectRadio())
      }
    }
    if (name === 'irc') {
      const { server, nick, password } = setup
      const on = ui.irc.wanted || ircRole(ui) !== 'off'
      return {
        name: 'irc',
        icon: 'irc',
        paper: PAPER.irc,
        detail: ircSays(ui, keeper),
        names: [keeper ?? '', server.host, messenger.irc?.nick ?? nick],
        page: () => ui.open('setup'),
        // Nothing to turn on until there's a server, and a nick there.
        on: server.host === '' || nick === '' ? null : on,
        flip: () =>
          on ? actions.logOutIrc() : actions.connectIrc({ server, nick, password, register: false })
      }
    }
    if (name === 'nostr') {
      return {
        name: 'internet',
        icon: 'internet',
        paper: PAPER.internet,
        detail: nostrSays(ui),
        page: () => ui.open('nostr'),
        on: setup.nostr,
        flip: () => actions.setNostr(!setup.nostr)
      }
    }
    if (name === 'log') {
      return {
        name: ui.nearby === null ? 'direct' : 'bluetooth',
        icon: ui.nearby === null ? 'direct' : 'bluetooth',
        paper: PAPER.bluetooth,
        detail: linkedSays(ui),
        names: [...ui.closeBy(), ...directly(ui)].map(displayName),
        page: () => ui.open('bluetooth'),
        on: ui.nearby === null ? null : setup.bluetooth,
        flip: () => actions.setBluetooth(!setup.bluetooth)
      }
    }
    if (name === 'bitchat') {
      return {
        name: 'bitchat',
        icon: 'near',
        paper: PAPER.bitchat,
        detail: bitchatSays(ui),
        page: () => ui.open('bitchat'),
        on: setup.bitchat,
        flip: () => actions.setBitchat(!setup.bitchat)
      }
    }
    if (name === 'ntfy') {
      const topics = setup.ntfy.length
      return this._alerts(topics === 0 ? '' : topics + (topics === 1 ? ' topic' : ' topics'))
    }
    if (name === 'geo') {
      const places = setup.places.length
      return this._places(places === 0 ? '' : places + (places === 1 ? ' place' : ' places'))
    }
    return null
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
