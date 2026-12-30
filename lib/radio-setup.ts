import EventEmitter from 'bare-events'
import { left } from './radio-settings.ts'
import type { RadioChange } from './radio-settings.ts'
import type { Radio } from './types.ts'
import type { Timers } from './link.ts'

export type SetupState = 'idle' | 'changing' | 'restarting' | 'done' | 'failed'

// How long a radio has to come back after a change, in ms: it starts in about
// ten seconds, and is then looked for and asked everything again.
const BACK = 120_000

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
    this.timers.clearTimeout(this._timer)
    this._timer = null
    if (radio.id !== this._id) return this._set('failed', 'OTHER')
    const kept = left(radio.settings!, this._change!).length === 0
    this._set(kept ? 'done' : 'failed', kept ? null : 'REFUSED')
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
