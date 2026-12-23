import EventEmitter from 'bare-events'
import type { Timers } from './link.ts'

// Whether a way is up, still on its way, or not coming.
export type WayState = 'up' | 'coming' | 'down'

// How long what was last known is shown while a way is on its way.
const LIMIT = 60_000
// How long after a way comes up before what it says is all in: who's in
// each IRC channel, and which radios were heard meanwhile.
const GRACE = 10_000

// What's shown as on or off, kept from flickering: opening ekho, or a
// connection dropping and coming right back, shows what was last known until
// it's sure. Something on shows at once; something no longer on goes only
// once every way that could say so is up and has had a moment, clearly isn't
// coming, or has taken too long. For the screen alone: how a message goes,
// and who can read it, is never taken from here.
//
// Events: change, when something held may no longer be.
export default class Steady extends EventEmitter {
  state: (way: string) => WayState
  now: () => number
  timers: Timers
  limit: number
  grace: number
  graces: Record<string, number>
  ways: string[]

  _shown: Set<string>
  _ways: Map<string, { state: WayState; since: number }>
  // When ekho opened, until its connections have started; null after.
  _opened: number | null
  _timer: unknown
  _due: number

  // `shown`: what was on when last saved. Given, everything's unsure until
  // `begin`.
  constructor(
    opts: {
      state?: (way: string) => WayState
      shown?: string[]
      now?: () => number
      timers?: Timers
      limit?: number
      grace?: number
      // Ways that need another than `grace`.
      graces?: Record<string, number>
      // Every way there is, so each one's time counts though nothing asked.
      ways?: string[]
    } = {}
  ) {
    super()

    this.state = opts.state ?? (() => 'down')
    this.now = opts.now ?? Date.now
    this.timers = opts.timers ?? {
      setTimeout: (fn, ms) => setTimeout(fn, ms),
      clearTimeout: (timer) => clearTimeout(timer as ReturnType<typeof setTimeout>)
    }
    this.limit = opts.limit ?? LIMIT
    this.grace = opts.grace ?? GRACE
    this.graces = opts.graces ?? {}
    this.ways = opts.ways ?? []

    this._shown = new Set(opts.shown ?? [])
    this._ways = new Map()
    this._opened = opts.shown === undefined ? null : this.now()
    this._timer = null
    this._due = Infinity
  }

  // The connections have started: from here each way says how it stands.
  begin(): void {
    this._opened = null
    this.check()
    this.emit('change')
  }

  // Back on screen: whatever is on its way has its full time again.
  again(): void {
    this._ways.clear()
    this.check()
    this.emit('change')
  }

  // Whether to show something as on. `on`: whether it is, as far as anything
  // says now. `ways`: the ones that could say so.
  shows(key: string, on: boolean, ways: string[]): boolean {
    if (on) {
      this._shown.add(key)
      return true
    }
    if (!this._shown.has(key)) return false
    if (this.unsure(...ways)) return true
    this._shown.delete(key)
    return false
  }

  // Whether any of these may yet say something else; `change` says when to
  // ask again.
  unsure(...ways: string[]): boolean {
    const left = Math.max(0, ...ways.map((way) => this._left(way)))
    if (left > 0) this._wake(left)
    return left > 0
  }

  // A way on its way, and not for too long.
  coming(way: string): boolean {
    return this._opened === null && this.state(way) === 'coming' && this.unsure(way)
  }

  // No more looking again.
  stop(): void {
    if (this._timer !== null) this.timers.clearTimeout(this._timer)
    this._timer = null
  }

  // A way's own word may be behind: someone's link just went, and may be back.
  renew(way: string): void {
    this._ways.delete(way)
  }

  // Not shown as on any more, whatever its ways say.
  forget(key: string): void {
    this._shown.delete(key)
  }

  // Call when how a way stands may have changed, so its time counts from
  // then rather than from when the screen next asks.
  check(): void {
    if (this._opened !== null) return
    for (const way of new Set([...this.ways, ...this._ways.keys()])) this._left(way)
  }

  // What's on, for the next start.
  toJSON(): string[] {
    return [...this._shown]
  }

  // How much longer a way's word isn't to be taken as sure, in ms.
  _left(way: string): number {
    const now = this.now()
    if (this._opened !== null) return Math.max(0, this._opened + this.limit - now)

    const state = this.state(way)
    let known = this._ways.get(way)
    if (known === undefined || known.state !== state) {
      known = { state, since: now }
      this._ways.set(way, known)
    }
    if (state === 'down') return 0
    const time = state === 'up' ? (this.graces[way] ?? this.grace) : this.limit
    return Math.max(0, known.since + time - now)
  }

  // Look again once what's held may have to go.
  _wake(ms: number): void {
    const due = this.now() + ms
    if (this._timer !== null) {
      if (due >= this._due) return
      this.timers.clearTimeout(this._timer)
    }
    this._due = due
    this._timer = this.timers.setTimeout(() => {
      this._timer = null
      this.emit('change')
    }, ms)
  }
}
