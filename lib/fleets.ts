import EventEmitter from 'bare-events'
import b4a from 'b4a'
import crypto from 'hypercore-crypto'
import Protomux from 'protomux'
import c from 'compact-encoding'
import { describes, labelOf, parse, stateOf } from './describes.ts'
import type { Description } from './describes.ts'
import { PROTOCOL, RECORD, messages } from './fleet-codec.ts'
import type { Fields } from './fleet-codec.ts'
import FleetLog, { inShort } from './fleet-log.ts'

// Where the DHT comes from (lib/devices.ts), as for direct connections.
interface Net {
  dht: any
  need(why: 'controls'): void
  done(why: 'controls'): void
}

// How one run of a command stands. `unknown`: no answer came, so it may
// have run or not, and it's never run again by itself.
export interface Run {
  state: 'running' | 'done' | 'failed' | 'unknown'
  why: string
}

// Something in a fleet: what it says of itself, and how it stands.
export interface Thing {
  key: string
  online: boolean
  // Whether it has said what it is yet: its room may know it only by its key.
  described: boolean
  about: Description
  state: Record<string, any>
  // What of it was said before the connection was last lost, and not since:
  // all of it, or its state alone; or that it's too long ago to go by.
  old: 'all' | 'state' | 'forgotten' | null
  // The last run of each command.
  runs: Map<string, Run>
}

// Something that happened in a room.
export interface Happened {
  text: string
  // What comes after starts afresh.
  change: boolean
  // When, by the room's clock, or null for just now.
  at: number | null
}

// A line of what one thing reported, as shown in its log.
export interface Line {
  text: string
  detail: string
  failed: boolean
  at: number
}

// How far into a Master Control's record we are.
export interface Place {
  epoch: string
  since: number
  // From where on what's there of a thing is still to be said, as we don't
  // know yet what it means: it hadn't been described since its room started.
  missing?: Record<string, number>
}

// What a Master Control lets us do, or null while there's no connection.
export type Role = 'admin' | 'user' | 'pending'

// A command on its way. With `label`, it's for us to say in the chat that you
// ran it; `told` once an event was said to be yours, which says it already.
interface Asked {
  thing: Thing
  name: string
  label: string | null
  told: boolean
  timer: ReturnType<typeof setTimeout>
}

interface Fleet {
  key: string
  role: Role | null
  // The one it had when last connected, until that's too long ago.
  had: Role | null
  things: Map<string, Thing>
  log: FleetLog
  conn: any
  dialing: boolean
  send: ((m: Fields) => void) | null
  // Asks for its record, where it keeps one: what happens is then said there,
  // by whom, and what was missed too.
  follow: ((m: object) => void) | null
  // By thing, the command an event has just been said to be by: its own line,
  // which comes once it's over, would say it twice.
  told: Map<string, string>
  // What came of things not described yet, in order.
  held: Record<string, any>[]
  // Its record as we last asked for it: whether an answer is due, and its
  // newest then, up to which what comes was missed.
  asked: boolean
  last: number
  // How many lines of what was missed were said since.
  missed: number
  tries: number
  // When it last let us in, to tell a connection that lasts from one that
  // comes and goes.
  since: number
  // Each thing's events said lately, by when.
  said: Map<string, number[]>
  timer: ReturnType<typeof setTimeout> | null
  // While what we knew from before is shown until it's told again.
  holding: ReturnType<typeof setTimeout> | null
  pending: Map<number, Asked>
}

export interface FleetsOptions {
  now?: () => number
  // How long a command has to be answered, in ms.
  timeout?: number
  // How long to wait before each next try, in ms.
  waits?: number[]
  // How long what was known is shown while not connected, and then while it's
  // being told again, in ms.
  remember?: number
  settle?: number
}

const MOST_THINGS = 100
const KEY = /^[0-9a-f]{64}$/
// Events said in the chat for one thing in a minute: past it, it's broken.
const MOST_EVENTS = 30
// Lines of what was missed said at once; more come no faster than new ones.
const MOST_MISSED = 1000
// More than one message of a record takes, in characters, with what an event
// carries, and more than a name in it does: past it, it's not read.
const LONGEST_CARRIED = 1_000_000
const LONGEST_NAME = 200
// How long a connection has to last before the next try is soon again, in ms.
const LASTING = 30_000

