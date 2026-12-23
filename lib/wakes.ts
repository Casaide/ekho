import EventEmitter from 'bare-events'
import b4a from 'b4a'
import { withoutKeys } from './channel-link.ts'
import type { Caps, CarrierState, Incoming, Peer, Seen, Sent } from 'anypath'
import type { Log, Record } from 'anypath/history'
import { send, topic } from 'anypath/push'
import type { Outcome, Post, Subscription, Urgency, Vapid } from 'anypath/push'
import { ircLower } from './irc.ts'
import { wakes } from './wake.ts'
import type { Rules, Wake } from './wake.ts'

// What a phone hands its always-on device to be woken with, sealed to that
// device (lib/seal.ts): where to push and the keys for it (UnifiedPush gives
// the phone the endpoint and its own keys; the phone makes the VAPID key the
// push is signed with), and what should wake it.
export interface PushSetup extends Subscription, Rules {
  vapid: Vapid
}

// A wake-up still to get through to one device's push server.
export interface Pending {
  device: string
  wake: Wake
  urgency: Urgency
  // Tries so far, when to try next, and when it came in: past `ttl` it goes.
  tries: number
  due: number
  first: number
}

// What's kept between runs: how far this device's history has been read for
// wake-ups, what's still to go, and the endpoints that are gone.
export interface WakesState {
  read: number
  pending: Pending[]
  gone: string[]
}

// How a phone's push is going, as its always-on device last saw it:
// `waiting` before any wake-up went, `on` once one got through, `failing`
// while its push server doesn't take them, `gone` once it said the endpoint
// no longer exists, until the phone sends a new one.
export type PushState = 'waiting' | 'on' | 'failing' | 'gone'

// Room for a long IRC line and its JSON around it; every wake-up is padded to
// this, so its size says nothing.
const PAD = 1536
const TEXT = 1000

// On an always-on device: reads its own history core as it grows, and for
// each message that should notify a phone (lib/wake.ts), pushes a wake-up to
// it: encrypted to that phone, collapsed per conversation, retried until its
// push server takes it, kept across restarts. It never knows whether the
// phone opened it, and doesn't need to: the message is in history anyway.
//
// It's also the `push` carrier on that device, so the Recorder writes how
// each phone's push is going into history, where the phone reads it: its
// peers are the phones, by swarm key, each with its state.
//
// Events: change, when there's state to save; update, as a carrier.
export default class Wakes extends EventEmitter {
  name: string
  state: CarrierState
  caps: Caps
  log: Log<Record>
  core: string
  post: Post
  now: () => number
  synced: () => boolean
  retry: number[]
  ttl: number
  timeout: number
  // A channel set to every message wakes a phone at most this often, saying
  // how many came: a push server allows only so many a day, and direct
  // messages need them too.
  every: number
  read: number
  pending: Pending[]
  setups: Map<string, { name: string; setup: PushSetup }>
  states: Map<string, PushState>
  gone: Set<string>

  // When each channel last woke each phone.
  _last: Map<string, number>
  // The wake-up on its way to a push server.
  _out: Wake | null
  _reading: boolean
  _sending: boolean
  _timer: ReturnType<typeof setTimeout> | null
  _closed: boolean
  _onappend: () => void

  // `core`: this device's history core key, to name each message by.
  constructor(
    log: Log<Record>,
    post: Post,
    opts: {
      core: string
      state?: WakesState | null
      now?: () => number
      synced?: () => boolean
      retry?: number[]
      ttl?: number
      timeout?: number
      every?: number
    }
  ) {
    super()
    this.name = 'push'
    this.state = 'off'
    this.caps = {
      text: 0,
      direct: false,
      broadcast: false,
      replicate: false,
      files: 0,
      reactions: null,
      replies: null,
      receipts: null,
      throughput: 0,
      range: 'internet',
      private: true,
      proves: null
    }
    this.log = log
    this.core = opts.core
    this.post = post
    this.now = opts.now ?? Date.now
    // A Pi has no clock of its own until the network sets it, and a push
    // signed with a clock in 1970 is refused.
    this.synced = opts.synced ?? (() => this.now() > Date.UTC(2026, 0, 1))
    this.retry = opts.retry ?? [10_000, 60_000, 5 * 60_000, 15 * 60_000, 60 * 60_000]
    this.ttl = opts.ttl ?? 12 * 60 * 60_000
    this.timeout = opts.timeout ?? 15_000
    this.every = opts.every ?? 60_000
    this.read = opts.state?.read ?? log.length
    this.pending = opts.state?.pending ?? []
    this.setups = new Map()
    this.states = new Map()
    this.gone = new Set(opts.state?.gone ?? [])

    this._last = new Map()
    this._out = null
    this._reading = false
    this._sending = false
    this._timer = null
    this._closed = false
    this._onappend = () => this.update()

    log.on('append', this._onappend)
  }

