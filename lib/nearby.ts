import EventEmitter from 'bare-events'
import b4a from 'b4a'
import c from 'compact-encoding'
import crypto from 'hypercore-crypto'
import Protomux from 'protomux'
import Meeting from './meet.ts'
import type { Card } from './meet.ts'

// The slice of anypath's LogCarrier this uses: conversations to start for
// a meeting, and links to replicate over.
export interface Logs {
  follow(id: string, follow: { logs: never[]; devices: string[] }): void
  unfollow(id: string): void
  mine(id: string): Promise<{ key: string; encryption: string }>
  add(conn: unknown): void
}

export interface NearbyOptions {
  // Whose phones may link while not looking: saved contacts, by key (hex).
  known?: (key: string) => boolean
  // This phone's card as it is now, without the Bluetooth key and log,
  // which are added here.
  card?: () => Omit<Card, 'ble' | 'log'>
}

interface Connection extends EventEmitter {
  remotePublicKey: Uint8Array
  handshakeHash: Uint8Array
  destroyed: boolean
  destroy(): void
}

// Phones close by, over a ble-swarm: every link replicates the
// conversations (anypath's LogCarrier), so messages to and from saved
// contacts move while they're near. Only saved contacts' phones may link,
// except while the user is looking for someone to add: then any phone may,
// and two phones both looking meet (lib/meet.ts) on their own channel.
//
// Events: meeting (Meeting), update.
export default class Nearby extends EventEmitter {
  bt: EventEmitter
  logs: Logs
  key: string
  looking: boolean

  _known: (key: string) => boolean
  _card: () => Omit<Card, 'ble' | 'log'>
  _links: Set<Connection>

  constructor(bt: EventEmitter, logs: Logs, key: Uint8Array, opts: NearbyOptions = {}) {
    super()
    this.bt = bt
    this.logs = logs
    this.key = b4a.toString(key, 'hex')
    this.looking = false

    this._known = opts.known ?? (() => false)
    this._card = opts.card ?? (() => ({ name: 'someone', node: null, nick: null, nostr: null }))
    this._links = new Set()

    bt.on('connection', (conn) => this._onconnection(conn as Connection))
  }

  // For ble-swarm's own check, before the handshake.
  shouldConnect(key: Uint8Array): boolean {
    return this.looking || this._known(b4a.toString(key, 'hex'))
  }

  // Looking for someone to add: any phone may link, and meets once theirs
  // is looking too.
  look(): void {
    this.looking = true
    for (const conn of this._links) this._meet(conn)
    this.emit('update')
  }

  // Done looking: phones that aren't saved contacts are dropped.
  stop(): void {
    this.looking = false
    for (const conn of this._links) {
      if (!this._known(b4a.toString(conn.remotePublicKey, 'hex'))) conn.destroy()
    }
    this.emit('update')
  }

  // A meeting that ended without both confirming: its conversation goes.
  forget(meeting: Meeting): void {
    if (meeting.log !== null) this.logs.unfollow(meeting.log)
  }

  // Saved contacts' phones linked now, by key.
  linked(): string[] {
    return [...this._links].map((conn) => b4a.toString(conn.remotePublicKey, 'hex'))
  }

  _onconnection(conn: Connection): void {
    this._links.add(conn)
    conn.on('error', noop)
    conn.on('close', () => {
      this._links.delete(conn)
      this.emit('update')
    })
    this.logs.add(conn)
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
      onopen: () => this._onmeet(pipe),
      onclose: () => pipe.closed()
    })
    pipe.message = channel.addMessage({
      encoding: c.raw,
      onmessage: (data: Uint8Array) => pipe.data(data)
    })
    pipe.channel = channel
    channel.open()
  }

  async _onmeet(pipe: Pipe): Promise<void> {
    const id = b4a.toString(crypto.randomBytes(16), 'hex')
    this.logs.follow(id, { logs: [], devices: [] })
    const log = await this.logs.mine(id)
    const meeting = new Meeting(pipe, { ...this._card(), ble: this.key, log }, { log: id })
    this.emit('meeting', meeting)
    pipe.opened()
  }
}

// A meeting's channel, shaped like the Noise stream Meeting takes: it opens
// with the link's handshake, carries data both ways, and ends.
class Pipe extends EventEmitter {
  conn: Connection
  handshakeHash: Uint8Array
  destroyed: boolean
  channel: any
  message: any
  // What arrived before the meeting was ready for it.
  _early: Uint8Array[] | null

  constructor(conn: Connection) {
    super()
    this.conn = conn
    this.handshakeHash = conn.handshakeHash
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
