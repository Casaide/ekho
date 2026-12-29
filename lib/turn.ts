import type { LinkState, Timers } from './link.ts'

export interface Turned {
  state: LinkState
  start(): void
  stop(why?: string): void
}

// One connection per nick, among this device and the ones linked to it. Ours
// connects only while no other device has it up (`elsewhere`), and while one
// could (`others`), it first waits to hear from it rather than take the nick
// and be refused: `grace` before it has heard anything (after a restart,
// finding the other takes a while), `again` once the one holding it goes
// (only a blip, or really gone: the sooner ours is on, the less is missed).
// One that's already on keeps it; one still trying stops. Refused as the nick
// is in use, another device most likely has it and only isn't found yet: it
// waits `held` for it before trying once more.
export default class Turn {
  link: Turned
  elsewhere: () => boolean
  others: () => boolean
  grace: number
  again: number
  held: number
  timers: Timers
  wanted: boolean

  _timer: unknown
  _waited: boolean
  _heard: boolean

  constructor(
    link: Turned,
    opts: {
      elsewhere: () => boolean
      others: () => boolean
      grace?: number
      again?: number
      held?: number
      timers?: Timers
    }
  ) {
    this.link = link
    this.elsewhere = opts.elsewhere
    this.others = opts.others
    this.grace = opts.grace ?? 30_000
    this.again = opts.again ?? 3_000
    this.held = opts.held ?? 60_000
    this.timers = opts.timers ?? {
      setTimeout: (fn, ms) => setTimeout(fn, ms),
      clearTimeout: (timer) => clearTimeout(timer as ReturnType<typeof setTimeout>)
    }
    this.wanted = false

    this._timer = null
    this._waited = false
    this._heard = false
  }

  // Waiting to hear from the device that may hold it.
  get waiting(): boolean {
    return this._timer !== null
  }

  want(on: boolean): void {
    this.wanted = on
    if (!on) {
      this._cancel()
      this._waited = false
      this._heard = false
      this.link.stop()
    }
    this.update()
  }

  // The user asked to connect: no waiting, unless another device has it.
  now(): void {
    this.wanted = true
    this._cancel()
    this._waited = true
    this.update()
  }

  // The server refused ours, as the nick is in use: `why` says so while it
  // waits.
  refused(why: string): void {
    if (!this.wanted || !this.others()) return
    this._cancel()
    this._waited = false
    if (this.elsewhere()) return this.link.stop()
    // Waiting before it stops, so it's never taken for off on the way.
    this._wait(this.held)
    this.link.stop(why)
  }

  // Call when what's up may have changed.
  update(): void {
    if (!this.wanted) return
    if (this.elsewhere()) {
      this._cancel()
      this._waited = false
      this._heard = true
      if (this.link.state !== 'on' && this.link.state !== 'off') this.link.stop()
      return
    }
    if (this.link.state !== 'off') return
    if (this.others() && !this._waited) {
      if (this._timer === null) this._wait(this._heard ? this.again : this.grace)
      return
    }
    this.link.start()
  }

  _wait(ms: number): void {
    this._timer = this.timers.setTimeout(() => {
      this._timer = null
      this._waited = true
      this.update()
    }, ms)
  }

  _cancel(): void {
    if (this._timer !== null) this.timers.clearTimeout(this._timer)
    this._timer = null
  }
}
