import b4a from 'b4a'
import type Ui from './index.ts'
import { ABOUT, NAME } from '../profiles.ts'
import PicturePick from './picture.ts'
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
import { switchRow, titleBar } from './radio.ts'
import style from './style.ts'

// Your picture, name and a line about you, to edit: in settings, and as a
// step of the first run. Saved only when asked. The screen holding the form
// shows `pick` (./picture.ts) while a picture's square is chosen.
export class ProfileForm {
  ui: Ui
  root: any
  pick: PicturePick

  _name: any
  _about: any
  // The picture picked and not yet saved: undefined while unchanged, null
  // to remove it.
  _picture: Uint8Array | null | undefined
  // The file showing the picked picture, made once per pick.
  _preview: string | null
  // Whether the fields were loaded from your profile yet.
  _loaded: boolean
  // The name filled in from the radio or IRC, while it's still there as
  // filled in: replaced as a better one comes, never once you type.
  _suggested: string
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
    this._suggested = ''
    this._error = null
    this.root = view({ gap: 10 })
    this.pick = new PicturePick(ui, (picture) => {
      this._picture = picture
      this._preview = this.ui.profiling?.preview(picture) ?? null
      return null
    })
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
      this._name.value = mine?.name ?? ''
      this._about.value = mine?.about ?? ''
    }
    // Only until you've saved: what you chose stands, no name included.
    const suggestion = mine === null ? this.ui.suggestedName() : null
    if (suggestion !== null && this._name.value === this._suggested) {
      this._suggested = suggestion.name
      this._name.value = this._suggested
    }
    // Says where the name came from, so it's plain it can be changed.
    const filled =
      suggestion !== null && this._name.value === suggestion.name
        ? text(
            style.say(
              (suggestion.from === 'radio' ? "your radio's name" : 'your irc nick') +
                ' · change it if you like'
            ),
            { color: colors.muted, fontSize: 11 }
          )
        : view({})

    const shown = this._picture === undefined ? profiling.mine() : null
    const picked = this._picture !== undefined && this._picture !== null
    this.root.appendChild(
      view({ alignItems: 'center', gap: 8, paddingVertical: 6 }, [
        avatar(this.ui.ownSeed(), 120, {
          picture: picked ? this._preview : shown,
          name: this._name.value
        }),
        view({ flexDirection: 'row', gap: 16 }, [
          link(shown !== null || picked ? 'change picture' : 'add picture', () => this.pick.open()),
          ...(shown !== null || picked ? [link('remove', () => this._remove())] : [])
        ])
      ])
    )
    if (picked) {
      this.root.appendChild(
        text(style.say('new picture picked · save to share it'), {
          color: colors.accent,
          fontSize: 11
        })
      )
    }
    const error = this._error ?? this.pick.error
    if (error !== null) {
      this.root.appendChild(text(style.say(error), { color: colors.failed, fontSize: 11 }))
    }

    if (this._short) {
      this.root.appendChild(this._name)
      this.root.appendChild(filled)
      return
    }
    this.root.appendChild(label('name'))
    this.root.appendChild(this._name)
    this.root.appendChild(filled)
    this.root.appendChild(label('about you · ' + ABOUT + ' letters'))
    this.root.appendChild(this._about)
  }

  // What's been put in and not saved, to build it again in another look.
  kept() {
    return {
      loaded: this._loaded,
      name: this._name.value as string,
      about: this._about.value as string,
      suggested: this._suggested,
      picture: this._picture,
      preview: this._preview
    }
  }

  restore(kept: ReturnType<ProfileForm['kept']>): void {
    this._loaded = kept.loaded
    this._name.value = kept.name
    this._about.value = kept.about
    this._suggested = kept.suggested
    this._picture = kept.picture
    this._preview = kept.preview
  }

  // Whether anything was typed or picked, worth saving.
  get filled(): boolean {
    return (
      line(this._name.value) !== '' ||
      line(this._about.value) !== '' ||
      (this._picture !== undefined && this._picture !== null)
    )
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
    this.pick.error = null
    this.ui.schedule()
    return true
  }
}

// `~/settings/profile`: your picture, name and a line about you, which your
// saved contacts see, and people in your private channels but for the line,
// and the names everyone else sees on each path.
export default class ProfileScreen {
  ui: Ui
  root: any
  form: ProfileForm

  _back: any
  _body: any

  constructor(ui: Ui) {
    this.ui = ui
    this.form = new ProfileForm(ui)
    // Back while choosing the square goes back to the profile.
    this._back = back(() => (this.form.pick.cropping ? this.form.pick.cancel() : this.ui.back()))
    this._body = scroll({ padding: 18, gap: 10 })
    this.root = view({ flex: 1 }, [
      titleBar(this._back, 'profile'),
      rule(),
      this._body,
      this.form.pick.root
    ])
  }

