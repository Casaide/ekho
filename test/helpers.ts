import fs from 'bare-fs'
import jpeg from 'bare-jpeg'
import EventEmitter from 'bare-events'
import b4a from 'b4a'
import NoiseSecretStream from '@hyperswarm/secret-stream'
import BlindPairing from 'blind-pairing'
import { MemberRequest } from 'blind-pairing-core'
import type Devices from '../lib/devices.ts'
import type { Radio } from '../lib/types.ts'
import type Messenger from '../lib/messenger.ts'
import type Ui from '../lib/ui/index.ts'
import type { RadioChange, RadioSettings } from '../lib/radio-settings.ts'
import { radioChannel } from '../lib/psk.ts'

// A duplex stand-in for the IRC socket: records what was written, and lets a
// test play the server's side with `serve()`. It answers a PING as any server
// does, unless `silent`: a client left open by an earlier test would otherwise
// give up on it two and a half minutes on, in the middle of another.
export class FakeStream extends EventEmitter {
  lines: string[]
  ended: boolean
  silent: boolean

  constructor() {
    super()
    this.lines = []
    this.ended = false
    this.silent = false
  }

  write(data: Uint8Array): boolean {
    for (const line of b4a.toString(data).split('\r\n')) {
      if (line) this.lines.push(line)
      if (line.startsWith('PING') && !this.silent) {
        queueMicrotask(() => this.serve(':server PONG server ' + line.slice(5) + '\r\n'))
      }
    }
    return true
  }

  end(): void {
    this.ended = true
  }

  destroy(): void {
    this.ended = true
  }

  serve(text: string): void {
    this.emit('data', b4a.from(text))
  }
}

type SendOpts = NonNullable<Parameters<Radio['send']>[1]>

// A bare-meshtastic Client stand-in: records sends, and lets a test play the
// radio's side by emitting its events.
export class FakeRadio extends EventEmitter {
  id: string
  sent: { text: string; opts: SendOpts }[]

  constructor() {
    super()
    this.id = '!e2f4a910'
    this.sent = []
  }

  send(text: string, opts: SendOpts = {}): boolean {
    this.sent.push({ text, opts })
    return true
  }
}

// One whose settings can be changed, as lib/sync.ts has it. It restarts for
// all but channels and position: gone, until `back` is called.
export class SettableRadio extends FakeRadio {
  settings: RadioSettings
  precisions: Map<number, number>
  channels: Map<number, { index: number; name: string; psk: Uint8Array; role: number }>
  changes: RadioChange[]
  fails: string | null
  messenger: Messenger

  constructor(messenger: Messenger, first = { name: '', psk: b4a.from([1]) }) {
    super()
    this.settings = {
      region: 0,
      preset: 0,
      hops: 3,
      slot: 0,
      boost: false,
      online: false,
      role: 0,
      passes: 0,
      introduces: 10800,
      longName: 'Hill',
      shortName: 'HILL',
      reads: true,
      position: 0
    }
    this.precisions = new Map([[0, 0]])
    this.channels = new Map([[0, { index: 0, role: 1, ...first }]])
    this.changes = []
    this.fails = null
    this.messenger = messenger
    this._said()
  }

  // Another each time it starts.
  get session(): string {
    return String(this.changes.length)
  }

  async asks(): Promise<string> {
    return this.session + ' again'
  }

  async change(change: RadioChange): Promise<boolean> {
    this.changes.push(change)
    if (this.fails !== null) throw new Error(this.fails)
    const { channels = [], standard = false, ...set } = change
    const first = this.channels.get(0)!
    if (standard && first.name !== '') {
      this._put(first)
      this.channels.set(0, { index: 0, role: 1, name: '', psk: b4a.from([1]) })
    }
    channels.forEach((channel) => this._put(channel))
    if (change.position !== undefined) this.precisions.set(0, change.position)
    const restarts = ['region', 'preset', 'hops', 'role', 'longName'].some((key) => key in set)
    this.settings = { ...this.settings, ...set }
    this._said()
    return restarts
  }

  // Back after a restart: what ekho waits for before it says done.
  async back(ui: Ui): Promise<void> {
    ui.radioSetup.connected(this as never)
    ui.radioSetup.restarted()
    await settle()
  }

  _put({ name, psk }: { name: string; psk: Uint8Array }): void {
    const index = this.channels.size
    this.channels.set(index, { index, role: 2, name, psk })
  }

