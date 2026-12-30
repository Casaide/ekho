import EventEmitter from 'bare-events'
import b4a from 'b4a'
import type { Person } from './agreements.ts'
import type { KeyPair } from './nearby.ts'
import { comesAsPhone } from './relay.ts'
import type { Relayed } from './relay.ts'

// The slice of a HyperDHT this uses: ekho has one, its swarm's.
export interface Dht extends EventEmitter {
  suspended: boolean
  createServer(
    opts: { firewall: (key: Uint8Array) => boolean },
    onconnection: (conn: Connection) => void
  ): Server
  connect(key: Uint8Array, opts: Dialling): Connection
}

interface Dialling {
  keyPair: KeyPair
  // Who carries it until the two get through to each other, one of them.
  relayThrough?: Uint8Array[] | null
}

// Where it comes from (lib/devices.ts): made once needed, as being on it shows
// others our address, and let go of when it isn't.
export interface Net {
  dht: Dht | null
  need(why: 'direct'): void
  done(why: 'direct'): void
}

interface Server {
  listen(keyPair: KeyPair): Promise<unknown>
  close(): Promise<unknown>
}

interface Connection extends EventEmitter {
  publicKey: Uint8Array
  remotePublicKey: Uint8Array
  isInitiator: boolean
  rawBytesRead: number
  rawBytesWritten: number
  destroyed: boolean
  destroy(err?: Error): void
}

interface Link {
  conn: Connection
  person: Person
  open: boolean
  // Dialled with someone named to carry it.
  through: boolean
  // What ended it, as the DHT says it.
  code: string | null
}

interface Try {
  count: number
  // When to dial next.
  at: number
  // Whether their phone answered, on this network, and it came to nothing: the
  // next tries name who can carry it. Kept until the network changes.
  answered: boolean
}

// How connecting to someone goes. `connecting` until a few tries failed. Then
// `away`: their phone doesn't answer, as with ekho closed; or `blocked`: it
// does, and the two networks won't let them through to each other, as two
// that change their ports for every connection never do.
export type Reach = 'linked' | 'connecting' | 'away' | 'blocked'

export interface DirectOptions {
  // Everyone agreed with, and the key they find us by.
  people?: () => { people: Person[]; pair: KeyPair }
  // Contacts something wants a connection to now, the most wanted first.
  wanted?: () => string[]
  // Whether something is on its way over a connection, as a file: off
  // screen, they stay until it's across.
  busy?: () => boolean
  // Devices of ours that carry a connection where the two networks won't.
  relays?: () => Relayed[]
  now?: () => number
  // How often it looks at what's wanted, in ms.
  every?: number
  // How long off screen it stays connected, in ms.
  grace?: number
  // How long off screen it connects for when woken, in ms.
  awake?: number
  // How long to wait before each next try at someone, in ms.
  waits?: number[]
}

// The most people dialled at once, and wanted at once.
const DIALS = 3
const WANTED = 8

// How many tries in a row fail before it's said they can't be reached.
export const FAILING = 4

// And until it's said why. The first ones can fail with nothing wrong: both dial
// at once, and only one can get through to a network that changes its ports.
export const SURE = 3

// What the DHT says once their phone answered, and it still came to nothing. The
// last two are of what was to carry it, asked for only after that.
const ANSWERED = /HOLEPUNCH|REMOTE_ABORTED|RELAY_ABORTED|CHANNEL_CLOSED/
// And when it didn't. Anything else says neither.
const SILENT = /^PEER_/

// Direct connections over the internet to contacts who agreed to it
// (lib/agreements.ts), through the DHT ekho's swarm already has. Each phone
// answers to a key only those contacts have, so nobody has to be looked for
// and no topic is joined, for one contact or a hundred. Anyone else who
// tries is turned away before the handshake is answered.
//
// Answering costs a few packets every few seconds, so it only does while
// someone agreed and ekho is on screen, or something is on its way, or for
// a couple of minutes once someone said they're there for it (`wake`). It dials only who's wanted: whoever
// you're talking to, or has something waiting.
//
// Events: link (conn, by) once connected, with who by the key you know them
// by; unlink (conn, by) when it goes; update; failing (contact id) each time
// someone couldn't be reached `FAILING` times in a row; stuck (contact id, code)
// once it's sure why, with what the DHT said; active when whether
// it connects at all changed; warning (err).
export default class Direct extends EventEmitter {
  // Null until someone agreed.
  dht: Dht | null
  // On screen or only just not, or holding on.
  active: boolean

