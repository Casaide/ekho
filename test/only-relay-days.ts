import tap from 'bare-tap'
import EventEmitter from 'bare-events'
import OnlyRelays, { alone, standing } from '../lib/only-relay.ts'
import Messenger from '../lib/messenger.ts'
import { portable } from '../lib/restore.ts'

const { test } = tap

// Two phones keeping to one relay, over days of whatever may happen, played
// out at random from a seed: writing, turning it on and off, relays coming
// and going, connections dropping with no word, restarts, restores, clocks
// apart. Once everything is back, whatever a phone says went must have
// arrived, once, and the two must have stopped talking about it.

const OURS = 'wss://ours.test'
const PUBLIC = 'wss://public.test'
const SECOND = 1000
const MINUTE = 60 * SECOND
const HOUR = 60 * MINUTE
const RUNS = 60

interface Wrap {
  id: number
  to: string
  from: string
  out: any
  written: number
}

interface Conn {
  url: string
  on: boolean
  // Gone with no word: nothing comes or goes, and nobody knows.
  dead: boolean
  waiting: Set<number>
}

// anypath's NostrCarrier over relays in memory, as far as this needs it.
class Carrier extends EventEmitter {
  name: string
  caps: Record<string, unknown>
  known: (pub: string) => boolean
  only: (pub: string) => string[] | null
  too: (pub: string) => string[]
  aside: (url: string) => boolean
  conns: Map<string, Conn>
  seen: Set<number>

  _world: World
  _phone: Phone
  _nextId: number
  _pending: Map<number, { sent: any; left: number }>

  constructor(world: World, phone: Phone, seen: number[]) {
    super()
    this.name = 'nostr'
    this.caps = { text: 16384, direct: true, broadcast: false, private: true, data: true }
    this.known = () => false
    this.only = () => null
    this.too = () => []
    this.aside = () => false
    this.conns = new Map()
    this.seen = new Set(seen)
    this._world = world
    this._phone = phone
    this._nextId = 1
    this._pending = new Map()
  }

  get state(): string {
    return this.live() ? 'on' : 'off'
  }

  live(): boolean {
    return this._for(null).length > 0
  }

  up(url: string): boolean {
    return this.conns.get(url)?.on === true
  }

  again(): void {}

  peers(): unknown[] {
    return []
  }

  reaches(peer: any): string {
    const [key = null] = peer.addresses.nostr ?? []
    if (key === null) return 'no'
    return this._for(this.only(key)).length > 0 ? 'now' : 'maybe'
  }

  _for(only: string[] | null): Conn[] {
    return [...this.conns.values()].filter(
      (c) => c.on && (only === null ? !this.aside(c.url) : only.includes(c.url))
    )
  }

  // Newest first, and on once it has served them all.
  attach(url: string): void {
    const conn: Conn = { url, on: false, dead: false, waiting: new Set() }
    this.conns.set(url, conn)
    const held = this._world.relays[url].filter((w) => w.to === this._phone.key)
    for (const wrap of held.reverse()) this.take(conn, wrap)
    if (this.conns.get(url) !== conn) return
    conn.on = true
    this.emit('update')
  }

  detach(url: string): void {
    const conn = this.conns.get(url)
    if (conn === undefined) return
    this.conns.delete(url)
    for (const id of conn.waiting) this._answer(id, false)
    this.emit('update')
  }

  take(conn: Conn, wrap: Wrap): void {
    if (this.seen.has(wrap.id)) return
    this.seen.add(wrap.id)
    const { from, out } = wrap
    const written = Math.floor(wrap.written / SECOND) * SECOND
    this.emit('message', {
      via: 'nostr',
      from,
      relay: conn.url,
      id: [from, written, out.text, out.data?.body].join(),
      written: Math.min(written, this._phone.now()),
      proof: { kind: 'key', key: from },
      text: out.text,
      ...(out.data === undefined ? {} : { data: out.data })
    })
    this.emit('update')
  }

  ref(peer: any, out: any): string {
    return [peer.addresses.nostr[0], out.written, out.text].join()
  }

