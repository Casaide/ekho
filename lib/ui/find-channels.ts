import type Ui from './index.ts'
import { roomSeed } from '../sigil.ts'
import type { Listed } from '../server-channels.ts'
import {
  colors,
  view,
  text,
  scroll,
  press,
  clear,
  avatar,
  back,
  button,
  chip,
  list,
  listed,
  placeholder,
  primary,
  FACE
} from './kit.ts'
import { titleBar } from './radio.ts'
import style from './style.ts'

// Rows shown at first, and added by each "show more".
const PAGE = 30

// The IRC server's channels, busiest first, joined with a tap: on their own
// page, and on the first run.
export class ChannelList {
  ui: Ui
  limit: number
  // What a tap on one you're in does.
  joined: (name: string) => void

  constructor(ui: Ui, joined: (name: string) => void) {
    this.ui = ui
    this.limit = PAGE
    this.joined = joined
  }

  // What it shows, to draw it again only when that changed.
  key(): string {
    const { serverList, listing, messenger } = this.ui
    const rows = serverList?.slice(0, this.limit).map((c) => {
      const radio = messenger.radioChannelOf(c.name) !== null
      return [c.name, c.users, c.topic, radio, this.ui.inChannel(c.name) !== null]
    })
    return JSON.stringify([rows, serverList?.length, listing, this.ui.ircVia()])
  }

  // Set straight on the page: the rows reach past its padding.
  draw(): any[] {
    const { serverList, listing } = this.ui
    if (serverList === null) {
      if (listing === 'failed') {
        const again = () => this.ui.actions.listChannels()
        return [said('no list from the server'), row(button('try again', again, primary()))]
      }
      if (listing === 'old') {
        const via = this.ui.ircVia() ?? 'your other device'
        return [said('update ekho on ' + via + ' to see them. you can still join by name.', [via])]
      }
      const shape = { height: FACE, borderRadius: style.corner.panel }
      return [placeholder(shape), placeholder(shape), placeholder(shape)]
    }
    if (serverList.length === 0) return [said('the server lists none')]

    const rows = list(serverList.slice(0, this.limit).map((channel) => this._row(channel)))
    const more = Math.min(PAGE, serverList.length - this.limit)
    if (more <= 0) return [rows]
    const show = () => {
      this.limit += PAGE
      this.ui.render()
    }
    return [rows, row(button('show ' + more + ' more', show, chip(colors.muted)))]
  }

  _row({ name, users, topic }: Listed): any {
    const mine = this.ui.inChannel(name)
    const radio = this.ui.messenger.radioChannelOf(name) !== null
    const about = [users + ' here', radio ? 'on your radio too' : '', topic]
    const end = text(style.say(mine === null ? 'join' : 'joined'), {
      color: mine === null ? colors.text : colors.muted,
      fontSize: 16,
      fontWeight: '600'
    })
    return press(
      listed(
        avatar(roomSeed(name), FACE),
        name,
        style.say(about.filter(Boolean).join(' · '), [topic]),
        { end }
      ),
      () => (mine === null ? this.ui.actions.toggleChannel(name) : this.joined(mine))
    )
  }
}

// `~/settings/irc/channels`: the server's channels to pick from.
export default class FindChannels {
  ui: Ui
  root: any
  list: ChannelList

  _back: any
  _body: any
  _key: string

  constructor(ui: Ui) {
    this.ui = ui
    this.list = new ChannelList(ui, (name) => this.ui.openChannel(name))
    this._key = ''
    this._back = back(() => this.ui.back())
    this._body = scroll({ padding: 18, gap: 14 })
    this.root = view({ flex: 1 }, [titleBar(this._back, 'channels'), this._body])
  }

  render(): void {
    this._back.style = { ...this._back.style, display: this.ui.compact ? 'flex' : 'none' }

    const key = this.list.key()
    if (key === this._key) return
    this._key = key
    clear(this._body.content)
    for (const node of this.list.draw()) this._body.content.appendChild(node)
    if (this.ui.serverList === null || this.ui.serverList.length === 0) {
      if (this.ui.listing === 'asking' || this.ui.listing === 'none') return
      this._body.content.appendChild(
        row(button('join by name', () => this.ui.back(), chip(colors.text)))
      )
    }
  }
}

function row(node: any): any {
  return view({ flexDirection: 'row' }, [node])
}

function said(value: string, names: string[] = []): any {
  return text(style.say(value, names), { color: colors.soft, fontSize: 15, lineHeight: 21 })
}
