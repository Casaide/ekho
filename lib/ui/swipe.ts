import { colors, view, text, press, gesture } from './kit.ts'
import { glyph } from './icons.ts'
import type { Kind } from './icons.ts'
import style from './style.ts'

export interface Act {
  name: string
  icon: Kind
  run: () => void
}

// `right`: done by letting go. `left`: buttons it opens. `away`: the last of
// those, and what a long swipe does by itself. `back`: swiped right with
// nothing there.
export interface Swipes {
  right: Act | null
  left: Act[]
  away: Act | null
  back: (() => void) | null
}

// What the rows of a list share: the one open, if any, and being told whether
// one is aside.
export interface Others {
  open: Swipe | null
  moved: (aside: boolean) => void
}

// How wide each button is, and how far a swipe goes for the one on the right.
const BUTTON = 80
const MAC = Bare.platform === 'darwin'
const RIGHT = 92
const BACK = 70
// Let go past this, it counts; short of it, it slides back.
const COUNTS = 48
// How much of the row's width a swipe crosses to take it away by itself: far
// past the buttons, so it isn't done by accident.
const FAR = 0.62
const FRAMES = 10

// A row that slides sideways over what can be done with it: the finger's from
// the first move sideways, and a tap on it once it's open shuts it.
export default class Swipe {
  // Whose row it is, so one drawn anew is as open as it was.
  id: string
  root: any
  row: any
  at: number

  _acts: Swipes
  _others: Others
  _behind: any
  // The row's own, when it's shut: slid aside it hides what's behind it.
  _ground: string | undefined
  // Which side is drawn behind it, so it's drawn once a swipe.
  _drawn: 'right' | 'left' | 'far' | null
  _width: number
  // Where it was as the finger went down.
  _from: number
  // The slide running, if any: a new one or a finger ends it.
  _slide: number

  constructor(id: string, row: any, ontap: () => void, acts: Swipes, others: Others) {
    this.id = id
    this.row = row
    this.at = 0
    this._acts = acts
    this._others = others
    this._behind = view({
      position: 'absolute',
      left: 0,
      right: 0,
      top: 0,
      bottom: 0,
      display: 'none',
      flexDirection: 'row'
    })
    this._drawn = null
    this._width = 0
    this._from = 0
    this._slide = 0
    this._ground = row.style.backgroundColor
    this.root = view({}, [this._behind, row])
    this.root.on('layout', ({ width }: { width: number }) => (this._width = width))

    gesture(row, {
      down: () => {
        this._slide++
        this._from = this.at
        if (this._others.open !== null && this._others.open !== this) this._others.open.shut()
        this._dim(0.5)
      },
      cancel: () => this._dim(1),
      tap: (x) => {
        this._dim(1)
        const act = MAC ? under(x, this._width, this._from, this._buttons) : null
        if (act !== null) return this._run(act)
        if (this._from !== 0) return this.shut()
        // A tap that slipped a little still is one.
        if (this.at !== 0) this._glide(0)
        setTimeout(ontap, 0)
      },
      drag: (dx) => this._to(this._from + dx),
      slid: (dx, taken) => this._let(this._from + dx, taken)
    })
    if (others.open?.id !== id) return
    others.open = this
    this._to(-BUTTON * this._buttons.length)
  }

  shut(): void {
    if (this._others.open === this) this._others.open = null
    this._glide(0)
  }

  get _buttons(): Act[] {
    const { left, away } = this._acts
    return away === null ? left : [...left, away]
  }

  _dim(opacity: number): void {
    this.row.style = { ...this.row.style, opacity }
  }

  _isFar(x: number): boolean {
    return this._acts.away !== null && this._width > 0 && -x > this._width * FAR
  }