  _said(): void {
    this.messenger.setRadioChannels([...this.channels.values()].map(radioChannel))
  }
}

export function clock(start = 1000): { now: () => number; tick: (ms: number) => void } {
  let time = start
  return { now: () => time, tick: (ms) => (time += ms) }
}

// The time where each line is typed after the last, not pasted with it
// (lib/pasted.ts): on by a little each time it's asked.
export function typing(): () => number {
  let asked = 0
  return () => Date.now() + 150 * asked++
}

// A Hypercore stand-in with JSON values, as the feed and outboxes use: kept
// in memory, copied in and out as replication would.
export class FakeLog<T> extends EventEmitter {
  values: (string | null)[]
  key: Uint8Array

  constructor() {
    super()
    this.values = []
    this.key = new Uint8Array(32)
  }

  get length(): number {
    return this.values.length
  }

  async append(value: T): Promise<void> {
    this.values.push(JSON.stringify(value))
    this.emit('append')
  }

  async get(index: number): Promise<T> {
    const value = this.values[index]
    // Gone: a Hypercore waits for someone to bring it.
    return value === null ? new Promise(() => {}) : JSON.parse(value)
  }

  async has(index: number): Promise<boolean> {
    return this.values[index] !== null
  }

  async clear(start: number, end: number): Promise<void> {
    this.values.fill(null, start, end)
  }
}

// Let pending promises and the events they lead to settle.
export function settle(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 10))
}

// A Nostr carrier a test drives: whether a relay is on is set by hand,
// sends are recorded and taken by the relay at once, and messages are
// emitted as the real one does.
export class FakeNostr extends EventEmitter {
  name: string
  state: string
  caps: Record<string, unknown>
  known: (pub: string, beside?: object) => boolean
  // What was let in by nobody, and whose was asked for again.
  dropped: any[]
  asked: string[][]
  only: (pub: string) => string[] | null
  too: (pub: string) => string[]
  bitchat: (pub: string) => boolean
  aside: (url: string) => boolean
  // The relays that are on, where a test cares which; and the ones each
  // message went to.
  relays: Set<string>
  refs: string[]
  sends: {
    peer: { addresses: Record<string, string[]> }
    out: { text: string; data?: { type: string; body: string } }
    relays: string[]
    copies: string[]
  }[]

  constructor() {
    super()
    this.name = 'nostr'
    this.state = 'off'
    this.caps = {
      text: 16384,
      direct: true,
      broadcast: false,
      private: true,
      receipts: null,
      data: true
    }
    this.known = () => true
    this.dropped = []
    this.asked = []
    this.only = () => null
    this.too = () => []
    this.bitchat = () => false
    this.aside = () => false
    this.relays = new Set()
    this.refs = []
    this.sends = []
  }

  up(url: string): boolean {
    return this.relays.has(url)
  }

  // Which relays are on, from now.
  turn(...urls: string[]): void {
    this.relays = new Set(urls)
    this.relay(urls.length > 0)
  }

  relay(on: boolean): void {
    this.state = on ? 'on' : 'off'
    this.emit('update')
  }

  live(): boolean {
    return this.state === 'on'
  }

  reaches(peer: { addresses: Record<string, string[]> }): string {
    const [key = null] = peer.addresses.nostr ?? []
    if (key === null) return 'no'
    return this.live() && this._for(this.only(key)) !== null ? 'now' : 'maybe'
  }

  // The relays a message can go to, or null for none.
  _for(only: string[] | null): string[] | null {
    if (only === null) return [...this.relays].filter((url) => !this.aside(url))
    const on = only.filter((url) => this.relays.has(url))
    return on.length === 0 ? null : on
  }

  send(
    peer: { addresses: Record<string, string[]> },
    out: { text: string; data?: { type: string; body: string } },
    opts: { relays?: string[]; too?: string[] } = {}
  ) {
    const key = peer.addresses.nostr?.[0]
    const relays = this._for(opts.relays ?? (key === undefined ? null : this.only(key)))
    const live = this.live() && relays !== null
    const too = opts.relays === undefined ? this.too(key ?? '') : (opts.too ?? [])
    const copies = too.filter((url) => this.relays.has(url) && !relays?.includes(url))
    this.sends.push({ peer, out, relays: relays ?? [], copies })
    return {
      id: this.sends.length,
      via: 'nostr',
      state: live ? 'sent' : 'failed',
      reason: live ? null : 'NOSTR_OFFLINE',
      address: peer.addresses.nostr?.[0] ?? null,
      as: 'native',
      next: [],
      // A rumor id of its own: the one the recipient's carrier names it by.
      ...(live ? { ref: this.ref(peer, out) } : {})
    }
  }