  // A phone's push setup, as it last sent it, or null when it turned push
  // off. A new endpoint starts afresh, whatever became of the last one.
  set(device: string, name: string, setup: PushSetup | null): void {
    if (setup === null) {
      this.setups.delete(device)
      this.states.delete(device)
      this.pending = this.pending.filter((p) => p.device !== device)
    } else {
      const before = this.setups.get(device)?.setup
      const moved = before !== undefined && !sameWay(before, setup)
      this.setups.set(device, { name, setup })
      // Only the endpoint in use can be gone: older ones are forgotten.
      for (const key of this.gone) {
        if (key.startsWith(device + ' ') && key !== endpointKey(device, setup)) {
          this.gone.delete(key)
        }
      }
      if (this.gone.has(endpointKey(device, setup))) this.states.set(device, 'gone')
      else if (moved || !this.states.has(device) || this.states.get(device) === 'gone') {
        this.states.set(device, 'waiting')
      }
      // What the user has since said not to be told is owed no more.
      this.pending = this.pending.filter((p) => p.device !== device || wanted(p.wake, setup))
      // How the old way went says nothing of the new one: what's owed goes now.
      if (moved) {
        for (const pending of this.pending) {
          if (pending.device !== device) continue
          pending.tries = 0
          pending.due = 0
        }
      }
    }
    this._changed()
    this._schedule()
  }

  // Read what's new in history. Resolves once caught up.
  async update(): Promise<void> {
    if (this._reading) return
    this._reading = true
    const from = this.read
    try {
      while (!this._closed && this.read < this.log.length) {
        const index = this.read
        const record = await this.log.get(index)
        this.read++
        if (record.type === 'message') this._message(record.message, record.at, index)
      }
    } finally {
      this._reading = false
    }
    if (this.read === from) return
    this._changed()
    this._schedule()
  }

  close(): void {
    this._closed = true
    this.log.off('append', this._onappend)
    if (this._timer !== null) clearTimeout(this._timer)
    this._timer = null
  }

  toJSON(): WakesState {
    return { read: this.read, pending: this.pending, gone: [...this.gone] }
  }

  // As a carrier: never a way to send, only to say how push is going.
  live(): boolean {
    return this.state === 'on'
  }

  reaches(_peer: Peer): 'no' {
    return 'no'
  }

  send(_peer: Peer, _out: { text: string }): Sent {
    return {
      id: 0,
      via: this.name,
      state: 'failed',
      reason: 'NO_ADDRESS',
      address: null,
      as: 'native',
      next: []
    }
  }

  peers(): Seen[] {
    return [...this.setups].map(([device, { name }]) => {
      const state = this.states.get(device) ?? 'waiting'
      return {
        carrier: this.name,
        address: device,
        name,
        since: 0,
        reach: state === 'on' ? 'now' : state === 'gone' ? 'no' : 'maybe',
        detail: { push: state }
      }
    })
  }

