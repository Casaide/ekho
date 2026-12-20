import b4a from 'b4a'
import type Ui from './index.ts'
import { ABOUT, NAME } from '../profiles.ts'
import {
  colors,
  view,
  text,
  scroll,
  input,
  lines,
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

// Your picture, name and a line about you, to edit: in settings, and as a
// step of the first run. Saved only when asked.
export class ProfileForm {
  ui: Ui
  root: any

  _name: any
  _about: any
  // The picture picked and not yet saved: undefined while unchanged, null
  // to remove it.
  _picture: Uint8Array | null | undefined
  // The file showing the picked picture, made once per pick.
  _preview: string | null
  // Whether the fields were loaded from your profile yet.
  _loaded: boolean
  _error: string | null
  // A picture and a name only, as on the first run.
  _short: boolean

  constructor(ui: Ui, opts: { short?: boolean } = {}) {
    this.ui = ui
    this._short = opts.short ?? false
    this._name = input('your name')
    this._name.autoCapitalize = 'words'
    this._about = input('a line about you', { multiline: true })
    this._about.autoCapitalize = 'sentences'
    this._about.style = lines(3)
    this._picture = undefined
    this._preview = null
    this._loaded = false
    this._error = null
    this.root = view({ gap: 10 })
  }

  render(): void {
    const profiling = this.ui.profiling!
    // Built once, so typing survives a redraw.
    detach(this._name)
    detach(this._about)
    clear(this.root)

    const mine = profiling.profiles.mine
    if (!this._loaded) {
      this._loaded = true
      this._name.value = mine?.name ?? this.ui.radioInfo.longName ?? this.ui.setup.nick
      this._about.value = mine?.about ?? ''
    }

    const shown = this._picture === undefined ? profiling.mine() : null
    const picked = this._picture !== undefined && this._picture !== null
    this.root.appendChild(
      view({ alignItems: 'center', gap: 8, paddingVertical: 6 }, [
        avatar(this.ui.ownSeed(), 120, {
          picture: picked ? this._preview : shown
        }),
        view({ flexDirection: 'row', gap: 16 }, [
          link(shown !== null || picked ? 'change picture' : 'add picture', () => this._pick()),
          ...(shown !== null || picked ? [link('remove', () => this._remove())] : [])
        ])
      ])
    )
    if (picked) {
      this.root.appendChild(
        text('new picture picked · save to share it', { color: colors.accent, fontSize: 11 })
      )
    }
    if (this._error !== null) {
      this.root.appendChild(text(this._error, { color: colors.failed, fontSize: 11 }))
    }

    if (this._short) {
      this.root.appendChild(this._name)
      return
    }
    this.root.appendChild(label('name'))
    this.root.appendChild(this._name)
    this.root.appendChild(label('about you · ' + ABOUT + ' letters'))
    this.root.appendChild(this._about)
  }

  // Whether anything was typed or picked, worth saving.
  get filled(): boolean {
    return (
      line(this._name.value) !== '' ||
      line(this._about.value) !== '' ||
      (this._picture !== undefined && this._picture !== null)
    )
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

  // Saves what's shown; false, with what to fix, when it can't be.
  save(): boolean {
    const profiling = this.ui.profiling!
    // One line each, with no characters that don't show.
    const name = line(this._name.value)
    const about = line(this._about.value)
    if (bytes(name) > NAME || [...about].length > ABOUT) {
      this._error = this._short ? 'shorten your name' : 'shorten your name or the line about you'
      this.ui.schedule()
      return false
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
    return true
  }
}

// `~/settings/profile`: your picture, name and a line about you, which your
// saved contacts see, and the names everyone else sees on each path.
export default class ProfileScreen {
  ui: Ui
  root: any
  form: ProfileForm

  _back: any
  _body: any

  constructor(ui: Ui) {
    this.ui = ui
    this.form = new ProfileForm(ui)
    this._back = back(() => this.ui.back())
    this._body = scroll({ padding: 18, gap: 10 })
    this.root = view({ flex: 1 }, [titleBar(this._back, 'profile'), rule(), this._body])
  }

  render(): void {
    const content = this._body.content
    this._back.style = { ...this._back.style, display: this.ui.compact ? 'flex' : 'none' }
    detach(this.form.root)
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

    this.form.render()
    content.appendChild(this.form.root)
    content.appendChild(button('save', () => this.form.save(), primary()))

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
}

function line(value: string): string {
  return value
    .replace(/[\u0000-\u001f\u007f-\u009f\u200e\u200f\u202a-\u202e\u2066-\u2069]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}
