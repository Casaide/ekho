import EventEmitter from 'bare-events'
import { vapidKeys } from 'anypath/push'
import type { Vapid } from 'anypath/push'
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
    reason?: string | null
  }
  register(distributor: string, vapid: string, about?: string): void
  unregister(): void
}

// What's kept between runs: whether the user turned it on, and the key
// pushes to this phone are signed with (made here, handed only to the device
// that stays on, sealed). Off until the user turns it on. `undo`: the
// registration there is is still to go, as a device since forgotten knows it,
// or this was turned off. `app`: the push app to use again after that.
export interface WakingState {
  on: boolean
  undo?: boolean
  app?: string
  vapid: Vapid | null
}

// What settings shows: `keeper` no device that stays on is linked; `off`
// not turned on (or turned off); `broken` the push addon failed, and only it;
// `app` no push app installed; `choose` several, none chosen; `starting`
// waiting for the push app; `telling` waiting for the device that stays on to
// say it knows where to push; `refused` the push app said no (its reason in the
// addon's state); `insecure` its server has no https address, which the device
// that stays on won't use; `on` working; `stopped` the push app or the device
// that stays on says it isn't.
export type WakingStatus =
  | 'keeper'
  | 'off'
  | 'broken'
  | 'app'
  | 'choose'
  | 'starting'
  | 'telling'
  | 'refused'
  | 'insecure'
  | 'on'
  | 'stopped'

// Those that setting up again only helps from scratch.
const AGAIN: WakingStatus[] = ['stopped', 'refused', 'insecure']

// On the phone: being woken while ekho is closed. The push addon is loaded
// (`load`) only once the user turns this on, never just by starting ekho.
// Registers with the push app, and hands the device that stays on (through
// `hand`, the Linker's push) the endpoint, the keys and what should wake this
// phone, again whenever any of it changes.
//
// Nothing here throws: whatever the addon does wrong makes the status
// `broken`, with the reason in `error`, and the rest of ekho carries on.
//
// Events: change, when the status or what's saved changed; refused (reason),
// when the push app says no.
export default class Waking extends EventEmitter {
  load: () => Promise<UnifiedPush>
  push: UnifiedPush | null
  hand: (setup: PushSetup | null) => void
  rules: () => Rules
  keeper: () => boolean
  remote: () => PushState | null
  state: WakingState
  error: string | null
  _loading: Promise<void> | null

  constructor(
    load: () => Promise<UnifiedPush>,
    hand: (setup: PushSetup | null) => void,
    opts: {
      state?: WakingState | null
      rules: () => Rules
      keeper: () => boolean
      remote: () => PushState | null
    }
  ) {
    super()
    this.load = load
    this.push = null
    this.hand = hand
    this.rules = opts.rules
    this.keeper = opts.keeper
    this.remote = opts.remote
    this.state = opts.state ?? { on: false, vapid: null }
    this.error = null
    this._loading = null
  }

  status(): WakingStatus {
    return this._safe(() => this._status(), 'broken')
  }

  // On starting, and whenever a device that stays on links or what wakes
  // this phone may have changed: load the addon if it's on, register if one
  // push app is all there is, and hand over what's current.
  async start(): Promise<void> {
    const kept = this._safe(() => this.keeper(), false)
    // The one it was handed to went, before ekho undid that by itself.
    if (this.state.on && !kept && this.state.vapid !== null) {
      this.state = { on: true, undo: true, vapid: null }
    }
    if (!this.state.undo && (!this.state.on || !kept)) return
    await this._load()
    this._safe(() => {
      const push = this.push
      if (push === null) return
      if (this.state.undo && !this._undo(push)) return
      if (!this.state.on || !this.keeper()) return
      const distributor = push.state().distributor ?? this.state.app ?? null
      const found = push.distributors()
      // The one chosen, again, unless it was removed and another is here.
      if (distributor !== null && (found.length === 0 || has(found, distributor))) {
        this._register(push, distributor)
        return this.update()
      }
      if (found.length === 1) this._register(push, found[0].id)
    }, undefined)
    this._changed()
  }

  // A device that stays on was forgotten: it still knows where to push, so
  // that endpoint and its keys go, and any other gets new ones. Saved first,
  // so it's done on the next start if not now.
  async renew(): Promise<void> {
    if (!this.state.on) return
    this.state = { on: true, undo: true, vapid: null }
    this.error = null
    this._changed()
    await this.start()
  }