  _net: Net
  _people: () => { people: Person[]; pair: KeyPair }
  _wanted: () => string[]
  _relays: () => Relayed[]
  _now: () => number
  _busy: () => boolean
  _grace: number
  _awake: number
  _waits: number[]
  _server: Server | null
  // The key it answers to, hex, or null while it doesn't.
  _answering: string | null
  _turning: Promise<void> | null
  // One for each person, by the key they answer to, from when it's dialled.
  _links: Map<string, Link>
  _tries: Map<string, Try>
  _tick: ReturnType<typeof setInterval>
  _screen: boolean
  // Off screen, when it lets go, and when it does once woken.
  _leaves: number
  _wakes: number
  _closed: boolean
  _moved: () => void
  _back: () => void

  constructor(net: Net, opts: DirectOptions = {}) {
    super()
    this.dht = null
    this.active = true

    this._net = net
    this._people = opts.people!
    this._wanted = opts.wanted ?? (() => [])
    this._relays = opts.relays ?? (() => [])
    this._now = opts.now ?? Date.now
    this._busy = opts.busy ?? (() => false)
    this._grace = opts.grace ?? 30_000
    this._awake = opts.awake ?? 120_000
    this._waits = opts.waits ?? [5_000, 15_000, 60_000]
    this._server = null
    this._answering = null
    this._turning = null
    this._links = new Map()
    this._tries = new Map()
    this._tick = setInterval(() => this.check(), opts.every ?? 5_000)
    this._screen = true
    this._leaves = 0
    this._wakes = 0
    this._closed = false

    // Another network: whoever couldn't be reached from the last may be.
    this._moved = () => this._tries.clear()
    // Awake again: nothing could be answered or dialled till now.
    this._back = () => this.check()
  }

  // Contacts connected now, by id.
  linked(): string[] {
    return [...this._links.values()].filter((l) => l.open).map((l) => l.person.contact)
  }

  // Each connection open now, with whose it is, for whatever starts after it.
  links(): [unknown, string][] {
    return [...this._links.values()].filter((l) => l.open).map((l) => [l.conn, l.person.by])
  }

  // Whether someone couldn't be reached for a while.
  failing(id: string): boolean {
    return (this._tries.get(id)?.count ?? 0) >= FAILING
  }

  reach(id: string): Reach {
    if ([...this._links.values()].some((l) => l.open && l.person.contact === id)) return 'linked'
    // Agreed, and they haven't answered with their key yet.
    if (!this._people().people.some((p) => p.contact === id)) return 'away'
    const tried = this._tries.get(id)
    if (tried === undefined || tried.count < SURE) return 'connecting'
    return tried.answered ? 'blocked' : 'away'
  }

  // Off screen it lets go of everything, after a moment, as when a picture
  // is being picked, or once nothing is on its way.
  away(on: boolean): void {
    this._screen = !on
    this._leaves = on ? this._now() + this._grace : 0
    if (!on) this._again()
    this.check()
  }

  // Try everyone anew, knowing still what it takes to reach them.
  _again(): void {
    for (const [id, { answered }] of this._tries) this._tries.set(id, { count: 0, at: 0, answered })
  }

  // Someone is there now for something both want across: connect though
  // it's off screen, for a while.
  wake(): void {
    this._wakes = this._now() + this._awake
    this._again()
    this.check()
  }

  // Whether it needs the network though ekho is off screen.
  get holding(): boolean {
    return !this._screen && (this._wakes > this._now() || this._busy())
  }

  // Bring everything in line with who agreed, what's wanted and whether
  // ekho is on screen. Called whenever one of those changes, and every few
  // seconds.
  check(): void {
    if (this._closed) return
    const active = this._screen || this._leaves > this._now() || this.holding
    if (active !== this.active) {
      this.active = active
      this.emit('active')
    }
    const { people, pair } = this._people()
    const agreed = new Map(people.map((p) => [p.key, p]))
    for (const [key, link] of this._links) {
      const person = agreed.get(key)
      // Known by another key now, as after meeting in person: what it
      // carries goes by that, so it connects anew.
      if (person?.by !== link.person.by || !this.active) this._drop(key)
      else link.person = person
    }
    const on = this.active && people.length > 0
    if (on) this._use()
    else this._net.done('direct')
    this._turn(on ? pair : null)
    if (on && !this.dht!.suspended) this._dial(people)
  }

  _use(): void {
    this._net.need('direct')
    if (this.dht !== null) return
    this.dht = this._net.dht!
    comesAsPhone(this.dht as never, this._relays)
    this.dht.on('network-change', this._moved)
    this.dht.on('resume', this._back)
  }

  async close(): Promise<void> {
    this._closed = true
    clearInterval(this._tick)
    this.dht?.off('network-change', this._moved)
    this.dht?.off('resume', this._back)
    for (const key of [...this._links.keys()]) this._drop(key)
    if (this._turning !== null) await this._turning
    await this._stop()
  }