  // The same for the same words to the same key, written the same second.
  ref(peer: { addresses: Record<string, string[]> }, out: { text: string }): string {
    if (!peer.addresses.nostr?.length) throw new Error('no key')
    const { written } = out as { written?: number }
    if (written === undefined) return 'rumor-' + (this.refs.push('') as number)
    const key = [peer.addresses.nostr[0], Math.floor(written / 1000), out.text].join()
    if (!this.refs.includes(key)) this.refs.push(key)
    return 'rumor-' + (this.refs.indexOf(key) + 1)
  }

  peers(): unknown[] {
    return []
  }

  hear(from: string, text: string, written?: number, id?: string): void {
    this.come({
      via: 'nostr',
      from,
      text,
      ...(written === undefined ? {} : { written }),
      ...(id === undefined ? {} : { id })
    })
  }

  hearData(from: string, data: { type: string; body: string }): void {
    this.come({ via: 'nostr', from, text: '', data, proof: { kind: 'key', key: from } })
  }

  // As the real one does with no strangers let in.
  come(m: any): void {
    if (this.known(m.from, m)) this.emit('message', m)
    else this.dropped.push(m)
  }

  again(keys: string[]): void {
    this.asked.push(keys)
    const theirs = this.dropped.filter((m) => keys.includes(m.from))
    this.dropped = this.dropped.filter((m) => !keys.includes(m.from))
    for (const m of theirs) this.come({ ...m, old: true })
  }
}

// Two phones next to each other: two Noise streams joined end to end, as
// Bluetooth or a swarm would join them. Either closing ends both quietly.
export function noisePair(): { a: any; b: any } {
  const a = new NoiseSecretStream(true)
  const b = new NoiseSecretStream(false)
  for (const stream of [a, b, a.rawStream, b.rawStream]) stream.on('error', () => {})
  a.rawStream.pipe(b.rawStream).pipe(a.rawStream)
  return { a, b }
}

// An ntfy carrier a test drives: followed topics are recorded, sends are
// taken at once, and messages are emitted as the real one does.
export class FakeNtfy extends EventEmitter {
  name: string
  state: string
  caps: Record<string, unknown>
  topics: string[]
  sends: { peer: { addresses: Record<string, string[]> }; out: { text: string } }[]

  constructor() {
    super()
    this.name = 'ntfy'
    this.state = 'on'
    this.caps = { text: 4096, direct: false, broadcast: true, private: false, receipts: null }
    this.topics = []
    this.sends = []
  }

  follow(url: string): void {
    if (!this.topics.includes(url)) this.topics.push(url)
  }

  unfollow(url: string): void {
    this.topics = this.topics.filter((t) => t !== url)
  }

  live(): boolean {
    return this.state === 'on'
  }

  reaches(peer: { addresses: Record<string, string[]> }): string {
    if ((peer.addresses.ntfy ?? []).length === 0) return 'no'
    return this.live() ? 'now' : 'maybe'
  }

  send(peer: { addresses: Record<string, string[]> }, out: { text: string }) {
    this.sends.push({ peer, out })
    return {
      id: this.sends.length,
      via: 'ntfy',
      state: 'sent',
      reason: null,
      address: peer.addresses.ntfy?.[0] ?? null,
      as: 'native',
      next: []
    }
  }

  peers(): unknown[] {
    return []
  }

  hear(topic: string, text: string, at?: number, alert?: object): void {
    this.emit('message', { via: 'ntfy', from: topic, to: topic, text, at, alert })
  }
}

// A Bitchat location channel carrier a test drives: followed cells are
// recorded, sends taken at once, messages emitted as the real one does.
export class FakeGeo extends FakeNtfy {
  cells: string[]
  announced: number
  busy: Record<string, { here: number; messages: number; last: number | null }>
  nick: string | null

  constructor() {
    super()
    this.name = 'geo'
    this.caps = { text: 2000, direct: false, broadcast: true, private: false, receipts: null }
    this.cells = []
    this.announced = 0
    this.busy = {}
    this.nick = null
  }

  follow(cell: string): void {
    if (!this.cells.includes(cell)) this.cells.push(cell)
  }

