import native from 'bare-native'
import b4a from 'b4a'
import theme from '../theme.ts'
import traits from '../cards/traits.ts'
import { quiet } from '../cards/draw.ts'
import type { Paper } from '../cards/traits.ts'
import type { Drawn } from '../cards/icons.ts'
import type Pictures from '../cards/pictures.ts'
import Fingers from '../fingers.ts'
import type { Shift } from '../fingers.ts'
import type Link from '../link.ts'
import style from './style.ts'
import LetGo, { MANY } from './let-go.ts'
import { toggle } from './toggle.ts'
import dimmed from '#dimmed'

const { View, Text, TextInput, ScrollView, ActivityIndicator, Image } = native
export const { colors } = theme

// Where cards and landscapes are drawn, or null where nothing can be written.
let pictures: Pictures | null = null

export function setPictures(to: Pictures | null): void {
  pictures = to
}

export function drawings(): Pictures | null {
  return pictures
}

// The small set of pieces every screen is built from, in the look on now
// (style.ts).

// Old views are let go of in time, where that has a limit (let-go.ts). What
// each holds: a box and its background, or the words with their styles too,
// made once and again when styled.
const letGo = Bare.platform === 'android' ? new LetGo() : null
const BOX = 2
const WORDS = 10
// A picture as big as a few screens: few references, but some 12 MB that go
// only with them, so a handful of those is a lot too.
const LARGE = MANY / 8

// One like that was shown, in place of another or not.
export function pictured(): void {
  letGo?.add(LARGE)
}

export function view(style: object, children: any[] = []): any {
  letGo?.add(BOX)
  const v = new View()
  v.style = style
  for (const child of children) v.appendChild(child)
  return v
}

// Its style changed in these ways, and only if any is a change: each one laid
// out and painted anew costs a phone more than asking.
export function restyle(node: any, change: Record<string, unknown>): void {
  if (Object.keys(change).every((name) => node.style[name] === change[name])) return
  node.style = { ...node.style, ...change }
}

export function text(value: string, style: object, lines = 0): any {
  letGo?.add(WORDS)
  const t = new Text(value)
  t.style = { ...(lines ? lined(value, style) : {}), ...style }
  if (lines) {
    t.numberOfLines = lines
    // bare-native pads a text on Android by half of what its line height adds
    // to every line it would take uncut, so a long one is pushed down out of
    // its own box when it's measured again without being placed. The line
    // height alone leaves the room it needs.
    if (Bare.platform === 'android') t._pad = () => {}
  } else if (Bare.platform === 'android') {
    roomy(t)
  }
  return Bare.platform === 'darwin' ? centring(t) : t
}

// What a Mac's text field keeps to itself at its sides, over what bare-native
// leaves for that, when its words are centred.
const CENTRED = 4

// A text that has all its field needs on a Mac when it's centred. bare-native
// measures as for one that isn't, so the line wrapped once more than there was
// room for, and its last word or letter was gone.
export function centring(t: any): any {
  const measure = t._layout.measure
  t._layout.measure = (across: number, ...args: number[]) => {
    const sides = t.style.textAlign === 'center' ? CENTRED : 0
    const { width, height } = measure(across - sides, ...args)
    return { width: width + sides, height }
  }
  return t
}

// A text whose box holds all its lines. bare-native gives it its line height
// for each, but Android can draw them taller: it spaces them by what the line
// height adds to letters of its own size, so bigger ones take more, and so do
// emoji and other scripts. A long message then lost its last lines.
// `_leading` is what the line height leaves over all the lines, in pixels, and
// less than nothing by what's missing; `_lineHeight` is the same line height
// in pixels.
export function roomy(t: any): any {
  const measure = t._layout.measure
  t._layout.measure = (...args: number[]) => {
    const { width, height } = measure(...args)
    if (t._leading >= 0) return { width, height }
    // The most a pixel can be: the line height was rounded to a whole one.
    const pixel = t.style.lineHeight / (t._lineHeight - 0.5)
    return { width, height: height + Math.ceil(-t._leading * pixel) }
  }
  return t
}

// A text in a box fitted to it, with a point to spare: a box rounded down to
// whole pixels wraps its line once more than measured.
export function fitted(t: any): any {
  const measure = t._layout.measure
  t._layout.measure = (...args: number[]) => {
    const { width, height } = measure(...args)
    return { width: width + 1, height }
  }
  return t
}

const TALL = /[\u0590-\u1cff\ua800-\ufdff]/

// Words cut to fewer lines than they'd fill get the average line's height from
// bare-native on Android, which leaves out the room the last one needs, and
// cuts the ends off letters like g and y. A line height of their own keeps it.
// Taller scripts (Arabic, Thai) keep the font's own.
function lined(value: string, style: { fontSize?: number }): object {
  if (Bare.platform !== 'android' || style.fontSize === undefined || TALL.test(value)) return {}
  return { lineHeight: Math.ceil(style.fontSize * 1.3) }
}

export function input(
  placeholder: string,
  opts: { secureTextEntry?: boolean; multiline?: boolean; exact?: string[] } = {}
): any {
  const { exact = [], ...own } = opts
  const i = new TextInput(own)
  dimPlaceholder(i)
  i.placeholder = style.say(placeholder, exact)
  i.autoCapitalize = 'none'
  i.autoCorrect = false
  i.style = field()
  // The system's focus ring is another colour and shape on every platform:
  // the field's own border lights in the accent instead.
  i.focusRing = false
  i.on('focus', () => (i.style = { ...i.style, borderColor: colors.accent }))
  i.on('blur', () => (i.style = { ...i.style, borderColor: colors.edge }))
  return i
}

// What an empty field says, dimmer than anything typed. bare-native has no
// colour for it: on Android it's the app's own style (`Ekho.EditText` in
// android/res/values/themes.xml), and on macOS it's drawn here, again each
// time the words or the font change.
function dimPlaceholder(i: any): void {
  if (Bare.platform !== 'darwin' || i.multiline) return
  const placed = i._placed
  const paint = i._paint
  i._placed = function (value: string) {
    placed.call(this, value)
    this._text.placeholderAttributedString = dimmed(value, this._text.font, colors.hint)
  }
  i._paint = function (properties: object) {
    paint.call(this, properties)
    if (this.placeholder !== '') this._placed(this.placeholder)
  }
}

