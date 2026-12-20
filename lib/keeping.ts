import EventEmitter from 'bare-events'
import b4a from 'b4a'
import type { Entry } from './hub.ts'
import type { Log } from './mirror.ts'
import type { Server } from './setup.ts'
import { validPush } from './wakes.ts'
import type { PushSetup } from './wakes.ts'
import type { Sealed } from './hub.ts'
import { open } from './seal.ts'

// The IRC login the phone shares with a linked device that runs IRC itself,
// such as an always-on one (lib/always-on.ts): its own setup, so the
// password goes too. It's one of the user's own devices, and the feed it goes
// in is encrypted.
export interface KeepSetup {
  // Whether IRC is wanted at all: logging out on the phone logs the other
  // device out too.
  on: boolean
  server: Server
  nick: string
  password: string
  channels: string[]
}

// On that device: follows the phone's feed for what's addressed to it, by
// its swarm key pair: the IRC login, and how to wake the phone. Sealed to it,
// or (from an older phone) the login in the clear.
//
// Events: setup (KeepSetup), when it's new or changed; push (PushSetup or
// null), likewise; applied (index), once the feed has been read that far.
export default class Keeping extends EventEmitter {
  feed: Log<Entry>
  keyPair: { publicKey: Uint8Array; secretKey: Uint8Array }
  self: string
  applied: number
  setup: KeepSetup | null
  push: PushSetup | null

  _reading: boolean

  constructor(
    feed: Log<Entry>,
    keyPair: { publicKey: Uint8Array; secretKey: Uint8Array },
    opts: { applied?: number; setup?: KeepSetup | null; push?: PushSetup | null } = {}
  ) {
    super()
    this.feed = feed
    this.keyPair = keyPair
    this.self = b4a.toString(keyPair.publicKey, 'hex')
    this.applied = opts.applied ?? 0
    this.setup = opts.setup ?? null
    this.push = opts.push ?? null

    this._reading = false

    feed.on('append', () => this.update())
  }

  // Read what's new in the phone's feed. Resolves once caught up.
  async update(): Promise<void> {
    if (this._reading) return
    this._reading = true
    while (this.applied < this.feed.length) {
      const entry = await this.feed.get(this.applied)
      this.applied++
      if (entry.type === 'keep' && entry.to === this.self) this._setup(entry.setup)
      if (entry.type === 'sealed' && entry.to === this.self) this._sealed(entry.box)
      this.emit('applied', this.applied)
    }
    this._reading = false
  }

  _sealed(box: string): void {
    const value = open<Sealed>(this.keyPair, box)
    if (value === null) return
    if (value.type === 'keep') this._setup(value.setup)
    if (value.type === 'push' && (value.setup === null || validPush(value.setup))) {
      this._push(value.setup)
    }
  }

  _push(setup: PushSetup | null): void {
    if (JSON.stringify(setup) === JSON.stringify(this.push)) return
    this.push = setup
    this.emit('push', setup)
  }

  _setup(setup: KeepSetup): void {
    if (JSON.stringify(setup) === JSON.stringify(this.setup)) return
    this.setup = setup
    this.emit('setup', setup)
  }
}
