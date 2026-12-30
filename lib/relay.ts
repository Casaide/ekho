import EventEmitter from 'bare-events'
import b4a from 'b4a'
import crypto from 'hypercore-crypto'
import blind from 'blind-relay'
import type { KeyPair } from './nearby.ts'

// A phone's connections to its contacts, carried by its own always-on device
// where their two networks can't connect. The device passes on what's sealed
// from one end to the other, and can open none of it.
//
// Both sides of it come from one secret the phone gives the device: the key
// the device answers to, which contacts are told as they connect, and the key
// the phone comes with, which nobody else has. A contact's ekho needs nothing
// for it: HyperDHT follows whichever end names a relay. A new secret is given
// whenever someone who had the last shouldn't find it any more.
export interface Relayed {
  relay: KeyPair
  phone: KeyPair
}

// Both devices work them out, maybe on different versions, so how can't change.
export function relayed(secret: string): Relayed {
  const pair = (name: string) =>
    crypto.keyPair(crypto.hash([b4a.from(name), b4a.from(secret, 'hex')]))
  return { relay: pair('ekho relay'), phone: pair('ekho relay phone') }
}

// The secret for one device, by its swarm key: two never answer to one key.
export function relaySecret(seed: Uint8Array, generation: number, device: string): string {
  const parts = [b4a.from('ekho relay secret'), seed, b4a.from(String(generation))]
  return b4a.toString(crypto.hash([...parts, b4a.from(device, 'hex')]), 'hex')
}

interface Dialling {
  connect(key: Uint8Array, opts?: { keyPair?: KeyPair }): unknown
}

// On the phone: HyperDHT connects to a relay by itself, with no key of ours.
// Come to our own with the one it knows us by.
export function comesAsPhone(dht: Dialling, relays: () => Relayed[]): void {
  const { connect } = dht
  dht.connect = (key, opts = {}) => {
    const own = relays().find(({ relay }) => b4a.equals(relay.publicKey, key))
    return connect.call(dht, key, own === undefined ? opts : { ...opts, keyPair: own.phone })
  }
}

interface RelayDht {
  _randomPunchLimit: number
  _randomPunchInterval: number
  createServer(opts: object, onconnection: (conn: any) => void): any
  createRawStream(opts: object): any
}

export interface RelayOptions {
  // How long someone may be connected with nothing carried, in ms.
  idle?: number
  // The most connections at once.
  most?: number
  // How long until it tries to answer again, when it couldn't, in ms.
  retry?: number
}

// How many such at once, and how long between, in ms.
const PUNCHES = 3
const REST = 250

// How many one connection may have asked for or carried. HyperDHT asks for one.
const EACH = 4

// The most anyone may send with nothing carried, in bytes. Counted as it comes: a
// message is held until all of it is here, and one may say it's 16 MB.
const ASKING = 64 * 1024

// What one end asks: to be put together with whoever has the same token.
interface Pair {
  isInitiator: boolean
  token: Uint8Array
}

// Someone connected to it, with the tokens they asked for or are carried by.
interface End {
  conn: any
  phone: boolean
  tokens: Set<string>
  since: number
}

// On the always-on device. The key it answers to is no secret for good (the
// DHT's nodes see it), so anyone may connect, and it carries only what has the
// phone at one end. That's decided as each asks, before anything is made for
// them: what's made for a pair is the costly part.
//
// Both ends come at once, each from a network that changes its ports, which is
// why they're here. HyperDHT gets through to one such at a time and then rests
// for 20 seconds, so one of the two was always turned away. While it carries,
// this device does a few at once.
//
// Events: listening, once it answers; carrying (count) as it changes;
// warning (err).
export default class Relay extends EventEmitter {
  dht: RelayDht
  // Connections carried now.
  carrying: number

  _idle: number
  _most: number
  _retry: number
  // What it was last told, and what it answers by: '' when that failed.
  _told: string | null
  _secret: string | null
  _phone: Uint8Array | null
  _server: any
  _relay: any
  _ends: Set<End>
  // The first end of two to be put together, by their token.
  _waiting: Map<string, { end: End; isInitiator: boolean }>
  _turning: Promise<void>
  _again: ReturnType<typeof setTimeout> | null
  // The DHT's own limits, put back once it carries for nobody.
  _limits: { punches: number; rest: number } | null

  constructor(dht: RelayDht, opts: RelayOptions = {}) {
    super()
    this.dht = dht
    this.carrying = 0

    this._idle = opts.idle ?? 20_000
    this._most = opts.most ?? 32
    this._retry = opts.retry ?? 60_000
    this._told = null
    this._secret = null
    this._phone = null
    this._server = null
    this._relay = null
    this._ends = new Set()
    this._waiting = new Map()
    this._turning = Promise.resolve()
    this._again = null
    this._limits = null
  }

  // Carry for the phone with this secret, or (null) for nobody.
  set(secret: string | null): Promise<void> {
    if (this._again !== null) clearTimeout(this._again)
    this._again = null
    this._told = secret
    this._turning = this._turning
      .then(() => this._set(secret))
      .catch((err) => {
        this._secret = ''
        this.emit('warning', err)
        // Told something else since: that comes next.
        if (this._told !== secret) return
        this._again = setTimeout(() => this.set(secret), this._retry)
      })
    return this._turning
  }

