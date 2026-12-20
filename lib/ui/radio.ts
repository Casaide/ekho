import type Ui from './index.ts'
import type { RadioChannel } from '../types.ts'
import { colors, view, text, scroll, press, clear, detach, rule, label, back } from './kit.ts'

// `~/settings/radio`: the radio (the T1000-E is LoRa's path), whether its
// channels' messages show, each channel with the IRC channel it shares or
// that it stays on the radio, and what the radio said about itself.
export default class RadioScreen {
  ui: Ui
  root: any

  _back: any
  _body: any

  constructor(ui: Ui) {
    this.ui = ui
    this._back = back(() => this.ui.back())
    this._body = scroll({ padding: 18, gap: 10 })
    this.root = view({ flex: 1 }, [titleBar(this._back, 'radio'), rule(), this._body])
  }

  render(): void {
    const { messenger } = this.ui
    const info = this.ui.radioInfo
    const content = this._body.content
    this._back.style = { ...this._back.style, display: this.ui.compact ? 'flex' : 'none' }

    // Built once and kept: out before the rest is cleared away.
    detach(this.ui.device.root)
    clear(content)

    content.appendChild(this.ui.device.root)

    // All channels or none: the radio doesn't say which one a message came on.
    content.appendChild(label('channel messages'))
    content.appendChild(
      switchRow(
        'show radio channel messages',
        "from everyone on your radio's channels, strangers too. off: only messages sent to you.",
        this.ui.setup.mesh,
        () => this.ui.toggleMesh()
      )
    )
    content.appendChild(
      note("one switch for all channels: the radio doesn't say which channel a message came on.")
    )

    content.appendChild(label('channels on this radio'))
    if (info.channels.length === 0) {
      content.appendChild(note('connect the radio to see its channels'))
    }
    // Disabled slots are left out.
    for (const channel of info.channels.filter((c) => c.role !== 0)) {
      const contact = messenger.contacts
        .all()
        .find((c) => c.channel && messenger.radioChannel(c) === channel.index)
      const paired = contact?.id ?? null
      content.appendChild(
        view({ flexDirection: 'row', gap: 10, paddingVertical: 6, alignItems: 'center' }, [
          text(String(channel.index), { color: colors.muted, fontSize: 12, width: 16 }),
          text(channelName(channel), { color: colors.text, fontSize: 13, flex: 1 }),
          text(pairing(channel, paired), {
            color: channel.private !== false ? colors.soft : paired ? colors.irc : colors.muted,
            fontSize: 12
          })
        ])
      )
    }
    content.appendChild(
      note('private channels have their own key: they never go over irc or any public path.')
    )

    if (info.region !== null || info.preset !== null) {
      content.appendChild(label('radio details'))
      if (info.region !== null) content.appendChild(detail('region', info.region))
      if (info.preset !== null) content.appendChild(detail('preset', info.preset))
    }
  }
}

// `‹ ~/settings/radio`: back, and where this screen is.
export function titleBar(backButton: any, name: string): any {
  return view(
    {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
      paddingHorizontal: 14,
      paddingVertical: 10
    },
    [
      backButton,
      view({ flexDirection: 'row', flex: 1 }, [
        text('~/settings/', { color: colors.muted, fontSize: 15, fontWeight: 'bold' }),
        text(name, { color: colors.text, fontSize: 15, fontWeight: 'bold' })
      ])
    ]
  )
}

// A channel as the radio names it: the primary one may have no name.
export function channelName(channel: RadioChannel): string {
  return channel.name || (channel.role === 1 ? 'primary' : 'unnamed')
}

// What a radio channel shares: its IRC channel, the one it would be if
// joined, or that it stays on the radio. A private channel never names an
// IRC channel, whatever is paired.
export function pairing(channel: RadioChannel, paired: string | null): string {
  if (channel.private !== false) return 'private · only on the radio'
  if (paired !== null) return 'also on irc · ' + paired
  if (!channel.name) return ''
  return 'not on irc yet · #' + channel.name.toLowerCase()
}

// A setting in words, with on or off on the right; tapping flips it.
export function switchRow(title: string, what: string, on: boolean, onpress: () => void): any {
  return press(
    view(
      {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 10,
        padding: 12,
        borderWidth: 1,
        borderColor: colors.line,
        borderRadius: 6,
        cursor: 'pointer'
      },
      [
        view({ flex: 1, gap: 4 }, [
          text(title, { color: colors.text, fontSize: 13 }),
          text(what, { color: colors.soft, fontSize: 11, lineHeight: 16 })
        ]),
        text(on ? 'on' : 'off', { color: on ? colors.accent : colors.muted, fontSize: 12 })
      ]
    ),
    onpress
  )
}

function note(value: string): any {
  return text(value, { color: colors.muted, fontSize: 11, lineHeight: 16 })
}

function detail(name: string, value: string): any {
  return view({ flexDirection: 'row', paddingVertical: 4 }, [
    text(name, { color: colors.muted, fontSize: 12, width: 110 }),
    text(value, { color: colors.text, fontSize: 12, flex: 1 })
  ])
}
