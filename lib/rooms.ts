import EventEmitter from 'bare-events'
import b4a from 'b4a'
import Rooms, { label } from 'anypath/rooms'
import RoomRelays from 'anypath/rooms/nostr'
import RoomLinks from 'anypath/rooms/link'
import { NewerError, decode, encode, isPicture, roomKey } from './profiles.ts'
import type Profiles from './profiles.ts'
import type { Profile } from './profiles.ts'

// The slot a room's picture is in: a square JPEG, or empty for none.
const SLOT = 'picture'
// The slot each person's card is in: their name and picture, or empty once
// they stop showing them.
const CARD = 'card'
const DAY = 24 * 60 * 60 * 1000
// A card is put again this often, as others can push it out, and one not put
// for this long is someone gone, or their old phone.
const AGAIN = 7 * DAY
const GONE = 60 * DAY

// Someone in a private channel who uses ekho, as their card says. It proves
// they have the channel's key and this Nostr key, not who they are.
export interface Member {
  // Their Nostr key, hex.
  key: string
  name: string
  picture: Uint8Array | null
  // When they last put it, in ms.
  at: number
}

// What everyone in a private radio channel shares over the internet or
// Bluetooth, found through the channel itself: its name and its key give a
// secret, the same for all of them and nobody else. The radio's key can't be
// worked out from it, and only it is kept.
export function roomSecret(name: string, psk: Uint8Array): Uint8Array {
  return label(psk, 'ekho room ' + name)
}

// The people with a channel's key, whatever they call it: where you don't show
// your name holds through a new name for it.
export function roomGroup(psk: Uint8Array): string {
  return b4a.toString(label(psk, 'ekho room people'), 'hex')
}

// A conversation's id, its room's secret, and its people (`roomGroup`).
export type Room = [id: string, secret: Uint8Array, group: string]

export interface SharingJSON {
  format: 1
  // The group isn't in files saved before there were cards.
  secrets: [id: string, secret: string, group?: string][]
  rooms: Record<string, unknown[]>
  // The conversations, and groups, where you don't show your name and picture. Not in
  // files saved before there were cards.
  hidden?: string[]
}

const NONE = new Uint8Array(0)

// Your name and picture, without the line about you, which is for people you
// saved. Nothing if you have neither.
function card(mine: Profile | null): Uint8Array {
  if (mine === null || (mine.name === '' && mine.picture === null)) return NONE
  return encode({ v: mine.v, name: mine.name, about: '', picture: mine.picture })
}

// The rooms you're in, by conversation id, and what's shared in them
// (anypath's Rooms): the room's picture, which anyone in it can set and the
// newest wins, and each person's card, your name and picture unless you turn
// that off there. It goes over the relays your messages use and to phones
// close by. The room's picture is kept among the profiles, which show it and
// take it to linked devices.
//
// Events: change, when there's something to save; members (id), when
// someone's card came, changed or went.
export default class Sharing extends EventEmitter {
  rooms: Rooms
  relays: RoomRelays
  links: RoomLinks

  _profiles: Profiles
  _secrets: Map<string, Uint8Array>
  _groups: Map<string, string>
  _hidden: Set<string>
  // What each room's cards say, until one changes.
  _members: Map<string, Member[]>
  _now: () => number

  // `author`: your Nostr secret key, which signs what you share. Saved by a
  // newer ekho, it throws.
  constructor(
    profiles: Profiles,
    author: Uint8Array,
    opts: { saved?: SharingJSON | null; now?: () => number } = {}
  ) {
    super()

    const saved = opts.saved ?? null
    if (saved !== null && saved.format !== 1) {
      throw saved.format > 1 ? new NewerError() : new Error('Not saved rooms')
    }

    this.rooms = new Rooms(author, {
      shared: [SLOT],
      own: [CARD],
      now: opts.now,
      state: (saved?.rooms ?? {}) as never
    })
    this.relays = new RoomRelays(this.rooms, { now: opts.now })
    this.links = new RoomLinks(this.rooms, (id) => this._secrets.get(id)!)

    this._profiles = profiles
    this._secrets = new Map()
    this._groups = new Map()
    this._hidden = new Set(saved?.hidden)
    this._members = new Map()
    this._now = opts.now ?? Date.now

    this.rooms.on('record', (id, record) => {
      if ((record as { slot: string }).slot === CARD) this._changed(id as string)
      else this._show(id as string)
    })
    this.rooms.on('change', () => this.emit('change'))

    for (const [id, secret, group] of saved?.secrets ?? []) {
      if (group !== undefined) this._groups.set(id, group)
      this._follow(id, b4a.from(secret, 'hex'))
    }
    profiles.on('mine', () => this.refresh())
  }

