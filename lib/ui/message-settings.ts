import type Ui from './index.ts'
import { colors, view, scroll, pathRow, group, clear, back } from './kit.ts'
import { titleBar } from './radio.ts'

// `~/settings/messages`: translating them, what loads by itself, which show,
// and who's muted.
export default class MessageSettings {
  ui: Ui
  root: any

  _back: any
  _body: any

  constructor(ui: Ui) {
    this.ui = ui
    this._back = back(() => this.ui.back())
    this._body = scroll({ padding: 18, gap: 10 })
    this.root = view({ flex: 1 }, [titleBar(this._back, 'messages'), this._body])
  }

  render(): void {
    const content = this._body.content
    this._back.style = { ...this._back.style, display: this.ui.compact ? 'flex' : 'none' }
    clear(content)

    const translate = this._translate()
    if (translate !== null) {
      const both = this.ui.originals
      content.appendChild(
        group([
          translate,
          pathRow(
            'original',
            'show it above the English',
            both ? 'shown' : 'hidden',
            colors.text,
            () => this.ui.showOriginals(!both)
          )
        ])
      )
    }

    const kept = this.ui.trimmer?.kept ?? null
    const loads = this.ui.loadLinks
    const { reads, arrivals, offered } = this.ui
    const muted = this.ui.messenger.muted().length
    content.appendChild(
      group([
        ...(this.ui.trims
          ? [
              pathRow(
                'older messages',
                'in private chats, on this phone',
                kept === null ? 'choose' : kept === 'month' ? 'a month' : 'everything',
                colors.text,
                () => this.ui.open('kept')
              )
            ]
          : []),
        pathRow(
          'load links',
          loads ? 'loads by itself. sites see your internet address' : 'tap to load each one',
          loads ? 'on' : 'off',
          colors.text,
          () => this.ui.setLoadLinks(!loads)
        ),
        pathRow(
          'ticks',
          'by your messages, in place of words',
          this.ui.ticks ? 'on' : 'off',
          colors.text,
          () => this.ui.setTicks(!this.ui.ticks)
        ),
        ...(arrivals === null || arrivals.off
          ? []
          : [
              pathRow(
                'delivery reports',
                'contacts see when a message reaches you',
                arrivals.on ? 'on' : 'off',
                colors.text,
                () => this.ui.setArrivals(!arrivals.on)
              )
            ]),
        ...(reads === null || reads.off
          ? []
          : [
              pathRow(
                'read marks',
                reads.on
                  ? 'you and contacts who have this on see what was read'
                  : 'see what was read, once you both have this on. or choose it on one contact',
                reads.on ? 'on' : 'off',
                colors.text,
                () => this.ui.setReads(!reads.on)
              )
            ]),
        ...(offered === null
          ? []
          : [
              pathRow(
                'share menu',
                offered.on
                  ? 'your recent chats show when you share from another app'
                  : 'ekho asks which chat',
                offered.on ? 'on' : 'off',
                colors.text,
                () => this.ui.setOffered(!offered.on)
              )
            ]),
        // On the radio's page, once it has said its channels.
        ...(this.ui.messenger.radioRooms().length === 0
          ? []
          : [
              pathRow(
                'mesh',
                'radio channel messages',
                this.ui.setup.mesh ? 'shown' : 'hidden',
                colors.text,
                () => this.ui.open('radio')
              )
            ]),
        pathRow(
          'muted',
          "people you don't hear from",
          muted === 0 ? 'nobody' : String(muted),
          colors.text,
          () => this.ui.open('muted')
        )
      ])
    )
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
    return pathRow('translate', detail, states[translator.state], colors.text, () =>
      this.ui.actions.toggleTranslate()
    )
  }
}