  // The user turned it on, or is trying again after it broke.
  async turnOn(): Promise<void> {
    this.state.on = true
    this.error = null
    this._changed()
    await this.start()
  }

  // The user picked a push app, or is setting it up again after it stopped:
  // then from scratch, for a new endpoint and keys, as the old endpoint is
  // likely the one that's gone.
  async use(distributor: string): Promise<void> {
    this.state.on = true
    await this._load()
    this._safe(() => {
      const push = this.push
      if (push === null) return
      if (AGAIN.includes(this._status())) push.unregister()
      this._register(push, distributor)
    }, undefined)
    this._changed()
  }

  // Off: no more wake-ups, and new keys next time.
  turnOff(): void {
    this.state = { on: false, undo: true, vapid: null }
    this.error = null
    this._hand(null)
    const { push } = this
    if (push !== null) this._safe(() => this._undo(push), false)
    // Not loaded, as when it broke: once it is.
    else void this.start()
    this._changed()
  }

  // Hand over the endpoint and keys, if there are any yet.
  update(): void {
    this._safe(() => {
      const push = this.push
      if (push === null || !this.state.on || this.state.vapid === null) return
      const current = push.state()
      if (current.endpoint === null || !secure(current.endpoint)) return
      if (current.p256dh === undefined || current.auth === undefined || current.auth === null) {
        return
      }
      this._hand({
        endpoint: current.endpoint,
        p256dh: current.p256dh,
        auth: current.auth,
        vapid: this.state.vapid,
        ...this.rules()
      })
    }, undefined)
    this._changed()
  }

  _status(): WakingStatus {
    if (!this.keeper()) return 'keeper'
    if (!this.state.on) return 'off'
    if (this.error !== null) return 'broken'
    const push = this.push
    if (push === null) return 'starting'
    const current = push.state()
    if (current.status === 'broken') return 'broken'
    // Before whether it's installed: one that refuses may hide itself too.
    if (current.status === 'failed') return 'refused'
    const found = push.distributors()
    if (current.distributor === null || !has(found, current.distributor)) {
      return found.length === 0 ? 'app' : 'choose'
    }
    if (current.status === 'gone') return 'stopped'
    if (current.endpoint === null) return 'starting'
    if (!secure(current.endpoint)) return 'insecure'
    const remote = this.remote()
    if (remote === 'gone' || remote === 'failing') return 'stopped'
    // Until the device that stays on says it has it (an older one never
    // does: it needs updating).
    if (remote === null) return 'telling'
    return 'on'
  }

  // The addon, loaded once, and only when it's wanted.
  _load(): Promise<void> {
    if (this.push !== null) return Promise.resolve()
    this._loading ??= this._open().finally(() => (this._loading = null))
    return this._loading
  }

  async _open(): Promise<void> {
    try {
      const push = await this.load()
      push.on('endpoint', () => this.update())
      push.on('failed', (reason: string | null) => {
        this.emit('refused', reason)
        this._changed()
      })
      push.on('broken', (reason: string) => this._broke(reason))
      push.on('unregistered', () => {
        this._hand(null)
        this._changed()
      })
      this.push = push
    } catch (err) {
      this._broke(err)
    }
  }

  // End the registration there is. False if it's still there: tried again on
  // the next start rather than kept.
  _undo(push: UnifiedPush): boolean {
    const { distributor } = push.state()
    push.unregister()
    if (this.error !== null) return false
    delete this.state.undo
    if (this.state.on && distributor !== null) this.state.app = distributor
    return true
  }

  _register(push: UnifiedPush, distributor: string): void {
    this.state.vapid ??= vapidKeys()
    delete this.state.app
    push.register(distributor, this.state.vapid.publicKey, 'ekho messages')
  }

  _hand(setup: PushSetup | null): void {
    this._safe(() => this.hand(setup), undefined)
  }

  _safe<T>(fn: () => T, fallback: T): T {
    try {
      return fn()
    } catch (err) {
      this._broke(err)
      return fallback
    }
  }

  // The first thing that went wrong is kept until it's tried again: whoever
  // hears of it asks the addon how things are, which may fail again.
  _broke(err: unknown): void {
    if (this.error !== null) return
    this.error = err instanceof Error ? err.message : String(err)
    this._changed()
  }

  // Whoever listens must not undo the isolation either.
  _changed(): void {
    try {
      this.emit('change')
    } catch {}
  }
}

function has(apps: { id: string }[], id: string): boolean {
  return apps.some((a) => a.id === id)
}

function secure(endpoint: string): boolean {
  return endpoint.startsWith('https://')
}