  render(): void {
    const content = this._body.content
    this._back.style = { ...this._back.style, display: this.ui.compact ? 'flex' : 'none' }
    detach(this.form.root)
    clear(content)
    if (this.ui.profiling !== null && this.form.pick.show(this._body)) return

    const profiling = this.ui.profiling
    if (profiling === null) {
      content.appendChild(
        text(style.say("profiles aren't working right now. everything else is."), {
          color: colors.muted,
          fontSize: 12
        })
      )
      return
    }

    // A linked device shows the phone's people; your profile is set there.
    if (profiling.linked) {
      const mine = profiling.profiles.mine
      if (mine !== null) {
        content.appendChild(
          view({ alignItems: 'center', gap: 6, paddingVertical: 6 }, [
            avatar(this.ui.ownSeed(), 120, {
              picture: profiling.mine(),
              name: profiling.profiles.mine?.name ?? this.ui.suggestedName()?.name ?? ''
            }),
            text(mine.name, { color: colors.text, fontSize: 14, fontWeight: 'bold' }),
            ...(mine.about ? [text(mine.about, { color: colors.soft, fontSize: 12 })] : [])
          ])
        )
      }
      content.appendChild(
        text(style.say('your profile is set on your phone.'), { color: colors.muted, fontSize: 12 })
      )
      return
    }

    this.form.render()
    content.appendChild(this.form.root)
    content.appendChild(button('save', () => this.form.save(), primary()))

    content.appendChild(
      view({ gap: 2, paddingTop: 6 }, [
        text(
          style.say(
            'who sees this · ' +
              (this.ui.setup.publicProfile
                ? 'everyone'
                : 'your saved contacts, and people in your private channels')
          ),
          { color: colors.text, fontSize: 12 }
        ),
        text(
          style.say(
            (this.ui.setup.publicProfile
              ? ''
              : 'sent privately, from your phone or over nostr. a channel gets your name and picture, and its details have a switch to turn that off. ') +
              'only a small copy of the picture goes; where and when it was taken stays here.'
          ),
          { color: colors.muted, fontSize: 11, lineHeight: 16 }
        )
      ])
    )

    this._public(content)

    content.appendChild(label('how others see you'))
    const radio = this.ui.radioInfo
    const nick = this.ui.setup.nick
    const rows: [string, string, string, string][] = [
      [
        'radio',
        radio.longName === null
          ? style.say('not connected')
          : radio.longName + (radio.shortName ? ' · ' + radio.shortName : ''),
        'set on your radio',
        colors.lora
      ],
      ['irc', nick || style.say('none'), this.ui.setup.server.host, colors.irc],
      ['places', nick || 'anon', '', colors.geo],
      this.ui.setup.publicProfile
        ? [
            'nostr',
            profiling.profiles.mine?.name || style.say('no name'),
            'public profile',
            colors.nostr
          ]
        : ['nostr', style.say('no public profile'), '', colors.nostr]
    ]
    for (const [path, name, note, color] of rows) {
      content.appendChild(
        view({ flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 4 }, [
          text(style.say(path), { color, fontSize: 12, fontWeight: 'bold', width: 52 }),
          view({ flex: 1 }, [
            text(name, { color: colors.text, fontSize: 12 }, 1),
            ...(note ? [text(style.say(note), { color: colors.muted, fontSize: 11 }, 1)] : [])
          ])
        ])
      )
    }
  }

  // Letting anyone see it: off until turned on, with what that gives away.
  _public(content: any): void {
    if (this.ui.publics === null) return
    const { setup } = this.ui
    const on = setup.publicProfile
    content.appendChild(label('public profile'))
    content.appendChild(
      switchRow(
        'show my profile to everyone',
        on
          ? 'people on ekho see your picture, name and line without adding you.'
          : 'only the people above see it.',
        on,
        () => {
          // What's typed is what goes out: never an older one.
          if (!on && !this.form.save()) return
          this.ui.actions.setPublicProfile(!on)
        }
      )
    )
    content.appendChild(
      text(
        style.say(
          (setup.nostr ? '' : 'nostr is off, so nothing changes until you turn it on. ') +
            (on ? 'it goes' : 'once on, it goes') +
            ' to your nostr relays, where anyone can read it, in other apps too' +
            (setup.nick === ''
              ? '. '
              : ', and shows that your irc nick and nostr key are both you. ') +
            'turning this off while nostr is on takes it down, but copies people made can stay.'
        ),
        { color: colors.muted, fontSize: 11, lineHeight: 16 }
      )
    )
  }
}

function line(value: string): string {
  return value
    .replace(/[\u0000-\u001f\u007f-\u009f\u200e\u200f\u202a-\u202e\u2066-\u2069]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}
