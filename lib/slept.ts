import EventEmitter from 'bare-events'

// Notices that the phone slept: a timer that should fire every `every` ms
// fired much later, as no timers run while a phone sleeps. Woken (by the
// background service's short wakes, or the user), the app checks its
// connections, since one may have dropped quietly meanwhile and nothing
// would notice until it's used.
//
// Events: woke (ms asleep).
export default class Slept extends EventEmitter {
  every: number
  gap: number
  last: number
  _timer: ReturnType<typeof setInterval> | null

  constructor(opts: { every?: number; gap?: number; now?: number } = {}) {
    super()
    this.every = opts.every ?? 15_000
    // Slept: well past when the timer was due.
    this.gap = opts.gap ?? 60_000
    this.last = opts.now ?? Date.now()
    this._timer = null
  }

  start(): void {
    if (this._timer !== null) return
    this.last = Date.now()
    this._timer = setInterval(() => this.tick(Date.now()), this.every)
  }

  stop(): void {
    if (this._timer !== null) clearInterval(this._timer)
    this._timer = null
  }

  // A tick at `now`: true, and `woke`, if it came long after the last.
  tick(now: number): boolean {
    const asleep = now - this.last
    this.last = now
    if (asleep < this.gap) return false
    this.emit('woke', asleep)
    return true
  }
}
