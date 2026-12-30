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

// The most someone may say with nothing carried yet, in bytes.
const ASKING = 64 * 1024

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
}

// How many such at once, and how long between, in ms.
const PUNCHES = 4
const REST = 250

// On the always-on device. The key it answers to is no secret for good (the
// DHT's nodes see it), so it carries only what has the phone at one end:
// anyone may connect, few at a time, and is let go if the phone doesn't meet
// them soon.
//
// Both ends come at once, each from a network that changes its ports, which is
// why they're here. HyperDHT gets through to one such at a time and then rests
// for 20 seconds, so one of the two was always turned away. While it carries,
// this device does a few at once.
//
// Events: carrying (count) as it changes; warning (err).
export default class Relay extends EventEmitter {
  dht: RelayDht
  // Connections carried now.
  carrying: number

  _idle: number
  _most: number
  _secret: string | null
  _phone: Uint8Array | null
  _server: any
  _relay: any
  _conns: Set<any>
  // The first end of two being put together, by their token.
  _meeting: Map<string, { conn: any; phone: boolean }>
  _turning: Promise<void>

  constructor(dht: RelayDht, opts: RelayOptions = {}) {
    super()
    this.dht = dht
    this.carrying = 0

    this._idle = opts.idle ?? 30_000
    this._most = opts.most ?? 16
    this._secret = null
    this._phone = null
    this._server = null
    this._relay = null
    this._conns = new Set()
    this._meeting = new Map()
    this._turning = Promise.resolve()
  }

  // Carry for the phone with this secret, or (null) for nobody.
  set(secret: string | null): Promise<void> {
    this._turning = this._turning
      .then(() => this._set(secret))
      .catch((err) => {
        this._secret = null
        this.emit('warning', err)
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
    for (const conn of this._conns) conn.destroy()
    if (server !== null) await server.close()
    if (secret === null) return

    this.dht._randomPunchLimit = PUNCHES
    this.dht._randomPunchInterval = REST
    const { relay, phone } = relayed(secret)
    this._phone = phone.publicKey
    this._relay = new blind.Server({
      createStream: (opts: object) => this.dht.createRawStream({ ...opts, framed: true })
    })
    this._server = this.dht.createServer(
      { firewall: (key: Uint8Array) => this._conns.size >= this._most && !this._isPhone(key) },
      (conn) => this._onconnection(conn)
    )
    await this._server.listen(relay)
  }

  _isPhone(key: Uint8Array): boolean {
    return b4a.equals(key, this._phone!)
  }

  _onconnection(conn: any): void {
    conn.on('error', noop)
    this._conns.add(conn)
    const phone = this._isPhone(conn.remotePublicKey)
    const session = this._relay.accept(conn, { id: conn.remotePublicKey })
    session.on('error', noop)
    let carried = 0
    let since = Date.now()
    // With nothing carried it goes in a while, and at once if it says more
    // than asking takes, as what it asks for is kept meanwhile.
    const tick = setInterval(() => {
      if (carried > 0) return
      if (Date.now() - since > this._idle || (!phone && conn.rawBytesRead > ASKING)) conn.destroy()
    }, 1000)
    session.on('pair', (_first: boolean, token: Uint8Array, stream: any) => {
      carried++
      stream.on('close', () => {
        carried--
        since = Date.now()
      })
      this._met(b4a.toString(token, 'hex'), conn, phone, stream)
    })
    conn.on('close', () => {
      clearInterval(tick)
      this._conns.delete(conn)
    })
  }

  // Said for each end in turn as two are put together: without the phone at
  // either, both go.
  _met(token: string, conn: any, phone: boolean, stream: any): void {
    const first = this._meeting.get(token)
    if (first === undefined) {
      this._meeting.set(token, { conn, phone })
      return
    }
    this._meeting.delete(token)
    if (!phone && !first.phone) {
      first.conn.destroy()
      conn.destroy()
      return
    }
    this.carrying++
    this.emit('carrying', this.carrying)
    stream.on('close', () => {
      this.carrying--
      this.emit('carrying', this.carrying)
    })
  }
}

function noop() {}
