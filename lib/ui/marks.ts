import type { Spot } from '../mentions.ts'
import spans from '#spans'
import { colors, view, text, clear, font } from './kit.ts'
import style from './style.ts'

type Spans = (text: string, spots: Spot[], color: string) => any

// Parts of what's typed, in a colour of their own while it's typed: names
// mentioned. bare-native has no such thing. On Android they're in the field's
// own text. On Linux, where it's one line of a fixed-width font, each is drawn
// over its place in it. A Mac's field sets its text in by its own margins, so
// it has none until that's been looked at on one.
export default class Marks {
  // Over the input, in its box.
  root: any

  _input: any
  _spans: Spans | null
  _shown: string

  // `coloured`: the field's own text with colours in it, where it holds them.
  constructor(input: any, coloured: Spans | null = spans) {
    this.root = view(style.marks.layer())
    this._input = input
    this._spans = coloured
    this._shown = ''
    if (coloured !== null) {
      this._forget()
    } else if (Bare.platform === 'linux') {
      // Selected text is the field's to show.
      input.on('selectionchange', ({ start, end }: Spot) => {
        this.root.style = { ...style.marks.layer(), display: start === end ? 'flex' : 'none' }
      })
    }
  }

  // The `spots` of what's in the box, or none.
  show(value: string, spots: Spot[]): void {
    // Typing around one moves it by itself: only another set is written, as
    // that restarts the keyboard's word.
    const now = this._spans
      ? spots.map(({ start, end }) => value.slice(start, end)).join('\n')
      : spots.map(({ end }) => value.slice(0, end)).join('\n')
    if (now === this._shown) return
    if (this._spans === null && Bare.platform === 'linux') this._draw(value, spots)
    else if (this._spans !== null && value !== '')
      this._write(this._spans(value, spots, colors.lora))
    this._shown = now
  }

  _write(coloured: any): void {
    const input = this._input
    const { start, end } = input.selection
    // Fenced off, as bare-native does for `value`, or it reads as typed.
    input._writing = true
    try {
      input._native.text = coloured
    } finally {
      input._writing = false
    }
    input.selection = { start, end }
    // Not kept: see Thread._take.
    input.selection = null
  }

  _draw(value: string, spots: Spot[]): void {
    clear(this.root)
    for (const { start, end } of spots) {
      const { row, before, name } = style.marks.over()
      this.root.appendChild(
        view(row, [
          text(solid(value.slice(0, start)), { ...before, fontFamily: font }, 1),
          text(solid(value.slice(start, end)), { ...name, fontFamily: font }, 1)
        ])
      )
    }
  }

  // Text put in the box by code has no colours.
  _forget(): void {
    const write = this._input._write
    this._input._write = (value: string) => {
      write.call(this._input, value)
      this._shown = ''
    }
  }
}

// Spaces at an end count for nothing in a text's width.
function solid(value: string): string {
  return value.replaceAll(' ', '\u00a0')
}