  unfollow(cell: string): void {
    this.cells = this.cells.filter((c) => c !== cell)
  }

  followed(): string[] {
    return [...this.cells]
  }

  activity(cell: string): { here: number; messages: number; last: number | null } {
    return this.busy[cell] ?? { here: 0, messages: 0, last: null }
  }

  announce(): void {
    this.announced++
  }

  reaches(peer: { addresses: Record<string, string[]> }): string {
    if ((peer.addresses.geo ?? []).length === 0) return 'no'
    return this.live() ? 'now' : 'maybe'
  }

  send(peer: { addresses: Record<string, string[]> }, out: { text: string }) {
    this.sends.push({ peer, out })
    return {
      id: this.sends.length,
      via: 'geo',
      state: 'sent',
      reason: null,
      address: peer.addresses.geo?.[0] ?? null,
      as: 'native',
      next: []
    }
  }

  say(cell: string, from: string, text: string, name?: string): void {
    this.emit('message', { via: 'geo', from, to: cell, text, ...(name ? { name } : {}) })
  }
}

// Bitchat's Bluetooth mesh as anypath's carrier gives it: who's near is what
// the test says, and private messages wait for it to say they came.
export class FakeBitchat extends EventEmitter {
  name = 'bitchat'
  caps = {
    text: 4000,
    attached: 100_000,
    direct: true,
    broadcast: true,
    private: false,
    receipts: 'delivered'
  }
  state = 'on'
  nick = 'me'
  address = 'f'.repeat(64)
  near = new Set<string>()
  // Those whose app is from before files were encrypted.
  old = new Set<string>()
  kept: string[] = []
  sends: { peer: any; out: any }[] = []
  shares: { address: string; secret: Uint8Array }[] = []

  live(): boolean {
    return this.near.size > 0
  }

  reaches(peer: { addresses: Record<string, string[]> }): string {
    const to = peer.addresses.bitchat ?? []
    if (to.length === 0) return 'no'
    if (to[0] === 'nearby') return this.live() ? 'now' : 'no'
    return to.some((key) => this.near.has(key)) ? 'now' : 'no'
  }

  send(peer: { channel: boolean; addresses: Record<string, string[]> }, out: { text: string }) {
    this.sends.push({ peer, out })
    const id = this.sends.length
    const base = { id, via: 'bitchat', address: peer.addresses.bitchat[0], as: 'native', next: [] }
    if (this.reaches(peer) !== 'now') return { ...base, state: 'failed', reason: 'NOT_NEAR' }
    const state = peer.channel ? 'sent' : 'sending'
    return { ...base, state, reason: null, ref: 'ref' + id }
  }

  arrived(id: number): void {
    this.settle(id, 'delivered')
  }

  settle(id: number, state: string, reason: string | null = null): void {
    this.emit('sent', { id, via: 'bitchat', state, reason, address: null })
  }

  keep(keys: string[]): void {
    this.kept = keys
  }

  // Tell someone our Nostr key: it arrives as a message does.
  share(address: string, secret: Uint8Array) {
    this.shares.push({ address, secret })
    return this.send({ channel: false, addresses: { bitchat: [address] } }, { text: '' })
  }

  // They made us a favourite, with the Nostr key they read, or no longer.
  route(from: string, nostr: string | null, signed = nostr !== null): void {
    this.emit('route', { from, nostr, signed })
  }

  peers() {
    return [...this.near].map((address) => ({
      carrier: 'bitchat',
      address,
      name: address.slice(-4),
      since: 0,
      reach: 'now',
      detail: { linked: true, files: !this.old.has(address) }
    }))
  }

  say(from: string, text: string, m: object = {}): void {
    const proof = { kind: 'key', key: from }
    this.emit('message', { via: 'bitchat', from, to: 'nearby', text, proof, ...m })
  }

  tell(from: string, text: string, m: object = {}): void {
    this.say(from, text, { to: this.address, direct: true, ...m })
  }
}

