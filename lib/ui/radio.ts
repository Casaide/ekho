import type Ui from './index.ts'
import {
  colors,
  view,
  text,
  scroll,
  button,
  chip,
  press,
  clear,
  detach,
  heading,
  label
} from './kit.ts'

// `~/radio`: every path in the order messages try them (the T1000-E is
// LoRa's), which one is in use, and the radio's channels with the IRC
// channel each one is bridged to.
export default class RadioScreen {
  ui: Ui
  root: any

  _body: any

  constructor(ui: Ui) {
    this.ui = ui
    this._body = scroll({ padding: 18, gap: 14 })
    this.root = view({ flex: 1 }, [
      view({ paddingHorizontal: 18, paddingTop: 16 }, [heading('~/', 'radio')]),
      this._body
    ])
  }

  render(): void {
    const { messenger, irc } = this.ui
    const info = this.ui.radioInfo
    const content = this._body.content

    // Built once and kept: out before the rest is cleared away.
    detach(this.ui.device.root)
    detach(this.ui.linkCard.root)
    clear(content)

    // Every path, in the order messages try them: the radio's card is
    // LoRa's. Linked to a phone, that card holds the phone's paths.
    content.appendChild(label('paths · tried in this order'))
    content.appendChild(this.ui.device.root)
    const path = (
      name: string,
      detail: string,
      role: string,
      color: string,
      onpress?: () => void
    ) => {
      const row = view(
        {
          flexDirection: 'row',
          alignItems: 'center',
          gap: 10,
          padding: 12,
          borderWidth: 1,
          borderColor: colors.line,
          borderRadius: 6,
          cursor: onpress ? 'pointer' : 'auto'
        },
        [
          text(name, { color, fontSize: 13, fontWeight: 'bold', width: 44 }),
          text(detail, { color: colors.soft, fontSize: 12, flex: 1 }, 1),
          text(role, {
            color: role === 'in use' || role === 'on' ? colors.accent : colors.muted,
            fontSize: 12
          })
        ]
      )
      return onpress ? press(row, onpress) : row
    }

    if (this.ui.linking.role !== 'linked') {
      const nick = messenger.irc?.nick ?? ''
      const detail =
        irc.state === 'on'
          ? 'logged in as ' + nick
          : irc.state === 'off'
            ? 'not logged in'
            : irc.detail || irc.state
      const role = this.ui.role('irc')
      content.appendChild(
        path('irc', detail, role === 'off' ? 'set up ›' : role, colors.irc, () =>
          this.ui.open('setup')
        )
      )
      // Paths still to come (Bluetooth, Hyperswarm, sound) show as they're added.
      for (const carrier of messenger.paths.list()) {
        if (carrier.name === 'lora' || carrier.name === 'irc') continue
        content.appendChild(
          path(carrier.name, carrier.state, this.ui.role(carrier.name), colors.text)
        )
      }
    }

    this.ui.linkCard.render()
    content.appendChild(this.ui.linkCard.root)

    // Bulgarian messages in English, on this device: tap to turn on, which
    // fetches Mozilla's model once (about 30 MB), or off.
    const translator = this.ui.translator
    if (translator !== null) {
      content.appendChild(label('translation'))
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
            ? 'bulgarian → english · downloads ~30 MB once'
            : translator.state === 'downloading'
              ? 'bulgarian → english · downloading the model'
              : 'bulgarian → english · on this device'
      content.appendChild(
        path('bg→en', detail, states[translator.state], colors.accent, () =>
          this.ui.actions.toggleTranslate()
        )
      )
    }

    // The radio's channels and the IRC channel the bridge pairs with each.
    content.appendChild(label('channels on the radio'))
    if (info.channels.length === 0) {
      content.appendChild(
        text('connect the radio to see its channels', { color: colors.muted, fontSize: 12 })
      )
    }
    for (const channel of info.channels) {
      const contact = messenger.contacts
        .all()
        .find((c) => c.channel && messenger.radioChannel(c) === channel.index)
      content.appendChild(
        view({ flexDirection: 'row', gap: 10, paddingVertical: 4 }, [
          text(String(channel.index), { color: colors.muted, fontSize: 12, width: 16 }),
          text(channel.name || 'LongFast (primary)', { color: colors.text, fontSize: 12, flex: 1 }),
          text(
            contact
              ? '↔ ' + contact.id
              : '↔ #' + (channel.name || '').toLowerCase() + ' (not joined)',
            {
              color: contact ? colors.irc : colors.muted,
              fontSize: 12
            }
          )
        ])
      )
    }

    content.appendChild(
      view({ flexDirection: 'row', gap: 8, paddingTop: 6 }, [
        button('irc setup ›', () => this.ui.open('setup'), chip(colors.irc)),
        button('view log ›', () => this.ui.open('log'), chip(colors.muted))
      ])
    )
  }
}
