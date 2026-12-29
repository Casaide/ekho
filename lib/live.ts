import EventEmitter from 'bare-events'
import Protomux from 'protomux'
import b4a from 'b4a'
import c from 'compact-encoding'

const PROTOCOL = 'ekho/live/1'

// What one message may be, and a whole state: more is refused unread.
const MESSAGE = 4 * 1024 * 1024
const STATE = 64 * 1024 * 1024

// A state goes in pieces of this many bytes.
const PIECE = 256 * 1024

// How many bytes may wait on a slow connection before what's to come is let go
// of, for a whole state once it's caught up.
const WAITING = 4 * 1024 * 1024

// What a linked device says once it follows a connection: how far its outbox
// goes, which the phone reads first, and where it starts, as what the phone did is
// cleared from it, and its key, hex; the version of each profile it has ('' for
// yours), and which chats it has, by their id, up to which message.
export interface Hello {
  outbox: number
  start?: number
  key?: string
  chats?: string
  since?: number
  profiles: Record<string, number>
}

// What a linked device is told, over one connection to it and kept nowhere: the
// chats as they are, then each change as it happens (lib/hub.ts). The same on
// both ends; the phone tells, the linked device says hello. An ekho too old for
// it never opens it, and a kind of message added later is passed over by this
// one.
//
// Events: open and close; hello (hello); state (state), only once all of it is
// here; entry (entry); have, once the other end has saved a state; behind, when
// a slow connection caught up after changes for it were let go of.
export default class Live extends EventEmitter {
  // The other end's swarm key, hex.
  key: string
  opened: boolean

  _channel: any
  _hello: any
  _size: any
  _piece: any
  _entry: any
  _have: any
  // A state on its way in: how big it is, and what's here of it.
  _wanted: number
  _got: number
  _pieces: Uint8Array[]
  // Bytes sent since the connection last had room.
  _waiting: number
  _behind: boolean

  // On the phone: once the other end opens one on this connection, whenever
  // that is, for ours to answer it.
  static await(conn: any, opening: () => void): void {
    Protomux.from(conn).pair({ protocol: PROTOCOL }, opening)
  }

  constructor(conn: any, key: string) {
    super()
    this.key = key
    this.opened = false

    this._wanted = 0
    this._got = 0
    this._pieces = []
    this._waiting = 0
    this._behind = false

    this._channel = Protomux.from(conn).createChannel({
      protocol: PROTOCOL,
      onopen: () => {
        this.opened = true
        this.emit('open')
      },
      onclose: () => {
        this.opened = false
        this._pieces = []
        this.emit('close')
      },
      ondrain: () => this._ondrain()
    })
    const message = (encoding: unknown, onmessage: (value: any) => void) =>
      this._channel.addMessage({ encoding, onmessage })
    this._hello = message(c.raw, (data) => this._heard('hello', data, hello))
    this._size = message(c.uint, (size: number) => this._onsize(size))
    this._piece = message(c.raw, (data) => this._onpiece(data))
    this._entry = message(c.raw, (data) => this._heard('entry', data, object))
    this._have = message(c.none, () => this.emit('have'))
    this._channel.open()
  }

  hello(hello: Hello): void {
    this._hello.send(bytes(hello))
  }

  // The whole state: whatever was let go of before is in it. False if it's more
  // than the other end takes.
  state(state: unknown): boolean {
    const data = bytes(state)
    if (data.byteLength > STATE) return false
    this._behind = false
    this._waiting = 0
    this._size.send(data.byteLength)
    for (let at = 0; at < data.byteLength; at += PIECE) {
      this._piece.send(data.subarray(at, at + PIECE))
    }
    return true
  }

  // An entry, as the bytes of its JSON.
  entry(data: Uint8Array): void {
    if (this._behind) return
    this._waiting = this._entry.send(data) ? 0 : this._waiting + data.byteLength
    this._behind = this._waiting > WAITING
  }

  have(): void {
    this._have.send()
  }

  close(): void {
    this._channel.close()
  }

  _ondrain(): void {
    this._waiting = 0
    if (!this._behind) return
    this._behind = false
    this.emit('behind')
  }

  _onsize(size: number): void {
    this._pieces = []
    this._got = 0
    this._wanted = size > STATE ? 0 : size
  }

  _onpiece(data: Uint8Array): void {
    if (this._wanted === 0) return
    // A copy, as it may be a view of all that came with it.
    this._pieces.push(b4a.from(data))
    this._got += data.byteLength
    if (this._got < this._wanted) return
    const whole = this._got === this._wanted ? b4a.concat(this._pieces) : null
    this._pieces = []
    this._wanted = 0
    if (whole !== null) this._heard('state', whole, object, STATE)
  }

  // From another device, so checked: what isn't what it should be is skipped.
  _heard(event: string, data: Uint8Array, check: (value: any) => boolean, most = MESSAGE): void {
    if (data.byteLength > most) return
    let value: unknown
    try {
      value = JSON.parse(b4a.toString(data))
    } catch {
      return
    }
    if (check(value)) this.emit(event, value)
  }
}

export function bytes(value: unknown): Uint8Array {
  return b4a.from(JSON.stringify(value))
}

function object(value: unknown): boolean {
  return typeof value === 'object' && value !== null
}

function hello(value: any): boolean {
  return (
    object(value) &&
    Number.isSafeInteger(value.outbox) &&
    (value.start === undefined ||
      (Number.isSafeInteger(value.start) && value.start <= value.outbox)) &&
    (value.since === undefined || Number.isSafeInteger(value.since)) &&
    object(value.profiles) &&
    Object.values(value.profiles).every(Number.isSafeInteger)
  )
}