  _message(message: Incoming, at: number, index: number): void {
    for (const [device, { setup }] of this.setups) {
      if (this.states.get(device) === 'gone') continue
      const wake = wakes(message, setup)
      if (wake === null) continue
      const said = withoutKeys(message.text)
      const text = said.length > TEXT ? said.slice(0, TEXT) + '…' : said
      const next: Wake = {
        v: 1,
        id: this.core + ':' + index,
        conversation: wake.conversation,
        from: message.name ?? message.from,
        text,
        channel: wake.channel,
        quiet: wake.quiet,
        count: 1,
        at,
        ...(wake.channel ? { named: wake.named } : {})
      }
      const urgency: Urgency = wake.channel || wake.quiet ? 'normal' : 'high'
      // One per conversation: a newer wake-up replaces one not yet through,
      // and says how many came.
      const waiting = this.pending.find(
        (p) => p.device === device && p.wake.conversation === wake.conversation
      )
      if (waiting !== undefined) {
        next.count = waiting.wake.count + 1
        // A line naming them stays the one shown, whatever's said after it,
        // under the newest's id: a phone skips one it has had.
        const keep = waiting.wake.named === true && !wake.named && waiting.wake !== this._out
        waiting.wake = keep ? { ...waiting.wake, id: next.id, count: next.count } : next
        if (urgency === 'high') waiting.urgency = 'high'
        if (wake.named) {
          // Only waiting its turn, not for a push server that failed.
          if (waiting.tries === 0) waiting.due = Math.min(waiting.due, this.now())
        }
        continue
      }
      // Before the clock is set, it's dated by the first try.
      const now = this.synced() ? this.now() : 0
      const pending: Pending = { device, wake: next, urgency, tries: 0, due: now, first: now }
      pending.due = this._turn(pending, now)
      this.pending.push(pending)
    }
  }

  // When a wake-up may go: now, or for a channel's line that doesn't name
  // them, once the channel's last is `every` old.
  _turn({ device, wake }: Pending, now: number): number {
    if (!wake.channel || wake.named === true) return now
    const last = this._last.get(device + ' ' + wake.conversation) ?? -Infinity
    return Math.max(now, last + this.every)
  }

  _schedule(): void {
    if (this._closed || this._sending) return
    if (this._timer !== null) clearTimeout(this._timer)
    this._timer = null
    if (this.pending.length === 0) return
    const due = Math.min(...this.pending.map((p) => p.due))
    const wait = this.synced() ? Math.max(0, due - this.now()) : 30_000
    this._timer = setTimeout(() => {
      this._timer = null
      this._flush()
    }, wait)
  }

  async _flush(): Promise<void> {
    if (this._sending || this._closed || !this.synced()) return this._schedule()
    this._sending = true
    const now = this.now()
    for (const pending of this.pending.filter((p) => p.due <= now)) {
      if (this._closed) break
      // Gone while an earlier one was out: its phone turned push off, say.
      if (!this.pending.includes(pending)) continue
      await this._try(pending)
      this._out = null
    }
    this._sending = false
    this._changed()
    this._schedule()
  }

  async _try(pending: Pending): Promise<void> {
    if (pending.first === 0) pending.first = this.now()
    if (this.now() - pending.first > this.ttl) return this._drop(pending)
    const known = this.setups.get(pending.device)
    // Not told how to reach that phone yet this run: it's still owed.
    if (known === undefined) return this._later(pending, null)
    const { setup } = known
    const sent = pending.wake
    this._out = sent
    const plaintext = b4a.from(JSON.stringify(sent))
    let after: number | null = null
    try {
      const outcome = await this._post(setup, plaintext, pending)
      if (outcome.result !== 'sent') unsent(pending, sent)
      if (this._moved(pending, setup)) return
      if (outcome.result === 'sent') {
        this._state(pending.device, 'on')
        if (sent.channel) this._last.set(pending.device + ' ' + sent.conversation, this.now())
        // A newer message came into it while this one was out: that one is
        // still owed, at once.
        if (pending.wake !== sent) {
          pending.wake = { ...pending.wake, count: pending.wake.count - sent.count }
          pending.tries = 0
          pending.due = this._turn(pending, this.now())
          return
        }
        return this._drop(pending)
      }
      if (outcome.result === 'gone') {
        this.gone.add(endpointKey(pending.device, setup))
        this.pending = this.pending.filter((p) => p.device !== pending.device)
        return this._state(pending.device, 'gone')
      }
      if (outcome.result === 'refused') {
        // The push server won't take it as it is: trying again won't help.
        this._state(pending.device, 'failing')
        return this._drop(pending)
      }
      after = outcome.after
    } catch {
      // Offline, or the push server is, or it didn't answer in time.
      unsent(pending, sent)
      if (this._moved(pending, setup)) return
    }
    this._later(pending, after)
  }

  // Whether the phone sent a new way to reach it while a wake-up went the old
  // one: what came of that says nothing, and it's owed again at once (the
  // phone shows each only once).
  _moved(pending: Pending, setup: PushSetup): boolean {
    const now = this.setups.get(pending.device)?.setup
    if (now !== undefined && sameWay(now, setup)) return false
    pending.tries = 0
    pending.due = this.now()
    return true
  }