// Messages as a Meshtastic radio sends them (FromRadio), for the parts of
// ekho that read them: its own number, a node in its list, its telemetry,
// and the end of the list.
export const fromRadio = {
  myInfo: (num: number) => proto([[3, proto([[1, num]])]]),
  node: (
    num: number,
    longName: string,
    battery: number | null = null,
    position: Uint8Array | null = null
  ) =>
    proto([
      [
        4,
        proto([
          [1, num],
          [
            2,
            proto([
              [1, b4a.from('!' + num.toString(16).padStart(8, '0'))],
              [2, b4a.from(longName)],
              [3, b4a.from(longName.slice(0, 4))]
            ])
          ],
          ...(position === null ? [] : ([[3, position]] as [number, Uint8Array][])),
          ...(battery === null ? [] : ([[6, proto([[1, battery]])]] as [number, Uint8Array][]))
        ])
      ]
    ]),
  telemetry: (from: number, battery: number) =>
    heard(from, 67, proto([[2, proto([[1, battery]])]])),
  position: (from: number, position: Uint8Array) => heard(from, 3, position),
  // A text message: on a channel, answering another.
  text: (
    from: number,
    text: string,
    // `key`: locked to our radio, with this key of the sender's.
    opts: {
      id?: number
      channel?: number
      reply?: number
      emoji?: boolean
      key?: Uint8Array
    } = {}
  ) => {
    const data = b4a.concat([
      proto([
        [1, 1],
        [2, b4a.from(text)]
      ]),
      ...(opts.reply === undefined ? [] : [fixed32(7, opts.reply)]),
      ...(opts.emoji === true ? [fixed32(8, 1)] : [])
    ])
    return proto([
      [
        2,
        b4a.concat([
          fixed32(1, from),
          fixed32(2, 0xffffffff),
          proto([
            [3, opts.channel ?? 0],
            [4, data]
          ]),
          fixed32(6, opts.id ?? 1),
          ...(opts.key === undefined
            ? []
            : [
                proto([
                  [16, opts.key],
                  [17, 1]
                ])
              ])
        ])
      ]
    ])
  },
  complete: (id: number) => proto([[7, id]])
}

// Where a radio is, as it says it: degrees, when (seconds), and how many bits
// are kept when it's rounded.
export function position(lat: number, lon: number, time = 0, bits = 0): Uint8Array {
  return b4a.concat([
    fixed32(1, Math.round(lat * 1e7)),
    fixed32(2, Math.round(lon * 1e7)),
    ...(time === 0 ? [] : [fixed32(4, time)]),
    ...(bits === 0 ? [] : [varint(23 * 8), varint(bits)])
  ])
}

// Something heard from another radio, on a port.
export function heard(from: number, port: number, payload: Uint8Array): Uint8Array {
  const data = proto([
    [1, port],
    [2, payload]
  ])
  return proto([[2, b4a.concat([fixed32(1, from), proto([[4, data]])])]])
}

function fixed32(field: number, value: number): Uint8Array {
  const n = value >>> 0
  return b4a.from([(field << 3) | 5, n & 255, (n >> 8) & 255, (n >> 16) & 255, n >>> 24])
}

// The id in a request for the node list, as `complete` answers with.
export function wanted(request: Uint8Array): number {
  let value = 0
  for (let i = 1, scale = 1; i < request.length; i++, scale *= 128) {
    value += (request[i] & 0x7f) * scale
  }
  return value
}

export function proto(fields: [number, number | Uint8Array][]): Uint8Array {
  const parts: Uint8Array[] = []
  for (const [field, value] of fields) {
    if (typeof value === 'number') parts.push(varint(field * 8), varint(value))
    else parts.push(varint(field * 8 + 2), varint(value.byteLength), value)
  }
  return b4a.concat(parts)
}

function varint(value: number): Uint8Array {
  const bytes = []
  while (value > 0x7f) {
    bytes.push((value % 128) | 0x80)
    value = Math.floor(value / 128)
  }
  bytes.push(value)
  return b4a.from(bytes)
}

// Timers run by hand: `tick` moves time on, in order.
export function fakeTimers() {
  let now = 0
  let ids = 0
  const waiting = new Map<number, { at: number; fn: () => void }>()
  return {
    now: () => now,
    setTimeout(fn: () => void, ms: number) {
      waiting.set(++ids, { at: now + ms, fn })
      return ids
    },
    clearTimeout: (id: unknown) => void waiting.delete(id as number),
    tick(ms: number) {
      const end = now + ms
      while (true) {
        const next = [...waiting].filter(([, t]) => t.at <= end).sort((a, b) => a[1].at - b[1].at)
        if (next.length === 0) break
        const [id, timer] = next[0]
        waiting.delete(id)
        now = timer.at
        timer.fn()
      }
      now = end
    }
  }
}