// A text field of `lines` lines: a multiline input has no height of its own.
export function lines(count: number): object {
  return { ...field(), height: count * FIELD_LINE + 20 }
}

const FIELD_LINE = 23

// A text field's look; `box` is the same for a view holding text.
export function field(): object {
  return { fontSize: 17, color: colors.text, ...box() }
}

export function box(): object {
  return {
    backgroundColor: colors.field,
    borderWidth: 1.5,
    borderColor: colors.edge,
    borderRadius: style.corner.button,
    padding: 12
  }
}

// A scrolling box. Its padding goes on a view inside it, `content`: Android
// and Linux size what scrolls from its children's frames alone (bare-native
// 0.3.8, scroll-view/android.js and linux.js), so padding set on the scroll
// view's own content is lost at the bottom, and the last row stops flush
// against the edge, or under the navigation bar.
class Scroll extends ScrollView {
  _inner: any

  constructor(contentStyle: object) {
    super()
    this._inner = view(contentStyle)
    super.appendChild(this._inner)
    // ekho draws its own bar (Scroller). AppKit's is the one platform bar
    // that can be turned off from here; Android's is off in the app's theme
    // (android/res/values/themes.xml), and Linux keeps GTK's, for tests.
    if (Bare.platform === 'darwin') (this.native as any).hasVerticalScroller = false
  }

  get content(): any {
    return this._inner
  }
}

// The scrollbar: a thin bar in the theme's accent, square like the rest.
// On a phone it shows only while the list moves, as the platform's does; on
// a desktop it stays, faint, and can be dragged, or clicked to jump.
const DESKTOP = Bare.platform === 'darwin' || Bare.platform === 'linux' || Bare.platform === 'win32'
const LINUX = Bare.platform === 'linux'
const BAR = 3
// What holds the bar: room for its glow on a phone, where it takes no
// touches; on a desktop, a narrow strip a mouse can grab, so rows and the
// wheel keep the rest.
const RAIL = DESKTOP ? 8 : 14
// Kept from the ends, and never shorter than this.
const INSET = 4
const SHORTEST = 28
// How long it stays lit after the list stops.
const REST = 900
const LIT = 0.9
const RESTING = DESKTOP ? 0.3 : 0
// How long scrolls after ekho places the list count as its own.
const PLACING = 300

// Where the bar goes for a viewport `height` tall over `content`, scrolled
// to `offset`: its top and length, or null when everything fits.
export function thumb(
  height: number,
  content: number,
  offset: number
): { top: number; length: number } | null {
  const track = height - INSET * 2
  // Nothing to scroll, or no room to show where.
  if (content <= height + 1 || track < SHORTEST) return null
  const length = Math.min(track, Math.max(SHORTEST, (track * height) / content))
  // Clamped: a list pulled past its ends bounces, and the bar stays put.
  const along = Math.min(1, Math.max(0, offset / (content - height)))
  return { top: INSET + along * (track - length), length }
}

// The offset a bar dragged to `top` stands for: `thumb` the other way.
export function offsetAt(height: number, content: number, top: number, length: number): number {
  const room = height - INSET * 2 - length
  const along = room <= 0 ? 0 : Math.min(1, Math.max(0, (top - INSET) / room))
  return along * (content - height)
}

// The scroll view with ekho's bar over its right edge. It passes on what
// screens use of a scroll view: `content`, `contentOffset` and `scroll`
// events; `layout` is its own, the same frame.
class Scroller extends View {
  _view: Scroll
  _rail: any
  _bar: any
  _height: number
  _content: number
  _offset: number
  _at: { top: number; length: number } | null
  _rest: ReturnType<typeof setTimeout> | null
  // Where ekho last put the list, and until when scrolls are taken as its
  // placing settling, not the reader's.
  _target: number | null
  _placed: number
  _nudged: number
  // Where a drag started: the pointer, and the bar's top then.
  _grab: { y: number; top: number } | null

  constructor(contentStyle: object, style: object) {
    super()
    this.style = style
    this._view = new Scroll(contentStyle)
    this._view.style = { flex: 1 }
    this._bar = view({
      position: 'absolute',
      top: 0,
      right: DESKTOP ? (RAIL - BAR) / 2 : INSET,
      width: BAR,
      height: 0,
      backgroundColor: colors.accent,
      opacity: RESTING,
      display: 'none',
      // Presses go to the rail around it, which handles the drag.
      pointerEvents: 'none'
    })
    this._rail = view(
      {
        position: 'absolute',
        top: 0,
        bottom: 0,
        right: 0,
        width: RAIL,
        pointerEvents: 'none'
      },
      [this._bar]
    )
    super.appendChild(this._view)
    super.appendChild(this._rail)

    this._height = 0
    this._content = 0
    this._offset = 0
    this._at = null
    this._rest = null
    this._target = null
    this._placed = 0
    this._nudged = 0
    this._grab = null

    this._view.on('layout', (frame: { height: number }) => {
      this._height = frame.height
      this._size()
    })
    this._view.content.on('layout', (frame: { height: number }) => {
      this._content = frame.height
      this._size()
    })
    this._view.on('scroll', (offset: { x: number; y: number }) => {
      this._offset = offset.y
      this._move()
      // Only the reader's scrolls light it. Opening a chat puts it at its
      // end, and a lit bar there, long over a short chat, reads as a line
      // running down from the last message.
      if (!this._ours(offset.y)) this._light()
      this.emit('scroll' as any, offset as any)
    })

    if (DESKTOP) this._draggable()
  }

  get content(): any {
    return this._view.content
  }

  get contentOffset(): { x: number; y: number } {
    return this._view.contentOffset
  }

  // Placed by ekho, not the reader: the bar moves but stays unlit, through
  // the scrolls the layout catching up makes after it.
  set contentOffset(value: { x?: number; y?: number }) {
    this._target = value.y ?? null
    this._placed = Date.now() + PLACING
    this._view.contentOffset = value
  }

  // What's in it drawn `by` further up than it's scrolled. Android's own list
  // grows a moment after its layout, and can't be scrolled there until then:
  // drawn where it's going meanwhile, it never shows anywhere else.
  nudge(by: number): void {
    if (by === this._nudged) return
    this._nudged = by
    const { content } = this._view
    content.style = { ...content.style, transform: by === 0 ? [] : [{ translateY: -by }] }
  }

