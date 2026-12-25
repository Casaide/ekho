import { colors, view, text, press, clear } from './kit.ts'
import { glyph } from './icons.ts'
import style from './style.ts'
import Marks from './marks.ts'

// Where a message is written: anything to show before sending (`above`), then
// one line: the way to its options, the input and send. It grows only as more
// is typed, and once it's taller there's room over send for the count and a
// small cross to clear it all. How much of the limit is used runs along the
// bottom edge. It lays out and lights its parts; what they say, and what send,
// the options and the cross do, are the screen's.
export default class Composer {
  root: any
  input: any
  above: any
  marks: Marks
  _count: any
  _rule: any
  _used: any
  _rest: any
  _clear: any
  _corner: any
  _send: any
  _line: any
  _options: any
  _optionsColor: string
  _label: any
  _focused: boolean
  _ready: boolean
  _color: string
  _meterColor: string
  _word: string

  // `word`: what the button says, where nothing is sent.
  constructor(
    input: any,
    onsend: () => void,
    onclear: () => void,
    onoptions: () => void,
    word = 'send'
  ) {
    const look = style.composer
    this.input = input
    this.marks = new Marks(input)
    this.above = view({ paddingHorizontal: 18, gap: 6 })
    this._count = text('', look.count(false))
    this._rule = view(look.rule(false))
    this._used = view({ flex: 0 })
    this._rest = view({ flex: 1 })
    this._clear = press(view(look.clear(false), [glyph('clear', colors.muted)]), onclear)
    this._word = word
    const send = look.send(false, colors.accent, word)
    this._label = text(send.word, send.label)
    this._send = press(view({}, [this._label]), onsend)
    this._options = press(view({ display: 'none' }), onoptions)
    this._options.icon = 'attach'
    this._optionsColor = ''
    this._focused = false
    this._ready = false
    this._color = colors.accent
    this._meterColor = colors.accent

    this.input.on('focus', () => this._focus(true))
    this.input.on('blur', () => this._focus(false))

    this._corner = view(look.corner(false), [this._count, this._clear])
    this._line = view(look.line(false), [
      this._options,
      // A tap anywhere by the text is a tap on the input.
      press(view({ flex: 1 }, [view({}, [this.input, this.marks.root])]), () => this.input.focus()),
      view(look.end(!input.multiline), [this._corner, this._send])
    ])

    this.root = view(look.frame(), [
      this._rule,
      this.above,
      this._line,
      view(look.meter(colors.accent).track, [this._used, this._rest])
    ])
    this._paint()
  }

  // Whether there's room for the count and the cross: over send once the input
  // is taller than a line, beside it on a computer.
  setRoom(on: boolean): void {
    this._corner.style = style.composer.corner(on)
  }

  // `9/150`, red once it's too long; empty says nothing.
  setCount(value: string, over: boolean): void {
    this._count.text = value
    this._count.style = style.composer.count(over)
  }

  // How much of `limit` is used, along the bottom edge, in `color`.
  setMeter(used: number, limit: number, color: string): void {
    this._meterColor = color
    this._used.style = { ...style.composer.meter(color).used, flex: Math.min(used, limit) }
    this._rest.style = { flex: Math.max(0, limit - used) }
  }

  // The cross that clears what's typed, shown while there's something to.
  setClear(on: boolean): void {
    this._clear.style = style.composer.clear(on)
  }

  // Send, lit in `color` while there's something to send.
  setSend(ready: boolean, color: string): void {
    this._ready = ready
    this._color = color
    this._paint()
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

  _focus(on: boolean): void {
    this._focused = on
    this._paint()
  }

  _paint(): void {
    const look = style.composer
    const send = look.send(this._ready, this._color, this._word)
    this._rule.style = look.rule(this._focused)
    this._send.style = send.box
    this._label.style = send.label
  }
}
