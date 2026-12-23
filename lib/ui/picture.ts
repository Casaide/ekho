import type Ui from './index.ts'
import Crop from '../crop.ts'
import { jpegSize } from '../jpeg.ts'
import { colors, view, text, clear, link, button, primary, drag, fitOnApple } from './kit.ts'
import native from 'bare-native'

const { Image } = native

// The box the picture is shown in while choosing its square, and the zoom
// slider's track, in points.
const STAGE = 280
const TRACK = 240
const KNOB = 22

// Picking a picture and choosing its square, for a profile or a room: the
// system's picker first, then the picture whole with a square to drag and a
// slider to zoom. The screen using it shows `root` in place of its scroll
// view while `cropping`: inside one, a drag up or down would scroll instead.
export default class PicturePick {
  ui: Ui
  root: any
  // What went wrong, for the screen to say.
  error: string | null
  // Said while choosing, as who will see it.
  note: string | null

  // Called with the square, small enough to send; what it returns is said
  // as the error.
  _used: (picture: Uint8Array) => string | null
  // The picture being cut, the file showing it, and the square so far.
  _picked: { picture: Uint8Array; file: string | null; crop: Crop } | null
  // The pieces moved as the square moves, without a redraw under the finger.
  _frame: any
  _shades: any[]
  _knob: any
  _stage: { scale: number; along: (zoom: number) => number; most: number } | null

  constructor(ui: Ui, used: (picture: Uint8Array) => string | null) {
    this.ui = ui
    this.root = view({ flex: 1, padding: 18, gap: 14, alignItems: 'center' })
    this.error = null
    this.note = null

    this._used = used
    this._picked = null
    this._frame = null
    this._shades = []
    this._knob = null
    this._stage = null
  }

  get cropping(): boolean {
    return this._picked !== null
  }

  // Shows `root` in place of `body` while choosing a square, and fills it;
  // true while it does.
  show(body: any): boolean {
    const cropping = this.cropping
    body.style = { ...body.style, display: cropping ? 'none' : 'flex' }
    this.root.style = { ...this.root.style, display: cropping ? 'flex' : 'none' }
    clear(this.root)
    if (cropping) this._render()
    return cropping
  }

  async open(): Promise<void> {
    this.error = null
    let picture: Uint8Array | null = null
    try {
      picture = await this.ui.actions.pickPicture()
    } catch (err) {
      // What Android said of it, for the log.
      console.warn('pictures: ' + (err as Error).message)
      this.error =
        (err as { code?: string }).code === 'UNREADABLE'
          ? "that picture couldn't be read"
          : "couldn't open your pictures here"
    }
    if (picture !== null) {
      const size = jpegSize(picture)
      if (size === null) {
        this.error = "that picture couldn't be read"
      } else {
        this._picked = {
          picture,
          // Its own file: a picked square not yet saved keeps showing.
          file: this.ui.profiling?.preview(picture, 'whole') ?? null,
          crop: new Crop(size.width, size.height)
        }
      }
    }
    this.ui.schedule()
  }

  cancel(): void {
    this._picked = null
    this.error = null
    this.ui.schedule()
  }

  async use(): Promise<void> {
    const picked = this._picked!
    let small: Uint8Array | null = null
    try {
      small = await this.ui.actions.cropPicture(picked.picture, picked.crop.square())
    } catch {}
    // Cancelled meanwhile.
    if (this._picked !== picked) return
    if (small === null) {
      this.error = "couldn't make that picture small enough"
    } else {
      this._picked = null
      this.error = this._used(small)
    }
    this.ui.schedule()
  }

  // The picture whole, a square over it to drag, and a slider to zoom.
  _render(): void {
    const { file, crop } = this._picked!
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
      down: () => (from = { x: crop.x, y: crop.y }),
      move: (dx, dy) => {
        crop.x = from.x
        crop.y = from.y
        crop.move(dx / scale, dy / scale)
        this._place()
      },
      end: () => (from = { x: crop.x, y: crop.y })
    })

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
      down: () => (zoomFrom = crop.zoom),
      move: (dx) => {
        const t = Math.min(1, Math.max(0, along(zoomFrom) + dx / (TRACK - KNOB)))
        crop.setZoom(1 + t * (most - 1))
        this._place()
      },
      end: () => (zoomFrom = crop.zoom)
    })

    const shown = this.root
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
    if (this.note !== null) {
      shown.appendChild(text(this.note, { color: colors.muted, fontSize: 11 }))
    }
    if (this.error !== null) {
      shown.appendChild(text(this.error, { color: colors.failed, fontSize: 11 }))
    }
    shown.appendChild(
      view({ flexDirection: 'row', alignItems: 'center', gap: 20 }, [
        link('cancel', () => this.cancel()),
        button('use this', () => this.use(), primary())
      ])
    )
    this._stage = { scale, along, most }
    this._place()
  }

  // The square, the shade around it and the knob, where the crop says.
  _place(): void {
    const { crop } = this._picked!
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
}