  // A scroll ekho made: soon after placing the list, or landing where it was
  // put (clamped to the content), however late a busy start delivers it.
  // Anywhere else is the reader's, and the place is forgotten.
  _ours(y: number): boolean {
    if (Date.now() < this._placed) return true
    if (this._target === null) return false
    const end = Math.max(0, this._content - this._height)
    if (Math.abs(y - Math.min(this._target, end)) < 1) return true
    this._target = null
    return false
  }

  // Out of the way of a row slid aside, whose buttons are under it.
  hush(on: boolean): void {
    const display = on ? 'none' : 'flex'
    if (this._rail.style.display === display) return
    this._rail.style = { ...this._rail.style, display }
  }

  // Its length and place, when the list or the viewport changed size.
  _size(): void {
    this._at = thumb(this._height, this._content, this._offset)
    // Grabbable only while there's a bar, and only by a mouse.
    const grab = DESKTOP && this._at !== null ? 'auto' : 'none'
    if (this._rail.style.pointerEvents !== grab) {
      this._rail.style = { ...this._rail.style, pointerEvents: grab }
    }
    if (this._at === null) {
      this._bar.style = { ...this._bar.style, display: 'none' }
      return
    }
    this._bar.style = {
      ...this._bar.style,
      display: 'flex',
      height: this._at.length,
      transform: [{ translateY: this._at.top }]
    }
  }

  // Its place alone, as the list scrolls: a transform, so nothing is laid
  // out again.
  _move(): void {
    const at = thumb(this._height, this._content, this._offset)
    if (at === null || this._at === null || at.length !== this._at.length) return this._size()
    this._at = at
    this._bar.style = { ...this._bar.style, transform: [{ translateY: at.top }] }
  }

  _light(): void {
    if (this._bar.style.opacity !== LIT) this._bar.style = { ...this._bar.style, opacity: LIT }
    if (this._rest !== null) clearTimeout(this._rest)
    this._rest = setTimeout(() => {
      this._rest = null
      if (this._grab !== null || this._bar.destroyed) return
      this._bar.style = { ...this._bar.style, opacity: RESTING }
    }, REST)
  }

  // A mouse on the rail: drag the bar, or click above or below it to bring
  // it there.
  _draggable(): void {
    this._rail.on('pointerdown', (e: { y: number }) => {
      if (this._at === null) return
      const { top, length } = this._at
      if (e.y < top || e.y > top + length) {
        const room = this._height - INSET * 2 - length
        const to = INSET + Math.min(room, Math.max(0, e.y - length / 2 - INSET))
        this._view.contentOffset = { y: offsetAt(this._height, this._content, to, length) }
        this._grab = { y: e.y, top: to }
      } else {
        this._grab = { y: e.y, top }
      }
      this._light()
    })
    this._rail.on('pointermove', (e: { y: number }) => {
      if (this._grab === null || this._at === null) return
      const to = this._grab.top + e.y - this._grab.y
      this._view.contentOffset = { y: offsetAt(this._height, this._content, to, this._at.length) }
    })
    const release = () => {
      if (this._grab === null) return
      this._grab = null
      this._light()
    }
    this._rail.on('pointerup', release)
    this._rail.on('pointercancel', release)
  }
}

export function scroll(contentStyle: object, style: object = { flex: 1 }): any {
  return new Scroller(contentStyle, style)
}

export function chip(color: string): { color: string } & object {
  return {
    color,
    fontSize: 16,
    fontWeight: '500',
    paddingHorizontal: 14,
    paddingVertical: 11,
    borderWidth: 1,
    borderRadius: style.corner.button,
    borderColor: color === colors.muted ? colors.line : colors.edge
  } as { color: string } & object
}

export function chipBox(color: string): object {
  const { color: _, ...box } = chip(color)
  return box
}

// What a screen is for: solid, so nothing beside it is taken for it.
export function primary(): { color: string } & object {
  return {
    ...chip(colors.onSolid),
    backgroundColor: colors.solid,
    borderColor: colors.solid,
    fontWeight: '600'
  } as { color: string } & object
}

// A label in a box that acts on a tap or click. Pointer events arrive on
// views, so the text sits inside one. `exact`: someone's words or a name, shown
// as they are in every look; `names`: those in it, if it's more than that.
export function button(
  label: string,
  onpress: () => void,
  own: {
    color: string
    fontSize?: number
    fontWeight?: string
    exact?: boolean
    names?: string[]
    [key: string]: unknown
  },
  onhold?: () => void
): any {
  const { color, fontSize = 16, fontWeight = 'normal', exact = false, names = [], ...box } = own
  return press(
    view({ alignSelf: 'flex-start', ...box, cursor: 'pointer' }, [
      text(exact ? label : style.say(label, names), { color, fontSize, fontWeight })
    ]),
    onpress,
    onhold
  )
}

// Plain text that acts on a tap, for links in running text: ‹, info, edit.
export function link(label: string, onpress: () => void, own: object = {}): any {
  return press(
    view({ cursor: 'pointer', paddingVertical: 4 }, [
      text(style.say(label), {
        color: colors.text,
        fontSize: 16,
        textDecorationLine: 'underline',
        ...own
      })
    ]),
    onpress
  )
}

// Back, at the top left: a 44 px square, the smallest target a thumb hits
// every time, though the arrow is small.
export function back(onpress: () => void, glyph = '‹'): any {
  return press(
    view(
      {
        width: 44,
        height: 44,
        marginLeft: -10,
        alignItems: 'center',
        justifyContent: 'center',
        cursor: 'pointer'
      },
      [text(glyph, { color: colors.text, fontSize: glyph === '‹' ? 26 : 20 })]
    ),
    onpress
  )
}

// How far a finger may drift and still tap; how far right a swipe must go,
// mostly sideways, to go back.
const SLOP = 12
// How far a finger moves before its direction is settled: under the 8 dp
// after which Android's scrolling list takes a touch that goes up or down.
const AXIS = 6
const SWIPE = 70
// How much of the way up or down a swipe may go for each bit sideways.
const LEAN = 0.7
// How long a finger rests on something to hold it rather than tap it.
const HOLD = 450

