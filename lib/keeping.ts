import EventEmitter from 'bare-events'
import { Keeper, Kept } from 'anypath/keep'
import type { Call, KeptEntry, Spec } from 'anypath/keep'
import type Irc from './irc.ts'
import type Messenger from './messenger.ts'
import type { Entry } from './hub.ts'
import type { Log } from './mirror.ts'
import type { Server } from './setup.ts'
import type { Command } from './types.ts'

// IRC kept on an always-on device (a Raspberry Pi, a spare phone): it holds
// the one connection the nick allows, and everything that connection does
// goes into its outbox, which the phone reads from where it stopped. So a
// phone that slept gets every line it missed, dated when it was said.

// What of ekho's IRC client is kept: the events the app and Messenger
// listen to, the methods they call, and what they read of it. Not `quit` or
// `close`: the phone stopping must not end the keeper's connection.
export const SPEC: Spec = {
  events: [
    'ready',
    'message',
    'notice',
    'channels',
    'nick',
    'names',
    'join',
    'part',
    'quit',
    'rename',
    'whois',
    'close'
  ],
  methods: ['privmsg', 'action', 'join', 'part', 'list', 'whois', 'register'],
  props: ['ready', 'nick', 'channels', 'loggedIn']
}

// What the phone tells the keeper to connect with. The phone's own setup, so
// the password goes to the keeper: it's one of the user's own devices, and
// the feed it goes in is encrypted.
export interface KeepSetup {
  // Whether IRC is wanted at all: logging out on the phone logs the keeper
  // out too.
  on: boolean
  server: Server
  nick: string
  password: string
  channels: string[]
}

// On the phone: stands in for the IRC client. Calls go to `call`, for the
// phone's feed; the keeper's entries are applied with `apply` as they come.
// Closing it, as the IRC link does on stopping, leaves the keeper connected.
export function standIn(call: (call: Call) => void): Irc {
  const kept = new Kept(SPEC, call)
  kept.probe = () => Promise.resolve(kept.ready === true)
  kept.close = () => {}
  kept.quit = () => {}
  return kept as unknown as Irc
}

// Apply one of the keeper's entries to the stand-in, for `messenger`. The
// keeper connected means the Messenger is on it before the entry is applied,
// so no line is applied unheard: after a restart, the entries may pick up
// with the connection already up and no `ready` to come.
export function apply(messenger: Messenger, irc: Irc, entry: KeptEntry): void {
  if (entry.props.ready === true && messenger.irc !== irc) messenger.setIrc(irc)
  ;(irc as unknown as Kept).apply(entry)
}

// One of the keeper's entries, as it comes out of its outbox. From another
// device's core, so checked before it's applied.
export function valid(entry: any): entry is KeptEntry {
  return (
    typeof entry?.at === 'number' &&
    (entry.name === null || SPEC.events.includes(entry.name)) &&
    Array.isArray(entry.args) &&
    typeof entry.props === 'object' &&
    entry.props !== null
  )
}

// On the always-on device: follows the phone's feed for what's addressed to
// it (`self`, its swarm key), keeps the IRC client it's given, and writes
// what that client does to its outbox.
//
// Events: setup (KeepSetup), when the phone says what to connect with, or it
// changed; applied (index), once the phone's feed has been read that far.
export default class Keeping extends EventEmitter {
  feed: Log<Entry>
  outbox: Log<Command>
  self: string
  applied: number
  setup: KeepSetup | null
  keeper: Keeper

  _reading: boolean
  _tail: Promise<unknown>

  constructor(
    feed: Log<Entry>,
    outbox: Log<Command>,
    self: string,
    opts: { applied?: number; setup?: KeepSetup | null; now?: () => number } = {}
  ) {
    super()
    this.feed = feed
    this.outbox = outbox
    this.self = self
    this.applied = opts.applied ?? 0
    this.setup = opts.setup ?? null
    this.keeper = new Keeper(SPEC, { now: opts.now })

    this._reading = false
    this._tail = Promise.resolve()

    this.keeper.on('entry', (entry: KeptEntry) => {
      this._tail = this._tail.then(() => outbox.append({ type: 'kept', entry }))
    })
    feed.on('append', () => this.update())
  }

  // Keep this client, once it's connecting: a new one after a reconnect
  // replaces the last.
  attach(irc: Irc): void {
    this.keeper.attach(irc)
  }

  detach(): void {
    this.keeper.detach()
  }

  // Read what's new in the phone's feed. Resolves once caught up.
  async update(): Promise<void> {
    if (this._reading) return
    this._reading = true
    while (this.applied < this.feed.length) {
      const entry = await this.feed.get(this.applied)
      this.applied++
      if (entry.type === 'keep' && entry.to === this.self) this._setup(entry.setup)
      else if (entry.type === 'call' && entry.to === this.self) this.keeper.call(entry.call)
      this.emit('applied', this.applied)
    }
    this._reading = false
  }

  flushed(): Promise<unknown> {
    return this._tail
  }

  _setup(setup: KeepSetup): void {
    if (JSON.stringify(setup) === JSON.stringify(this.setup)) return
    this.setup = setup
    this.emit('setup', setup)
  }
}
