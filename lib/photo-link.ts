import EventEmitter from 'bare-events'
import Protomux from 'protomux'
import b4a from 'b4a'
import c from 'compact-encoding'
import { LARGE, SMALL } from './photos.ts'
import { MOST } from './voice.ts'

// What each kind goes over, and the most one of it takes: a phone too old for a
// kind never answers.
export const PHOTOS: Lent = {
  protocol: 'ekho/photos/1',
  most: ({ large }) => (large ? LARGE : SMALL).max
}
export const VOICES: Lent = { protocol: 'ekho/voices/1', most: () => MOST }

export interface Lent {
  protocol: string
  most: (which: Asked) => number
}

// A photo goes in pieces of this many bytes, each once the connection has room,
// so the messages that share it aren't held up.
const PIECE = 64 * 1024

// `<way>-<id>`, as Photos and Voices name them.
const KEY = /^(in|out)-[0-9a-f]{32}$/

// Which photo, and which of its two sizes; or which voice note.
export interface Asked {
  key: string
  large: boolean
}

const asked = {
  preencode(state: any, m: Asked) {
    c.string.preencode(state, m.key)
    c.bool.preencode(state, m.large)
  },
  encode(state: any, m: Asked) {
    c.string.encode(state, m.key)
    c.bool.encode(state, m.large)
  },
  decode(state: any): Asked {
    return { key: c.string.decode(state), large: c.bool.decode(state) }
  }
}

// The photos in chats, from the phone to a linked device, over one connection:
// it asks for each as it's shown, and the phone sends it once it has it. A
// phone too old for it never answers, and photos stay files there. Voice notes go
// the same way over a channel of their own (`VOICES`).
//
// Events: open and close; ask (asked), on the phone; photo (asked, data), on the
// linked device.
export default class PhotoLink extends EventEmitter {
  lent: Lent
  opened: boolean

  _channel: any
  _ask: any
  _start: any
  _piece: any
  // One on its way in, how big it is, and what's here of it.
  _coming: Asked | null
  _wanted: number
  _got: number
  _pieces: Uint8Array[]
  // Waits for room on the connection, or for its end.
  _room: (() => void) | null

  // On the phone: once the other end opens one on this connection.
  static await(conn: any, opening: () => void, lent: Lent = PHOTOS): void {
    Protomux.from(conn).pair({ protocol: lent.protocol }, opening)
  }

  constructor(conn: any, lent: Lent = PHOTOS) {
    super()
    this.lent = lent
    this.opened = false

    this._coming = null
    this._wanted = 0
    this._got = 0
    this._pieces = []
    this._room = null

    this._channel = Protomux.from(conn).createChannel({
      protocol: lent.protocol,
      onopen: () => {
        this.opened = true
        this.emit('open')
      },
      onclose: () => {
        this.opened = false
        this._pieces = []
        this._onroom()
        this.emit('close')
      },
      ondrain: () => this._onroom()
    })
    const message = (encoding: unknown, onmessage: (value: any) => void) =>
      this._channel.addMessage({ encoding, onmessage })
    this._ask = message(asked, (which: Asked) => {
      if (KEY.test(which.key)) this.emit('ask', which)
    })
    this._start = message(asked, (which: Asked) => this._onstart(which))
    this._piece = message(c.raw, (data: Uint8Array) => this._onpiece(data))
    this._channel.open()
  }

  ask(which: Asked): void {
    this._ask.send(which)
  }

  // One after another: the next once this is done. It ends with an empty piece.
  async send(which: Asked, data: Uint8Array): Promise<void> {
    this._start.send(which)
    for (let at = 0; at < data.byteLength && this.opened; at += PIECE) {
      if (!this._piece.send(data.subarray(at, at + PIECE))) await this._drained()
    }
    this._piece.send(b4a.alloc(0))
  }

  _drained(): Promise<void> {
    if (!this.opened) return Promise.resolve()
    return new Promise((resolve) => (this._room = resolve))
  }

  _onroom(): void {
    const room = this._room
    this._room = null
    room?.()
  }

  _onstart(which: Asked): void {
    this._coming = which
    this._wanted = this.lent.most(which)
    this._got = 0
    this._pieces = []
  }

  _onpiece(data: Uint8Array): void {
    const which = this._coming
    if (which === null) return
    this._got += data.byteLength
    // More than any is: none of it is kept.
    if (this._got > this._wanted) this._coming = null
    // A copy, as it may be a view of all that came with it.
    else if (data.byteLength > 0) return void this._pieces.push(b4a.from(data))
    const whole = b4a.concat(this._pieces)
    this._coming = null
    this._pieces = []
    if (this._got <= this._wanted) this.emit('photo', which, whole)
  }
}