// What a swipe right does: set by the app shell, which knows where back is.
let swipeBack: () => void = () => {}

export function setSwipeBack(fn: () => void): void {
  swipeBack = fn
}

// Android's lists take a touch once it has gone a little up or down, so a swipe
// on something in one was lost to scrolling. Held from the start, until it
// turns out to go up or down. Set by the app, where there's something to ask.
let holdTouch: (node: any, on: boolean) => void = () => {}

export function setHoldTouch(fn: (node: any, on: boolean) => void): void {
  holdTouch = fn
}

// The system's own swipe back begins at the edge of the screen, and takes the
// finger from what's there. Set by the app, where there's something to ask.
let keepEdge: (node: any, width: number, height: number) => void = () => {}

export function setKeepEdge(fn: (node: any, width: number, height: number) => void): void {
  keepEdge = fn
}

// This one, of that size, is slid from the edge itself. Said each time it's
// drawn, as the app may come to be asked only later.
export function fromEdge(node: any, width: number, height: number): void {
  keepEdge(node, width, height)
}

// Acts on a tap or click, and dims while pressed so the touch shows. A finger
// that moves isn't a tap (it was scrolling), and a swipe right goes back.
//
// The action runs after the event, not during it: it often rebuilds the
// screen, and destroying the view being touched while it handles the touch
// can crash the app.
//
// `onhold`, if given, runs when a finger rests on it, instead of the tap;
// `onswipe`, when it's swiped to the left: it follows the finger, then slides
// back. `moves` is what follows it, for a node that's part of something larger.
export function press(
  node: any,
  onpress: () => void,
  onhold?: () => void,
  onswipe?: () => void,
  moves = node
): any {
  const dim = (opacity: number) => (node.style = { ...node.style, opacity })
  // Where a swiped row is, sideways.
  const at = { x: 0 }
  gesture(node, {
    down: () => dim(0.5),
    cancel: () => dim(1),
    tap: () => {
      dim(1)
      setTimeout(onpress, 0)
    },
    hold:
      onhold &&
      (() => {
        dim(1)
        setTimeout(onhold, 0)
      }),
    drag: onswipe && ((dx) => shift(moves, at, dx)),
    left: onswipe && (() => slide(moves, at, onswipe!)),
    back: onswipe && (() => slide(moves, at))
  })
  return node
}

// How far a swiped message would go before it's faded out, and how long it
// takes to slide back.
const SLIDE = 420
const FRAMES = 10

// Moved sideways by `dx`, fading as it goes.
function shift(node: any, at: { x: number }, dx: number): number {
  at.x = dx
  node.style = {
    ...node.style,
    transform: [{ translateX: dx }],
    opacity: Math.max(0.2, 1 + dx / SLIDE)
  }
  return dx
}

// Back to its place, easing out over a few frames, then `done`.
function slide(node: any, at: { x: number }, done?: () => void): void {
  const from = at.x
  let frame = 0
  const step = () => {
    // Rebuilt under it as a redraw waiting for the touch to end ran: the
    // swipe was made, so it still counts.
    if (node.destroyed) {
      if (done) setTimeout(done, 0)
      return
    }
    frame++
    const t = 1 - (1 - frame / FRAMES) ** 3
    shift(node, at, from * (1 - t))
    if (frame < FRAMES) setTimeout(step, 16)
    else if (done) setTimeout(done, 0)
  }
  step()
}

// A screen coming in: from the right going forward (`from` 1), from the
// left coming back (-1), easing out over a few frames. All there from the
// first, never faded, and over before it's waited for. Only paint changes, so
// nothing is laid out again while it moves.
const ENTER = 24
const ENTER_FRAMES = 6

export function enter(node: any, from: 1 | -1): void {
  let frame = 0
  const step = () => {
    if (node.destroyed) return
    frame++
    const t = 1 - (1 - frame / ENTER_FRAMES) ** 3
    node.style = {
      ...node.style,
      transform: [{ translateX: from * ENTER * (1 - t) }]
    }
    if (frame < ENTER_FRAMES) setTimeout(step, 16)
  }
  step()
}

// Swipe right to go back, on a view that is otherwise inert: the empty space
// of a screen.
export function swipeable(node: any): any {
  gesture(node, {})
  return node
}

// Over a list while it fills with what was just opened: what it held before
// isn't tapped, and taking that away needn't be waited for. It has no colour of
// its own, so the page and the landscape at its foot are there from the first:
// `covered` hides what's under it.
export function cover(): any {
  return swipeable(
    view({
      position: 'absolute',
      top: 0,
      left: 0,
      right: 0,
      bottom: 0,
      display: 'none'
    })
  )
}

export function covered(cover: any, under: any, on: boolean): void {
  restyle(cover, { display: on ? 'flex' : 'none' })
  restyle(under, { opacity: on ? 0 : 1 })
}

// A finger on something pressable. A redraw rebuilds the view under it and
// the tap is lost, so redraws wait until it lifts (`whenUntouched`). A touch
// that never ends, on a view gone some other way, stops counting after a
// while.
const touch = { down: false, at: 0, waiting: [] as (() => void)[] }
const STUCK = 3000

function touchStart(): void {
  touch.down = true
  touch.at = Date.now()
}

// Still moving, so not one that never ends.
function touchMove(): void {
  if (touch.down) touch.at = Date.now()
}

function touchEnd(): void {
  if (!touch.down) return
  touch.down = false
  // After the tap's own action, which runs on the next turn.
  const waiting = touch.waiting
  touch.waiting = []
  setTimeout(() => {
    for (const fn of waiting) fn()
  }, 0)
}

// Run `fn` once no finger is down; true if it had to wait.
export function whenUntouched(fn: () => void): boolean {
  if (!touch.down || Date.now() - touch.at > STUCK) return false
  if (!touch.waiting.includes(fn)) touch.waiting.push(fn)
  return true
}

