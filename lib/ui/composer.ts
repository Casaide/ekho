import { colors, view, text, press, clear } from './kit.ts'
import style from './style.ts'

// Where a message is written: anything to show before sending (`above`),
// the input with the count in its corner, then one row of buttons along the
// bottom: how it goes (`route`, filled by the screen), the tools, and send at
// the right; how much of the limit is used runs along the bottom edge. It
// lays out and lights its parts; what they say, and what send and the tools
// do, are the screen's.
export default class Composer {
  root: any
  input: any
  route: any
  above: any
  _count: any
  _rule: any
  _used: any
  _rest: any
  _tools: any
  _send: any
  _label: any
  _focused: boolean
  _ready: boolean
  _color: string
  _meterColor: string

  constructor(input: any, onsend: () => void) {
    const look = style.composer
    this.input = input
    this.route = view({ flexDirection: 'row', alignItems: 'center', flexShrink: 1 })
    this.above = view({ paddingHorizontal: 18, gap: 6 })
    this._count = text('', look.count(false))
    this._rule = view(look.rule(false))
    this._used = view({ flex: 0 })
    this._rest = view({ flex: 1 })
    this._tools = view({ flexDirection: 'row', alignItems: 'center', gap: look.tools().gap })
    this._label = text('SEND', look.send(false, colors.accent).label)
    this._send = press(view({}, [this._label]), onsend)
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
      press(view({}, [this.input, view(look.corner(), [this._count])]), () => this.input.focus()),
      view(look.tools(), [this.route, this._tools, view({ flex: 1 }), this._send]),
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

  // The tools left of send, in order; each from `tool`.
  setTools(nodes: any[]): void {
    clear(this._tools)
    for (const node of nodes) this._tools.appendChild(node)
  }

  // Send, lit in `color` while there's something to send.
  setSend(ready: boolean, color: string): void {
    this._ready = ready
    this._color = color
    this._paint()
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

// A button for the composer's row: an icon or a short word in a box, lit in
// `color` while `on`.
export function tool(
  content: (color: string) => any,
  onpress: () => void,
  on = false,
  color = colors.accent
): any {
  const look = style.composer.tool(on, color)
  return press(view(look.box, [content(look.color)]), onpress)
}