  send(peer: any, out: any, opts: { relays?: string[]; too?: string[] } = {}): any {
    const [to] = peer.addresses.nostr
    const only = opts.relays ?? this.only(to)
    const conns = this._for(only)
    const sent = { id: this._nextId++, via: 'nostr', state: 'sending', reason: null as any }
    const too = opts.relays === undefined ? this.too(to) : (opts.too ?? [])
    const written = out.written ?? this._phone.now()
    const id = this._world.nextId++
    const wrap = { id, to, from: this._phone.key, out, written }
    for (const conn of this._for(too)) {
      if (conn.dead || conns.includes(conn)) continue
      this._world.soon(() => this._world.publish(conn.url, wrap))
    }
    if (conns.length === 0) {
      const reason = only === null ? 'NOSTR_OFFLINE' : 'RELAY_OFFLINE'
      return Object.assign(sent, { state: 'failed', reason })
    }
    this._pending.set(wrap.id, { sent, left: conns.length })
    this._world.sends++
    for (const conn of conns) {
      conn.waiting.add(wrap.id)
      if (!conn.dead) this._world.soon(() => this._publish(conn, wrap))
    }
    return sent
  }

  _publish(conn: Conn, wrap: Wrap): void {
    this._world.publish(conn.url, wrap)
    if (this.conns.get(conn.url) !== conn || conn.dead) return
    conn.waiting.delete(wrap.id)
    this._answer(wrap.id, true)
  }

  _answer(id: number, ok: boolean): void {
    const { sent } = this._pending.get(id) ?? { sent: null }
    if (sent === null) return
    const left = --this._pending.get(id)!.left
    if (left === 0) this._pending.delete(id)
    if (sent.state !== 'sending' || (!ok && left > 0)) return
    Object.assign(sent, ok ? { state: 'sent' } : { state: 'failed', reason: 'RELAY_CLOSED' })
    this.emit('sent', sent)
  }
}

class Phone {
  key: string
  other: string
  skew: number
  // Those in its settings.
  relays: string[]
  reach: Record<string, boolean>
  // Every text shown, as often as it was.
  got: string[]
  nostr!: Carrier
  messenger!: Messenger
  only!: OnlyRelays

  _world: World

  constructor(world: World, key: string, other: string, relays: string[], skew: number) {
    this.key = key
    this.other = other
    this.skew = skew
    this.relays = relays
    this.reach = { [OURS]: true, [PUBLIC]: true }
    this.got = []
    this._world = world
    this.start(null)
    this.messenger.contacts.add({ nostr: other, saved: true })
  }

  get contact() {
    return this.messenger.contacts.byNostr(this.other)!
  }

  now(): number {
    return this._world.time + this.skew
  }

  start(state: any): void {
    if (state !== null) this.relays = [...state.relays]
    // The run before is gone, with whatever it was doing.
    if (this.nostr !== undefined) {
      for (const conn of this.nostr.conns.values()) conn.dead = true
      this.nostr.removeAllListeners()
      this.nostr.conns.clear()
    }
    const nostr = new Carrier(this._world, this, state?.seen ?? [])
    const messenger = new Messenger({
      nostr: nostr as never,
      now: () => this.now(),
      state: state?.messenger ?? null
    })
    nostr.aside = (url) => !this.relays.includes(url)
    this.nostr = nostr
    this.messenger = messenger
    this.only = new OnlyRelays(messenger, { relays: () => this.relays })
    this.only.oncheck = (urls) => urls.forEach((url) => this._probe(url))
    messenger.on('message', (msg: any) => {
      if (msg.state === 'received') this.got.push(msg.text)
    })
    messenger.on('contacts', () => {
      if (messenger === this.messenger) this.connect()
    })
  }

  saved(): any {
    const messenger = this.messenger.toJSON()
    const { relays } = this
    return JSON.parse(JSON.stringify({ messenger, relays, seen: [...this.nostr.seen] }))
  }

  wanted(): string[] {
    return [...this.relays, ...alone(this.messenger.contacts.all(), this.relays).keys()]
  }

  connect(): void {
    const { nostr } = this
    for (const url of [...nostr.conns.keys()]) if (!this.wanted().includes(url)) nostr.detach(url)
    for (const url of this.wanted()) {
      this._world.soon(() => {
        if (nostr !== this.nostr || nostr.conns.has(url)) return
        if (this.reach[url] && this.wanted().includes(url)) nostr.attach(url)
      })
    }
  }

  _probe(url: string): void {
    if (this.nostr.conns.get(url)?.dead !== true) return
    this._world.soon(() => {
      if (this.nostr.conns.get(url)?.dead === true) this.nostr.detach(url)
      this.connect()
    })
  }