  // Answer to `pair`, or to nothing. One change at a time: the last server
  // has to be gone before the next, and what's right by then is looked at
  // again.
  _turn(pair: KeyPair | null): void {
    const key = pair === null ? null : b4a.toString(pair.publicKey, 'hex')
    if (key === this._answering || this._turning !== null || this.dht!.suspended) return
    this._turning = this._answer(pair, key)
      .catch((err) => {
        this._answering = null
        this.emit('warning', err)
      })
      .then(() => {
        this._turning = null
      })
  }

  async _answer(pair: KeyPair | null, key: string | null): Promise<void> {
    await this._stop()
    if (pair === null || this._closed) return
    this._server = this.dht!.createServer(
      { firewall: (remote) => !this._lets(remote) },
      (conn: Connection) => this._onconnection(conn)
    )
    this._answering = key
    await this._server.listen(pair)
  }

  async _stop(): Promise<void> {
    const server = this._server
    this._server = null
    this._answering = null
    if (server !== null) await server.close()
  }

  _lets(remote: Uint8Array): boolean {
    return !this._closed && this.active && this._person(remote) !== null
  }

  _person(remote: Uint8Array): Person | null {
    const key = b4a.toString(remote, 'hex')
    return this._people().people.find((p) => p.key === key) ?? null
  }

  _dial(people: Person[]): void {
    let dials = [...this._links.values()].filter((l) => !l.open).length
    for (const id of this._wanted().slice(0, WANTED)) {
      const person = people.find((p) => p.contact === id)
      if (dials >= DIALS) return
      if (person === undefined || this._links.has(person.key)) continue
      if ((this._tries.get(id)?.at ?? 0) > this._now()) continue
      dials++
      const relays = this._tries.get(id)?.answered ? this._relays() : []
      const conn = this.dht!.connect(b4a.from(person.key, 'hex'), {
        keyPair: person.pair,
        relayThrough: relays.length === 0 ? null : relays.map(({ relay }) => relay.publicKey)
      })
      conn.on('open', () => this._onopen(link))
      const link = this._add(conn, person, false)
      link.through = relays.length > 0
    }
  }

  _onconnection(conn: Connection): void {
    const person = this._person(conn.remotePublicKey)
    // Dropped since it was let in.
    if (person === null || this._closed || !this.active) {
      conn.on('error', noop)
      return conn.destroy()
    }
    const existing = this._links.get(person.key)
    // Ours may never open where the networks won't have it, and theirs has. With
    // both carried the keys decide, or each end would give up its own.
    const answered = this._tries.get(person.contact)?.answered === true
    const stands = answered && existing?.open === false && !existing.through
    if (existing !== undefined && !stands && !replaces(conn, existing)) {
      conn.on('error', noop)
      return conn.destroy()
    }
    if (existing !== undefined) this._drop(person.key)
    this._onopen(this._add(conn, person, true))
  }

  _add(conn: Connection, person: Person, open: boolean): Link {
    const link: Link = { conn, person, open, through: false, code: null }
    this._links.set(person.key, link)
    // Going is ordinary. With a `cause`, we dropped it over something it sent,
    // which may be a fault of ours.
    conn.on('error', (err: any) => {
      link.code = err.code ?? null
      if (err.cause) this.emit('warning', err)
    })
    conn.on('close', () => {
      if (this._links.get(person.key) === link) this._gone(person.key, link)
    })
    return link
  }

  _onopen(link: Link): void {
    if (this._links.get(link.person.key) !== link) return
    link.open = true
    const { contact } = link.person
    const answered = this._tries.get(contact)?.answered ?? false
    this._tries.set(contact, { count: 0, at: 0, answered })
    this.emit('link', link.conn, link.person.by)
    this.emit('update')
  }

  _drop(key: string): void {
    const link = this._links.get(key)!
    this._gone(key, link)
    link.conn.destroy()
  }

  _gone(key: string, link: Link): void {
    this._links.delete(key)
    const { contact, by } = link.person
    if (link.open) {
      this.emit('unlink', link.conn, by)
    } else {
      const last = this._tries.get(contact)
      const count = (last?.count ?? 0) + 1
      const wait = this._waits[Math.min(count, this._waits.length) - 1]
      const code = link.code ?? ''
      const answered = ANSWERED.test(code) || (last?.answered === true && !SILENT.test(code))
      this._tries.set(contact, { count, at: this._now() + wait, answered })
      if (count === SURE) this.emit('stuck', contact, link.code)
      if (count === FAILING) this.emit('failing', contact)
    }
    this.emit('update')
  }
}

// Both dialled at once: the two sides keep the same one, by the two keys.
// One that already carried something was lost by the other side, or they
// wouldn't be here again.
function replaces(conn: Connection, { conn: existing }: Link): boolean {
  if (existing.rawBytesRead > 0 && existing.rawBytesWritten > 0) return true
  return b4a.compare(conn.publicKey, conn.remotePublicKey) > 0 === conn.isInitiator
}

function noop() {}
