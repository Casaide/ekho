import native from 'bare-native'
import type Ui from './index.ts'
import type { RadioChannel } from '../types.ts'
import { roomName } from '../radio-rooms.ts'
import { contactLink } from '../radio-link.ts'
import type { Code } from '../qr-image.ts'
import {
  colors,
  view,
  text,
  scroll,
  press,
  clear,
  detach,
  label,
  link,
  fitOnApple,
  back,
  topBar,
  titled,
  crumbs
} from './kit.ts'
import style from './style.ts'

const { Clipboard, Image } = native

// What a square of the code takes on screen.
const SQUARE = 5

type Room = ReturnType<Ui['messenger']['radioRooms']>[number]

// `~/settings/radio`: the radio (the T1000-E is LoRa's path), whether its
// channels' messages show, each channel with the IRC channel it shares or
// that it stays on the radio, and what the radio said about itself.
export default class RadioScreen {
  ui: Ui
  root: any

  _back: any
  _body: any
  // Whether your radio's code shows.
  _sharing: boolean
  // That code, drawn once for its link; `code` is null when it can't be.
  _code: { url: string; code: Code | null } | null

  constructor(ui: Ui) {
    this.ui = ui
    this._back = back(() => this.ui.back())
    this._sharing = false
    this._code = null
    this._body = scroll({ padding: 18, gap: 10 })
    this.root = view({ flex: 1 }, [titleBar(this._back, 'radio'), this._body])
  }

  render(): void {
    const info = this.ui.radioInfo
    const content = this._body.content
    this._back.style = { ...this._back.style, display: this.ui.compact ? 'flex' : 'none' }

    // Built once and kept: out before the rest is cleared away.
    detach(this.ui.device.root)
    clear(content)

    content.appendChild(this.ui.device.root)
    this._share()

    const shown = this.ui.setup.mesh
    content.appendChild(label('channel messages'))
    content.appendChild(
      switchRow(
        'show radio channel messages',
        "from everyone on your radio's channels, strangers too. off: only messages sent to you.",
        shown,
        () => this.ui.toggleMesh()
      )
    )

    content.appendChild(label('channels on this radio'))
    const rooms = this._rooms(info.channels)
    // Linked, the phone says which show.
    const linked = this.ui.messenger.relay !== null
    const choose = shown && !linked
    if (rooms.length === 0) content.appendChild(note('connect the radio to see its channels'))
    for (const room of rooms) {
      const { channel } = room
      // The IRC channel it's one conversation with, if any.
      const irc = room.id.startsWith('#') ? room.id : null
      const row = view(
        {
          flexDirection: 'row',
          gap: 10,
          paddingVertical: 8,
          alignItems: 'center',
          cursor: choose ? 'pointer' : 'auto'
        },
        [
          text(channel === null ? '–' : String(channel.index), {
            color: colors.muted,
            fontSize: 12,
            width: 16
          }),
          view({ flex: 1, gap: 2 }, [
            text(room.name, { color: colors.text, fontSize: 13 }),
            text(channel === null ? 'not on the radio now' : pairing(channel, irc), {
              color: colors.soft,
              fontSize: 11
            })
          ]),
          ...(choose
            ? [
                text(room.shown ? 'shown' : 'hidden', {
                  color: room.shown ? colors.accent : colors.muted,
                  fontSize: 12
                })
              ]
            : [])
        ]
      )
      content.appendChild(choose ? press(row, () => this._show(room.id, !room.shown)) : row)
    }
    if (rooms.length > 0) {
      content.appendChild(
        note(
          (choose ? 'each channel is its own chat: tap one to hide or show it. ' : '') +
            (linked ? 'choose which ones show on your phone. ' : '') +
            'private channels have their own key and never go over irc or any public path.'
        )
      )
    }

    if (!linked) {
      content.appendChild(link('+ new private channel', () => this.ui.openChannels(null)))
    }

    if (info.region !== null || info.preset !== null) {
      content.appendChild(label('radio details'))
      if (info.region !== null) content.appendChild(detail('region', info.region))
      if (info.preset !== null) content.appendChild(detail('preset', info.preset))
    }
  }