  // No further right than there's something to show, nor left with nothing.
  // Gives back how far that took it since the finger went down.
  _to(x: number): number {
    const most = this._acts.right === null ? 0 : RIGHT
    const least = this._acts.away !== null ? -Infinity : -BUTTON * this._acts.left.length
    this.at = Math.max(least, Math.min(most, x))
    this._draw(this.at === 0 ? null : this.at > 0 ? 'right' : this._isFar(this.at) ? 'far' : 'left')
    this.row.style = { ...this.row.style, transform: [{ translateX: this.at }] }
    this._others.moved(this.at !== 0)
    return this.at - this._from
  }

  _let(x: number, taken: boolean): void {
    const { right, away, back } = this._acts
    if (this.at === 0) {
      // Dragged shut, with nothing on its other side to see.
      if (this._others.open === this) this._others.open = null
      if (x > BACK && !taken) back?.()
      return
    }
    if (x > COUNTS && this._from === 0 && right !== null) {
      return this._glide(0, () => right.run())
    }
    // Taken from under the finger, it's never taken off the list.
    if (this._isFar(x) && !taken) {
      this._others.open = null
      return this._glide(-this._width, () => away!.run())
    }
    // Shut again by a drag back, from open.
    const wide = BUTTON * this._buttons.length
    if (wide === 0 || (this._from < 0 ? x > this._from + COUNTS / 2 : -x < COUNTS)) {
      return this.shut()
    }
    this._others.open = this
    this._glide(-wide)
  }

  // From where it is, easing out over a few frames.
  _glide(to: number, done?: () => void): void {
    const from = this.at
    const mine = ++this._slide
    let frame = 0
    const step = () => {
      // Drawn anew under it: what was swiped still counts.
      if (this.row.destroyed) {
        if (done) setTimeout(done, 0)
        return
      }
      if (mine !== this._slide) return
      frame++
      this._to(from + (to - from) * (1 - (1 - frame / FRAMES) ** 3))
      if (frame < FRAMES) setTimeout(step, 16)
      else if (done) setTimeout(done, 0)
    }
    step()
  }

  // One of its buttons: back in place, or off the list.
  _run(act: Act): void {
    this._others.open = null
    this._glide(act === this._acts.away ? -this._width : 0, act.run)
  }

  _draw(side: 'right' | 'left' | 'far' | null): void {
    if (side === this._drawn) return
    this._drawn = side
    this.row.style = {
      ...this.row.style,
      backgroundColor: side === null ? this._ground : colors.ground
    }
    for (const child of [...this._behind.children]) child.destroy()
    this._behind.style = {
      ...this._behind.style,
      display: side === null ? 'none' : 'flex',
      justifyContent: side === 'right' ? 'flex-start' : 'flex-end',
      backgroundColor:
        side === 'right' ? colors.accent : side === 'far' ? colors.failed : colors.well
    }
    if (side === null) return
    if (side === 'right') {
      return void this._behind.appendChild(face(this._acts.right!, colors.ground, RIGHT))
    }
    const { away } = this._acts
    if (side === 'far') {
      return void this._behind.appendChild(face(away!, colors.ground, BUTTON))
    }
    for (const act of this._buttons) {
      const last = act === away
      const node = face(act, last ? colors.ground : colors.text, BUTTON)
      node.style = { ...node.style, backgroundColor: last ? colors.failed : colors.line }
      this._behind.appendChild(press(node, () => this._run(act)))
    }
  }
}

// The button at `x` on a row moved by `at`. A Mac draws a row where it's moved
// to but still sends it the clicks where it was, buttons beside it and all.
export function under(x: number, width: number, at: number, acts: Act[]): Act | null {
  const from = x - (width - BUTTON * acts.length)
  return at < 0 && x > width + at ? (acts[Math.floor(from / BUTTON)] ?? null) : null
}

// What one does: its icon over its name.
function face(act: Act, color: string, width: number): any {
  return view(
    { width, alignItems: 'center', justifyContent: 'center', gap: 5, cursor: 'pointer' },
    [
      view({ height: 20, justifyContent: 'center' }, [glyph(act.icon, color)]),
      text(style.say(act.name), { color, fontSize: 14, fontWeight: '600' }, 1)
    ]
  )
}