// A connection between two devices, as the swarm would hand each its end.
export function connect(a: Devices, b: Devices): { a: any; b: any } {
  for (const devices of [a, b]) devices.need('linked')
  const one = new NoiseSecretStream(true, null, { keyPair: a.keyPair })
  const two = new NoiseSecretStream(false, null, { keyPair: b.keyPair })
  // Either may hang up as soon as it's open.
  for (const s of [one, two, one.rawStream, two.rawStream]) s.on('error', () => {})
  one.rawStream.pipe(two.rawStream).pipe(one.rawStream)
  one.on('open', () => {
    a.swarm.connections.add(one)
    a.swarm.emit('connection', one)
  })
  two.on('open', () => {
    b.swarm.connections.add(two)
    b.swarm.emit('connection', two)
  })
  for (const [devices, conn] of [
    [a, one],
    [b, two]
  ] as const) {
    conn.on('close', () => devices.swarm.connections.delete(conn))
  }
  return { a: one, b: two }
}

// A connection from someone with a key of their own, as the swarm would hand
// it over: their end.
export function stranger(devices: Devices): any {
  const ours = new NoiseSecretStream(false, null, { keyPair: devices.keyPair })
  const theirs = new NoiseSecretStream(true)
  // Either may hang up as soon as it's open.
  for (const s of [ours, theirs, ours.rawStream, theirs.rawStream]) s.on('error', () => {})
  theirs.rawStream.pipe(ours.rawStream).pipe(theirs.rawStream)
  ours.on('open', () => {
    devices.swarm.connections.add(ours)
    devices.swarm.emit('connection', ours)
  })
  ours.on('close', () => devices.swarm.connections.delete(ours))
  return theirs
}

// Pairing by code with no network: a request reaches whoever has the code
// open, and the answer comes back, by the real messages. `requests` are the
// ones made, to send again.
export class FakePairing {
  members: Map<string, (request: any) => Promise<unknown>>
  requests: { hex: string; encoded: Uint8Array }[]

  constructor() {
    this.members = new Map()
    this.requests = []
  }

  addMember({ discoveryKey, onadd }: any) {
    const hex = b4a.toString(discoveryKey, 'hex')
    const member = { close: () => this.members.delete(hex), flushed: () => Promise.resolve() }
    this.members.set(hex, onadd)
    return member
  }

  addCandidate({ invite, userData, onadd }: any) {
    const request = BlindPairing.createRequest(invite, userData)
    const hex = b4a.toString(request.discoveryKey, 'hex')
    const encoded = request.encode()
    this.requests.push({ hex, encoded })
    this.send(hex, encoded).then((response) => {
      const paired = response && request.handleResponse(response)
      if (paired) onadd(paired)
    })
    return { request, close: () => Promise.resolve() }
  }

  async send(hex: string, encoded: Uint8Array): Promise<Uint8Array | null> {
    const request = MemberRequest.from(encoded)
    request.discoveryKey = b4a.from(hex, 'hex')
    const onadd = this.members.get(hex)
    if (onadd === undefined) return null
    await onadd(request)
    return request.response
  }

  close() {
    return Promise.resolve()
  }
}

// Every text shown.
// Small copies of pictures as the addons make them, for JPEGs alone.
export async function shrink(from: string, to: string, opts: { size: number }): Promise<void> {
  const { width, height, data } = jpeg.decode(await fs.promises.readFile(from))
  const scale = Math.min(1, opts.size / Math.max(width, height))
  const w = Math.max(1, Math.round(width * scale))
  const h = Math.max(1, Math.round(height * scale))
  const out = new Uint8Array(w * h * 4)
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const at = (Math.floor(y / scale) * width + Math.floor(x / scale)) * 4
      out.set(data.subarray(at, at + 4), (y * w + x) * 4)
    }
  }
  await fs.promises.writeFile(to, new Uint8Array(jpeg.encode({ width: w, height: h, data: out })))
}

// A plain JPEG this big.
export function plainJpeg(width: number, height: number): Uint8Array {
  const data = new Uint8Array(width * height * 4).fill(200)
  return new Uint8Array(jpeg.encode({ width, height, data }))
}

export function texts(node: any): string[] {
  const found: string[] = typeof node.text === 'string' ? [node.text] : []
  for (const child of node.children ?? []) found.push(...texts(child))
  return found
}

