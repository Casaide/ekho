import EventEmitter from 'bare-events'
import type { Entry } from './hub.ts'
import type { Log } from './mirror.ts'
import type { Server } from './setup.ts'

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

// On that device: follows the phone's feed for the setup addressed to it
// (`self`, its swarm key).
//
// Events: setup (KeepSetup), when it's new or changed; applied (index), once
// the feed has been read that far.
export default class Keeping extends EventEmitter {
  feed: Log<Entry>
  self: string
  applied: number
  setup: KeepSetup | null

  _reading: boolean

  constructor(
    feed: Log<Entry>,
    self: string,
    opts: { applied?: number; setup?: KeepSetup | null } = {}
  ) {
    super()
    this.feed = feed
    this.self = self
    this.applied = opts.applied ?? 0
    this.setup = opts.setup ?? null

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
      this.emit('applied', this.applied)
    }
    this._reading = false
  }

  _setup(setup: KeepSetup): void {
    if (JSON.stringify(setup) === JSON.stringify(this.setup)) return
    this.setup = setup
    this.emit('setup', setup)
  }
}