// The rooms this device controls: a client of each one's Master Control
// (github.com/subsystemio/master-control), which decides what we may do, and
// passes on what every subsystem in its fleet says. Reached by its key over
// the DHT ekho has, while ekho is on screen; nothing is searched for.
//
// We're known there by an identity of our own, made with the first room and
// kept as its words: the key for each connection is new and that identity
// vouches for it.
//
// Events: change (key); happened (key, what) when something in it says so, or
// someone ran something; place once more of its record was had; ran (key,
// thing, name) once it answered, or didn't; identity once there is one to
// save; warning (err).
export default class Fleets extends EventEmitter {
  words: string | null
  // By Master Control.
  places: Record<string, Place>
  // How we're known to every Master Control, hex, once made.
  identity: string | null
  // Why nothing can be controlled from here, or null.
  error: string | null

  _net: Net
  _fleets: Map<string, Fleet>
  _timeout: number
  _waits: number[]
  _remember: number
  _settle: number
  _screen: boolean
  _nextId: number
  // Whether it's the words themselves that are no good.
  _wrong: boolean
  _now: () => number
  _proving: Promise<{ keyPair: any; proof: Uint8Array }> | null

  constructor(
    net: Net,
    saved: { words: string; places?: Record<string, Place> } | null,
    opts: FleetsOptions = {}
  ) {
    super()
    this.words = saved?.words ?? null
    this.places = saved?.places ?? {}
    this.identity = null
    this.error = null

    this._net = net
    this._fleets = new Map()
    this._timeout = opts.timeout ?? 10_000
    this._waits = opts.waits ?? [1_000, 5_000, 15_000, 60_000]
    this._remember = opts.remember ?? 60_000
    this._settle = opts.settle ?? 10_000
    this._screen = true
    this._nextId = 1
    this._wrong = false
    this._now = opts.now ?? Date.now
    this._proving = null
  }

  // Every room there is, by the key of its Master Control: new ones are
  // connected to, and those gone let go of.
  use(keys: string[]): void {
    for (const [key, fleet] of this._fleets) {
      if (keys.includes(key)) continue
      this._fleets.delete(key)
      delete this.places[key]
      this._drop(fleet)
      this._letGo(fleet)
    }
    // Words that are none are nobody anywhere: with no room left, the next
    // one makes new ones.
    if (keys.length === 0 && this._wrong) {
      this._wrong = false
      this.error = null
      this.words = null
      this._proving = null
    }
    for (const key of keys) {
      if (this._fleets.has(key)) continue
      this._fleets.set(key, {
        key,
        role: null,
        had: null,
        things: new Map(),
        log: new FleetLog(),
        conn: null,
        dialing: false,
        send: null,
        follow: null,
        told: new Map(),
        held: [],
        asked: false,
        last: 0,
        missed: 0,
        tries: 0,
        since: 0,
        said: new Map(),
        timer: null,
        holding: null,
        pending: new Map()
      })
      if (this._screen) this._holdOn(this._fleets.get(key)!)
    }
    this._check()
  }

  // Off screen nothing is held open.
  onScreen(on: boolean): void {
    if (this._screen === on) return
    this._screen = on
    for (const fleet of this._fleets.values()) {
      fleet.tries = 0
      // What's known waits with us, for as long as it takes to come back.
      if (!on) {
        this._drop(fleet)
        this._letGo(fleet)
      } else this._holdOn(fleet)
    }
    this._check()
  }

  role(key: string): Role | null {
    return this._fleets.get(key)?.role ?? null
  }

  // As last known, while it's connected to again: only to be shown.
  shown(key: string): Role | null {
    const fleet = this._fleets.get(key)
    return fleet?.role ?? fleet?.had ?? null
  }

  // Whether it's still being connected to, or will be once on screen: what it
  // said last is shown meanwhile.
  connecting(key: string): boolean {
    const fleet = this._fleets.get(key)
    if (fleet === undefined || fleet.role !== null) return false
    return !this._screen || fleet.holding !== null
  }

  // Those approved there, in the order it named them.
  things(key: string): Thing[] {
    return [...(this._fleets.get(key)?.things.values() ?? [])]
  }