  network(url: string, on: boolean, silent = false): void {
    this.reach[url] = on
    const conn = this.nostr.conns.get(url)
    if (!on && silent && conn !== undefined) conn.dead = true
    else if (!on || conn?.dead === true) this.nostr.detach(url)
    if (on) this.connect()
  }

  remove(url: string): void {
    this.relays = this.relays.filter((r) => r !== url)
    this.only.drop(url)
    this.connect()
  }

  use(url: string): void {
    this.relays = [...this.relays, url]
    this.nostr.detach(url)
    this.connect()
  }
}

class World {
  time: number
  relays: Record<string, Wrap[]>
  nextId: number
  sends: number
  ana: Phone
  bo: Phone
  // Another phone of bo's, which ana first has as someone else.
  cy: Phone | null

  _soon: (() => void)[]

  constructor(random: () => number, days: Days) {
    this.time = 1_700_000_000_000
    this.relays = { [OURS]: [], [PUBLIC]: [] }
    this.nextId = 1
    this.sends = 0
    this._soon = []
    const apart = () => Math.floor((random() * 2 - 1) * (days.skew ?? 0))
    const [a, b] = ['a'.repeat(64), 'b'.repeat(64)]
    this.ana = new Phone(this, a, b, [PUBLIC, OURS], apart())
    this.bo = new Phone(this, b, a, [days.oneRelay ? OURS : PUBLIC], apart())
    this.cy = days.joining ? new Phone(this, 'c'.repeat(64), a, [PUBLIC], apart()) : null
    if (this.cy !== null) this.ana.messenger.contacts.add({ nostr: this.cy.key, saved: true })
    for (const phone of this.phones) phone.connect()
    this.settle()
  }

  get phones(): Phone[] {
    return [this.ana, this.bo, ...(this.cy === null ? [] : [this.cy])]
  }

  soon(fn: () => void): void {
    this._soon.push(fn)
  }

  publish(url: string, wrap: Wrap): void {
    this.relays[url].push(wrap)
    for (const { key, nostr } of this.phones) {
      const conn = nostr.conns.get(url)
      if (key !== wrap.to || conn === undefined || conn.dead) continue
      this.soon(() => {
        if (nostr.conns.get(url) === conn && !conn.dead) nostr.take(conn, wrap)
      })
    }
  }

  settle(): void {
    for (let i = 0; this._soon.length > 0; i++) {
      if (i > 5000) throw new Error('never settles')
      this._soon.shift()!()
      this.time += 80
    }
  }

  pass(ms: number): void {
    const steps = Math.min(12, Math.max(1, Math.floor(ms / (30 * SECOND))))
    for (let i = 0; i < steps; i++) {
      this.time += ms / steps
      for (const { only } of this.phones) only.check()
      this.settle()
    }
  }
}

// What may happen besides: each a chance the rest leave to it.
interface Days {
  removal?: boolean
  unsaving?: boolean
  restoring?: boolean
  joining?: boolean
  // Bo reads no other.
  oneRelay?: boolean
  silence?: boolean
  skew?: number
}