export function gesture(
  node: any,
  on: {
    down?: () => void
    cancel?: () => void
    tap?: (x: number) => void
    hold?: () => void
    left?: () => void
    // Swiping left: the finger's distance as it goes, giving back how far that
    // moved it; and a let-go short.
    drag?: (dx: number) => number
    back?: () => void
    // Dragged either way and let go, in place of the swipes above and of
    // going back: how far, and whether something else took the touch. Also
    // when it went up or down.
    slid?: (dx: number, taken: boolean) => void
  }
): void {
  let start: { x: number; y: number } | null = null
  // The first finger's: another put down beside it changes nothing.
  let finger: number | null = null
  let moved = false
  // Which way the touch is going, decided once it has moved past SLOP and
  // kept for the rest of it: sideways drags and swipes, up or down scrolls
  // and nothing else, so a row never slides while the list scrolls.
  let axis: 'x' | 'y' | null = null
  const sideways = on.drag !== undefined
  // How far it's been dragged: a touch, and on Linux the mouse, is reported
  // where it is on the moved view, so this is added back to know where it is.
  let dragged = 0
  const where = (e: { x: number; pointerType?: string }) =>
    e.x + (e.pointerType === 'touch' || (LINUX && e.pointerType === 'mouse') ? dragged : 0)
  let held: ReturnType<typeof setTimeout> | null = null
  const unhold = () => {
    if (held !== null) clearTimeout(held)
    held = null
  }
  // A view can go while a finger is on it: a busy list rebuilds under the
  // touch. Android then cancels the touch on it as it's removed, in the
  // middle of destroying it, and restyling a view in that state can crash
  // the app; elsewhere a resting finger would still hold it. Once it's gone,
  // the rest of the touch is ignored.
  const live =
    <T extends unknown[]>(fn: (...args: T) => void) =>
    (...args: T) => {
      if (node.destroyed) {
        touchEnd()
        return unhold()
      }
      fn(...args)
    }

  node.on(
    'pointerdown',
    live((e: Pointer) => {
      const id = e.pointerId ?? 0
      if (finger !== null && finger !== id) return
      finger = id
      start = { x: e.x, y: e.y }
      moved = false
      axis = null
      dragged = 0
      if (sideways) holdTouch(node, true)
      touchStart()
      on.down?.()
      if (on.hold) {
        held = setTimeout(
          live(() => {
            held = null
            start = null
            on.hold!()
          }),
          HOLD
        )
      }
    })
  )
  node.on(
    'pointermove',
    live((e: Pointer) => {
      if (start === null || (e.pointerId ?? 0) !== finger) return
      const dx = where(e) - start.x
      const dy = e.y - start.y
      if (axis === null && (Math.abs(dx) > AXIS || Math.abs(dy) > AXIS)) {
        // A thumb's swipe is an arc, so what's swiped takes one that isn't
        // quite level. Up or down is the list's again.
        axis = Math.abs(dx) > Math.abs(dy) * (sideways ? LEAN : 1) ? 'x' : 'y'
        if (sideways && axis === 'y') holdTouch(node, false)
      }
      if (Math.abs(dx) > SLOP || Math.abs(dy) > SLOP) {
        if (!moved) on.cancel?.()
        moved = true
        unhold()
      }
      if (on.drag && axis === 'x' && (dx < 0 || dragged !== 0 || on.slid)) {
        dragged = on.drag(on.slid ? dx : Math.min(0, dx))
      }
    })
  )
  node.on(
    'pointercancel',
    live(() => {
      start = null
      finger = null
      touchEnd()
      unhold()
      on.cancel?.()
      if (on.slid) {
        on.slid(dragged, true)
        dragged = 0
        return
      }
      // Taken all the same, as where the touch can't be held (`setHoldTouch`):
      // a sideways swipe half way there still counts, rather than snap back
      // under the thumb.
      if (on.left && axis === 'x' && -dragged > SWIPE / 2) on.left()
      else if (dragged !== 0) on.back?.()
      dragged = 0
    })
  )
  node.on(
    'pointerup',
    live((e: Pointer) => {
      if ((e.pointerId ?? 0) !== finger) return
      finger = null
      unhold()
      touchEnd()
      if (start === null) return
      const dx = where(e) - start.x
      start = null
      if (on.slid && moved) {
        dragged = 0
        on.slid(axis === 'x' ? dx : 0, false)
        return
      }
      if (axis === 'x' && dx > SWIPE) {
        on.cancel?.()
        setTimeout(swipeBack, 0)
        return
      }
      if (on.left && axis === 'x' && -dx > SWIPE) {
        dragged = 0
        on.left()
        return
      }
      if (dragged !== 0) on.back?.()
      dragged = 0
      if (!moved) on.tap?.(e.x)
    })
  )
}

// A finger or the mouse dragging on a view that doesn't move itself: each
// move as how far from where it went down, and `end` once it lifts. Redraws
// wait while it's down, so the view stays under it. One finger's: another
// put down beside it changes nothing.
export function drag(
  node: any,
  on: {
    down?: () => void
    move: (dx: number, dy: number) => void
    end?: () => void
    // Taken by the system, where that isn't the same as let go.
    cancel?: () => void
  }
): any {
  let start: { x: number; y: number; id: number } | null = null
  const end = (e: { pointerId?: number }, done = on.end) => {
    if (start === null || (e.pointerId ?? 0) !== start.id) return
    start = null
    touchEnd()
    // Gone under the finger: restyling it now can crash Android.
    if (!node.destroyed) done?.()
  }
  node.on('pointerdown', (e: Pointer) => {
    if (node.destroyed) return
    const id = e.pointerId ?? 0
    // The first finger again was never seen to lift.
    if (start !== null && start.id !== id) return
    start = { x: e.x, y: e.y, id }
    touchStart()
    on.down?.()
  })
  node.on('pointermove', (e: Pointer) => {
    if (start === null || (e.pointerId ?? 0) !== start.id || node.destroyed) return
    touchMove()
    on.move(e.x - start.x, e.y - start.y)
  })
  node.on('pointerup', (e: Pointer) => end(e))
  // Android cancels every finger at once, naming only the first.
  node.on('pointercancel', () => end({ pointerId: start?.id }, on.cancel ?? on.end))
  return node
}

interface Pointer {
  x: number
  y: number
  pointerId?: number
}

