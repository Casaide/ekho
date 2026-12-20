import b4a from 'b4a'
import type Ui from './index.ts'
import { ABOUT, NAME } from '../profiles.ts'
import {
  colors,
  view,
  text,
  scroll,
  input,
  clear,
  detach,
  rule,
  label,
  back,
  link,
  avatar,
  button,
  primary,
  bytes
} from './kit.ts'
import { titleBar } from './radio.ts'

// `~/settings/profile`: your picture, name and a line about you, which your
// saved contacts see, and the names everyone else sees on each path.
export default class ProfileScreen {
  ui: Ui
  root: any

  _back: any
  _body: any
  _name: any
  _about: any
  // The picture picked and not yet saved: undefined while unchanged, null
  // to remove it.
  _picture: Uint8Array | null | undefined
  // The file showing the picked picture, made once per pick.
  _preview: string | null
  // Whether the fields were filled from your profile yet.
  _filled: boolean
  _error: string | null

  constructor(ui: Ui) {
    this.ui = ui
    this._back = back(() => this.ui.back())
    this._name = input('your name')
    this._name.autoCapitalize = 'words'
    this._about = input('a line about you', { multiline: true })
    this._about.autoCapitalize = 'sentences'
    this._picture = undefined
    this._preview = null
    this._filled = false
    this._error = null
    this._body = scroll({ padding: 18, gap: 10 })
    this.root = view({ flex: 1 }, [titleBar(this._back, 'profile'), rule(), this._body])
  }

  render(): void {
    const content = this._body.content
    this._back.style = { ...this._back.style, display: this.ui.compact ? 'flex' : 'none' }
    // Built once, so typing survives a redraw.
    detach(this._name)
    detach(this._about)
    clear(content)

    const profiling = this.ui.profiling
    if (profiling === null) {
      content.appendChild(
        text("profiles aren't working right now. everything else is.", {
          color: colors.muted,
          fontSize: 12
        })
      )
      return
    }

    // A linked device shows the phone's people; your profile is set there.
    if (profiling.linked) {
      content.appendChild(
        text('your profile is set on your phone.', { color: colors.muted, fontSize: 12 })
      )
      return
    }

    const mine = profiling.profiles.mine
    if (!this._filled) {
      this._filled = true
      this._name.value = mine?.name ?? this.ui.radioInfo.longName ?? this.ui.setup.nick
      this._about.value = mine?.about ?? ''
    }

    const shown = this._picture === undefined ? profiling.mine() : null
    const picked = this._picture !== undefined && this._picture !== null
    content.appendChild(
      view({ alignItems: 'center', gap: 8, paddingVertical: 6 }, [
        avatar(this._name.value || '?', 120, {
          picture: picked ? this._preview : shown
        }),
        view({ flexDirection: 'row', gap: 16 }, [
          link('change picture', () => this._pick()),
          ...(shown !== null || picked ? [link('remove', () => this._remove())] : [])
        ])
      ])
    )
    if (picked) {
      content.appendChild(
        text('new picture picked · save to share it', { color: colors.accent, fontSize: 11 })
      )
    }
    if (this._error !== null) {
      content.appendChild(text(this._error, { color: colors.failed, fontSize: 11 }))
    }

    content.appendChild(label('name'))
    content.appendChild(this._name)
    content.appendChild(label('about you · ' + ABOUT + ' letters'))
    content.appendChild(this._about)
    content.appendChild(button('save', () => this._save(), primary()))

    content.appendChild(
      view({ gap: 2, paddingTop: 6 }, [
        text('who sees this · your saved contacts', { color: colors.text, fontSize: 12 }),
        text(
          'sent privately, from your phone or over nostr. only a small copy of the picture goes; where and when it was taken stays here.',
          { color: colors.muted, fontSize: 11, lineHeight: 16 }
        )
      ])
    )

    content.appendChild(label('how others see you'))
    const radio = this.ui.radioInfo
    const nick = this.ui.setup.nick
    const rows: [string, string, string, string][] = [
      [
        'radio',
        radio.longName === null
          ? 'not connected'
          : radio.longName + (radio.shortName ? ' · ' + radio.shortName : ''),
        'set on your radio',
        colors.lora
      ],
      ['irc', nick || 'none', this.ui.setup.server.host, colors.irc],
      ['places', nick || 'anon', '', colors.geo],
      ['nostr', 'no public profile', '', colors.nostr]
    ]
    for (const [path, name, note, color] of rows) {
      content.appendChild(
        view({ flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 4 }, [
          text(path, { color, fontSize: 12, fontWeight: 'bold', width: 52 }),
          view({ flex: 1 }, [
            text(name, { color: colors.text, fontSize: 12 }, 1),
            ...(note ? [text(note, { color: colors.muted, fontSize: 11 }, 1)] : [])
          ])
        ])
      )
    }
  }

  async _pick(): Promise<void> {
    this._error = null
    let picture: Uint8Array | null = null
    try {
      picture = await this.ui.actions.pickPicture()
    } catch {
      this._error = "couldn't open your pictures here"
    }
    if (picture !== null) {
      this._picture = picture
      this._preview = this.ui.profiling?.preview(picture) ?? null
    }
    this.ui.schedule()
  }

  _remove(): void {
    this._picture = null
    this.ui.schedule()
  }

  _save(): void {
    const profiling = this.ui.profiling!
    // One line each, with no characters that don't show.
    const name = line(this._name.value)
    const about = line(this._about.value)
    if (bytes(name) > NAME || [...about].length > ABOUT) {
      this._error = 'shorten your name or the line about you'
      this.ui.schedule()
      return
    }
    const mine = profiling.profiles.mine
    const picture = this._picture === undefined ? (mine?.picture ?? null) : this._picture
    // Nothing changed: nothing to send everyone again.
    const same =
      mine !== null &&
      mine.name === name &&
      mine.about === about &&
      (mine.picture === picture ||
        (mine.picture !== null && picture !== null && b4a.equals(mine.picture, picture)))
    if (!same) profiling.profiles.set({ name, about, picture })
    this._picture = undefined
    this._error = null
    this.ui.schedule()
  }
}

function line(value: string): string {
  return value
    .replace(/[\u0000-\u001f\u007f-\u009f\u200e\u200f\u202a-\u202e\u2066-\u2069]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}