function play(seed: number, days: Days) {
  const random = randomFrom(seed)
  const world = new World(random, days)
  const { ana, bo, cy } = world
  const backups = new Map<Phone, any>()
  let written = 0

  const something = (me: Phone) => {
    const { contact, messenger } = me
    const at = standing(contact)
    const chance = random()
    // The same words again and again too, as people do.
    if (chance < 0.35) messenger.send(contact, random() < 0.3 ? 'ok' : 'line ' + written++)
    else if (chance < 0.5) {
      const mine = at === 'only' || at === 'trying' || at === 'asked'
      if (mine) {
        if (random() < 0.35) messenger.setOnlyRelay(contact, null)
      } else if (at === 'asks' || me.relays.includes(OURS)) messenger.setOnlyRelay(contact, OURS)
    } else if (chance < 0.7) {
      // Writing with that relay away is no way to reach someone who reads no other.
      const url = random() < 0.6 && !(days.oneRelay && me === ana) ? OURS : PUBLIC
      me.network(url, !me.reach[url], days.silence === true && random() < 0.4)
    } else if (chance < 0.76 && days.removal) {
      if (me.wanted().includes(OURS)) me.remove(OURS)
      else if (me === ana) me.use(OURS)
    } else if (chance < 0.8 && days.unsaving) messenger.save(contact, !contact.saved)
    else if (chance < 0.86) {
      me.start(me.saved())
      me.connect()
    } else if (chance < 0.9 && days.restoring) {
      const backup = backups.get(me)
      if (backup === undefined || random() < 0.5) {
        backups.set(me, {
          ...me.saved(),
          messenger: portable({ messenger: me.saved().messenger }, me.now()).messenger
        })
      } else {
        me.start(backup)
        me.connect()
      }
    }
    if (days.joining && me === ana && random() < 0.05) {
      const other = messenger.contacts.byNostr(cy!.key)!
      const [into, from] = random() < 0.5 ? [other, contact] : [contact, other]
      if (into !== from) messenger.join(into, from)
    }
    if (random() < 0.75) world.settle()
    const wait = random()
    world.pass(wait < 0.5 ? 2000 : wait < 0.8 ? 90 * SECOND : wait < 0.95 ? HOUR : 40 * HOUR)
  }

  ana.messenger.setOnlyRelay(ana.contact, OURS)
  world.settle()
  bo.messenger.setOnlyRelay(bo.contact, OURS)
  world.pass(MINUTE)
  for (let i = 0; i < 25; i++) {
    const other = cy !== null && random() < 0.4 ? cy : bo
    something(random() < 0.5 ? ana : other)
    // Twice within a second or two.
    if (random() < 0.1) for (const text of ['ok', 'ok', 'ok']) ana.messenger.send(ana.contact, text)
  }

  for (const phone of world.phones) for (const url of [OURS, PUBLIC]) phone.network(url, true)
  world.settle()
  for (let i = 0; i < 8; i++) world.pass(13 * HOUR)
  const { sends } = world
  for (let i = 0; i < 6; i++) world.pass(13 * HOUR)

  const lost: string[] = []
  const twice: string[] = []
  const count = (texts: string[], text: string) => texts.filter((t) => t === text).length
  for (const from of world.phones) {
    // Everyone they write to, as one or as two contacts.
    const to = from === ana ? world.phones.filter((p) => p !== ana) : [ana]
    const ours = from.messenger.contacts
      .all()
      .flatMap((c) => from.messenger.thread(c))
      .filter((m) => m.state !== 'received')
    const went = ours.filter((m) => m.state !== 'failed').map((m) => m.text)
    const got = to.flatMap((phone) => phone.got)
    for (const text of new Set(went)) {
      if (count(got, text) < count(went, text)) lost.push(text)
    }
    // A phone restored has lost what it wrote since, and may be told again.
    if (days.restoring) continue
    // Two may write the same to ana, and one of hers go to both of theirs.
    if (cy !== null) continue
    const all = ours.map((m) => m.text)
    for (const text of new Set(got)) {
      if (count(got, text) > count(all, text)) twice.push(text)
    }
  }
  return { lost, twice, chatter: world.sends - sends }
}

// The same numbers for the same seed (mulberry32).
function randomFrom(seed: number): () => number {
  let state = seed
  return () => {
    state = (state + 0x6d2b79f5) | 0
    let t = Math.imul(state ^ (state >>> 15), 1 | state)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const KINDS: Record<string, Days> = {
  'the network coming and going': {},
  'the relay removed and added': { removal: true },
  'taken off contacts and put back': { unsaving: true },
  'phones restored from a backup': { restoring: true },
  'connections dropping with no word': { silence: true, removal: true },
  'clocks apart': { skew: 20 * MINUTE, removal: true },
  'two phones of theirs joined into one': { joining: true },
  'one who reads only that relay': { oneRelay: true },
  'all of it': {
    removal: true,
    unsaving: true,
    restoring: true,
    joining: true,
    silence: true,
    skew: 20 * MINUTE
  }
}

for (const [what, days] of Object.entries(KINDS)) {
  test('days of keeping to one relay lose nothing: ' + what, (t) => {
    const wrong: string[] = []
    for (let seed = 1; seed <= RUNS; seed++) {
      const { lost, twice, chatter } = play(seed, days)
      if (lost.length > 0) wrong.push(seed + ' lost ' + lost)
      if (twice.length > 0) wrong.push(seed + ' twice ' + twice)
      if (chatter > 8) wrong.push(seed + ' still talking ' + chatter)
    }
    t.deepStrictEqual(wrong, [])
  })
}
