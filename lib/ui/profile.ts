import b4a from 'b4a'
import type Ui from './index.ts'
import { ABOUT, NAME } from '../profiles.ts'
import Crop, { jpegSize } from '../crop.ts'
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
  bytes,
  drag,
  fitOnApple
} from './kit.ts'
import { titleBar } from './radio.ts'
import native from 'bare-native'

const { Image } = native

// The box the picture is shown in while choosing its square, and the zoom
// slider's track, in points.
const STAGE = 280
const TRACK = 240
const KNOB = 22

// Your picture, name and a line about you, to edit: in settings, and as a
// step of the first run. Saved only when asked. A picture picked is shown
// whole for the user to choose its square, in `cropRoot`, which the screen
// holding the form shows in place of its scroll view while `cropping`:
// inside one, a drag up or down would scroll instead.
export class ProfileForm {
  ui: Ui
  root: any
  cropRoot: any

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
  // Choosing the square of a picture just picked: the picture, the file
  // showing it, and the square so far. Null otherwise.
  _cropping: { picture: Uint8Array; file: string | null; crop: Crop } | null
  // The pieces moved as the square moves, without a redraw under the finger.
  _frame: any
  _shades: any[]
  _knob: any
  _stage: { scale: number; along: (zoom: number) => number; most: number } | null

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
    this._cropping = null
    this._frame = null
    this._shades = []
    this._knob = null
    this._stage = null
    this.root = view({ gap: 10 })
    this.cropRoot = view({ flex: 1, padding: 18, gap: 14, alignItems: 'center' })
  }

  get cropping(): boolean {
    return this._cropping !== null
  }

  // Shows `cropRoot` in place of `body` while choosing a square, and fills
  // it; true while it does.
  showCrop(body: any): boolean {
    const cropping = this.cropping
    body.style = { ...body.style, display: cropping ? 'none' : 'flex' }
    this.cropRoot.style = { ...this.cropRoot.style, display: cropping ? 'flex' : 'none' }
    clear(this.cropRoot)
    if (cropping) this._renderCrop()
    return cropping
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
            (suggestion.from === 'radio' ? "your radio's name" : 'your irc nick') +
              ' · change it if you like',
            { color: colors.muted, fontSize: 11 }
          )
        : view({})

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
      this.root.appendChild(filled)
      return
    }
    this.root.appendChild(label('name'))
    this.root.appendChild(this._name)
    this.root.appendChild(filled)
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
      const size = jpegSize(picture)
      if (size === null) {
        this._error = "that picture couldn't be read"
      } else {
        this._cropping = {
          picture,
          // Its own file: a picked square not yet saved keeps showing.
          file: this.ui.profiling?.preview(picture, 'whole') ?? null,
          crop: new Crop(size.width, size.height)
        }
      }
    }
    this.ui.schedule()
  }

  // The picture whole, a square over it to drag, and a slider to zoom.
  _renderCrop(): void {
    const { file, crop } = this._cropping!
    const scale = STAGE / Math.max(crop.width, crop.height)
    const width = Math.round(crop.width * scale)
    const height = Math.round(crop.height * scale)

    const image = new Image()
    image.style = { position: 'absolute', left: 0, top: 0, width, height, resizeMode: 'cover' }
    if (file !== null) image.source = file
    fitOnApple(image)
    // Dimmed around the square: above, below, left and right of it.
    const shade = () => view({ position: 'absolute', backgroundColor: colors.ground, opacity: 0.6 })
    this._shades = [shade(), shade(), shade(), shade()]
    this._frame = view({
      position: 'absolute',
      borderWidth: 2,
      borderColor: colors.accent
    })
    // On top of all of it, so a drag lands here wherever it starts.
    const touch = view({ position: 'absolute', left: 0, top: 0, width, height })
    let from = { x: crop.x, y: crop.y }
    drag(touch, {
      move: (dx, dy) => {
        crop.x = from.x
        crop.y = from.y
        crop.move(dx / scale, dy / scale)
        this._place()
      },
      end: () => (from = { x: crop.x, y: crop.y })
    })
    touch.on('pointerdown', () => (from = { x: crop.x, y: crop.y }))

    const stage = view({ width, height }, [image, ...this._shades, this._frame, touch])

    // Zoom: the knob's place along the track, from the largest square to
    // the most it zooms.
    const most = crop.most
    this._knob = view({
      position: 'absolute',
      top: 5,
      width: KNOB,
      height: KNOB,
      borderRadius: KNOB / 2,
      backgroundColor: colors.accent
    })
    const track = view({ width: TRACK, height: 32 }, [
      view({
        position: 'absolute',
        top: 15,
        left: KNOB / 2,
        width: TRACK - KNOB,
        height: 2,
        backgroundColor: colors.edge
      }),
      this._knob
    ])
    let zoomFrom = crop.zoom
    const along = (zoom: number) => (most === 1 ? 0 : (zoom - 1) / (most - 1))
    drag(track, {
      move: (dx) => {
        const t = Math.min(1, Math.max(0, along(zoomFrom) + dx / (TRACK - KNOB)))
        crop.setZoom(1 + t * (most - 1))
        this._place()
      },
      end: () => (zoomFrom = crop.zoom)
    })
    track.on('pointerdown', () => (zoomFrom = crop.zoom))

    const shown = this.cropRoot
    shown.appendChild(
      text('drag to choose what shows', {
        color: colors.text,
        fontSize: 12,
        alignSelf: 'flex-start'
      })
    )
    shown.appendChild(
      view({ width: STAGE, height: STAGE, alignItems: 'center', justifyContent: 'center' }, [stage])
    )
    if (most > 1) {
      shown.appendChild(
        view({ flexDirection: 'row', alignItems: 'center', gap: 8 }, [
          text('−', { color: colors.muted, fontSize: 14 }),
          track,
          text('+', { color: colors.muted, fontSize: 14 })
        ])
      )
    }
    if (this._error !== null) {
      shown.appendChild(text(this._error, { color: colors.failed, fontSize: 11 }))
    }
    shown.appendChild(
      view({ flexDirection: 'row', alignItems: 'center', gap: 20 }, [
        link('cancel', () => this.cancelCrop()),
        button('use this', () => this._useCrop(), primary())
      ])
    )
    this._stage = { scale, along, most }
    this._place()
  }

  // The square, the shade around it and the knob, where the crop says.
  _place(): void {
    const { crop } = this._cropping!
    const { scale, along } = this._stage!
    const { x, y, side } = crop.square()
    const width = crop.width * scale
    const height = crop.height * scale
    const left = x * scale
    const top = y * scale
    const size = side * scale
    const set = (node: any, style: object) => (node.style = { ...node.style, ...style })
    set(this._frame, { left, top, width: size, height: size })
    const [above, below, before, after] = this._shades
    set(above, { left: 0, top: 0, width, height: top })
    set(below, { left: 0, top: top + size, width, height: Math.max(0, height - top - size) })
    set(before, { left: 0, top, width: left, height: size })
    set(after, { left: left + size, top, width: Math.max(0, width - left - size), height: size })
    set(this._knob, { left: along(crop.zoom) * (TRACK - KNOB) })
  }

  get cropping(): boolean {
    return this._cropping !== null
  }

  cancelCrop(): void {
    this._cropping = null
    this._error = null
    this.ui.schedule()
  }

  async _useCrop(): Promise<void> {
    const { picture, crop } = this._cropping!
    let small: Uint8Array | null = null
    try {
      small = await this.ui.actions.cropPicture(picture, crop.square())
    } catch {}
    if (small === null) {
      this._error = "couldn't make that picture small enough"
      this.ui.schedule()
      return
    }
    this._cropping = null
    this._error = null
    this._picture = small
    this._preview = this.ui.profiling?.preview(small) ?? null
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
    // Back while choosing the square goes back to the profile.
    this._back = back(() => (this.form.cropping ? this.form.cancelCrop() : this.ui.back()))
    this._body = scroll({ padding: 18, gap: 10 })
    this.root = view({ flex: 1 }, [
      titleBar(this._back, 'profile'),
      rule(),
      this._body,
      this.form.cropRoot
    ])
  }

  render(): void {
    const content = this._body.content
    this._back.style = { ...this._back.style, display: this.ui.compact ? 'flex' : 'none' }
    detach(this.form.root)
    clear(content)
    if (this.ui.profiling !== null && this.form.showCrop(this._body)) return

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
      const mine = profiling.profiles.mine
      if (mine !== null) {
        content.appendChild(
          view({ alignItems: 'center', gap: 6, paddingVertical: 6 }, [
            avatar(this.ui.ownSeed(), 120, { picture: profiling.mine() }),
            text(mine.name, { color: colors.text, fontSize: 14, fontWeight: 'bold' }),
            ...(mine.about ? [text(mine.about, { color: colors.soft, fontSize: 12 })] : [])
          ])
        )
      }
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