  _later(pending: Pending, after: number | null): void {
    if (!this.pending.includes(pending)) return
    pending.tries++
    pending.due =
      this.now() + (after ?? this.retry[Math.min(pending.tries - 1, this.retry.length - 1)])
    if (this.setups.has(pending.device)) this._state(pending.device, 'failing')
  }

  _drop(pending: Pending): void {
    this.pending = this.pending.filter((p) => p !== pending)
  }

  // One push, given up on after `timeout`: a push server that never answers
  // mustn't hold up every other wake-up.
  _post(setup: PushSetup, plaintext: Uint8Array, pending: Pending): Promise<Outcome> {
    let timer: ReturnType<typeof setTimeout> | null = null
    const late = new Promise<never>((_resolve, reject) => {
      timer = setTimeout(() => reject(new Error('no answer')), this.timeout)
    })
    const sending = send(this.post, setup, setup.vapid, plaintext, {
      now: this.now(),
      ttl: Math.max(1000, this.ttl - (this.now() - pending.first)),
      urgency: pending.urgency,
      topic: topic(pending.wake.conversation, setup.auth),
      pad: PAD
    })
    return Promise.race([sending, late]).finally(() => clearTimeout(timer!))
  }

  _state(device: string, state: PushState): void {
    if (!this.setups.has(device) || this.states.get(device) === state) return
    this.states.set(device, state)
    this._carrierState()
  }

  _carrierState(): void {
    const states = [...this.states.values()]
    const next: CarrierState =
      states.length === 0
        ? 'off'
        : states.some((s) => s === 'gone' || s === 'failing')
          ? 'failed'
          : states.some((s) => s === 'on')
            ? 'on'
            : 'waiting'
    this.state = next
    this.emit('update')
  }

  _changed(): void {
    this._carrierState()
    this.emit('change', this.toJSON())
  }
}

// A push setup as it came out of a sealed entry: from another device's
// core, so checked before it's used.
export function validPush(setup: unknown): setup is PushSetup {
  const s = setup as PushSetup
  return (
    typeof s === 'object' &&
    s !== null &&
    typeof s.endpoint === 'string' &&
    /^https:\/\//.test(s.endpoint) &&
    s.endpoint.length <= 1000 &&
    typeof s.p256dh === 'string' &&
    typeof s.auth === 'string' &&
    typeof s.vapid?.publicKey === 'string' &&
    typeof s.vapid?.privateKey === 'string' &&
    Array.isArray(s.names) &&
    s.names.every((n) => typeof n === 'string') &&
    Array.isArray(s.saved) &&
    s.saved.every((n) => typeof n === 'string') &&
    (s.muted === undefined ||
      (Array.isArray(s.muted) && s.muted.every((n) => typeof n === 'string'))) &&
    (s.channels === undefined ||
      (typeof s.channels === 'object' &&
        s.channels !== null &&
        Object.values(s.channels).every((c) => c === 'all' || c === 'none')))
  )
}

// Whether a wake-up is still one the user wants, by what they last chose.
function wanted(wake: Wake, setup: PushSetup): boolean {
  if (!wake.channel) return true
  if (setup.muted?.includes(ircLower(wake.from))) return false
  const channel = wake.conversation.slice(wake.conversation.indexOf(':') + 1)
  const notify = setup.channels?.[channel] ?? 'names'
  return notify === 'all' || (notify === 'names' && wake.named !== false)
}

// A wake-up that didn't get through, with others come into it meanwhile: if
// it named them and those don't, it's still the one to show.
function unsent(pending: Pending, sent: Wake): void {
  if (sent.named !== true || pending.wake === sent || pending.wake.named === true) return
  pending.wake = { ...sent, id: pending.wake.id, count: pending.wake.count }
}

// Whether both reach the phone the same way, whatever else changed.
function sameWay(a: PushSetup, b: PushSetup): boolean {
  return (
    a.endpoint === b.endpoint &&
    a.p256dh === b.p256dh &&
    a.auth === b.auth &&
    a.vapid.publicKey === b.vapid.publicKey
  )
}

function endpointKey(device: string, setup: PushSetup): string {
  return device + ' ' + setup.endpoint
}
