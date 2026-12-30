import { colors, view, text, press, clear, fromEdge, restyle } from './kit.ts'
import { glyph } from './icons.ts'
import type { Kind } from './icons.ts'
import style from './style.ts'
import Marks from './marks.ts'
import theme, { mix } from '../theme.ts'

// The box a message is written in, as it looks over the page: solid, for what
// covers the words.
export const filled = (): string => mix(colors.text, theme.current.page ?? colors.ground, 0.06)

// How much of the limit is used before it's worth saying.
const NEAR = 0.75

// Where a message is written: anything to show before sending (`above`), then
// one line: the way to its options, the input and send, round as the microphone
// it takes the place of, so the words keep their width. It grows only as more
// is typed, and once it's taller there's room over send for a small cross to
// clear it all. Close to the limit it says how much is left, and a line fills
// under it. It lays out and lights its parts; what send, the options and the
// cross do, is the screen's.
export default class Composer {
  root: any
  input: any
  above: any
  marks: Marks
  _count: any
  _used: any
  _rest: any
  _clear: any
  _corner: any
  _send: any
  _line: any
  _words: any
  _end: any
  // The microphone in place of send, where one can be recorded.
  _mic: any
  _options: any
  _optionsColor: string
  _disc: any
  _icon: Kind
  // What send was last drawn as.
  _drawn: string

  // `icon`: what the button shows, where nothing is sent.
  constructor(
    input: any,
    onsend: () => void,
    onclear: () => void,
    onoptions: () => void,
    icon: Kind = 'send'
  ) {
    const look = style.composer
    this.input = input
    this.marks = new Marks(input)
    this.above = view({ paddingHorizontal: 18, gap: 6 })
    this._count = text('', look.count(false), 1)
    this._used = view({ flex: 0 })
    this._rest = view({ flex: 1 })
    this._clear = press(view(look.clear(false), [glyph('clear', colors.muted)]), onclear)
    this._icon = icon
    this._drawn = ''
    this._disc = view({})
    this._send = press(view(look.send(), [this._disc]), onsend)
    this._send.icon = icon
    this._options = press(view({ display: 'none' }), onoptions)
    this._options.icon = 'attach'
    this._optionsColor = ''

    this._corner = view(look.corner(false, !input.multiline), [
      ...(input.multiline ? [this._clear, this._count] : [this._count, this._clear])
    ])
    this._words = view({ flex: 1, flexDirection: 'row', alignItems: 'flex-end' }, [
      this._options,
      // A tap anywhere by the text is a tap on the input.
      press(view({ flex: 1 }, [view({}, [this.input, this.marks.root])]), () => this.input.focus())
    ])
    this._end = view(look.end(!input.multiline), [this._corner, this._send])
    this._mic = null
    this._line = view(look.line(false), [this._words, this._end])

    this.root = view(look.frame(), [
      this.above,
      this._line,
      view(look.meter(colors.accent).track, [this._used, this._rest])
    ])
    this.setSend(false, colors.accent)
  }

  // Whether there's room for the count and the cross: over send once the input
  // is taller than a line, beside it on a computer.
  setRoom(on: boolean): void {
    this._corner.style = style.composer.corner(on, !this.input.multiline)
  }

  // Voice notes: the microphone, by send, and what covers the text meanwhile.
  setRecording(mic: any, cover: any): void {
    this._mic = mic
    this._end.appendChild(mic)
    this._words.appendChild(cover)
  }

  // The microphone in place of send, in the colour of who can hear it.
  setMic(on: boolean, color: string): void {
    if (this._mic === null) return
    restyle(this._mic, { display: on ? 'flex' : 'none', backgroundColor: color })
    restyle(this._send, { display: on ? 'none' : 'flex' })
    // Slid away from where the system's own swipe back begins.
    if (on) fromEdge(this._mic, 40, 40)
  }

  // How much of `limit` is used: on a phone what's left, once that's little, and
  // how full it is under the box, in `color`; `9/150` on a computer, where
  // there's room beside the words. Red once it's too long.
  setUsed(used: number, limit: number, color: string): void {
    const near = used > limit * NEAR
    const left = near ? String(limit - used) : ''
    this._count.text = this.input.multiline ? left : used > 0 ? used + '/' + limit : ''
    this._count.style = {
      ...style.composer.count(used > limit),
      display: this._count.text === '' ? 'none' : 'flex'
    }
    this._used.style = {
      ...style.composer.meter(color).used,
      flex: near ? Math.min(used, limit) : 0
    }
    this._rest.style = { flex: near ? Math.max(0, limit - used) : 1 }
  }

  // The cross that clears what's typed, shown while there's something to.
  setClear(on: boolean): void {
    this._clear.style = style.composer.clear(on)
  }

  // Send, lit in the colour of who can read it while there's something to send.
  setSend(ready: boolean, color: string): void {
    const drawn = ready ? color : ''
    if (drawn === this._drawn && this._disc.children.length > 0) return
    this._drawn = drawn
    const { disc, ink } = style.composer.disc(ready, color)
    this._disc.style = disc
    clear(this._disc)
    this._disc.appendChild(glyph(this._icon, ink))
  }

  // The way to the options for what's written, lit while one is on; null
  // where there are none.
  setOptions(on: boolean | null): void {
    const { box, color } = style.composer.options(on === true)
    this._options.style = { ...this._options.style, ...box, display: on === null ? 'none' : 'flex' }
    this._line.style = style.composer.line(on !== null)
    if (color === this._optionsColor) return
    this._optionsColor = color
    clear(this._options)
    this._options.appendChild(glyph('attach', color))
  }
}
