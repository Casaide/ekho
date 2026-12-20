import type { LinkState, Timers } from './link.ts'

export interface Turned {
  state: LinkState
  start(): void
  stop(): void
}

// One connection per nick, among this device and the ones linked to it. Ours
// connects only while no other device has it up (`elsewhere`), and while one
// could (`others`), it first waits `grace` to hear from it: after a restart,
// or when it drops for a moment, rather than taking the nick and being
// refused. One that's already on keeps it; one still trying stops.
export default class Turn {
  link: Turned
  elsewhere: () => boolean
  others: () => boolean
  grace: number
  timers: Timers
  wanted: boolean

  _timer: unknown
  _waited: boolean

  constructor(
    link: Turned,
    opts: {
      elsewhere: () => boolean
      others: () => boolean
      grace?: number
      timers?: Timers
    }
  ) {
    this.link = link
    this.elsewhere = opts.elsewhere
    this.others = opts.others
    this.grace = opts.grace ?? 10_000
    this.timers = opts.timers ?? {
      setTimeout: (fn, ms) => setTimeout(fn, ms),
      clearTimeout: (timer) => clearTimeout(timer as ReturnType<typeof setTimeout>)
    }
    this.wanted = false

    this._timer = null
    this._waited = false
  }

  want(on: boolean): void {
    this.wanted = on
    if (!on) {
      this._cancel()
      this._waited = false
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

  // Call when what's up may have changed.
  update(): void {
    if (!this.wanted) return
    if (this.elsewhere()) {
      this._cancel()
      this._waited = false
      if (this.link.state !== 'on' && this.link.state !== 'off') this.link.stop()
      return
    }
    if (this.link.state !== 'off') return
    if (this.others() && !this._waited) {
      if (this._timer === null) {
        this._timer = this.timers.setTimeout(() => {
          this._timer = null
          this._waited = true
          this.update()
        }, this.grace)
      }
      return
    }
    this.link.start()
  }

  _cancel(): void {
    if (this._timer !== null) this.timers.clearTimeout(this._timer)
    this._timer = null
  }
}
