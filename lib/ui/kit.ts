import native from 'bare-native'
import b4a from 'b4a'
import theme from '../theme.ts'
import type Link from '../link.ts'

const { View, Text, TextInput, ScrollView, ActivityIndicator, Image } = native
export const { colors, font } = theme

// Whether the theme on now makes lit things glow.
export function glows(): boolean {
  return theme.current.theme.glow
}

// The small set of pieces every screen is built from, in the mockups' style:
// dark, monospace, boxes with one-point borders.

export function view(style: object, children: any[] = []): any {
  const v = new View()
  v.style = style
  for (const child of children) v.appendChild(child)
  return v
}

export function text(value: string, style: object, lines = 0): any {
  const t = new Text(value)
  t.style = { fontFamily: font, ...style }
  if (lines) t.numberOfLines = lines
  return t
}

export function input(
  placeholder: string,
  opts: { secureTextEntry?: boolean; multiline?: boolean } = {}
): any {
  const i = new TextInput(opts)
  i.placeholder = placeholder
  i.autoCapitalize = 'none'
  i.autoCorrect = false
  i.style = field()
  return i
}

// A text field's look; `box` is the same for a view holding text.
export function field(): object {
  return { fontFamily: font, fontSize: 13, color: colors.text, ...box() }
}

export function box(): object {
  return {
    backgroundColor: colors.panel,
    borderWidth: 1,
    borderColor: colors.edge,
    borderRadius: 6,
    padding: 10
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
      pointerEvents: 'none',
      ...(glows()
        ? {
            shadowColor: colors.accent,
            shadowOpacity: 0.9,
            shadowRadius: 6,
            shadowOffset: { width: 0, height: 0 }
          }
        : {})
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
      this._light()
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

  set contentOffset(value: { x?: number; y?: number }) {
    this._view.contentOffset = value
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
        this.contentOffset = { y: offsetAt(this._height, this._content, to, length) }
        this._grab = { y: e.y, top: to }
      } else {
        this._grab = { y: e.y, top }
      }
      this._light()
    })
    this._rail.on('pointermove', (e: { y: number }) => {
      if (this._grab === null || this._at === null) return
      const to = this._grab.top + e.y - this._grab.y
      this.contentOffset = { y: offsetAt(this._height, this._content, to, this._at.length) }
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
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderWidth: 1,
    borderColor: color,
    borderRadius: 4
  }
}

export function chipBox(color: string): object {
  const { color: _, ...box } = chip(color)
  return box
}

export function primary(): { color: string } & object {
  return {
    ...chip(colors.ground),
    backgroundColor: colors.accent,
    borderColor: colors.accent,
    fontWeight: 'bold'
  }
}

// A label in a box that acts on a tap or click. Pointer events arrive on
// views, so the text sits inside one.
export function button(
  label: string,
  onpress: () => void,
  style: { color: string; fontSize?: number; fontWeight?: string; [key: string]: unknown }
): any {
  const { color, fontSize = 12, fontWeight = 'normal', ...box } = style
  return press(
    view({ alignSelf: 'flex-start', ...box, cursor: 'pointer' }, [
      text(label, { color, fontSize, fontWeight })
    ]),
    onpress
  )
}

