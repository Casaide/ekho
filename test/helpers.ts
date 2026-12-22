import EventEmitter from 'bare-events'
import b4a from 'b4a'
import NoiseSecretStream from '@hyperswarm/secret-stream'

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

  serve(text: string): void {
    this.emit('data', b4a.from(text))
  }
}

// A bare-meshtastic Client stand-in: records sends, and lets a test play the
// radio's side by emitting its events.
export class FakeRadio extends EventEmitter {
  id: string
  sent: { text: string; opts: { to?: number; id?: number; wantAck?: boolean } }[]

  constructor() {
    super()
    this.id = '!e2f4a910'
    this.sent = []
  }

  send(text: string, opts: { to?: number; id?: number; wantAck?: boolean } = {}): boolean {
    this.sent.push({ text, opts })
    return true
  }
}

export function clock(start = 1000): { now: () => number; tick: (ms: number) => void } {
  let time = start
  return { now: () => time, tick: (ms) => (time += ms) }
}

// A Hypercore stand-in with JSON values, as the feed and outboxes use: kept
// in memory, copied in and out as replication would.
export class FakeLog<T> extends EventEmitter {
  values: string[]

  constructor() {
    super()
    this.values = []
  }

  get length(): number {
    return this.values.length
  }

  async append(value: T): Promise<void> {
    this.values.push(JSON.stringify(value))
    this.emit('append')
  }

  async get(index: number): Promise<T> {
    return JSON.parse(this.values[index])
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
  known: (pub: string) => boolean
  sends: {
    peer: { addresses: Record<string, string[]> }
    out: { text: string; data?: { type: string; body: string } }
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
    this.known = () => false
    this.sends = []
  }

  relay(on: boolean): void {
    this.state = on ? 'on' : 'off'
    this.emit('update')
  }

  live(): boolean {
    return this.state === 'on'
  }

  reaches(peer: { addresses: Record<string, string[]> }): string {
    if ((peer.addresses.nostr ?? []).length === 0) return 'no'
    return this.live() ? 'now' : 'maybe'
  }

  send(
    peer: { addresses: Record<string, string[]> },
    out: { text: string; data?: { type: string; body: string } }
  ) {
    this.sends.push({ peer, out })
    const live = this.live()
    return {
      id: this.sends.length,
      via: 'nostr',
      state: live ? 'sent' : 'failed',
      reason: live ? null : 'NOSTR_OFFLINE',
      address: peer.addresses.nostr?.[0] ?? null,
      as: 'native',
      next: []
    }
  }

  peers(): unknown[] {
    return []
  }

  hear(from: string, text: string): void {
    this.emit('message', { via: 'nostr', from, text })
  }

  hearData(from: string, data: { type: string; body: string }): void {
    this.emit('message', { via: 'nostr', from, text: '', data, proof: { kind: 'key', key: from } })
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

  hear(topic: string, text: string): void {
    this.emit('message', { via: 'ntfy', from: topic, to: topic, text })
  }
}

// A Bitchat location channel carrier a test drives: followed cells are
// recorded, sends taken at once, messages emitted as the real one does.
export class FakeGeo extends FakeNtfy {
  cells: string[]
  announced: number
  nick: string | null

  constructor() {
    super()
    this.name = 'geo'
    this.caps = { text: 2000, direct: false, broadcast: true, private: false, receipts: null }
    this.cells = []
    this.announced = 0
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

// Messages as a Meshtastic radio sends them (FromRadio), for the parts of
// ekho that read them: its own number, a node in its list, its telemetry,
// and the end of the list.
export const fromRadio = {
  myInfo: (num: number) => proto([[3, proto([[1, num]])]]),
  node: (num: number, longName: string, battery: number | null = null) =>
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
          ...(battery === null ? [] : ([[6, proto([[1, battery]])]] as [number, Uint8Array][]))
        ])
      ]
    ]),
  telemetry: (from: number, battery: number) =>
    proto([
      [
        2,
        b4a.concat([
          // `from` is a fixed32.
          b4a.from([(1 << 3) | 5, from & 255, (from >> 8) & 255, (from >> 16) & 255, from >>> 24]),
          proto([
            [
              4,
              proto([
                [1, 67],
                [2, proto([[2, proto([[1, battery]])]])]
              ])
            ]
          ])
        ])
      ]
    ]),
  complete: (id: number) => proto([[7, id]])
}

// The id in a request for the node list, as `complete` answers with.
export function wanted(request: Uint8Array): number {
  let value = 0
  for (let i = 1, scale = 1; i < request.length; i++, scale *= 128) {
    value += (request[i] & 0x7f) * scale
  }
  return value
}

function proto(fields: [number, number | Uint8Array][]): Uint8Array {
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