  // All it reported lately, newest first.
  log(key: string, thing: string): Line[] {
    const fleet = this._fleets.get(key)
    const about = fleet?.things.get(thing)?.about
    if (fleet === undefined || about === undefined) return []
    return fleet.log
      .of(thing)
      .map(({ kind, name, detail, who, ok, at }) => {
        if (kind === 'event') {
          const label = about.events.get(name)?.label ?? inShort(name)
          return { text: label + (who === null ? '' : ' · ' + who), detail, failed: false, at }
        }
        const label = about.commands.find((one) => one.name === name)?.label ?? inShort(name)
        const text = ran(who ?? 'someone', label, stateOfRun(ok))
        return { text, detail, failed: ok === false, at }
      })
      .reverse()
  }

  // Runs it once. False when it can't be asked for now: nothing waits to be
  // run later, when it may no longer be wanted.
  run(key: string, thing: string, name: string, args: Record<string, unknown>): boolean {
    const fleet = this._fleets.get(key)
    const on = fleet?.things.get(thing)
    if (fleet === undefined || on === undefined || !on.online || on.old !== null) return false
    if (fleet.send === null || fleet.role === null || fleet.role === 'pending') return false
    if (on.runs.get(name)?.state === 'running') return false
    const command = on.about.commands.find((one) => one.name === name)
    if (command === undefined) return false
    const id = this._nextId++
    const timer = setTimeout(() => {
      fleet.pending.delete(id)
      this._ended(fleet, asked, { state: 'unknown', why: 'no answer. it may have run.' })
    }, this._timeout)
    // One that keeps a record says it itself, to all your devices.
    const label = fleet.follow === null ? labelOf(command, on.state) : null
    const asked: Asked = { thing: on, name, label, told: false, timer }
    fleet.pending.set(id, asked)
    on.runs.set(name, { state: 'running', why: '' })
    fleet.send({ id, key: b4a.from(thing, 'hex'), name, args: JSON.stringify(args) })
    this.emit('change', key)
    return true
  }

  toJSON(): { words: string; places: Record<string, Place> } | null {
    return this.words === null ? null : { words: this.words, places: this.places }
  }

  close(): void {
    this._screen = false
    for (const fleet of this._fleets.values()) {
      this._drop(fleet)
      this._letGo(fleet)
    }
    this._fleets.clear()
    this._net.done('controls')
  }

  _check(): void {
    if (this._fleets.size === 0 || !this._screen) return this._net.done('controls')
    this._net.need('controls')
    for (const fleet of this._fleets.values()) {
      if (fleet.conn === null && fleet.timer === null && !fleet.dialing) this._dial(fleet)
    }
  }

  _dial(fleet: Fleet): void {
    this._connect(fleet).catch((err) => {
      this.emit('warning', err)
      if (fleet.conn !== null) return fleet.conn.destroy()
      this._again(fleet)
    })
  }

  async _connect(fleet: Fleet): Promise<void> {
    fleet.dialing = true
    let mine
    try {
      mine = await this._proof()
    } catch (err) {
      // Nothing to show who we are with: trying again won't change that.
      this.error = (err as Error).message
      this.emit('warning', err)
      this.emit('change', fleet.key)
      return
    }
    const { keyPair, proof } = mine
    fleet.dialing = false
    // Let go of, or off screen, meanwhile.
    if (this._fleets.get(fleet.key) !== fleet || !this._screen) return
    // Waking after ekho was off screen: in a moment.
    if (this._net.dht.suspended) return this._again(fleet)
    const conn = this._net.dht.connect(b4a.from(fleet.key, 'hex'), { keyPair })
    fleet.conn = conn
    conn.on('error', () => {})
    conn.on('close', () => {
      if (fleet.conn !== conn) return
      this._lost(fleet)
      this._again(fleet)
    })

    const channel = Protomux.from(conn).createChannel({
      protocol: PROTOCOL,
      // Without it nothing is said or heard, whatever the connection does.
      onclose: () => conn.destroy()
    })
    const on: Record<string, (m: Fields) => void> = {
      hello: (m) => this._onhello(fleet, m),
      subsystem: (m) => this._onsubsystem(fleet, m),
      state: (m) => this._onstate(fleet, m),
      event: (m) => this._onevent(fleet, m),
      result: (m) => this._onresult(fleet, m)
    }
    const send: Record<string, (m: Fields) => void> = {}
    for (const [name, encoding] of messages) {
      const type = channel.addMessage({
        encoding,
        onmessage: (m: Fields) => {
          if (fleet.conn === conn) on[name]?.(m)
        }
      })
      send[name] = (m) => type.send(m)
    }
    channel.open()
    let kept = false
    // Opened before saying who we are, so it knows which way to say things.
    const record = Protomux.from(conn).createChannel({
      protocol: RECORD,
      onopen: () => {
        if (fleet.conn !== conn) return
        kept = true
        fleet.follow = (m) => said.send(JSON.stringify(m))
        this._follow(fleet)
      },
      // An older one never opens it, and is no worse for it.
      onclose: () => {
        if (kept) conn.destroy()
      }
    })
    const said = record.addMessage({
      encoding: c.string,
      onmessage: (json: string) => {
        if (fleet.conn === conn) this._onrecord(fleet, lineOf(json))
      }
    })
    record.open()
    // Before anything else: it says nothing until it knows who we are.
    send.attestation({ proof })
    fleet.send = send.invoke
  }

