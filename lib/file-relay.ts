// Loads the web globals nostr-tools needs on Bare, before it's evaluated.
import 'anypath/nostr'
import b4a from 'b4a'
import crypto from 'hypercore-crypto'
import sodium from 'sodium-universal'
import * as pure from 'nostr-tools/pure'
import type { Event } from 'nostr-tools/pure'
import type { Socket } from 'anypath/nostr'
import { BLOCK } from './file-core.ts'

// Application data, the newest under a `d` tag kept (NIP-78), and asking for
// some to be deleted (NIP-09).
const KIND = 30078
const DELETE = 5
// A file is cut into pieces this long, sealed one by one. Both sides work out
// how many from its size, so this can't change. Sealed, one is well under the
// 64 KB most relays take.
export const PIECE = 2 * BLOCK
// The biggest file that goes this way: it lies on someone's own small server.
export const LARGEST = 25 * 1024 * 1024
// The longest line read from a relay, over any that holds a piece, and how many
// events may claim to be the same one.
const MAX = 70_000
const ALIKE = 3
// How long a relay may say nothing while it's asked for something.
const ANSWER = 45_000
// A relay saying one of these won't take it however often it's asked.
const FINAL = ['invalid:', 'blocked:', 'pow:', 'restricted:']

export function piecesOf(size: number): number {
  return Math.ceil(size / PIECE)
}

interface Asked {
  resolve: (value: any) => void
  reject: (err: Error) => void
  timer: ReturnType<typeof setTimeout>
  // What a question is for, and what it brought so far.
  wanted: string[]
  events: Event[]
}

interface Relay {
  socket: Socket
  asked: Map<string, Asked>
  off: () => void
}

interface Keys {
  sign: Uint8Array
  publicKey: string
  seal: Uint8Array
}

// Files left on a relay two people keep to (lib/only-relay.ts), until the other
// phone gets them. Which relay is for the app to say: nothing here chooses one.
//
// A file's pieces are sealed with its own key, which goes only in its offer,
// and signed by one made from that. So the relay sees sizes, and that one
// unknown key wrote them, but neither whose they are nor what they hold. Either
// of the two can take them down, and a relay drops them by itself at the date
// they carry (NIP-40), if it knows of that.
//
// The app opens each relay's WebSocket, attaches it, and closes it itself: it's
// the one NostrCarrier uses, which answers the relay when it asks who we are.
export default class FileRelay {
  now: () => number
  // Whether a relay serves us, as whoever answers for us there knows.
  up: (url: string) => boolean

  _relays: Map<string, Relay>
  _answer: number
  _name: string
  _subs: number

  constructor(opts: { up?: (url: string) => boolean; now?: () => number; answer?: number } = {}) {
    this.now = opts.now ?? Date.now
    this.up = opts.up ?? ((url) => this._relays.has(url))

    this._relays = new Map()
    this._answer = opts.answer ?? ANSWER
    // Others ask over the same socket.
    this._name = 'file-' + b4a.toString(crypto.randomBytes(6), 'hex') + '-'
    this._subs = 0
  }

  attach(url: string, socket: Socket): void {
    this.detach(url)
    const relay: Relay = { socket, asked: new Map(), off: () => {} }
    const ondata = (data: any) => this._ondata(relay, data)
    const onclose = () => this.detach(url)
    socket.on('data', ondata)
    socket.on('close', onclose)
    relay.off = () => {
      socket.off('data', ondata)
      socket.off('close', onclose)
    }
    this._relays.set(url, relay)
  }

  detach(url: string): void {
    const relay = this._relays.get(url)
    if (relay === undefined) return
    this._relays.delete(url)
    relay.off()
    for (const id of [...relay.asked.keys()]) settle(relay, id, new Error('RELAY_OFFLINE'))
  }

  // Leave a piece there until `until` (ms). Rejects with RELAY_REFUSED when it
  // won't have it, and anything else when it may later.
  async put(
    url: string,
    secret: string,
    index: number,
    data: Uint8Array,
    until: number
  ): Promise<void> {
    const keys = keysOf(secret)
    const event = pure.finalizeEvent(
      {
        kind: KIND,
        created_at: this._seconds(),
        tags: [
          ['d', String(index)],
          ['expiration', String(Math.floor(until / 1000))]
        ],
        content: b4a.toString(seal(keys.seal, index, data), 'base64')
      },
      keys.sign
    )
    await this._ask(url, event.id, ['EVENT', event])
  }

  // The pieces from `from` on, `count` at most: up to the first it hasn't got.
  async get(url: string, secret: string, from: number, count: number): Promise<Uint8Array[]> {
    const keys = keysOf(secret)
    const wanted = Array.from({ length: count }, (_, i) => String(from + i))
    const id = this._name + ++this._subs
    const filter = { kinds: [KIND], authors: [keys.publicKey], '#d': wanted }
    const events: Event[] = await this._ask(url, id, ['REQ', id, filter], wanted)
    this._write(url, ['CLOSE', id])

    const pieces: Uint8Array[] = []
    for (const index of wanted) {
      const piece = events
        .filter((e) => dOf(e) === index)
        .map((e) => open(keys.seal, Number(index), e.content))
        .find((data) => data !== null)
      if (piece === undefined) break
      pieces.push(piece!)
    }
    return pieces
  }