  // Your radio's own link, for someone to add it: a code to scan, or the
  // link to send. Only once the radio has said who it is.
  _share(): void {
    const { radio } = this.ui.messenger
    const user = radio?.users?.get(radio.id)
    if (user === undefined) return
    const { content } = this._body
    if (!this._sharing) {
      content.appendChild(link('share your radio', () => this._toggle(true)))
      return
    }
    const url = contactLink(user)
    content.appendChild(label('your radio'))
    if (this._code?.url !== url) this._code = { url, code: this.ui.code(url) }
    const { code } = this._code
    if (code !== null) content.appendChild(picture(code))
    content.appendChild(
      note(
        code === null
          ? 'send this link to anyone with meshtastic or ekho, to add your radio.'
          : 'anyone with meshtastic can scan this to add your radio. in ekho, they open the link.'
      )
    )
    content.appendChild(
      view({ flexDirection: 'row', gap: 16 }, [
        link('copy link', () => Clipboard.setString(url)),
        link('close', () => this._toggle(false))
      ])
    )
  }

  _toggle(on: boolean): void {
    this._sharing = on
    // One that couldn't be drawn is tried again.
    if (this._code?.code === null) this._code = null
    this.render()
  }

  // As the messenger has them; before it does, as the radio said.
  _rooms(channels: RadioChannel[]): Room[] {
    const rooms = this.ui.messenger.radioRooms()
    if (rooms.length > 0) return rooms
    return channels
      .filter((c) => c.role !== 0)
      .map((channel) => ({ id: '', name: roomName(channel), channel, shown: false }))
  }

  _show(id: string, on: boolean): void {
    this.ui.actions.showRoom(id, on)
    this.render()
  }
}

// `‹ ~/settings/radio`: back, and where this screen is.
export function titleBar(backButton: any, name: string): any {
  return topBar([backButton, titled(crumbs('~/settings/', name))])
}

// What a radio channel shares: its IRC channel, or that it stays on the
// radio. A private channel never names an IRC channel, whatever is paired.
export function pairing(channel: RadioChannel, paired: string | null): string {
  if (channel.private !== false) return 'private · only on the radio'
  return paired === null ? 'only on the radio' : 'one chat with irc ' + paired
}

// A setting in words, with on or off on the right; tapping flips it. `names`:
// those in it, shown as they are.
export function switchRow(
  title: string,
  what: string,
  on: boolean,
  onpress: () => void,
  names: string[] = []
): any {
  return press(
    view(
      {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 10,
        padding: 12,
        borderWidth: 1,
        borderColor: colors.line,
        borderRadius: style.corner.panel,
        cursor: 'pointer'
      },
      [
        view({ flex: 1, gap: 4 }, [
          text(style.say(title, names), { color: colors.text, fontSize: 13 }),
          text(style.say(what, names), { color: colors.soft, fontSize: 11, lineHeight: 16 })
        ]),
        text(style.say(on ? 'on' : 'off'), {
          color: on ? colors.accent : colors.muted,
          fontSize: 12
        })
      ]
    ),
    onpress
  )
}

function note(value: string): any {
  return text(style.say(value), { color: colors.muted, fontSize: 11, lineHeight: 16 })
}

function detail(name: string, value: string): any {
  return view({ flexDirection: 'row', paddingVertical: 4 }, [
    text(name, { color: colors.muted, fontSize: 12, width: 110 }),
    text(value, { color: colors.text, fontSize: 12, flex: 1 })
  ])
}

export function picture({ source, squares }: Code): any {
  const image = new Image()
  image.style = { width: squares * SQUARE, height: squares * SQUARE, resizeMode: 'cover' }
  image.source = source
  fitOnApple(image)
  return image
}
