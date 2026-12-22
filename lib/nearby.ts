import EventEmitter from 'bare-events'
import b4a from 'b4a'
import c from 'compact-encoding'
import crypto from 'hypercore-crypto'
import Protomux from 'protomux'
import Meeting from './meet.ts'
import type { Card } from './meet.ts'
import type { Timers } from './link.ts'

// The slice of anypath's LogCarrier this uses: conversations to start for
// a meeting, and links to replicate over, under the identity proved on them.
export interface Logs {
  follow(id: string, follow: { logs: never[]; devices: string[] }): void
  unfollow(id: string, opts?: { purge?: boolean }): Promise<void>
  mine(id: string): Promise<{ key: string; encryption: string }>
  add(conn: unknown, key?: Uint8Array, opts?: { link?: string }): void
}

export interface KeyPair {
  publicKey: Uint8Array
  secretKey: Uint8Array
}

export interface NearbyOptions {
  // Whose phones may stay linked while not looking: saved contacts, by
  // identity key (hex).
  known?: (key: string) => boolean
  // This phone's card as it is now, without the Bluetooth key and log,
  // which are added here.
  card?: () => Omit<Card, 'ble' | 'log'>
  // How long a link has to prove who it is, in ms.
  timeout?: number
  // Starts and stops searching for phones (lib/searching.ts).
  search?: (on: boolean) => void
  // Whether a saved contact has no phone among those linked.
  missing?: (linked: string[]) => boolean
  timers?: Timers
  // The secret key for the card's Nostr key, which signs each meeting.
  nostr?: Uint8Array | null
}

// ble-swarm as this uses it: links, and how its radio stands
// (`on`, `waiting` while the phone's Bluetooth is off, `unauthorized`...).
export interface Swarm extends EventEmitter {
  state?: string
}

interface Connection extends EventEmitter {
  remotePublicKey: Uint8Array
  handshakeHash: Uint8Array
  isInitiator: boolean
  destroyed: boolean
  destroy(): void
}

// At most this many links at once still proving who they are.
export const UNPROVEN = 4

// How long a short search lasts.
export const GLANCE = 10_000

// What this phone is known by close by, and the secret its conversations'
// logs are keyed from, both from the install's Bluetooth seed. Met phones
// save the identity key, and logs' keys are handed over in person, so
// neither may ever change.
export function identity(seed: Uint8Array): KeyPair {
  return crypto.keyPair(crypto.hash([b4a.from('ekho ble key pair'), seed]))
}

export function logSecret(seed: Uint8Array): Uint8Array {
  return crypto.hash([b4a.from('ekho logs'), seed])
}

// The key pair a Bluetooth session links with: new every time, so the key
// a phone advertises can't be followed from one day to the next.
export function sessionKeyPair(): KeyPair {
  return crypto.keyPair()
}

// Phones close by, over a ble-swarm whose key pair is new each session.
// Inside each link both phones prove their identity key by signing the
// link's handshake; until then the link carries nothing. Only saved
// contacts' phones stay linked, except while the user is looking for
// someone to add: then any phone may, and two phones both looking meet
// (lib/meet.ts) on their own channel. Every proved link replicates the
// conversations (anypath's LogCarrier) that phone is in.
//
// It searches for phones only while the user is looking to add someone, and
// for a moment when asked to (`glance`); the rest of the time it can be
// found by one that is searching, and keeps the links it has.
//
// Events: meeting (Meeting), link (conn, key) once a link proved whose it
// is, unlink (conn, key) when it goes, update, warning (err).
export default class Nearby extends EventEmitter {
  bt: Swarm
  logs: Logs
  key: string
  looking: boolean
  timeout: number

  _identity: KeyPair
  _known: (key: string) => boolean
  _card: () => Omit<Card, 'ble' | 'log'>
  _nostr: Uint8Array | null
  _search: (on: boolean) => void
  _missing: (linked: string[]) => boolean
  _timers: Timers
  _glance: unknown
  _away: boolean
  // Links proved, with the identity behind each.
  _links: Map<Connection, string>
  _unproven: Set<Connection>