// A tap on what says `words`, and the screen drawn again.
export async function press(ui: any, words: string): Promise<void> {
  const find = (node: any, tapped: any = null): any => {
    if (node.text === words) return tapped
    const over = node.listenerCount?.('pointerdown') > 0 ? node : tapped
    for (const child of node.children ?? []) {
      const found = find(child, over)
      if (found !== null) return found
    }
    return null
  }
  const node = find(ui.root)
  if (node === null) throw new Error('Not on the screen: ' + words)
  node.emit('pointerdown', { x: 2, y: 2 })
  node.emit('pointerup', { x: 2, y: 2 })
  await new Promise((resolve) => setTimeout(resolve, 50))
  ui.render()
}

// A relay that keeps the newest under each name, and its socket.
export class FakeRelay extends EventEmitter {
  events: any[]
  sockets: Set<any>
  refuse: string | null

  constructor() {
    super()
    this.events = []
    this.sockets = new Set()
    this.refuse = null
  }

  connect(): any {
    const socket = new EventEmitter() as any
    const say = (frame: unknown) =>
      queueMicrotask(() => {
        if (this.sockets.has(socket)) socket.emit('data', JSON.stringify(frame))
      })
    this.sockets.add(socket)
    socket.write = (data: string) => {
      const [type, a, b] = JSON.parse(data)
      if (type === 'REQ') {
        for (const event of this.events) {
          if (b.authors.includes(event.pubkey) && event.created_at >= (b.since ?? 0)) {
            say(['EVENT', a, event])
          }
        }
        say(['EOSE', a])
      }
      if (type === 'EVENT' && this.refuse !== null) say(['OK', a.id, false, this.refuse])
      else if (type === 'EVENT') {
        const name = (e: any) => e.pubkey + e.tags[0][1]
        this.events = this.events.filter((e) => name(e) !== name(a))
        this.events.push(a)
        say(['OK', a.id, true, ''])
      }
    }
    socket.close = () => {
      this.sockets.delete(socket)
      socket.emit('close')
    }
    return socket
  }
}

// An MP4 with nothing but how long it is.
export function sound(ms: number): Uint8Array {
  const box = (kind: string, body: Uint8Array) => {
    const head = new Uint8Array(8)
    new DataView(head.buffer).setUint32(0, 8 + body.byteLength)
    head.set(b4a.from(kind), 4)
    return b4a.concat([head, body])
  }
  const length = new Uint8Array(20)
  new DataView(length.buffer).setUint32(12, 1000)
  new DataView(length.buffer).setUint32(16, ms)
  return b4a.concat([box('ftyp', b4a.from('M4A ')), box('moov', box('mvhd', length))])
}

// A microphone that writes a second of sound.
export class FakeMic extends EventEmitter {
  granted: boolean
  // What the user answers when asked.
  allows: boolean
  asked: number
  files: string[]
  file: string | null
  loud: number
  // Taken by a call, and failing to save.
  busy: boolean
  breaks: boolean

  constructor(granted = true) {
    super()
    this.granted = granted
    this.allows = false
    this.asked = 0
    this.files = []
    this.file = null
    this.loud = 0
    this.busy = false
    this.breaks = false
  }

  async ask(): Promise<boolean> {
    this.asked++
    this.granted = this.allows
    return this.granted
  }

  async start(file: string): Promise<void> {
    await settle()
    if (this.busy || this.file !== null) throw new Error('BUSY')
    this.file = file
    this.files.push(file)
    fs.writeFileSync(file, new Uint8Array(0))
  }

  level(): number {
    return this.loud
  }

  async stop(): Promise<void> {
    const file = this.file!
    this.file = null
    if (this.breaks) throw new Error('FAILED')
    fs.writeFileSync(file, sound(1000))
  }
}

export class FakeSpeaker extends EventEmitter {
  played: [string, { at: number; speed: number }][]
  ms: number
  speed: number
  stopped: number
  fails: boolean

  constructor() {
    super()
    this.played = []
    this.ms = 0
    this.speed = 1
    this.stopped = 0
    this.fails = false
  }

  async play(file: string, opts: { at: number; speed: number }): Promise<void> {
    this.played.push([file, opts])
    if (this.fails) throw new Error('BROKEN')
    this.ms = opts.at
    this.speed = opts.speed
  }

  at(): number {
    return this.ms
  }

  setSpeed(speed: number): void {
    this.speed = speed
  }

  stop(): void {
    this.stopped++
  }
}