  // Take its pieces down. Rejects as `put` does.
  async drop(url: string, secret: string, count: number): Promise<void> {
    const { sign, publicKey } = keysOf(secret)
    const tags = Array.from({ length: count }, (_, i) => ['a', `${KIND}:${publicKey}:${i}`])
    for (let i = 0; i < tags.length; i += 100) {
      const some = [...tags.slice(i, i + 100), ['k', String(KIND)]]
      const event = { kind: DELETE, created_at: this._seconds(), tags: some, content: '' }
      const signed = pure.finalizeEvent(event, sign)
      await this._ask(url, signed.id, ['EVENT', signed])
    }
  }

  _seconds(): number {
    return Math.floor(this.now() / 1000)
  }

  _write(url: string, frame: unknown[]): void {
    this._relays.get(url)?.socket.write(JSON.stringify(frame))
  }

  _ask(url: string, id: string, frame: unknown[], wanted: string[] = []): Promise<any> {
    const relay = this._relays.get(url)
    if (relay === undefined) return Promise.reject(new Error('RELAY_OFFLINE'))
    return new Promise((resolve, reject) => {
      const timer = this._patient(relay, id)
      relay.asked.set(id, { resolve, reject, timer, wanted, events: [] })
      relay.socket.write(JSON.stringify(frame))
    })
  }

  _patient(relay: Relay, id: string): ReturnType<typeof setTimeout> {
    return setTimeout(() => settle(relay, id, new Error('RELAY_SILENT')), this._answer)
  }

  _ondata(relay: Relay, data: string | Uint8Array): void {
    if (relay.asked.size === 0 || data.length > MAX) return
    let frame: unknown
    try {
      frame = JSON.parse(typeof data === 'string' ? data : b4a.toString(data))
    } catch {
      return
    }
    if (!Array.isArray(frame)) return

    const [type, id, a, b] = frame
    const asked = relay.asked.get(id)
    if (asked === undefined) return
    if (type === 'EVENT') {
      if (!takes(asked, a)) return
      // Still sending, however slowly.
      clearTimeout(asked.timer)
      asked.timer = this._patient(relay, id)
      asked.events.push(a)
    } else if (type === 'EOSE') settle(relay, id, null)
    else if (type === 'CLOSED') settle(relay, id, new Error('RELAY_CLOSED'))
    else if (type === 'OK') {
      const reason = typeof b === 'string' ? b : ''
      const no = FINAL.some((prefix) => reason.startsWith(prefix))
      // It has a newer one of that piece: the same, by another clock.
      const has = reason.startsWith('duplicate:') || reason.startsWith('replaced:')
      if (a === true || has) settle(relay, id, null)
      else settle(relay, id, new Error(no ? 'RELAY_REFUSED' : 'RELAY_BUSY'))
    }
  }
}

function settle(relay: Relay, id: string, err: Error | null): void {
  const asked = relay.asked.get(id)!
  relay.asked.delete(id)
  clearTimeout(asked.timer)
  if (err === null) asked.resolve(asked.events)
  else asked.reject(err)
}

// Whether an event may be one that was asked for.
function takes({ wanted, events }: Asked, event: any): boolean {
  if (typeof event?.content !== 'string' || !Array.isArray(event.tags)) return false
  const name = dOf(event)
  if (!wanted.includes(name as string)) return false
  return events.filter((e) => dOf(e) === name).length < ALIKE
}

function dOf(event: Event): unknown {
  return event.tags.find((tag) => Array.isArray(tag) && tag[0] === 'd')?.[1]
}

// Both phones work these out, maybe on different versions, so how can't change.
function keysOf(secret: string): Keys {
  const key = (name: string) => crypto.hash([b4a.from(name), b4a.from(secret, 'hex')])
  const sign = key('ekho file relay sign')
  return { sign, publicKey: pure.getPublicKey(sign), seal: key('ekho file relay seal') }
}

// The key is one file's alone, and a piece never changes, so its place is all
// the nonce has to be.
function nonce(index: number): Uint8Array {
  const n = b4a.alloc(sodium.crypto_secretbox_NONCEBYTES)
  b4a.writeUInt32LE(n, index, 0)
  return n
}

function seal(key: Uint8Array, index: number, data: Uint8Array): Uint8Array {
  const box = b4a.alloc(data.byteLength + sodium.crypto_secretbox_MACBYTES)
  sodium.crypto_secretbox_easy(box, data, nonce(index), key)
  return box
}

// Null for what isn't that piece of that file.
function open(key: Uint8Array, index: number, content: string): Uint8Array | null {
  let box: Uint8Array
  try {
    box = b4a.from(content, 'base64')
  } catch {
    return null
  }
  if (box.byteLength <= sodium.crypto_secretbox_MACBYTES) return null
  const data = b4a.alloc(box.byteLength - sodium.crypto_secretbox_MACBYTES)
  return sodium.crypto_secretbox_open_easy(data, box, nonce(index), key) ? data : null
}