  _again(fleet: Fleet): void {
    if (this._fleets.get(fleet.key) !== fleet || !this._screen) return
    const wait = this._waits[Math.min(fleet.tries++, this._waits.length - 1)]
    fleet.timer = setTimeout(() => {
      fleet.timer = null
      try {
        this._check()
      } catch (err) {
        this.emit('warning', err)
        this._again(fleet)
      }
    }, wait)
  }

  _drop(fleet: Fleet): void {
    if (fleet.timer !== null) clearTimeout(fleet.timer)
    fleet.timer = null
    const { conn } = fleet
    this._lost(fleet)
    conn?.destroy()
  }

  // Not connected: what we knew may be so no longer. It's shown until told
  // again, or for a while, as a room blinking empty at every look says less;
  // nothing can be run by it.
  _lost(fleet: Fleet): void {
    fleet.conn = null
    fleet.send = null
    fleet.follow = null
    fleet.told.clear()
    fleet.held = []
    fleet.asked = false
    const was = fleet.role
    fleet.role = null
    // One that ends as soon as it starts, as when another device of ours takes
    // its place, isn't tried at once each time.
    if (fleet.since > 0 && this._now() - fleet.since >= LASTING) fleet.tries = 0
    fleet.since = 0
    for (const thing of fleet.things.values()) {
      if (thing.old !== 'forgotten') thing.old = 'all'
    }
    if (was !== null && fleet.holding === null) this._holdOn(fleet)
    const cut = [...fleet.pending.values()]
    fleet.pending.clear()
    for (const asked of cut) {
      clearTimeout(asked.timer)
      this._ended(fleet, asked, { state: 'unknown', why: 'no answer. it may have run.' })
    }
    this.emit('change', fleet.key)
  }

  _holdOn(fleet: Fleet, ms = this._remember): void {
    this._letGo(fleet)
    fleet.holding = setTimeout(() => this._forget(fleet), ms)
  }

  _letGo(fleet: Fleet): void {
    if (fleet.holding !== null) clearTimeout(fleet.holding)
    fleet.holding = null
  }

  // What nobody told again in time is no longer known.
  _forget(fleet: Fleet): void {
    fleet.holding = null
    for (const thing of fleet.things.values()) {
      if (thing.old === null) continue
      if (thing.old !== 'state') thing.online = false
      thing.state = {}
      // Only connected does one not told of count as off.
      thing.old = fleet.role === null ? 'forgotten' : null
    }
    fleet.had = fleet.role
    this.emit('change', fleet.key)
  }

  // Once everything is told again there's nothing left to forget.
  _told(fleet: Fleet): void {
    if (![...fleet.things.values()].some((thing) => thing.old !== null)) this._letGo(fleet)
  }

  _onhello(fleet: Fleet, { role }: Fields): void {
    fleet.role = role === 'admin' || role === 'user' ? role : 'pending'
    fleet.since ||= this._now()
    fleet.had = fleet.role
    this._holdOn(fleet, this._settle)
    this._told(fleet)
    if (fleet.role === 'pending') {
      // One that keeps a record says nothing to those it hasn't let in.
      if (fleet.follow !== null) {
        fleet.things.clear()
        fleet.log.clear()
      }
    } else this._follow(fleet)
    this.emit('change', fleet.key)
  }

