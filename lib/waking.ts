import EventEmitter from 'bare-events'
import { vapidKeys } from './push.ts'
import type { Vapid } from './push.ts'
import type { PushSetup, PushState } from './wakes.ts'
import type { Rules } from './wake.ts'

// The slice of bare-unifiedpush-android this uses.
export interface UnifiedPush extends EventEmitter {
  distributors(): { id: string; name: string }[]
  state(): {
    distributor: string | null
    endpoint: string | null
    p256dh?: string
    auth?: string | null
    status: string
  }
  register(distributor: string, vapid: string, about?: string): void
  unregister(): void
}

// What's kept between runs: whether the user wants it, and the key pushes
// to this phone are signed with (made here, handed only to the device that
// stays on, sealed).
export interface WakingState {
  on: boolean
  vapid: Vapid | null
}

// What settings shows: `keeper` no device that stays on is linked; `app`
// no push app installed; `choose` several, none chosen; `starting` waiting
// for the push app; `on` working; `stopped` the push app or the device that
// stays on says it isn't; `off` turned off.
export type WakingStatus = 'keeper' | 'app' | 'choose' | 'starting' | 'on' | 'stopped' | 'off'

// On the phone: being woken while ekho is closed. Registers with the push
// app, and hands the device that stays on (through `hand`, the Linker's
// push) the endpoint, the keys and what should wake this phone, again
// whenever any of it changes.
//
// Events: change, when the status or what's saved changed.
export default class Waking extends EventEmitter {
  push: UnifiedPush
  hand: (setup: PushSetup | null) => void
  rules: () => Rules
  keeper: () => boolean
  remote: () => PushState | null
  state: WakingState

  constructor(
    push: UnifiedPush,
    hand: (setup: PushSetup | null) => void,
    opts: {
      state?: WakingState | null
      rules: () => Rules
      keeper: () => boolean
      remote: () => PushState | null
    }
  ) {
    super()
    this.push = push
    this.hand = hand
    this.rules = opts.rules
    this.keeper = opts.keeper
    this.remote = opts.remote
    this.state = opts.state ?? { on: true, vapid: null }

    push.on('endpoint', () => this.update())
    push.on('failed', () => this.emit('change'))
    push.on('unregistered', () => {
      this.hand(null)
      this.emit('change')
    })
  }

  status(): WakingStatus {
    if (!this.keeper()) return 'keeper'
    if (!this.state.on) return 'off'
    const current = this.push.state()
    if (current.distributor === null) {
      const found = this.push.distributors().length
      return found === 0 ? 'app' : 'choose'
    }
    if (current.status === 'failed' || current.status === 'gone') return 'stopped'
    if (current.endpoint === null) return 'starting'
    const remote = this.remote()
    if (remote === 'gone' || remote === 'failing') return 'stopped'
    // Until the device that stays on says it has it (an older one never
    // does: it needs updating).
    if (remote === null) return 'starting'
    return 'on'
  }

  // On starting, and whenever a device that stays on links or what wakes
  // this phone may have changed: register if one push app is all there is,
  // and hand over what's current.
  start(): void {
    if (!this.keeper() || !this.state.on) return
    const current = this.push.state()
    if (current.distributor !== null) {
      this._register(current.distributor)
      return this.update()
    }
    const found = this.push.distributors()
    if (found.length === 1) this._register(found[0].id)
    this.emit('change')
  }

  // The user picked a push app, or turned it on, or is setting it up again
  // after it stopped: then from scratch, for a new endpoint and keys, as the
  // old endpoint is likely the one that's gone.
  use(distributor: string): void {
    if (this.status() === 'stopped') this.push.unregister()
    this.state.on = true
    this._register(distributor)
    this.emit('change')
  }

  // Off: no more wake-ups, and new keys next time.
  turnOff(): void {
    this.state = { on: false, vapid: null }
    this.push.unregister()
    this.hand(null)
    this.emit('change')
  }

  // Hand over the endpoint and keys, if there are any yet.
  update(): void {
    const current = this.push.state()
    if (!this.state.on || current.endpoint === null || this.state.vapid === null) {
      return void this.emit('change')
    }
    if (current.p256dh === undefined || current.auth === undefined || current.auth === null) return
    this.hand({
      endpoint: current.endpoint,
      p256dh: current.p256dh,
      auth: current.auth,
      vapid: this.state.vapid,
      ...this.rules()
    })
    this.emit('change')
  }

  _register(distributor: string): void {
    this.state.vapid ??= vapidKeys()
    this.push.register(distributor, this.state.vapid.publicKey, 'ekho messages')
  }
}
