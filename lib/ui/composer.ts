import { colors, view, text, press } from './kit.ts'
import { glyph } from './icons.ts'
import style from './style.ts'

// Where a message is written: anything to show before sending (`above`),
// the input with the count and a small cross to clear it in its corner, then
// a row along the bottom: how it goes (`route`, filled by the screen) and
// the language it goes out in and send at the right; how much of the limit is
// used runs along the bottom edge. It lays out and lights its parts; what
// they say, and what send, the language and the cross do, are the screen's.
export default class Composer {
  root: any
  input: any
  route: any
  above: any
  _count: any
  _rule: any
  _used: any
  _rest: any
  _clear: any
  _send: any
  _language: any
  _languageLabel: any
  _label: any
  _focused: boolean
  _ready: boolean
  _color: string
  _meterColor: string

  constructor(input: any, onsend: () => void, onclear: () => void, onlanguage: () => void) {
    const look = style.composer
    this.input = input
    this.route = view({ flexDirection: 'row', alignItems: 'center', flexShrink: 1 })
    this.above = view({ paddingHorizontal: 18, gap: 6 })
    this._count = text('', look.count(false))
    this._rule = view(look.rule(false))
    this._used = view({ flex: 0 })
    this._rest = view({ flex: 1 })
    this._clear = press(view(look.clear(false), [glyph('clear', colors.muted)]), onclear)
    this._label = text('SEND', look.send(false, colors.accent).label)
    this._send = press(view({}, [this._label]), onsend)
    this._languageLabel = text('', look.language(false).label, 1)
    this._language = press(view({ display: 'none' }, [this._languageLabel]), onlanguage)
    this._focused = false
    this._ready = false
    this._color = colors.accent
    this._meterColor = colors.accent

    this.input.on('focus', () => this._focus(true))
    this.input.on('blur', () => this._focus(false))

    this.root = view(look.frame(), [
      this._rule,
      this.above,
      // A tap anywhere on the text's line is a tap on the input.
      press(view({}, [this.input, view(look.corner(), [this._count, this._clear])]), () =>
        this.input.focus()
      ),
      view(look.tools(), [this.route, view({ flex: 1 }), this._language, this._send]),
      view(look.meter(colors.accent).track, [this._used, this._rest])
    ])
    this._paint()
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

  // The language it goes out in, lit when it's not as typed; null leaves
  // the choice out.
  setLanguage(name: string | null, on: boolean): void {
    const look = style.composer.language(on)
    this._language.style = { ...look.box, display: name === null ? 'none' : 'flex' }
    this._languageLabel.style = { ...this._languageLabel.style, ...look.label }
    this._languageLabel.text = (name ?? '') + ' ▴'
  }

  _focus(on: boolean): void {
    this._focused = on
    this._paint()
  }

  _paint(): void {
    const look = style.composer
    const send = look.send(this._ready, this._color)
    this._rule.style = look.rule(this._focused)
    this._send.style = send.box
    this._label.style = send.label
  }
}