  constructor(bt: Swarm, logs: Logs, identity: KeyPair, opts: NearbyOptions = {}) {
    super()
    this.bt = bt
    this.logs = logs
    this.key = b4a.toString(identity.publicKey, 'hex')
    this.looking = false
    this.timeout = opts.timeout ?? 5_000

    this._identity = identity
    this._known = opts.known ?? (() => false)
    this._card = opts.card ?? (() => ({ name: 'someone', node: null, nick: null, nostr: null }))
    this._nostr = opts.nostr ?? null
    this._search = opts.search ?? noop
    this._missing = opts.missing ?? (() => false)
    this._timers = opts.timers ?? {
      setTimeout: (fn, ms) => setTimeout(fn, ms),
      clearTimeout: (timer) => clearTimeout(timer as ReturnType<typeof setTimeout>)
    }
    this._glance = null
    this._away = false
    this._links = new Map()
    this._unproven = new Set()

    bt.on('connection', (conn) => this._onconnection(conn as Connection))
  }

  // The phone's own Bluetooth, as ble-swarm says: `on`, `waiting` while
  // it's switched off, `unauthorized` without the permission, or `off`
  // while ekho's isn't started.
  get radio(): string {
    return (this.bt as EventEmitter & { state?: string }).state ?? 'off'
  }

  // For ble-swarm's own check, before the handshake: the key it sees says
  // nothing about who it is, so only how many links are still proving.
  shouldConnect(): boolean {
    return this._unproven.size < UNPROVEN
  }

  // A short search for contacts' phones, if one of theirs isn't linked.
  glance(): void {
    if (this._glance !== null || this.radio !== 'on') return
    if (!this._missing(this.linked())) return
    this._glance = this._timers.setTimeout(() => {
      this._glance = null
      this._searching()
    }, GLANCE)
    this._searching()
  }

  // Off screen, looking for someone to add waits until ekho is back.
  away(on: boolean): void {
    this._away = on
    this._searching()
  }

  // It may start a scan at once, which throws while the phone's Bluetooth is
  // off: it starts by itself once that's back on.
  _searching(): void {
    try {
      this._search((this.looking && !this._away) || this._glance !== null)
    } catch (err) {
      this.emit('warning', err)
    }
  }

  // Looking for someone to add: any phone may link, and meets once theirs
  // is looking too.
  look(): void {
    this.looking = true
    this._searching()
    for (const conn of this._links.keys()) this._meet(conn)
    this.emit('update')
  }

  // Done looking: phones that aren't saved contacts are dropped.
  stop(): void {
    this.looking = false
    this._searching()
    for (const [conn, key] of this._links) if (!this._known(key)) conn.destroy()
    this.emit('update')
  }

  // A meeting that ended without both confirming: its conversation and its
  // log are deleted. Unless you confirmed: they may have had your yes and
  // saved you, so it's kept until the next start decides (anypath's prune).
  forget(meeting: Meeting): void {
    if (meeting.log === null) return
    if (meeting.state === 'closed' && meeting.confirmed) return
    this.logs.unfollow(meeting.log, { purge: true }).catch(noop)
  }

  // Phones linked now, by identity key.
  linked(): string[] {
    return [...this._links.values()]
  }

  // Each link proved now, with whose it is, for whatever starts after it.
  links(): [unknown, string][] {
    return [...this._links]
  }

  _onconnection(conn: Connection): void {
    this._unproven.add(conn)
    conn.on('error', noop)
    const timer = setTimeout(() => conn.destroy(), this.timeout)
    conn.on('close', () => {
      clearTimeout(timer)
      this._unproven.delete(conn)
      const key = this._links.get(conn)
      this._links.delete(conn)
      if (key !== undefined) this.emit('unlink', conn, key)
      this.emit('update')
      // A contact's link that dropped may be back in a moment.
      if (key !== undefined) this.glance()
    })

    const mux = Protomux.from(conn)
    const channel = mux.createChannel({
      protocol: 'ekho/who',
      onopen: () =>
        message.send(b4a.concat([this._identity.publicKey, proof(this._identity, conn)]))
    })
    const message = channel.addMessage({
      encoding: c.raw,
      onmessage: (data: Uint8Array) => {
        clearTimeout(timer)
        this._onproof(conn, data)
      }
    })
    channel.open()
  }