// Plain text that acts on a tap, for links in running text: ‹, info, edit.
export function link(label: string, onpress: () => void, style: object = {}): any {
  return press(
    view({ cursor: 'pointer', paddingVertical: 4 }, [
      text(label, { color: colors.muted, fontSize: 13, ...style })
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
// How long a finger rests on something to hold it rather than tap it.
const HOLD = 450

// What a swipe right does: set by the app shell, which knows where back is.
let swipeBack: () => void = () => {}

export function setSwipeBack(fn: () => void): void {
  swipeBack = fn
}

// Acts on a tap or click, and dims while pressed so the touch shows. A finger
// that moves isn't a tap (it was scrolling), and a swipe right goes back.
//
// The action runs after the event, not during it: it often rebuilds the
// screen, and destroying the view being touched while it handles the touch
// can crash the app.
//
// `onhold`, if given, runs when a finger rests on it, instead of the tap;
// `onswipe`, when it's swiped to the left: it follows the finger, then
// slides away, or back if let go short.
export function press(
  node: any,
  onpress: () => void,
  onhold?: () => void,
  onswipe?: () => void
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
    drag: onswipe && ((dx) => shift(node, at, dx)),
    left: onswipe && (() => slide(node, at, -SLIDE, () => onswipe!())),
    back: onswipe && (() => slide(node, at, 0))
  })
  return node
}

// How far a swiped row slides before it's gone, and how long it takes.
const SLIDE = 420
const FRAMES = 10

// Moved sideways by `dx`, fading as it goes.
function shift(node: any, at: { x: number }, dx: number): void {
  at.x = dx
  node.style = {
    ...node.style,
    transform: [{ translateX: dx }],
    opacity: Math.max(0.2, 1 + dx / SLIDE)
  }
}

// From where it is to `to`, easing out over a few frames, then `done`.
function slide(node: any, at: { x: number }, to: number, done?: () => void): void {
  const from = at.x
  let frame = 0
  const step = () => {
    if (node.destroyed) return
    frame++
    const t = 1 - (1 - frame / FRAMES) ** 3
    shift(node, at, from + (to - from) * t)
    if (frame < FRAMES) setTimeout(step, 16)
    else if (done) setTimeout(done, 0)
  }
  step()
}

// A screen coming in: from the right going forward (`from` 1), from the
// left coming back (-1), easing out over a few frames and fading up. Only
// paint changes, so nothing is laid out again while it moves.
const ENTER = 48
const ENTER_FRAMES = 14

export function enter(node: any, from: 1 | -1): void {
  let frame = 0
  const step = () => {
    if (node.destroyed) return
    frame++
    const t = 1 - (1 - frame / ENTER_FRAMES) ** 3
    node.style = {
      ...node.style,
      transform: [{ translateX: from * ENTER * (1 - t) }],
      opacity: 0.35 + 0.65 * t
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

function gesture(
  node: any,
  on: {
    down?: () => void
    cancel?: () => void
    tap?: () => void
    hold?: () => void
    left?: () => void
    // Swiping left: the finger's distance as it goes, and a let-go short.
    drag?: (dx: number) => void
    back?: () => void
  }
): void {
  let start: { x: number; y: number } | null = null
  let moved = false
  // Which way the touch is going, decided once it has moved past SLOP and
  // kept for the rest of it: sideways drags and swipes, up or down scrolls
  // and nothing else, so a row never slides while the list scrolls.
  let axis: 'x' | 'y' | null = null
  // How far it's been dragged: a touch is reported where it is on the
  // moved view, so this is added back to know where the finger is.
  let dragged = 0
  const where = (e: { x: number; pointerType?: string }) =>
    e.x + (e.pointerType === 'touch' ? dragged : 0)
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
    live((e: { x: number; y: number }) => {
      start = { x: e.x, y: e.y }
      moved = false
      axis = null
      dragged = 0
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
    live((e: { x: number; y: number }) => {
      if (start === null) return
      const dx = where(e) - start.x
      const dy = e.y - start.y
      if (axis === null && (Math.abs(dx) > AXIS || Math.abs(dy) > AXIS)) {
        axis = Math.abs(dx) > Math.abs(dy) ? 'x' : 'y'
      }
      if (Math.abs(dx) > SLOP || Math.abs(dy) > SLOP) {
        if (!moved) on.cancel?.()
        moved = true
        unhold()
      }
      if (on.drag && axis === 'x' && (dx < 0 || dragged !== 0)) {
        dragged = Math.min(0, dx)
        on.drag(dragged)
      }
    })
  )
  node.on(
    'pointercancel',
    live(() => {
      start = null
      touchEnd()
      unhold()
      on.cancel?.()
      // Android's scrolling list takes the touch once the finger drifts up
      // or down, even mid swipe, and nothing here can stop it (bare-ndk's
      // ScrollGroup has no way to refuse): a sideways swipe half way there
      // still counts, rather than snap back under the thumb.
      if (on.left && axis === 'x' && -dragged > SWIPE / 2) on.left()
      else if (dragged !== 0) on.back?.()
      dragged = 0
    })
  )
  node.on(
    'pointerup',
    live((e: { x: number; y: number }) => {
      unhold()
      touchEnd()
      if (start === null) return
      const dx = where(e) - start.x
      start = null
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
      if (!moved) on.tap?.()
    })
  )
}

// Destroying a child removes it from its parent, so walk a copy.
export function clear(node: any): void {
  for (const child of [...node.children]) child.destroy()
}

// Take a node out of wherever it is, to place it again.
export function detach(node: any): void {
  if (node.parent !== null) node.parent.removeChild(node)
}

// A one-point line between sections.
export function rule(color = colors.line): any {
  return view({ height: 1, backgroundColor: color })
}

// One path or setting as a row: its name, what it is, and its state on the
// right, green when on or in use. Tapping it does `onpress`, if given.
export function pathRow(
  name: string,
  detail: string,
  state: string,
  color: string,
  onpress?: () => void
): any {
  const on = state === 'in use' || state === 'on' || state.startsWith('shown')
  const row = view(
    {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
      paddingVertical: 12,
      cursor: onpress ? 'pointer' : 'auto'
    },
    [
      text(name, { color, fontSize: 13, fontWeight: 'bold', width: 84 }),
      text(detail, { color: colors.soft, fontSize: 12, flex: 1 }, 2),
      text(state, { color: on ? colors.accent : colors.muted, fontSize: 12 })
    ]
  )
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
      { flexDirection: 'row', alignItems: 'center', gap: 10, height: 56, paddingHorizontal: 18 },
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
    color: colors.soft,
    fontSize: 13,
    paddingHorizontal: 8,
    paddingVertical: 10,
    alignSelf: 'center'
  })
}

// A top bar's icon, drawn rather than a glyph so it looks the same on
// every phone: `settings` as three sliders, `info` as an i in a ring. The
// same 40 point target on every screen, so nothing jumps between them.
export function icon(kind: 'settings' | 'info', onpress: () => void): any {
  const color = colors.soft
  let glyph
  if (kind === 'info') {
    glyph = view(
      {
        width: 20,
        height: 20,
        borderRadius: 10,
        borderWidth: 1.5,
        borderColor: color,
        alignItems: 'center',
        justifyContent: 'center'
      },
      [text('i', { color, fontSize: 12, fontWeight: 'bold' })]
    )
  } else {
    const slider = (at: number) =>
      view({ width: 20, height: 6, justifyContent: 'center' }, [
        view({ height: 1.5, borderRadius: 1, backgroundColor: color }),
        view({
          position: 'absolute',
          left: at,
          top: 0,
          width: 6,
          height: 6,
          borderRadius: 3,
          backgroundColor: color
        })
      ])
    glyph = view({ gap: 3 }, [slider(3), slider(11), slider(6)])
  }
  return press(
    view(
      {
        width: 40,
        height: 40,
        alignItems: 'center',
        justifyContent: 'center',
        cursor: 'pointer'
      },
      [glyph]
    ),
    onpress
  )
}

// `~/chats`: a path-like heading, the prefix muted.
export function heading(prefix: string, name: string): any {
  return view({ flexDirection: 'row', alignItems: 'baseline' }, [
    text(prefix, { color: colors.accent, fontSize: 18, fontWeight: 'bold' }),
    text(name, { color: colors.text, fontSize: 18, fontWeight: 'bold' })
  ])
}

// ekho's own lock, drawn rather than an emoji, so it looks the same on every
// phone and reads at a glance. Private: a solid body in green, the shackle
// shut. Not private: an empty body in amber, the shackle lifted off it.
export function lock(locked: boolean, size = 12): any {
  const color = locked ? colors.accent : colors.irc
  const line = size >= 12 ? 1.5 : 1
  const width = Math.round(size * 0.8)
  const body = Math.round(size * 0.55)
  const arch = Math.round(width * 0.62)
  const tall = size - body
  // Only the top half of a rounded ring shows: an arch on two legs.
  const shackle = view(
    {
      width: arch,
      height: locked ? tall : tall - 2,
      overflow: 'hidden',
      marginBottom: locked ? -line : 2,
      transform: locked ? [] : [{ translateX: Math.round(arch * 0.35) }]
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
  return view({ width, height: size, alignItems: 'center' }, [
    shackle,
    view({
      width,
      height: body,
      borderRadius: 1.5,
      borderWidth: line,
      borderColor: color,
      backgroundColor: locked ? color : colors.ground
    })
  ])
}

// `// section`: a muted comment line above a group, with room above it so
// groups read apart.
export function label(value: string): any {
  return text('// ' + value, { color: colors.muted, fontSize: 11, marginTop: 10 })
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

// A square with initials, or `#` for a channel, or someone's picture when
// there is one. `letters` in place of the initials, as a radio's short name.
export function avatar(
  name: string,
  size = 38,
  opts: { picture?: string | null; letters?: string | null } = {}
): any {
  const box = {
    width: size,
    height: size,
    borderRadius: Math.round(size * 0.22),
    borderWidth: 1,
    borderColor: colors.edge,
    backgroundColor: colors.well,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden'
  }
  const letters = opts.letters ?? initials(name)
  const face = text(letters, {
    color: colors.accent,
    fontSize: letters.length > 2 ? Math.round(size / 4) : size > 40 ? 16 : 12,
    fontWeight: 'bold'
  })
  if (!opts.picture) return view(box, [face])

  // bare-native doesn't clip children, so the picture is sized to the box
  // inside its border. One that won't decode leaves the letters.
  const image = new Image()
  image.style = { width: size - 2, height: size - 2, resizeMode: 'cover' }
  image.source = opts.picture
  fitOnApple(image)
  const node = view(box, [image])
  image.on('error', () => {
    clear(node)
    node.appendChild(face)
  })
  return node
}

export function initials(name: string): string {
  if (name.startsWith('#')) return '#'
  const words = name.split(/[\s._-]+/).filter(Boolean)
  const first = words[0] ?? name
  const letters = words.length > 1 ? first[0] + words[1][0] : first.slice(0, 2)
  return letters.toUpperCase()
}

// A dot that glows in the accent when on.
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
    fontFamily: font,
    fontSize: 12,
    flex: 1
  }
}

// The ekho mark, a node and its echo, drawn as the logo is: a dot and three
// arcs, fading out. In a 64 unit box like the logo's, scaled to `size`.
// Each arc is a ring cut by a box that shows only its right side.
const ARCS = [
  { r: 12, cut: 24 },
  { r: 22, cut: 32 },
  { r: 32, cut: 40 }
]
const ECHO = [1, 0.6, 0.3]

export class Echo extends View {
  _size: number
  _dot: any
  _arcs: any[]

  constructor(size: number) {
    super()
    this._size = size
    const s = size / 64
    const stroke = Math.max(1.5, 5 * s)
    const centre = 20.5
    this.style = { width: size, height: size }
    this._dot = view({
      position: 'absolute',
      left: (14 - 6) * s,
      top: (32 - 6) * s,
      width: 12 * s,
      height: 12 * s,
      borderRadius: 6 * s
    })
    this.appendChild(this._dot)
    this._arcs = []
    for (const { r, cut } of ARCS) {
      const ring = view({
        position: 'absolute',
        left: (centre - r - cut) * s - stroke / 2,
        top: (32 - r) * s - stroke / 2,
        width: 2 * r * s + stroke,
        height: 2 * r * s + stroke,
        borderRadius: r * s + stroke / 2,
        borderWidth: stroke
      })
      this._arcs.push(ring)
      this.appendChild(
        view(
          {
            position: 'absolute',
            left: cut * s,
            top: 0,
            width: (64 - cut) * s,
            height: size,
            overflow: 'hidden'
          },
          [ring]
        )
      )
    }
  }

  // `arcs` of the three are lit, at the logo's 100, 60 and 30%; the rest
  // stay faint. `dim` fades the whole mark, for something not live.
  paint(color: string, arcs = 3, opts: { dim?: number; glow?: boolean } = {}): void {
    const { dim = 1, glow = false } = opts
    const shine = glow
      ? {
          shadowColor: color,
          shadowOpacity: 0.9,
          shadowRadius: Math.max(4, this._size / 4),
          shadowOffset: { width: 0, height: 0 }
        }
      : { shadowOpacity: 0 }
    this._dot.style = { ...this._dot.style, backgroundColor: color, opacity: dim, ...shine }
    this._arcs.forEach((ring, i) => {
      ring.style = {
        ...ring.style,
        borderColor: color,
        opacity: dim * (i < arcs ? ECHO[i] : 0.12)
      }
    })
  }
}

export function mark(size = 22, color = colors.accent): any {
  const echo = new Echo(size)
  echo.paint(color, 3, { glow: glows() })
  return echo
}

// Under a screen's top bar: a hairline in the accent, faintly lit, so the
// bar reads as a horizon rather than a box edge.
export function horizon(): any {
  return view({
    height: 1,
    backgroundColor: colors.accent,
    opacity: 0.35,
    ...(glows()
      ? {
          shadowColor: colors.accent,
          shadowOpacity: 0.9,
          shadowRadius: 8,
          shadowOffset: { width: 0, height: 0 }
        }
      : {})
  })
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

// A message time in a list: the clock today, `yday`, or the date.
export function when(ms: number, now: number): string {
  const days = dayIndex(now) - dayIndex(ms)
  if (days === 0) return clock(ms)
  if (days === 1) return 'yday'
  const d = new Date(ms)
  return d.getDate() + '/' + (d.getMonth() + 1)
}

// `── today ──` and friends, between days in a thread.
export function dayLabel(ms: number, now: number): string {
  const days = dayIndex(now) - dayIndex(ms)
  if (days === 0) return 'today'
  if (days === 1) return 'yesterday'
  return new Date(ms).toDateString().toLowerCase()
}

export function dayIndex(ms: number): number {
  const d = new Date(ms)
  return Math.floor((ms - d.getTimezoneOffset() * 60_000) / 86_400_000)
}

export function bytes(value: string): number {
  return b4a.byteLength(value)
}
