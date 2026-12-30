import EventEmitter from 'bare-events'
import { left } from './radio-settings.ts'
import type { RadioChange } from './radio-settings.ts'
import type { Radio } from './types.ts'
import type { Timers } from './link.ts'

export type SetupState = 'idle' | 'changing' | 'restarting' | 'done' | 'failed'

// How long a radio has to come back after a change, in ms: it starts in about
// ten seconds, and is then looked for and asked everything again.
const BACK = 120_000
// And how long until it has restarted, at most: seven seconds after it's told.
const RESTART = 12_000

// One change to the radio, from the tap to what the radio says of itself once
// it's back: most settings take only as it restarts, and one it can't use it
// puts right by itself then, so nothing is done before that's read.
//
// `error` says why it failed: as SettingsWriter does, AWAY when the radio
// didn't come back, OTHER when another one did, or REFUSED.
//
// Events: change.
export default class RadioSetup extends EventEmitter {
  state: SetupState
  error: string | null
  timers: Timers

  _change: RadioChange | null
  _id: string
  _timer: unknown
  // Its session before it restarts, and the time it takes to.
  _session: string | null
  _restart: unknown
  // Connected to again before that.
  _early: Radio | null

  constructor(opts: { timers?: Timers } = {}) {
    super()
    this.state = 'idle'
    this.error = null
    this.timers = opts.timers ?? {
      setTimeout: (fn, ms) => setTimeout(fn, ms),
      clearTimeout: (timer) => clearTimeout(timer as ReturnType<typeof setTimeout>)
    }
    this._change = null
    this._id = ''
    this._timer = null
    this._session = null
    this._restart = null
    this._early = null
  }

  get busy(): boolean {
    return this.state === 'changing' || this.state === 'restarting'
  }

  async start(radio: Radio, change: RadioChange): Promise<void> {
    this._id = radio.id
    this._change = change
    this._set('changing')
    let restarts: boolean
    try {
      restarts = await radio.change!(change)
    } catch (err) {
      return this._set('failed', (err as Error).message)
    }
    if (!restarts) return this._set('done')
    this._session = radio.session ?? null
    this._restarts()
    this._timer = this.timers.setTimeout(() => {
      this._timer = null
      this._set('failed', 'AWAY')
    }, BACK)
    this._set('restarting')
  }

  // A radio is here, and has said everything.
  connected(radio: Radio): void {
    // One that took its time is as good.
    if (this.state !== 'restarting' && this.error !== 'AWAY') return
    if (radio.id !== this._id) return this._end('failed', 'OTHER')
    // Over USB it can be back before it restarts, saying what it had.
    if (this._restart !== null) this._early = radio
    else this._check(radio)
  }

  _restarts(): void {
    this._early = null
    this._restart = this.timers.setTimeout(() => this.restarted(), RESTART)
  }

  // It's had the time to.
  restarted(): void {
    this.timers.clearTimeout(this._restart)
    this._restart = null
    const early = this._early
    this._early = null
    if (early !== null) this._check(early)
  }

  async _check(radio: Radio): Promise<void> {
    try {
      const session = await radio.asks!()
      if (this.state !== 'restarting' && this.error !== 'AWAY') return
      // Never restarted: the connection went before it was told to keep it.
      if (session !== null && session === this._session) {
        this._restarts()
        return await radio.finish!()
      }
    } catch {
      // Restarted under the connection: another one is made.
      return radio.destroy!()
    }
    const kept = left(radio.settings!, this._change!).length === 0
    this._end(kept ? 'done' : 'failed', kept ? null : 'REFUSED')
  }

  _end(state: SetupState, error: string | null = null): void {
    this.timers.clearTimeout(this._timer)
    this.timers.clearTimeout(this._restart)
    this._timer = null
    this._restart = null
    this._early = null
    this._set(state, error)
  }

  // What came of the last one has been read.
  clear(): void {
    if (!this.busy) this._set('idle')
  }

  _set(state: SetupState, error: string | null = null): void {
    this.state = state
    this.error = error
    this.emit('change')
  }
}