// One finger or more on a view that doesn't move itself, together: `down` as
// the first lands, `change` whenever one lands or lifts, `move` as how far
// they've gone since the last change, and `end` once none is left. Redraws
// wait meanwhile.
export function pinch(
  node: any,
  on: {
    down: (x: number, y: number) => void
    change: (count: number) => void
    move: (shift: Shift, count: number) => void
    end: () => void
  }
): any {
  const fingers = new Fingers()
  const end = () => {
    touchEnd()
    // Gone under the finger: restyling it now can crash Android.
    if (!node.destroyed) on.end()
  }
  node.on('pointerdown', (e: Pointer) => {
    if (node.destroyed) return
    fingers.down(e.pointerId ?? 0, e.x, e.y)
    touchStart()
    if (fingers.count === 1) on.down(e.x, e.y)
    on.change(fingers.count)
  })
  node.on('pointermove', (e: Pointer) => {
    if (node.destroyed || !fingers.move(e.pointerId ?? 0, e.x, e.y)) return
    touchMove()
    on.move(fingers.shift(), fingers.count)
  })
  node.on('pointerup', (e: Pointer) => {
    if (!fingers.up(e.pointerId ?? 0)) return
    if (fingers.count === 0) end()
    else if (!node.destroyed) on.change(fingers.count)
  })
  // Android cancels every finger at once, naming only the first.
  node.on('pointercancel', () => {
    if (fingers.count === 0) return
    fingers.clear()
    end()
  })
  return node
}

// Destroying a child removes it from its parent, so walk a copy.
export function clear(node: any): void {
  for (const child of [...node.children]) child.destroy()
}

// Draw what's in `box` anew. Those in `kept` are built once and drawn when
// they're wanted: one that was there and still is never leaves, as a field
// taken out and put back, even at once, loses the cursor and the keyboard.
export function redraw(box: any, kept: any[], draw: (content: Content) => void): void {
  for (const child of [...box.children]) if (!kept.includes(child)) child.destroy()
  const drawn: any[] = []
  draw({ appendChild: (node) => void drawn.push(node) })
  for (const child of [...box.children]) if (!drawn.includes(child)) detach(child)
  drawn.forEach((node, i) => {
    if (box.children[i] !== node) box.insertChild(node, i)
  })
}

// What a page is drawn into, top to bottom.
export type Content = { appendChild(node: any): void }

// Take a node out of wherever it is, to place it again.
export function detach(node: any): void {
  if (node.parent !== null) node.parent.removeChild(node)
}

// A one-point line between sections.
export function rule(color = colors.line): any {
  return view({ height: 1, backgroundColor: color })
}

// The one thing a page asks you to do: solid, from edge to edge, in the
// colours of the card it's under.
export function action(
  words: string,
  onpress: () => void,
  names: string[] = [],
  paper?: Paper
): any {
  const look = style.action(paper)
  return press(
    view({ ...look.box }, [
      // In a box of its own: squeezed itself, Android cuts its letters short.
      view({ flex: 1 }, [text(style.say(words, names), look.label, 1)]),
      drawn('direct', 22, look.label.color, look.box.backgroundColor)
    ]),
    onpress
  )
}

// What else there is to do, side by side, with a line under them all.
export function splits(does: [string, () => void][]): any {
  return ruled(
    view(
      { flexDirection: 'row' },
      does.map(([words, onpress], i) => {
        const one = view(
          {
            flex: 1,
            height: 52,
            paddingHorizontal: 6,
            alignItems: 'center',
            justifyContent: 'center',
            cursor: 'pointer'
          },
          [text(style.say(words), { color: colors.text, fontSize: 16 }, 1)]
        )
        return press(i === 0 ? one : ruled(one, 'left'), onpress)
      })
    )
  )
}

// Someone, or a room, in a list: their card flush with the page's edge, their
// name with `beside` it, a line about them, and `end` at the other side.
// Rows go in `list`, which takes them past the page's own padding.
export function listed(
  face: any,
  name: string,
  about: string,
  opts: { beside?: any[]; end?: any } = {}
): any {
  return ruled(
    view(
      {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 12,
        paddingHorizontal: PAGE_PAD,
        paddingVertical: 6,
        cursor: 'pointer'
      },
      [
        face,
        view({ flex: 1, gap: 2 }, [
          view({ flexDirection: 'row', alignItems: 'center', gap: 8 }, [
            view({ flexShrink: 1 }, [
              text(name, { color: colors.text, fontSize: 17, fontWeight: '500' }, 1)
            ]),
            ...(opts.beside ?? [])
          ]),
          ...(about === '' ? [] : [text(about, { color: colors.muted, fontSize: 14 }, 1)])
        ]),
        ...(opts.end === undefined ? [] : [opts.end])
      ]
    )
  )
}

export function list(rows: any[]): any {
  return view({ marginHorizontal: -PAGE_PAD }, rows)
}

// People on a page of other things, their cards lined up with its words.
export function faces(rows: any[]): any {
  return list(rows)
}

// Between a page's words and its edges, and how wide a card in a list is.
const PAGE_PAD = 18
export const FACE = 44

// `node` with a line along one of its edges, which bare-native has no border
// for. Anything that clears the node takes the line with it.
export function ruled(
  node: any,
  edge: 'top' | 'bottom' | 'left' = 'bottom',
  color = colors.line
): any {
  const across =
    edge === 'left' ? { top: 0, bottom: 0, width: 1 } : { left: 0, right: 0, height: 1 }
  const to = edge === 'left' ? { left: 0 } : edge === 'top' ? { top: 0 } : { bottom: 0 }
  node.appendChild(view({ position: 'absolute', backgroundColor: color, ...across, ...to }))
  return node
}

// One path or setting as a row: its name with what it is under it, and its
// state on the right: a switch where that's on or off. Tapping it does
// `onpress`, if given.
export function pathRow(
  name: string,
  detail: string,
  state: string,
  _color: string,
  onpress?: () => void,
  lead: any = null,
  // Those in what it is, shown as they are.
  names: string[] = []
): any {
  const flips = state === 'on' || state === 'off'
  const row = view(
    {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 14,
      paddingVertical: 13,
      cursor: onpress ? 'pointer' : 'auto'
    },
    [
      ...(lead === null ? [] : [lead]),
      view({ flex: 1, gap: 2 }, [
        text(style.say(name), { color: colors.text, fontSize: 17 }),
        ...(detail === ''
          ? []
          : [text(style.say(detail, names), { color: colors.muted, fontSize: 14 }, 2)])
      ]),
      flips
        ? toggle(state === 'on')
        : text(style.say(state), { color: colors.muted, fontSize: state === '›' ? 22 : 15 })
    ]
  )
  row.state = state
  return onpress ? press(row, onpress) : row
}