  // The private channels the radio has now, each conversation's id with its
  // secret: a room no longer among them is left, and its picture with it. One
  // whose key changed is a new room, which starts with none: the same
  // conversation can be another group's now.
  set(rooms: Room[]): void {
    const wanted = new Map<string, Uint8Array>()
    // Two channels alike are one room.
    const seen = new Set<string>()
    const groups = new Map<string, string>()
    for (const [id, secret, group] of rooms) {
      const hex = b4a.toString(secret, 'hex')
      if (!seen.has(hex)) wanted.set(id, secret)
      seen.add(hex)
      groups.set(id, group)
      // Hidden by either: the same conversation with a new key, or the same
      // people under a new name.
      if (this._hidden.has(id) || this._hidden.has(group)) this._hidden.add(id).add(group)
    }
    // Renamed: the group holds it from here, not the name it had.
    for (const [id, group] of this._groups) {
      if (!groups.has(id) && [...groups.values()].includes(group)) this._hidden.delete(id)
    }
    this._groups = groups

    // The same room under another conversation keeps what was in it.
    const moved = new Map<string, unknown[]>()
    const authors = new Set<string>()
    for (const [id, secret] of [...this._secrets]) {
      const now = wanted.get(id)
      if (now !== undefined && b4a.equals(now, secret)) continue
      moved.set(b4a.toString(secret, 'hex'), this.rooms.events(id))
      for (const r of this.rooms.records(id)) if (r.slot === CARD) authors.add(r.author)
      this._members.delete(id)
      this.rooms.unfollow(id)
      this._secrets.delete(id)
    }
    // Pictures of rooms not known here too, as when what was saved is lost.
    for (const id of this._profiles.rooms()) if (!this.has(id)) this._show(id)
    for (const [id, secret] of wanted) {
      if (this.has(id)) continue
      const hex = b4a.toString(secret, 'hex')
      this._follow(id, secret)
      for (const event of moved.get(hex) ?? []) this.rooms.take(event)
    }
    this.refresh()
    if (authors.size > 0) this.emit('left', [...authors])
    this.emit('change')
  }

  // Leave every room, as on becoming a linked device or stopping: whatever
  // pictures it shows from then on are the phone's, or its own radio's.
  close(): void {
    for (const id of this.rooms.followed()) this.rooms.unfollow(id)
    this._secrets.clear()
    this._groups.clear()
    this._members.clear()
    this._profiles.leaveRooms()
    this.emit('change')
  }

  // Whether what's set in this conversation is shared with everyone in it.
  has(id: string): boolean {
    return this._secrets.has(id)
  }

  // The room's picture for everyone in it, or none.
  setPicture(id: string, picture: Uint8Array | null): void {
    this.rooms.put(id, SLOT, picture ?? NONE, { shared: true })
  }

  // Whether people in this room see your name and picture. It's kept by
  // conversation and by who's in it, so neither a new key nor a new name for
  // the channel shows you again.
  shows(id: string): boolean {
    return !this._hidden.has(id)
  }

  show(id: string, on: boolean): void {
    const group = this._groups.get(id)
    // Every conversation with the same people goes together.
    const same = [...this._groups].filter(([, g]) => g === group).map(([other]) => other)
    for (const key of group === undefined ? [id] : [id, group, ...same]) {
      if (on) this._hidden.delete(key)
      else this._hidden.add(key)
    }
    this.refresh()
    this.emit('change')
  }

  // Your card as it should be in each room: new when your profile is, gone
  // where you don't show it, and put again now and then. Costs nothing when
  // there's nothing to do.
  refresh(): void {
    for (const id of this.rooms.followed()) this._card(id)
  }

  // Whether someone sees your name in a room you share, and so lets you in; null
  // for someone in none of them.
  seen(key: string): boolean | null {
    const shared = this.rooms.followed().filter((id: string) => {
      return this.members(id).some((m) => m.key === key)
    })
    if (shared.length === 0) return null
    return shared.some((id: string) => (this.rooms.get(id, CARD)?.data.byteLength ?? 0) > 0)
  }

  // Everyone's keys, in all of them.
  everyone(): string[] {
    return this.rooms.followed().flatMap((id: string) => this.members(id).map((m) => m.key))
  }

  // Who else in a room uses ekho and shows it, by name.
  members(id: string): Member[] {
    let members = this._members.get(id)
    if (members === undefined) {
      members = this.rooms.records(id).flatMap((r) => {
        if (r.slot !== CARD || r.author === this.rooms.publicKey) return []
        const card = decode(r.data)
        if (card === null) return []
        return [{ key: r.author, name: card.name, picture: card.picture, at: r.at * 1000 }]
      })
      members.sort((a, b) => a.name.localeCompare(b.name) || (a.key < b.key ? -1 : 1))
      this._members.set(id, members)
    }
    return members.filter((m) => m.at > this._now() - GONE)
  }

  // Someone by their Nostr key and a room you share, as their newest card
  // says; null for anyone in none of them.
  member(key: string): { member: Member; id: string } | null {
    let found: { member: Member; id: string } | null = null
    for (const id of this.rooms.followed()) {
      const member = this.members(id).find((m) => m.key === key)
      if (member !== undefined && (found === null || member.at > found.member.at)) {
        found = { member, id }
      }
    }
    return found
  }

  toJSON(): SharingJSON {
    return {
      format: 1,
      secrets: [...this._secrets].map(([id, secret]) => {
        const group = this._groups.get(id)
        const hex = b4a.toString(secret, 'hex')
        return group === undefined ? [id, hex] : [id, hex, group]
      }),
      rooms: this.rooms.toJSON() as never,
      hidden: [...this._hidden]
    }
  }

  _follow(id: string, secret: Uint8Array): void {
    this._secrets.set(id, secret)
    this.rooms.follow(id, secret)
    this._show(id)
  }

  _changed(id: string): void {
    this._members.delete(id)
    this.emit('members', id)
  }

  _card(id: string): void {
    if (!this.has(id)) return
    const data = this.shows(id) ? card(this._profiles.mine) : NONE
    const held = this.rooms.get(id, CARD)
    if (held === null && data.byteLength === 0) return
    if (held !== null && b4a.equals(held.data, data)) {
      if (data.byteLength === 0 || held.at * 1000 > this._now() - AGAIN) return
    }
    this.rooms.put(id, CARD, data)
  }

  // Anyone in the room can send anything: only a picture as ekho makes them
  // is shown.
  _show(id: string): void {
    const held = this.rooms.get(id, SLOT, { shared: true })
    const picture = held !== null && isPicture(held.data) ? held.data : null
    this._profiles.room(roomKey(id), picture, held?.author ?? '', (held?.at ?? 0) * 1000)
  }
}
