import type { KeepSetup } from './keeping.ts'
import type { Log } from './mirror.ts'
import type { PushSetup } from './wakes.ts'
import { seal } from './seal.ts'

// What goes in the core a device that keeps IRC is given, instead of the
// feed: nothing said in any conversation.
export type KeepEntry =
  // For one device (`to`, its swarm key): a Sealed inside (lib/keeping.ts).
  | { type: 'sealed'; to: string; box: string }
  // Whether this phone's own IRC is up, so the nick isn't fought over.
  | { type: 'irc'; on: boolean }
  // For one device: what this phone has read of its history, by the core's key,
  // hex, up to which entry, so it may go there too.
  | { type: 'read'; to: string; core: string; at: number }

// What a sealed entry holds: the IRC login, or how to wake this phone
// (null: don't).
export type Sealed = { type: 'keep'; setup: KeepSetup } | { type: 'push'; setup: PushSetup | null }

// On the phone: what devices that keep IRC for it are told, in a core of its
// own that only they are given (lib/keeping.ts reads it).
export default class Keep {
  log: Log<KeepEntry>

  _on: boolean | null
  _tail: Promise<unknown>

  constructor(log: Log<KeepEntry>) {
    this.log = log
    this._on = null
    this._tail = Promise.resolve()
  }

  // What to connect to IRC with, sealed to the device: the password is in it.
  setup(to: string, setup: KeepSetup): void {
    this.seal(to, { type: 'keep', setup })
  }

  // How to wake this phone, or (null) to stop.
  push(to: string, setup: PushSetup | null): void {
    this.seal(to, { type: 'push', setup })
  }

  // Whether this phone's own IRC is up, written when it changes.
  irc(on: boolean): void {
    if (on === this._on) return
    this._on = on
    this._append({ type: 'irc', on })
  }

  read(to: string, core: string, at: number): void {
    this._append({ type: 'read', to, core, at })
  }

  seal(to: string, value: Sealed): void {
    const box = seal(to, value)
    if (box !== null) this._append({ type: 'sealed', to, box })
  }

  flushed(): Promise<unknown> {
    return this._tail
  }

  _append(entry: KeepEntry): void {
    this._tail = this._tail.then(() => this.log.append(entry))
  }
}