  _onsubsystem(fleet: Fleet, m: Fields): void {
    const key = b4a.toString(m.key, 'hex')
    // Until an admin there approves it, nothing it says is taken.
    if (!m.adopted) {
      if (fleet.things.delete(key)) this.emit('change', fleet.key)
      return
    }
    const known = fleet.things.get(key)
    if (known === undefined && fleet.things.size >= MOST_THINGS) {
      const off = [...fleet.things.values()].find((one) => !one.online || one.old === 'all')
      if (off === undefined) return
      fleet.things.delete(off.key)
    }
    const state = m.online && known?.online === true ? known.state : {}
    fleet.things.set(key, {
      key,
      online: m.online,
      described: m.caps !== '' && m.caps !== '{}',
      about: describes(m.caps, m.appId || key.slice(0, 12)),
      // Back on, what it said before may be so no longer.
      state,
      old:
        known !== undefined && known.old !== null && Object.keys(state).length > 0 ? 'state' : null,
      runs: known?.runs ?? new Map()
    })
    this._told(fleet)
    this._unhold(fleet, key)
    this.emit('change', fleet.key)
  }

  _onstate(fleet: Fleet, m: Fields): void {
    const thing = fleet.things.get(b4a.toString(m.key, 'hex'))
    // Of one that's off, it's what it said last.
    if (thing === undefined || !thing.online) return
    thing.state = stateOf(m.state)
    thing.old = null
    this._told(fleet)
    this.emit('change', fleet.key)
  }

  _onevent(fleet: Fleet, m: Fields): void {
    const thing = fleet.things.get(b4a.toString(m.key, 'hex'))
    if (thing === undefined) return
    // Only by its own name can it be told to be from what you just ran.
    const mine = [...fleet.pending.values()].find(
      (one) => one.label !== null && one.name === m.name && one.thing.key === thing.key
    )
    const who = mine === undefined ? null : 'you'
    const name = short(m.name)
    if (name !== null) {
      const detail = inShort(anyOf(m.payload))
      fleet.log.add(thing.key, { kind: 'event', name, detail, who, ok: null, at: this._now() })
      this.emit('change', fleet.key)
    }
    const event = thing.about.events.get(m.name)
    if (event === undefined) return
    const text = event.label + (who === null ? '' : ' · ' + who)
    const said = this._say(fleet, thing, { text, change: event.change, at: null })
    if (said && mine !== undefined) mine.told = true
  }

  // Whether it was, and not one too many.
  _say(fleet: Fleet, thing: Thing, what: Happened): boolean {
    const now = this._now()
    const said = (fleet.said.get(thing.key) ?? []).filter((at) => now - at < 60_000)
    fleet.said.set(thing.key, said)
    if (said.length >= MOST_EVENTS) return false
    said.push(now)
    this.emit('happened', fleet.key, what)
    return true
  }

  // Once it lets us in and the record is there, whichever comes last.
  _follow(fleet: Fleet): void {
    if (fleet.follow === null || fleet.role === null || fleet.role === 'pending') return
    const place = this.places[fleet.key] ?? { epoch: '', since: 0 }
    // The log starts empty at each start, so all that's kept is asked for: the
    // chat takes only what it hasn't had.
    const missing = Object.values(place.missing ?? {}).map((s) => s - 1)
    const since = Math.min(place.since, fleet.log.last, ...missing)
    fleet.asked = true
    fleet.follow({ type: 'follow', epoch: place.epoch, since })
  }

  _onrecord(fleet: Fleet, m: Record<string, any>): void {
    if (m.type === 'followed') {
      if (typeof m.epoch !== 'string' || m.epoch.length > 100 || !Number.isInteger(m.last)) return
      if (!fleet.asked) return
      fleet.asked = false
      fleet.last = m.last
      fleet.missed = 0
      const at = this.places[fleet.key]
      if (at?.epoch === m.epoch && m.last >= at.since) return
      this.places[fleet.key] = { epoch: m.epoch, since: 0 }
      fleet.log.clear()
      this.emit('place')
      return
    }
    const place = this.places[fleet.key]
    if (m.type !== 'happened' || place === undefined) return
    if (!Number.isInteger(m.seq) || typeof m.key !== 'string' || !KEY.test(m.key)) return
    this._note(fleet, m)
    this._take(fleet, place, m)
    // All of it came: nothing is waiting of what brought nothing.
    if (m.seq < fleet.last) return
    for (const key of Object.keys(place.missing ?? {})) {
      if (!fleet.held.some((one) => one.key === key)) delete place.missing![key]
    }
  }