// Every screen's top bar is the same shape, so opening a screen changes
// what the bar says, not its size: one height, the same sides, titles the
// same size, any action on the right.
export function topBar(children: any[]): any {
  // Buttons sit at the top of a row elsewhere; here they're centred.
  for (const child of children) {
    if (child.style?.alignSelf === 'flex-start') {
      child.style = { ...child.style, alignSelf: 'center' }
    }
  }
  return view({}, [
    view(
      { flexDirection: 'row', alignItems: 'center', gap: 8, height: 64, paddingHorizontal: 18 },
      children
    ),
    horizon()
  ])
}

// A top bar's title, and the line under it where a screen has one.
export function titled(title: any, sub: any = null): any {
  return view({ flex: 1, gap: 2, justifyContent: 'center' }, sub === null ? [title] : [title, sub])
}

// A top bar's button, in one quiet colour on every screen.
// A top bar's word button, unboxed: `edit`, `copy`.
export function barButton(label: string, onpress: () => void): any {
  return button(label, onpress, {
    color: colors.text,
    fontSize: 16,
    paddingHorizontal: 8,
    paddingVertical: 10,
    alignSelf: 'center'
  })
}

// A screen's name, at the top of it.
export function heading(name: string): any {
  return text(style.say(name), style.title())
}

// The same for a screen under another.
export function crumbs(name: string): any {
  return text(style.say(name), { ...style.title(19), flexShrink: 1 }, 1)
}

// ekho's own lock, drawn rather than an emoji, so it looks the same on every
// phone and reads at a glance: shut where only you two can read it, its shackle
// lifted where others can.
export function lock(locked: boolean, size = 14, color: string = colors.text): any {
  const line = size >= 14 ? 1.5 : 1.25
  const width = Math.round(size * 0.86)
  const body = Math.round(size * 0.58)
  const arch = Math.round(width * 0.62)
  const tall = size - body
  // Only the top half of a rounded ring shows: an arch on two legs.
  const shackle = view(
    {
      width: arch,
      height: tall + line,
      overflow: 'hidden',
      marginBottom: -line,
      transform: locked ? [] : [{ translateX: Math.round(arch * 0.55) }]
    },
    [
      view({
        width: arch,
        height: tall * 2,
        borderWidth: line,
        borderColor: color,
        borderRadius: arch / 2
      })
    ]
  )
  return view({ width: locked ? width : width + 4, height: size, alignItems: 'center' }, [
    shackle,
    view({ width, height: body, borderWidth: line, borderColor: color })
  ])
}

// Who can read what's written, by a chat's name: ekho's lock, shut or open, and
// nothing in a room anyone can join.
export class Reads {
  root: any
  _shown: string

  constructor() {
    this._shown = ''
    this.root = view({ display: 'none' })
  }

  // Null is nothing to say.
  show(locked: boolean | null, color: string): void {
    const shown = locked + color
    if (shown === this._shown) return
    this._shown = shown
    this.root.locked = locked
    clear(this.root)
    this.root.style = { display: locked === null ? 'none' : 'flex' }
    if (locked !== null) this.root.appendChild(lock(locked, 15, color))
  }
}

// `// section`: a muted line above a group, with room above it so groups read
// apart. `exact`: it starts with someone's name.
export function label(value: string, exact: boolean | string[] = false): any {
  const look = style.label(value, exact)
  return text(look.words, look.style)
}

// A heading over a group of rows, and a few words about it under that.
export function section(title: string, hint: string | null = null): any {
  const look = style.section(title)
  return view({ gap: 3, marginTop: 20 }, [
    text(look.words, look.title),
    ...(hint === null ? [] : [text(style.say(hint), look.hint)])
  ])
}

// Rows that belong together, with a line between each two.
export function group(rows: any[]): any {
  return view(
    style.group.box(),
    rows.flatMap((row, i) => (i === 0 ? [row] : [view(style.group.divider()), row]))
  )
}

// bare-native 0.3.8's image view on macOS and iOS doesn't record its own
// size, so a picture filling it is drawn at no size, leaving a blank box.
// Recorded here until it's fixed upstream (lib/image/darwin.js, ios.js).
export function fitOnApple(image: any): void {
  if (Bare.platform !== 'darwin' && Bare.platform !== 'ios') return
  const resized = image._resized
  image._resized = function (width: number, height: number) {
    resized.call(this, width, height)
    this._box = { width, height }
    this._fitted()
  }
}

// One drawn icon (lib/cards/icons.ts), on whatever ground it's on; nothing
// where it can't be drawn, so say what it is beside it.
export function drawn(
  kind: Drawn,
  size = 22,
  color: string = colors.text,
  under: string = theme.current.page ?? colors.ground
): any {
  const image: any = new Image()
  image.style = { width: size, height: size }
  const file = pictures?.icon(kind, size, color, under) ?? null
  if (file !== null) image.source = file
  return image
}

// A page's own words, in letters of ekho's; the system's where they can't be
// drawn. `under`: what they're on.
export function lettered(words: string, points: number, under: string): any {
  const can = pictures?.letters.has('ptserif', words) === true
  const said = can ? pictures!.word(words, 'ptserif', points, colors.text, under) : null
  if (said === null) return text(words, style.title(points - 2))
  const image: any = new Image()
  image.style = { width: said.width, height: said.height }
  image.source = said.file
  image.says = words
  return image
}

// A coloured square with an icon in it, for one of ekho's own things.
export function tile(kind: Drawn, paper: Paper, width: number, height: number): any {
  const borderRadius = Math.round(width * SOFT)
  const box = view({ width, height, borderRadius, overflow: 'hidden', backgroundColor: paper[0] })
  const file = pictures?.tile(kind, width, height, paper) ?? null
  if (file === null) return box
  const image = new Image()
  image.style = { width, height }
  image.source = file
  box.appendChild(image)
  return box
}

// How much taller than it's wide a small card is.
const TALL_CARD = 1.2
// How round its corners are, for how wide it is.
const SOFT = 0.3

export function cardHeight(width: number): number {
  return Math.round(width * TALL_CARD)
}