  close(): Promise<void> {
    return this.set(null)
  }

  async _set(secret: string | null): Promise<void> {
    if (secret === this._secret) return
    this._secret = secret
    const server = this._server
    this._server = null
    for (const { conn } of this._ends) conn.destroy()
    this._limit(secret !== null)
    if (server !== null) await server.close()
    if (secret === null) return

    const { relay, phone } = relayed(secret)
    this._phone = phone.publicKey
    this._relay = new blind.Server({
      createStream: (opts: object) => this.dht.createRawStream({ ...opts, framed: true })
    })
    this._server = this.dht.createServer({}, (conn) => this._onconnection(conn))
    await this._server.listen(relay)
    this.emit('listening')
  }

  _limit(on: boolean): void {
    const { dht } = this
    if (on && this._limits === null) {
      this._limits = { punches: dht._randomPunchLimit, rest: dht._randomPunchInterval }
      dht._randomPunchLimit = PUNCHES
      dht._randomPunchInterval = REST
    } else if (!on && this._limits !== null) {
      dht._randomPunchLimit = this._limits.punches
      dht._randomPunchInterval = this._limits.rest
      this._limits = null
    }
  }

  _onconnection(conn: any): void {
    conn.on('error', noop)
    const phone = b4a.equals(conn.remotePublicKey, this._phone!)
    if (this._ends.size >= this._most) this._makeRoom()
    // All of them carried: only the phone still gets in.
    if (this._server === null || (this._ends.size >= this._most && !phone)) return conn.destroy()

    const end: End = { conn, phone, tokens: new Set(), since: Date.now() }
    this._ends.add(end)
    const session = this._relay.accept(conn, { id: conn.remotePublicKey })
    session.on('error', noop)
    session.on('pair', (_first: boolean, token: Uint8Array, stream: any) => {
      stream.on('close', () => {
        end.tokens.delete(b4a.toString(token, 'hex'))
        end.since = Date.now()
      })
    })
    gate(session, (pair) => this._allows(end, pair))
    let sent = 0
    conn.rawStream.on('data', (data: Uint8Array) => {
      if (this._carries(end)) return
      sent += data.byteLength
      if (sent > ASKING) this._refuse(end)
    })
    const tick = setInterval(() => {
      if (!this._carries(end) && Date.now() - end.since > this._idle) conn.destroy()
    }, 1000)
    conn.on('close', () => {
      clearInterval(tick)
      this._leaves(end)
    })
  }

  // The one that has been here longest with nothing carried goes, never the
  // phone.
  _makeRoom(): void {
    for (const end of this._ends) {
      if (end.phone || this._carries(end)) continue
      this._leaves(end)
      return end.conn.destroy()
    }
  }

  _carries({ tokens }: End): boolean {
    return [...tokens].some((token) => !this._waiting.has(token))
  }

  _leaves(end: End): void {
    this._ends.delete(end)
    for (const token of end.tokens) {
      if (this._waiting.get(token)?.end === end) this._waiting.delete(token)
    }
  }

  // Whether what someone asks goes on to be done. One who asks for what no
  // ekho does is let go, and whatever else came with it goes unread.
  _allows(end: End, { isInitiator, token }: Pair): boolean {
    if (!this._ends.has(end)) return false
    const key = b4a.toString(token, 'hex')
    const first = this._waiting.get(key)
    const fits = first === undefined || (first.end !== end && first.isInitiator !== isInitiator)
    if (!fits || end.tokens.has(key) || end.tokens.size >= EACH) return this._refuse(end)
    if (first === undefined) {
      end.tokens.add(key)
      this._waiting.set(key, { end, isInitiator })
      return true
    }
    if (!end.phone && !first.end.phone) {
      this._refuse(first.end)
      return this._refuse(end)
    }
    end.tokens.add(key)
    this._waiting.delete(key)
    this._count(1)
    const over = () => {
      first.end.conn.off('close', over)
      end.conn.off('close', over)
      // Whoever is left has nothing carried now.
      for (const one of [first.end, end]) {
        one.tokens.delete(key)
        one.since = Date.now()
      }
      this._count(-1)
    }
    first.end.conn.on('close', over)
    end.conn.on('close', over)
    return true
  }

  _refuse(end: End): boolean {
    this._leaves(end)
    end.conn.destroy()
    return false
  }

  _count(by: number): void {
    this.carrying += by
    this.emit('carrying', this.carrying)
  }
}

// blind-relay does whatever it's asked, and has no say in between: this asks
// first, for each message as it comes. One who takes back what they asked for
// is done, as HyperDHT makes a new connection for each.
function gate(session: any, allows: (pair: Pair) => boolean): void {
  const { onmessage } = session._pair
  session._pair.onmessage = (pair: Pair) => {
    if (allows(pair)) onmessage(pair)
  }
}

function noop() {}