  _note(fleet: Fleet, m: Record<string, any>): void {
    if (m.seq <= fleet.log.last) return
    fleet.log.last = m.seq
    if (m.name === null || (m.kind !== 'event' && m.kind !== 'run')) return
    const during = m.during?.name === m.name ? m.during.by : null
    fleet.log.add(m.key, {
      kind: m.kind,
      name: m.name,
      detail: m.detail,
      who: this._who(m.kind === 'run' ? m.by : during),
      ok: m.payload.ok,
      at: this._when(m)
    })
    this.emit('change', fleet.key)
  }

  // One nobody answered, such as one cut off by a restart there, is told
  // after it: it began before.
  _when(m: Record<string, any>): number {
    const when = m.kind === 'run' && m.payload.ok === null ? (m.began ?? m.ts) : m.ts
    return Number.isInteger(when) ? Math.min(when * 1000, this._now()) : this._now()
  }

  _take(fleet: Fleet, place: Place, m: Record<string, any>): void {
    const missing = place.missing?.[m.key]
    if (m.seq <= place.since && (missing === undefined || m.seq < missing)) return
    place.since = Math.max(place.since, m.seq)
    this.emit('place')
    if (fleet.things.get(m.key)?.described === true) {
      this._caught(place, m)
      this._tell(fleet, m)
    } else this._hold(fleet, place, m)
  }

  // Of a thing that hasn't said what it is: kept until it does, now or the
  // next time ekho runs.
  _hold(fleet: Fleet, place: Place, m: Record<string, any>): void {
    place.missing ??= {}
    if (place.missing[m.key] === undefined) {
      if (Object.keys(place.missing).length >= MOST_THINGS) return
      place.missing[m.key] = m.seq
    }
    if (fleet.held.some((one) => one.seq === m.seq)) return
    fleet.held.push(m)
    if (fleet.held.length > MOST_MISSED) fleet.held.shift()
  }

  _unhold(fleet: Fleet, key: string): void {
    const place = this.places[fleet.key]
    if (place === undefined || !fleet.things.get(key)!.described) return
    const held = fleet.held.filter((m) => m.key === key)
    if (held.length === 0) return
    fleet.held = fleet.held.filter((m) => m.key !== key)
    for (const m of held) {
      this._caught(place, m)
      this._tell(fleet, m)
    }
    this.emit('place')
  }

  // What was missing of a thing is said up to here.
  _caught(place: Place, m: Record<string, any>): void {
    if (place.missing?.[m.key] === undefined) return
    if (m.seq < place.since) place.missing[m.key] = m.seq + 1
    else delete place.missing[m.key]
  }

  // One line of a record, in the chat's words.
  _tell(fleet: Fleet, m: Record<string, any>): void {
    const thing = fleet.things.get(m.key)!
    const say = (what: Happened) => {
      // Missed ones come at once, however long they took to happen.
      if (m.seq > fleet.last || fleet.missed++ >= MOST_MISSED) this._say(fleet, thing, what)
      else this.emit('happened', fleet.key, what)
    }
    const at = this._when(m)
    if (m.kind === 'event') {
      const event = thing.about.events.get(m.name)
      if (event === undefined) return
      // A command running as it came may be why, or not: only by its own name.
      const who = m.during?.name === m.name ? this._who(m.during.by) : null
      if (who !== null) fleet.told.set(m.key, m.name)
      const text = event.label + (who === null ? '' : ' · ' + who)
      return say({ text, change: event.change, at })
    }
    if (m.kind !== 'run') return
    const told = fleet.told.get(m.key)
    fleet.told.delete(m.key)
    const ok = m.payload?.ok
    if (told === m.name && ok === true) return
    const who = this._who(m.by)
    const command = thing.about.commands.find((one) => one.name === m.name)
    if (command === undefined) return
    say({ text: ran(who ?? 'someone', command.label, stateOfRun(ok)), change: false, at })
  }

