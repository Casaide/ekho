import native from 'bare-native'
import type Ui from './index.ts'
import type { RadioChannel } from '../types.ts'
import { meshRow } from './onboarding.ts'
import { npub } from '../npub.ts'
import { relay, topic } from '../setup.ts'
import {
  colors,
  view,
  text,
  scroll,
  button,
  chip,
  pathRow,
  clear,
  detach,
  heading,
  input,
  label,
  link
} from './kit.ts'

const { Clipboard } = native

// `~/radio`: every path in the order messages try them (the T1000-E is
// LoRa's), which one is in use, and the radio's channels with the IRC
// channel each one is bridged to.
export default class RadioScreen {
  ui: Ui
  root: any

  _body: any
  _relay: any
  _topic: any

  constructor(ui: Ui) {
    this.ui = ui
    this._relay = input('+ add a relay (wss://…)')
    this._relay.returnKeyType = 'done'
    this._relay.on('submit', () => this._addRelay())
    this._topic = input('+ follow an ntfy topic (https://…/topic)')
    this._topic.returnKeyType = 'done'
    this._topic.on('submit', () => this._addTopic())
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
    detach(this._relay)
    detach(this._topic)
    clear(content)

    // Every path, in the order messages try them: the radio's card is
    // LoRa's. Linked to a phone, that card holds the phone's paths.
    content.appendChild(label('paths · tried in this order'))
    content.appendChild(this.ui.device.root)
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
        pathRow('irc', detail, role === 'off' ? 'set up ›' : role, colors.irc, () =>
          this.ui.open('setup')
        )
      )
      // Paths still to come (Bluetooth, Hyperswarm, sound) show as they're added.
      for (const carrier of messenger.paths.list()) {
        if (carrier.name === 'lora' || carrier.name === 'irc') continue
        content.appendChild(
          pathRow(carrier.name, carrier.state, this.ui.role(carrier.name), colors.text)
        )
      }
    }

    if (messenger.nostr !== null && this.ui.linking.role !== 'linked') this._nostr(content)
    if (messenger.ntfy !== null && this.ui.linking.role !== 'linked') this._ntfy(content)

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
        pathRow('bg→en', detail, states[translator.state], colors.accent, () =>
          this.ui.actions.toggleTranslate()
        )
      )
    }

    // The radio's channels and the IRC channel the bridge pairs with each.
    content.appendChild(label('channels on the radio'))
    content.appendChild(meshRow(this.ui))
    if (info.channels.length === 0) {
      content.appendChild(
        text('connect the radio to see its channels', { color: colors.muted, fontSize: 12 })
      )
    }
    // Disabled slots are left out. A private channel (its own key) says it
    // stays off IRC, rather than offering a public channel of the same name.
    for (const channel of info.channels.filter((c) => c.role !== 0)) {
      const contact = messenger.contacts
        .all()
        .find((c) => c.channel && messenger.radioChannel(c) === channel.index)
      content.appendChild(
        view({ flexDirection: 'row', gap: 10, paddingVertical: 4 }, [
          text(String(channel.index), { color: colors.muted, fontSize: 12, width: 16 }),
          text(channelName(channel), { color: colors.text, fontSize: 12, flex: 1 }),
          text(pairing(channel, contact?.id ?? null), {
            color: contact ? colors.irc : colors.muted,
            fontSize: 12
          })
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

  // Nostr: your key to share, and the relays you chose. None is added for you.
  _nostr(content: any): void {
    const key = npub((this.ui.messenger.nostr as unknown as { publicKey: string }).publicKey)
    const relays = this.ui.setup.relays
    content.appendChild(label('nostr · private messages over relays'))
    content.appendChild(
      view({ flexDirection: 'row', alignItems: 'center', gap: 10 }, [
        text(key, { color: colors.nostr, fontSize: 11, flex: 1 }, 1),
        link('copy', () => Clipboard.setString(key))
      ])
    )
    if (relays.length === 0) {
      content.appendChild(
        text(
          'add a relay to send and receive; your contacts need one of yours or theirs in common',
          {
            color: colors.muted,
            fontSize: 12
          }
        )
      )
    }
    for (const url of relays) {
      content.appendChild(
        view({ flexDirection: 'row', alignItems: 'center', gap: 10 }, [
          text(url, { color: colors.text, fontSize: 12, flex: 1 }, 1),
          link('remove', () => this.ui.actions.removeRelay(url))
        ])
      )
    }
    content.appendChild(this._relay)
  }

  // ntfy: the topics followed, each a channel conversation.
  _ntfy(content: any): void {
    const topics = this.ui.setup.ntfy
    content.appendChild(label('ntfy · topics you follow, as channels'))
    if (topics.length === 0) {
      content.appendChild(
        text('follow a topic on your own ntfy server or ntfy.sh to get it here, off screen too', {
          color: colors.muted,
          fontSize: 12
        })
      )
    }
    for (const url of topics) {
      content.appendChild(
        view({ flexDirection: 'row', alignItems: 'center', gap: 10 }, [
          text(url, { color: colors.ntfy, fontSize: 12, flex: 1 }, 1),
          link('unfollow', () => this.ui.actions.unfollowTopic(url))
        ])
      )
    }
    content.appendChild(this._topic)
  }

  _addTopic(): void {
    const url = topic(this._topic.value)
    if (url === null) return
    this._topic.value = ''
    this.ui.actions.followTopic(url)
  }

  _addRelay(): void {
    const url = relay(this._relay.value)
    if (url === null) return
    this._relay.value = ''
    this.ui.actions.addRelay(url)
  }
}

// A channel as the radio names it: the primary one may have no name.
export function channelName(channel: RadioChannel): string {
  return channel.name || (channel.role === 1 ? 'primary' : 'unnamed')
}

// What a radio channel is linked to: its IRC channel, the one it would be
// if joined, or that it stays private.
export function pairing(channel: RadioChannel, paired: string | null): string {
  if (channel.private !== false) return 'private · stays off irc'
  if (paired !== null) return '↔ ' + paired
  if (!channel.name) return ''
  return '↔ #' + channel.name.toLowerCase() + ' (not joined)'
}
