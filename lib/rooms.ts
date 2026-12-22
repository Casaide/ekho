import EventEmitter from 'bare-events'
import b4a from 'b4a'
import Rooms, { label } from 'anypath/rooms'
import RoomRelays from 'anypath/rooms/nostr'
import RoomLinks from 'anypath/rooms/link'
import { NewerError, PICTURE, roomKey, jpeg } from './profiles.ts'
import type Profiles from './profiles.ts'

// The slot a room's picture is in: a square JPEG, or empty for none.
const SLOT = 'picture'

// What everyone in a private radio channel shares over the internet or
// Bluetooth, found through the channel itself: its name and its key give a
// secret, the same for all of them and nobody else. The radio's key can't be
// worked out from it, and only it is kept.
export function roomSecret(name: string, psk: Uint8Array): Uint8Array {
  return label(psk, 'ekho room ' + name)
}

export interface SharingJSON {
  format: 1
  secrets: [string, string][]
  rooms: Record<string, unknown[]>
}

// The rooms you're in, by conversation id, and what's shared in them: for
// now the room's picture, which anyone in it can set and the newest wins
// (anypath's Rooms). It goes over the relays your messages use and to phones
// close by; what comes is kept among the profiles, which show it and take it
// to linked devices.
//
// Events: change, when there's something to save.
export default class Sharing extends EventEmitter {
  rooms: Rooms
  relays: RoomRelays
  links: RoomLinks

  _profiles: Profiles
  _secrets: Map<string, Uint8Array>

  // `author`: your Nostr secret key, which signs what you share. Saved by a
  // newer ekho, it throws.
  constructor(
    profiles: Profiles,
    author: Uint8Array,
    opts: { saved?: SharingJSON | null; now?: () => number } = {}
  ) {
    super()

    const saved = opts.saved ?? null
    if (saved !== null && saved.format !== 1) throw new NewerError()

    this.rooms = new Rooms(author, {
      shared: [SLOT],
      now: opts.now,
      state: (saved?.rooms ?? {}) as never
    })
    this.relays = new RoomRelays(this.rooms, { now: opts.now })
    this.links = new RoomLinks(this.rooms, (id) => this._secrets.get(id)!)

    this._profiles = profiles
    this._secrets = new Map()

    this.rooms.on('record', (id) => this._show(id as string))
    this.rooms.on('change', () => this.emit('change'))

    for (const [id, secret] of saved?.secrets ?? []) this._follow(id, b4a.from(secret, 'hex'))
  }

  // The private channels the radio has now, each conversation's id with its
  // secret: a room no longer among them is left. One whose key changed is a
  // new room, and a picture you set goes along to it.
  set(rooms: [string, Uint8Array][]): void {
    const wanted = new Map<string, Uint8Array>()
    // Two channels alike are one room.
    const seen = new Set<string>()
    for (const [id, secret] of rooms) {
      const hex = b4a.toString(secret, 'hex')
      if (!seen.has(hex)) wanted.set(id, secret)
      seen.add(hex)
    }

    const mine = new Map<string, Uint8Array>()
    // Under another conversation now, with all that was in them.
    const moved = new Map<string, unknown[]>()
    for (const [id, secret] of [...this._secrets]) {
      const now = wanted.get(id)
      if (now !== undefined && b4a.equals(now, secret)) continue
      const held = this.rooms.get(id, SLOT, { shared: true })
      if (held?.author === this.rooms.publicKey) mine.set(id, held.data)
      moved.set(b4a.toString(secret, 'hex'), this.rooms.events(id))
      this.rooms.unfollow(id)
      this._secrets.delete(id)
      this._show(id)
    }
    for (const [id, secret] of wanted) {
      if (this._secrets.has(id)) continue
      this._follow(id, secret)
      for (const event of moved.get(b4a.toString(secret, 'hex')) ?? []) this.rooms.take(event)
      const picture = mine.get(id)
      if (picture !== undefined && this.rooms.get(id, SLOT, { shared: true }) === null) {
        this.rooms.put(id, SLOT, picture, { shared: true })
      }
    }
    this.emit('change')
  }

  // Leave every room, as on becoming a linked device: pictures shown now
  // stay, as the phone brings its own.
  close(): void {
    for (const id of this.rooms.followed()) this.rooms.unfollow(id)
    this._secrets.clear()
  }

  // Whether what's set in this conversation is shared with everyone in it.
  has(id: string): boolean {
    return this._secrets.has(id)
  }

  // The room's picture for everyone in it, or none.
  setPicture(id: string, picture: Uint8Array | null): void {
    this.rooms.put(id, SLOT, picture ?? new Uint8Array(0), { shared: true })
  }

  toJSON(): SharingJSON {
    return {
      format: 1,
      secrets: [...this._secrets].map(([id, secret]) => [id, b4a.toString(secret, 'hex')]),
      rooms: this.rooms.toJSON() as never
    }
  }

  _follow(id: string, secret: Uint8Array): void {
    this._secrets.set(id, secret)
    this.rooms.follow(id, secret)
    this._show(id)
  }

  // Anyone in the room can send anything: only a picture as ekho makes them
  // is shown.
  _show(id: string): void {
    const held = this.rooms.get(id, SLOT, { shared: true })
    const picture =
      held !== null && held.data.byteLength <= PICTURE && jpeg(held.data) ? held.data : null
    this._profiles.room(roomKey(id), picture, held?.author ?? '', (held?.at ?? 0) * 1000)
  }
}