  // Their identity key and its signature of this link's handshake. A link
  // that proves nothing, or someone not saved while not looking, is dropped.
  _onproof(conn: Connection, data: Uint8Array): void {
    if (!this._unproven.delete(conn)) return
    const key = data.subarray(0, 32)
    const signature = data.subarray(32)
    if (
      data.byteLength !== 96 ||
      b4a.equals(key, this._identity.publicKey) ||
      !crypto.verify(signed(conn, false), signature, key)
    ) {
      return conn.destroy()
    }
    const hex = b4a.toString(key, 'hex')
    if (!this.looking && !this._known(hex)) return conn.destroy()
    this._links.set(conn, hex)
    this.logs.add(conn, key, { link: 'bluetooth' })
    this.emit('link', conn, hex)
    if (this.looking) this._meet(conn)
    this.emit('update')
  }

  // A meeting channel on this link: it opens only once the other phone
  // opens its own, which it does while looking too.
  _meet(conn: Connection): void {
    const mux = Protomux.from(conn)
    if (mux.opened({ protocol: 'ekho/meet' })) return
    const pipe = new Pipe(conn)
    const channel = mux.createChannel({
      protocol: 'ekho/meet',
      onopen: () => this._onmeet(pipe, this._links.get(conn)!),
      onclose: () => pipe.closed()
    })
    pipe.message = channel.addMessage({
      encoding: c.raw,
      onmessage: (data: Uint8Array) => pipe.data(data)
    })
    pipe.channel = channel
    channel.open()
  }

  // Their card must carry the identity their phone proved.
  async _onmeet(pipe: Pipe, theirs: string): Promise<void> {
    const id = b4a.toString(crypto.randomBytes(16), 'hex')
    this.logs.follow(id, { logs: [], devices: [] })
    const log = await this.logs.mine(id)
    // The link went meanwhile, or the user stopped looking: no meeting.
    if (pipe.destroyed || !this.looking) {
      this.logs.unfollow(id, { purge: true }).catch(noop)
      return
    }
    const card = { ...this._card(), ble: this.key, log }
    const meeting = new Meeting(pipe, card, { log: id, ble: theirs, nostr: this._nostr })
    this.emit('meeting', meeting)
    pipe.opened()
  }
}

// What each side signs: the link's handshake, and which side it is, so a
// signature can't be sent back as the other's.
function signed(conn: Connection, mine: boolean): Uint8Array {
  const initiator = mine ? conn.isInitiator : !conn.isInitiator
  return crypto.hash([b4a.from('ekho who'), b4a.from([initiator ? 1 : 0]), conn.handshakeHash])
}

function proof(identity: KeyPair, conn: Connection): Uint8Array {
  return crypto.sign(signed(conn, true), identity.secretKey)
}

// A meeting's channel, shaped like the Noise stream Meeting takes: it opens
// with the link's handshake, carries data both ways, and ends.
class Pipe extends EventEmitter {
  conn: Connection
  handshakeHash: Uint8Array
  isInitiator: boolean
  destroyed: boolean
  channel: any
  message: any
  // What arrived before the meeting was ready for it.
  _early: Uint8Array[] | null

  constructor(conn: Connection) {
    super()
    this.conn = conn
    this.handshakeHash = conn.handshakeHash
    this.isInitiator = conn.isInitiator
    this.destroyed = false
    this.channel = null
    this.message = null
    this._early = []
  }

  opened(): void {
    const early = this._early!
    this._early = null
    this.emit('open')
    for (const data of early) this.emit('data', data)
  }

  data(data: Uint8Array): void {
    if (this._early === null) this.emit('data', data)
    else this._early.push(data)
  }

  write(data: Uint8Array): void {
    this.message.send(data)
  }

  // The last message goes before the close: a channel keeps their order.
  end(): void {
    this.destroy()
  }

  destroy(): void {
    if (this.destroyed) return
    this.channel.close()
  }

  closed(): void {
    if (this.destroyed) return
    this.destroyed = true
    this.emit('close')
  }
}

function noop() {}
