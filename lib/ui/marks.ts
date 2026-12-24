import type { Spot } from '../mentions.ts'
import spans from '#spans'
import { colors, view, text, clear, font } from './kit.ts'
import style from './style.ts'

// How long nothing's typed before a deleted name's colour is taken off (ms):
// longer than a held key takes to repeat.
const PAUSE = 500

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
  _value: string | null
  _spots: Spot[]
  // Part of a name in its colour is left where it was deleted from.
  _stale: boolean
  _pause: any

  // `coloured`: the field's own text with colours in it, where it holds them.
  constructor(input: any, coloured: Spans | null = spans) {
    this.root = view(style.marks.layer())
    this._input = input
    this._spans = coloured
    this._shown = ''
    this._value = null
    this._spots = []
    this._stale = false
    this._pause = null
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
    if (this._spans !== null) return this._colour(value, spots, this._spans)
    if (Bare.platform !== 'linux') return
    const now = spots.map(({ end }) => value.slice(0, end)).join('\n')
    if (now !== this._shown) this._draw(value, spots)
    this._shown = now
  }

  // Writing to the field restarts the keyboard: the word it's on, and a key
  // held down. So it's only for another set of names, as typing around one
  // moves its colour with it, and never when nothing was typed: who's there
  // may change halfway a word. A name being deleted waits for a pause.
  _colour(value: string, spots: Spot[], coloured: Spans): void {
    if (value === this._value) return
    clearTimeout(this._pause)
    const names = spots.map(({ start, end }) => value.slice(start, end))
    const write = () => {
      this._stale = false
      this._shown = names.join('\n')
      this._write(coloured(value, spots, colors.lora))
    }
    this._value = value
    this._spots = spots
    if (value === '') {
      this._stale = false
      this._shown = ''
    } else if (this._shown.split('\n').some((name) => name !== '' && !names.includes(name))) {
      this._stale = true
      this._pause = setTimeout(() => !this._input.destroyed && write(), PAUSE)
    } else if (this._stale || names.join('\n') !== this._shown) {
      write()
    }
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
          text(solid(value.slice(0, start)), { ...before, fontFamily: font() }, 1),
          text(solid(value.slice(start, end)), { ...name, fontFamily: font() }, 1)
        ])
      )
    }
  }

  // Text put in the box by code has no colours.
  _forget(): void {
    const write = this._input._write
    this._input._write = (value: string) => {
      write.call(this._input, value)
      clearTimeout(this._pause)
      this._stale = false
      this._shown = ''
      this._value = null
    }
    // Typed or pasted over, its colour is lost, or left on what's there now.
    this._input.on('keypress', ({ start, end }: Spot) => {
      if (this._spots.some((spot) => start <= spot.start && end >= spot.end)) this._stale = true
    })
  }
}

// Spaces at an end count for nothing in a text's width.
function solid(value: string): string {
  return value.replaceAll(' ', '\u00a0')
}