  // Someone in a room as its Master Control names them: us, by what we're
  // known as there, or whoever is at its own console.
  _who(by: any): string | null {
    if (typeof by !== 'object' || by === null) return null
    if (by.key === this.identity) return 'you'
    if (typeof by.name === 'string' && by.name.trim() !== '') {
      return by.name.replace(/\s+/g, ' ').trim().slice(0, 40)
    }
    return typeof by.key === 'string' ? by.key.slice(0, 12) : 'its console'
  }

  _onresult(fleet: Fleet, { id, ok, result }: Fields): void {
    const asked = fleet.pending.get(id)
    if (asked === undefined) return
    clearTimeout(asked.timer)
    fleet.pending.delete(id)
    this._ended(
      fleet,
      asked,
      ok ? { state: 'done', why: '' } : { state: 'failed', why: "didn't run: " + refusal(result) }
    )
  }

  // By key: it may have been described again since it was asked.
  _ended(fleet: Fleet, { thing, name, label, told }: Asked, run: Run): void {
    thing.runs.set(name, run)
    // One that keeps a record says it itself.
    if (label !== null) {
      const ok = run.state === 'unknown' ? null : run.state === 'done'
      const at = this._now()
      fleet.log.add(thing.key, { kind: 'run', name, detail: '', who: 'you', ok, at })
    }
    this.emit('change', fleet.key)
    // An event of that name was said to be yours already.
    if (label !== null && !(told && run.state === 'done')) {
      this.emit('happened', fleet.key, {
        text: ran('you', label, run.state),
        change: false,
        at: null
      })
    }
    this.emit('ran', fleet.key, fleet.things.get(thing.key) ?? thing, name)
  }

  _proof(): Promise<{ keyPair: any; proof: Uint8Array }> {
    this._proving ??= this._prove()
    return this._proving
  }

  async _prove() {
    // Loaded with the first room, so nothing without one depends on it.
    const { default: IdentityKey } = await import('keet-identity-key')
    this.words ??= IdentityKey.generateMnemonic() as string
    const keyPair = crypto.keyPair()
    let id
    try {
      id = await IdentityKey.from({ mnemonic: this.words })
    } catch (err) {
      this._wrong = true
      throw err
    }
    try {
      this.identity = b4a.toString(id.identityPublicKey, 'hex')
      return { keyPair, proof: await id.bootstrap(keyPair.publicKey) }
    } finally {
      id.clear()
      this.emit('identity')
    }
  }
}

// One message of a record, only what's read of it: what an event carries in
// short, and how a run ended.
function lineOf(json: string): Record<string, any> {
  const m = parse(json, LONGEST_CARRIED)
  const { type, epoch, last, seq, key, kind, name, ts, began, payload, by, during } = m
  return {
    type: short(type),
    epoch: short(epoch),
    last,
    seq,
    key: short(key),
    kind: short(kind),
    name: short(name),
    ts: Number.isInteger(ts) ? ts : null,
    began: Number.isInteger(began) ? began : null,
    detail: kind === 'event' ? inShort(payload) : '',
    payload: { ok: typeof payload?.ok === 'boolean' ? payload.ok : null },
    by: whoOf(by),
    during: during?.by === undefined ? null : { name: short(during.name), by: whoOf(during.by) }
  }
}

function whoOf(by: any): object | null {
  return typeof by === 'object' && by !== null ? { key: short(by.key), name: short(by.name) } : null
}

function short(value: unknown): string | null {
  return typeof value === 'string' && value.length <= LONGEST_NAME ? value : null
}

function stateOfRun(ok: boolean | null): Run['state'] {
  return ok === true ? 'done' : ok === false ? 'failed' : 'unknown'
}

function anyOf(json: string): unknown {
  if (json.length > LONGEST_CARRIED) return null
  try {
    return JSON.parse(json)
  } catch {
    return null
  }
}

// Someone ran something, and how it went.
function ran(who: string, label: string, state: Run['state']): string {
  const end = state === 'failed' ? " · didn't run" : state === 'unknown' ? ' · no answer' : ''
  return who + ': ' + label + end
}

// Why it wouldn't, as Master Control or the subsystem says it.
function refusal(result: string): string {
  let said: unknown = result
  try {
    said = JSON.parse(result)
  } catch {}
  if (typeof said === 'object' && said !== null) said = (said as { error?: unknown }).error
  if (said === 'not authorised') return "you aren't allowed to here."
  return typeof said === 'string' && said !== '' ? said.slice(0, 200) : 'it said no more.'
}
