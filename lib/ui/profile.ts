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
  rule,
  label,
  back,
  splits,
  clear,
  button,
  primary,
  bytes,
  redraw
} from './kit.ts'
import type { Content } from './kit.ts'
import { switchRow, titleBar } from './radio.ts'
import style from './style.ts'
import card from './card.ts'

// Round what's on the page, but for the card.
const PAD = 18
const PAUSE = 1000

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
  // Your card as it will be, and the picture on it.
  _card: any
  _shown: string | null
  _typing: ReturnType<typeof setTimeout> | null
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
    this._shown = null
    this._typing = null
    this._card = view({ marginHorizontal: -PAD })
    // Your name goes on the card as you type it, once you pause.
    for (const field of [this._name, this._about]) {
      field.on('change', () => {
        if (this._typing !== null) clearTimeout(this._typing)
        this._typing = setTimeout(() => {
          this._typing = null
          if (!this.root.destroyed) this._drawCard()
        }, PAUSE)
      })
    }
    this.root = view({ gap: 10 })
    this.pick = new PicturePick(ui, (picture) => {
      this._picture = picture
      this._preview = this.ui.profiling?.preview(picture) ?? null
      return null
    })
    this.pick.whose = 'yours'
  }

  render(): void {
    redraw(this.root, [this._name, this._about, this._card], (content) => this._draw(content))
  }

  _draw(content: Content): void {
    const profiling = this.ui.profiling!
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
            { color: colors.muted, fontSize: 13 }
          )
        : view({})

    const shown = this._picture === undefined ? profiling.mine() : null
    const picked = this._picture !== undefined && this._picture !== null
    this._shown = picked ? this._preview : shown
    this._drawCard()
    content.appendChild(this._card)
    const has = shown !== null || picked
    const does: [string, () => void][] = [
      [has ? 'change photo' : 'add a photo', () => this._choose()]
    ]
    if (has) does.push(['remove photo', () => this._remove()])
    content.appendChild(view({ marginHorizontal: -PAD, marginTop: -10 }, [splits(does)]))
    if (picked) {
      content.appendChild(
        text(style.say('new picture picked · save to share it'), {
          color: colors.accent,
          fontSize: 13
        })
      )
    }
    const error = this._error ?? this.pick.error
    if (error !== null) {
      content.appendChild(text(style.say(error), { color: colors.failed, fontSize: 13 }))
    }

    if (this._short) {
      content.appendChild(this._name)
      content.appendChild(filled)
      return
    }
    content.appendChild(label('name'))
    content.appendChild(this._name)
    content.appendChild(filled)
    content.appendChild(label('about you · ' + ABOUT + ' letters'))
    content.appendChild(this._about)
  }

  _choose(): void {
    this.pick.seed = this.ui.ownSeed()
    this.pick.open()
  }

  _drawCard(): void {
    const { ui } = this
    clear(this._card)
    this._card.appendChild(
      card(ui.ownSeed(), ui.compact ? ui.width : ui.width - 320, {
        name: line(this._name.value) || ui.messenger.mine.irc?.nick || 'ekho',
        facts: [line(this._about.value)],
        picture: this._shown,
        change: () => this._choose()
      })
    )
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
    this._body = scroll({ padding: PAD, paddingTop: 0, gap: 10 })
    this.root = view({ flex: 1 }, [
      titleBar(this._back, 'your card'),
      rule(),
      this._body,
      this.form.pick.root
    ])
  }

  render(): void {
    this._back.style = { ...this._back.style, display: this.ui.compact ? 'flex' : 'none' }
    redraw(this._body.content, [this.form.root], (content) => this._draw(content))
  }

  _draw(content: Content): void {
    if (this.ui.profiling !== null && this.form.pick.show(this._body)) return

    const profiling = this.ui.profiling
    if (profiling === null) {
      content.appendChild(
        text(style.say("profiles aren't working right now."), {
          color: colors.muted,
          fontSize: 14
        })
      )
      return
    }

    // A linked device shows the phone's people; your profile is set there.
    if (profiling.linked) {
      const mine = profiling.profiles.mine
      if (mine !== null) {
        content.appendChild(
          view({ marginHorizontal: -PAD }, [
            card(this.ui.ownSeed(), this.ui.compact ? this.ui.width : this.ui.width - 320, {
              name: mine.name,
              facts: [mine.about],
              picture: profiling.mine()
            })
          ])
        )
      }
      content.appendChild(
        text(style.say('your profile is set on your phone.'), { color: colors.muted, fontSize: 14 })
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
              (this.ui.setup.publicProfile ? 'everyone' : 'your contacts and private channels')
          ),
          { color: colors.text, fontSize: 14 }
        ),
        text(
          style.say(
            (this.ui.setup.publicProfile
              ? ''
              : 'sent privately. channels get your name and picture, unless you turn that off in their details. ') +
              'when and where the photo was taken is never sent.'
          ),
          { color: colors.muted, fontSize: 13, lineHeight: 19 }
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
          text(style.say(path), { color, fontSize: 14, fontWeight: '600', width: 52 }),
          view({ flex: 1 }, [
            text(name, { color: colors.text, fontSize: 14 }, 1),
            ...(note ? [text(style.say(note), { color: colors.muted, fontSize: 13 }, 1)] : [])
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
    content.appendChild(label('for everyone'))
    content.appendChild(
      switchRow(
        'show my card to everyone',
        on
          ? 'anyone on ekho can see your picture, name and line.'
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
          (setup.nostr ? '' : 'nostr is off, so this waits until you turn it on. ') +
            (on ? 'it goes' : 'once on, it goes') +
            ' to your nostr relays, where anyone can read it, in other apps too' +
            (setup.nick === ''
              ? '. '
              : ', and shows that your irc nick and nostr key are both yours. ') +
            'turning this off with nostr on takes it down, but others may keep copies.'
        ),
        { color: colors.muted, fontSize: 13, lineHeight: 19 }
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
