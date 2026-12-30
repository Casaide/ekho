import EventEmitter from 'bare-events'
import b4a from 'b4a'
import { unlessClosed } from './closed.ts'
import type { Log } from './mirror.ts'
import type { Server } from './setup.ts'
import { validPush } from './wakes.ts'
import type { PushSetup } from './wakes.ts'
import type { KeepEntry, Sealed } from './keep.ts'
import { open } from './seal.ts'

// The IRC login the phone shares with a linked device that runs IRC itself,
// such as an always-on one (lib/always-on.ts): its own setup, so the
// password goes too, sealed to that device.
export interface KeepSetup {
  // Whether IRC is wanted at all: logging out on the phone logs the other
  // device out too.
  on: boolean
  server: Server
  nick: string
  password: string
  channels: string[]
  // The real name to go by there; without one, the nick.
  realname?: string
}

// On that device: follows what the phone tells devices that keep IRC
// (lib/keep.ts). What's sealed to it, by its swarm key pair: the IRC login,
// and how to wake the phone. And for all of them, whether the phone's own IRC
// is up.
//
// Events: setup (KeepSetup), when it's new or changed; push (PushSetup or
// null), relay (secret or null) and irc (on), likewise; applied (index), once read that far.
export default class Keeping extends EventEmitter {
  log: Log<KeepEntry>
  keyPair: { publicKey: Uint8Array; secretKey: Uint8Array }
  self: string
  applied: number
  setup: KeepSetup | null
  push: PushSetup | null
  // What it carries the phone's connections by (lib/relay.ts).
  relay: string | null
  // Whether the phone's own IRC is up, as it last said.
  irc: boolean

  _reading: boolean

  constructor(
    log: Log<KeepEntry>,
    keyPair: { publicKey: Uint8Array; secretKey: Uint8Array },
    opts: {
      applied?: number
      setup?: KeepSetup | null
      push?: PushSetup | null
      relay?: string | null
      irc?: boolean
    } = {}
  ) {
    super()
    this.log = log
    this.keyPair = keyPair
    this.self = b4a.toString(keyPair.publicKey, 'hex')
    this.applied = opts.applied ?? 0
    this.setup = opts.setup ?? null
    this.push = opts.push ?? null
    this.relay = opts.relay ?? null
    this.irc = opts.irc ?? false

    this._reading = false

    // Read by an ekho that didn't know of it: it may have been said already.
    if (opts.relay === undefined && this.applied > 0) this._lookBack().catch(unlessClosed)
    log.on('append', () => this.update().catch(unlessClosed))
  }

  // Read what's new. Resolves once caught up.
  async update(): Promise<void> {
    if (this._reading) return
    this._reading = true
    while (this.applied < this.log.length) {
      const entry = await this.log.get(this.applied)
      this.applied++
      if (entry.type === 'sealed' && entry.to === this.self) this._sealed(entry.box)
      if (entry.type === 'irc') this._irc(entry.on)
      this.emit('applied', this.applied)
    }
    this._reading = false
  }

  async _lookBack(): Promise<void> {
    let said: string | null = null
    for (let i = 0; i < this.applied; i++) {
      const entry = await this.log.get(i)
      if (entry.type !== 'sealed' || entry.to !== this.self) continue
      const value = open<Sealed>(this.keyPair, entry.box)
      if (value?.type === 'relay' && isSecret(value.secret)) said = value.secret
      else if (value?.type === 'relay' && value.secret === null) said = null
    }
    this.relay = said
    this.emit('relay', said)
  }

  _sealed(box: string): void {
    const value = open<Sealed>(this.keyPair, box)
    if (value === null) return
    if (value.type === 'keep') this._setup(value.setup)
    if (value.type === 'push' && (value.setup === null || validPush(value.setup))) {
      this._push(value.setup)
    }
    if (value.type === 'relay' && (value.secret === null || isSecret(value.secret))) {
      this._relay(value.secret)
    }
  }

  _relay(secret: string | null): void {
    if (secret === this.relay) return
    this.relay = secret
    this.emit('relay', secret)
  }

  _irc(on: boolean): void {
    if (on === this.irc) return
    this.irc = on
    this.emit('irc', on)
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

function isSecret(value: unknown): boolean {
  return typeof value === 'string' && /^[0-9a-f]{64}$/.test(value)
}