// Someone's card, small: their picture when there is one, else the landscape
// drawn from `seed` (lib/cards/). `mast`: a machine, a relay or a room of them.
export function avatar(
  seed: string,
  width = 46,
  opts: { picture?: string | null; mast?: boolean; height?: number } = {}
): any {
  const height = opts.height ?? cardHeight(width)
  const { night } = theme.current
  const [paper, ink] = quiet(traits(seed).paper, night)
  const borderRadius = Math.round(width * SOFT)
  const box = view({ width, height, borderRadius, overflow: 'hidden', backgroundColor: paper })
  box.seed = seed
  // One that can't be drawn is still in its colours.
  const plain = () =>
    view({
      position: 'absolute',
      left: 0,
      right: 0,
      bottom: 0,
      height: '30%',
      backgroundColor: ink
    })
  const show = (source: string | null, failed: () => void) => {
    if (source === null) return failed()
    const image = new Image()
    image.style = { width, height, resizeMode: 'cover' }
    image.source = source
    fitOnApple(image)
    image.on('error', () => {
      if (box.destroyed) return
      clear(box)
      failed()
    })
    box.appendChild(image)
  }
  const own = () =>
    show(pictures?.listed(seed, night, width, height, opts.mast) ?? null, () =>
      box.appendChild(plain())
    )
  box.picture = opts.picture ?? null
  if (opts.picture) show(opts.picture, own)
  else own()
  return box
}

// A dot, dark when on.
export function dot(on: boolean, color = colors.accent): any {
  return view({
    width: 7,
    height: 7,
    borderRadius: 4,
    backgroundColor: on ? color : colors.edge
  })
}

export function spinner(): any {
  const wheel = new ActivityIndicator()
  wheel.style = { color: colors.accent, display: 'none' }
  return wheel
}

// A link's state on a line: a spinner while it works, muted while waiting to
// retry, red when it needs the user. Amber is IRC's colour, so never a state.
export function status(label: any, wheel: any, link: Link, value: string): void {
  const busy = link.state === 'connecting'
  wheel.animating = busy
  wheel.style = { color: colors.accent, display: busy ? 'flex' : 'none' }
  label.text = value
  label.style = {
    color: link.state === 'failed' ? colors.failed : colors.muted,
    fontSize: 14,
    flex: 1
  }
}

// Under a screen's top bar: a hairline in the accent, faintly lit, so the
// bar reads as a horizon rather than a box edge.
export function horizon(): any {
  return view(style.horizon())
}

// Something appearing under where it was asked for: easing down into place
// and fading up, over a few frames, paint only.
export function drop(node: any): void {
  let frame = 0
  const step = () => {
    if (node.destroyed) return
    frame++
    const t = 1 - (1 - frame / ENTER_FRAMES) ** 3
    node.style = {
      ...node.style,
      transform: [{ translateY: -10 * (1 - t) }],
      opacity: t
    }
    if (frame < ENTER_FRAMES) setTimeout(step, 16)
  }
  step()
}

// Where something on its way will be: a plain shape that slowly dims and
// lights, all of them together, as each change of style lays the window out
// again. They rest after a while, as what never comes shouldn't keep a phone
// drawing.
const BREATH = 1400
const BREATHS = 8
// What's being connected can take longer than what's being fetched.
const CONNECTS = 40
// How a way is left when it never came: not as lit as one that's up.
const RESTS = 0.4
const awaited = new Map<any, { until: number; rests: number }>()
let breathing = false

export function placeholder(shape: object): any {
  const node = view({ ...shape, backgroundColor: colors.line })
  return breathes(node, BREATHS)
}

// `node`, dimming and lighting for as long as what it stands for is likely to
// take.
export function breathes(node: any, breaths = CONNECTS): any {
  node.coming = true
  const rests = breaths === CONNECTS ? RESTS : 1
  awaited.set(node, { until: Date.now() + BREATH * breaths, rests })
  if (!breathing) {
    breathing = true
    setTimeout(breathe, 80)
  }
  return node
}

function breathe(): void {
  const now = Date.now()
  const opacity = 0.7 + 0.3 * Math.cos((now / BREATH) * 2 * Math.PI)
  for (const [node, { until, rests }] of awaited) {
    if (node.destroyed) {
      awaited.delete(node)
      continue
    }
    const done = now >= until
    if (done) awaited.delete(node)
    // Painted alone: through its style, everything on the screen is laid out
    // anew each time, and a phone has no time left for a tap.
    node._paint({ opacity: done ? rests : opacity })
  }
  breathing = awaited.size > 0
  if (breathing) setTimeout(breathe, 80)
}

export function ago(ms: number): string {
  if (ms === Infinity) return 'not heard'
  if (ms < 60_000) return 'just now'
  if (ms < 3_600_000) return Math.round(ms / 60_000) + 'm ago'
  if (ms < 86_400_000) return Math.round(ms / 3_600_000) + 'h ago'
  return Math.round(ms / 86_400_000) + 'd ago'
}

export function clock(ms: number): string {
  const d = new Date(ms)
  return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0')
}

// A message time in a list: the clock today, `yesterday`, or the date.
export function when(ms: number, now: number): string {
  const days = dayIndex(now) - dayIndex(ms)
  if (days === 0) return clock(ms)
  return days === 1 ? 'yesterday' : date(ms, now)
}

// `── today ──` and friends, between days in a thread.
export function dayLabel(ms: number, now: number): string {
  const days = dayIndex(now) - dayIndex(ms)
  if (days === 0) return 'today'
  if (days === 1) return 'yesterday'
  return WEEKDAYS[new Date(ms).getDay()] + ' ' + date(ms, now)
}

// `22 Dec`, and the year when it isn't this one. The month in letters: which
// number is the day differs by country.
export function date(ms: number, now: number): string {
  const d = new Date(ms)
  const year = d.getFullYear()
  const day = d.getDate() + ' ' + MONTHS[d.getMonth()]
  return year === new Date(now).getFullYear() ? day : day + ' ' + year
}

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
export const MONTHS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec'
]

export function dayIndex(ms: number): number {
  const d = new Date(ms)
  return Math.floor((ms - d.getTimezoneOffset() * 60_000) / 86_400_000)
}

export function bytes(value: string): number {
  return b4a.byteLength(value)
}
