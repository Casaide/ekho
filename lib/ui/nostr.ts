import native from 'bare-native'
import type Ui from './index.ts'
import { displayName } from '../contacts.ts'
import { npub } from '../npub.ts'
import { relay, SUGGESTED_RELAYS } from '../setup.ts'
import {
  colors,
  view,
  text,
  scroll,
  input,
  clear,
  detach,
  label,
  back,
  link,
  pathRow
} from './kit.ts'
import { titleBar } from './radio.ts'

const { Clipboard } = native

// `~/settings/nostr`: on or off, your key to share, and the relays: the
// well-known public ones to begin with, then whatever you choose.
export default class NostrScreen {
  ui: Ui
  root: any

  _back: any
  _body: any
  _relay: any

  constructor(ui: Ui) {
    this.ui = ui
    this._back = back(() => this.ui.back())
    this._relay = input('+ add a relay (wss://…)')
    this._relay.returnKeyType = 'done'
    this._relay.on('submit', () => this._addRelay())
    this._body = scroll({ padding: 18, gap: 10 })
    this.root = view({ flex: 1 }, [titleBar(this._back, 'nostr'), this._body])
  }

  render(): void {
    const content = this._body.content
    this._back.style = { ...this._back.style, display: this.ui.compact ? 'flex' : 'none' }

    // Built once, so typing survives a redraw.
    detach(this._relay)
    clear(content)

    content.appendChild(
      text(
        "private messages over the internet, for people you save. relays pass them on but can't read them.",
        { color: colors.soft, fontSize: 12, lineHeight: 18 }
      )
    )

    const nostr = this.ui.messenger.nostr as unknown as { publicKey: string } | null
    if (nostr === null) return

    const on = this.ui.setup.nostr
    content.appendChild(
      pathRow(
        'nostr',
        on ? 'tap to turn off' : 'tap to turn on',
        on ? 'on' : 'off',
        colors.nostr,
        () => this.ui.actions.setNostr(!on)
      )
    )
    if (!on) {
      content.appendChild(
        text(
          "while it's off, messages sent to you over nostr wait until you turn it back on, and your picture reaches people you save only close by, with bluetooth on.",
          { color: colors.muted, fontSize: 12, lineHeight: 18 }
        )
      )
    }

    const key = npub(nostr.publicKey)
    content.appendChild(label('your key · share it with contacts'))
    content.appendChild(
      view({ flexDirection: 'row', alignItems: 'center', gap: 10 }, [
        text(key, { color: colors.nostr, fontSize: 11, flex: 1 }, 1),
        link('copy', () => Clipboard.setString(key))
      ])
    )

    const relays = this.ui.setup.relays
    content.appendChild(label('relays'))
    if (relays.length === 0) {
      content.appendChild(
        text(
          'add a relay to send and receive; your contacts need one of yours or theirs in common',
          { color: colors.muted, fontSize: 12, lineHeight: 18 }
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
    // Those a contact asked for, used with them and nobody else.
    for (const [url, names] of this._alone()) {
      content.appendChild(
        view({ flexDirection: 'row', alignItems: 'center', gap: 10 }, [
          view({ flex: 1 }, [
            text(url, { color: colors.text, fontSize: 12 }, 1),
            text('only for messages with ' + names.join(', '), {
              color: colors.muted,
              fontSize: 11
            })
          ]),
          link('remove', () => this.ui.actions.removeRelay(url))
        ])
      )
    }
    content.appendChild(this._relay)

    const suggested = this._suggested()
    if (suggested.length === 0) return
    content.appendChild(
      view({ flexDirection: 'row', alignItems: 'center', gap: 10 }, [
        label('suggested · well-known public relays'),
        view({ flex: 1 }),
        link('add all', () => this._addAll())
      ])
    )
    for (const url of suggested) {
      content.appendChild(
        view({ flexDirection: 'row', alignItems: 'center', gap: 10 }, [
          text(url, { color: colors.soft, fontSize: 12, flex: 1 }, 1),
          link('add', () => this.ui.actions.addRelay(url))
        ])
      )
    }
  }

  _alone(): Map<string, string[]> {
    const alone = new Map<string, string[]>()
    const { messenger, setup } = this.ui
    if (messenger.relay !== null) return alone
    for (const contact of messenger.contacts.all()) {
      const url = contact.onlyRelay?.url ?? null
      if (url === null || setup.relays.includes(url)) continue
      alone.set(url, [...(alone.get(url) ?? []), displayName(contact)])
    }
    return alone
  }

  // The suggested relays not added yet.
  _suggested(): string[] {
    return SUGGESTED_RELAYS.filter((url) => !this.ui.setup.relays.includes(url))
  }

  _addAll(): void {
    for (const url of this._suggested()) this.ui.actions.addRelay(url)
  }

  _addRelay(): void {
    const url = relay(this._relay.value)
    if (url === null) return
    this._relay.value = ''
    this.ui.actions.addRelay(url)
  }
}
