import EventEmitter from 'bare-events'
import b4a from 'b4a'
import c from 'compact-encoding'
import { jpegWithin } from './jpeg.ts'

// What someone shows their saved contacts: a name, a line about them and a
// small picture. `v` only goes up: the newest wins everywhere.
export interface Profile {
  v: number
  name: string
  about: string
  // A square JPEG, at most PICTURE bytes, or null for none.
  picture: Uint8Array | null
}

// The data type a profile goes as over carriers that carry data (Nostr),
// and the one that says which version of theirs we hold.
export const TYPE = 'ekho/profile/1'
export const HAVE = 'ekho/profile-have/1'

export const NAME = 64 // bytes
export const ABOUT = 140 // characters
export const PICTURE = 10 * 1024 // bytes
// Pictures are made this many pixels across.
export const PICTURE_SIZE = 160
// The most pixels across one may say it is: a few bytes can claim a size
// that takes hundreds of MB to draw.
export const PIXELS = 640
// The most an encoded profile may be, checked before it's decoded.
export const FRAME = 12 * 1024
// A version further ahead of our clock than this is refused, so a wrong
// clock can't put someone's profile out of reach of their next change.
export const AHEAD = 24 * 60 * 60 * 1000

// A room's picture is kept among the profiles, by its conversation's id: it
// shows, and reaches linked devices, as a person's does. Its line about it is
// the Nostr key of whoever set it.
const ROOM = 'room:'

export function roomKey(id: string): string {
  return ROOM + id
}

// A machine's picture, set by you, is kept the same way, by the key it signs
// with. It goes to your linked devices and backups, never to anyone else.
const MACHINE = 'machine:'

export function machineKey(key: string): string {
  return MACHINE + key
}

export function isMachineKey(key: string): boolean {
  return key.startsWith(MACHINE)
}

// An ntfy topic's too, by its URL: nothing can be shared through a topic, so
// its picture is yours alone, like a machine's.
const TOPIC = 'topic:'

export function topicKey(url: string): string {
  return TOPIC + url
}

// And one for a room you control, by its Master Control's key: yours alone.
const FLEET = 'fleet:'

export function fleetKey(key: string): string {
  return FLEET + key
}

// No picture goes as an empty one.
const NONE = new Uint8Array(0)

// Copied out, so the frame it came in isn't kept alive with it.
function picture(data: Uint8Array): Uint8Array | null {
  return data.byteLength === 0 ? null : b4a.from(data)
}

const wire = {
  preencode(state: any, p: Profile) {
    c.uint.preencode(state, p.v)
    c.string.preencode(state, p.name)
    c.string.preencode(state, p.about)
    c.buffer.preencode(state, p.picture ?? NONE)
  },
  encode(state: any, p: Profile) {
    c.uint.encode(state, p.v)
    c.string.encode(state, p.name)
    c.string.encode(state, p.about)
    c.buffer.encode(state, p.picture ?? NONE)
  },
  decode(state: any): Profile {
    return {
      v: c.uint.decode(state),
      name: c.string.decode(state),
      about: c.string.decode(state),
      picture: picture(c.buffer.decode(state))
    }
  }
}

export function encode(profile: Profile): Uint8Array {
  return c.encode(wire, profile)
}

// A profile someone sent, or null if it's too big, doesn't decode or breaks
// a limit. The size is checked on the raw bytes first.
export function decode(data: Uint8Array): Profile | null {
  if (data.byteLength > FRAME) return null
  let profile: Profile
  try {
    profile = c.decode(wire, data)
  } catch {
    return null
  }
  return valid(profile) ? profile : null
}

export function valid(p: Profile): boolean {
  return (
    Number.isSafeInteger(p.v) &&
    p.v > 0 &&
    b4a.byteLength(p.name) <= NAME &&
    [...p.about].length <= ABOUT &&
    plain(p.name) &&
    plain(p.about) &&
    (p.picture === null || isPicture(p.picture))
  )
}

// No control characters, and no marks that reverse the text around them,
// which could make "their name: …" read as something else.
function plain(value: string): boolean {
  return !/[\u0000-\u001f\u007f-\u009f\u200e\u200f\u202a-\u202e\u2066-\u2069]/.test(value)
}

// A JPEG small enough to keep, and to draw.
export function isPicture(data: Uint8Array): boolean {
  return data.byteLength <= PICTURE && jpegWithin(data, PIXELS)
}

function same(a: Uint8Array | null, b: Uint8Array | null): boolean {
  return a === b || (a !== null && b !== null && b4a.equals(a, b))
}

export interface ProfilesOptions {
  now?: () => number
}

// Your own profile and the newest one from each key that sent one. Kept by
// key, not by person: a friend's new phone starts fresh instead of being
// ignored for an older version. Which keys are whose is the contacts'.
//
// Events: mine (Profile) when yours changes, update (key) when theirs does,
// change when anything else to save does.
export default class Profiles extends EventEmitter {
  mine: Profile | null
  now: () => number

  _theirs: Map<string, Profile>
  // The version of ours each key last said it holds.
  _held: Map<string, number>
  // The version of ours last handed to a relay for each key: done, as a
  // relay keeps it for them, unless they ask again.
  _sent: Map<string, number>
  // When each key last said what it holds, by its own clock: relays replay
  // old answers in any order, so only a newer one counts.
  _heard: Map<string, number>
  // Our own clock for saying what we hold: it only goes up.
  _said: number
  // The version of each written to our own devices' feed, ours under '',
  // and which feed that is: a different one has none of them.
  _fed: Map<string, number>
  _feed: string | null

  constructor(opts: ProfilesOptions = {}) {
    super()
    this.mine = null
    this.now = opts.now ?? Date.now

    this._theirs = new Map()
    this._held = new Map()
    this._sent = new Map()
    this._heard = new Map()
    this._said = 0
    this._fed = new Map()
    this._feed = null
  }

  // Change yours. Its version is the time, or one more than the last if
  // that's higher, so it never goes back, even after losing the saved one.
  set(profile: Omit<Profile, 'v'>): Profile {
    const v = Math.max((this.mine?.v ?? 0) + 1, this.now())
    this.mine = { v, ...profile }
    this.emit('mine', this.mine)
    return this.mine
  }

  // Theirs, if newer than what we hold from that key and not from the
  // future. Whether the key is theirs is the caller's to have checked.
  accept(key: string, profile: Profile): boolean {
    if (profile.v <= this.version(key) || profile.v > this.now() + AHEAD) return false
    this._theirs.set(key, profile)
    this.emit('update', key)
    return true
  }

  // A room's picture as it is now, set by `by` at `at`, or none. Newer than
  // the one before whatever its date: the room says which is right.
  room(key: string, picture: Uint8Array | null, by: string, at: number): void {
    const before = this._theirs.get(key)
    if (before === undefined && picture === null) return
    if (before !== undefined && before.about === by && same(before.picture, picture)) return
    const v = Math.max(at, (before?.v ?? 0) + 1)
    this._theirs.set(key, { v, name: '', about: by, picture })
    this.emit('update', key)
  }

  // The picture you give a machine or a topic (its key here), or none.
  give(key: string, picture: Uint8Array | null): void {
    this.room(key, picture, '', this.now())
  }

  // The rooms with a picture here, or that had one, by conversation id.
  rooms(): string[] {
    const keys = [...this._theirs.keys()].filter((key) => key.startsWith(ROOM))
    return keys.map((key) => key.slice(ROOM.length))
  }

  // Forget every room's, as when the rooms are another device's from now on.
  leaveRooms(): void {
    this._leave((key) => key.startsWith(ROOM))
  }

  // Forget the pictures given to machines, topics and rooms you control here, as when linking:
  // the phone's count from now on, older ones and none at all too.
  leaveGiven(): void {
    this._leave((key) => [MACHINE, TOPIC, FLEET].some((kind) => key.startsWith(kind)))
  }

  _leave(which: (key: string) => boolean): void {
    for (const key of [...this._theirs.keys()].filter(which)) {
      this._theirs.delete(key)
      this._fed.delete(key)
      this.emit('update', key)
    }
  }

  get(key: string): Profile | null {
    return this._theirs.get(key) ?? null
  }

  // The version we hold from that key, 0 for none.
  version(key: string): number {
    return this._theirs.get(key)?.v ?? 0
  }

  // The newest of a person's keys.
  of(keys: string[]): Profile | null {
    let newest: Profile | null = null
    for (const key of keys) {
      const p = this._theirs.get(key)
      if (p !== undefined && (newest === null || p.v > newest.v)) newest = p
    }
    return newest
  }

  // What a key said it holds of ours, at `at` by its clock: lower than
  // before when they lost it, which asks for ours again. An answer older
  // than the last one heard from that key is a replay, and ignored: false.
  held(key: string, v: number, at = Infinity): boolean {
    if (at !== Infinity) {
      if (at <= (this._heard.get(key) ?? 0)) return false
      this._heard.set(key, at)
    }
    this._held.set(key, v)
    this.emit('change')
    return true
  }

  // When we say what we hold now, by our clock: never twice the same.
  said(): number {
    this._said = Math.max(this._said + 1, this.now())
    return this._said
  }

  // Whether a key is still behind on ours.
  behind(key: string): boolean {
    return this.mine !== null && (this._held.get(key) ?? 0) < this.mine.v
  }

  // Ours went to a relay for that key.
  sent(key: string, v: number): void {
    if (v > (this._sent.get(key) ?? 0)) this._sent.set(key, v)
    this.emit('change')
  }

  // What was sent to a key may never be read: due again, if they haven't
  // said they hold it.
  missed(key: string): void {
    this._sent.delete(key)
  }

  // Forget every key but these, and the rooms': a contact removed takes
  // their profile and what we knew of them with them.
  keep(keys: Set<string>): void {
    let changed = false
    for (const map of [this._theirs, this._held, this._sent, this._heard, this._fed]) {
      for (const key of map.keys()) {
        if (keys.has(key) || key.startsWith(ROOM)) continue
        if (map === this._fed && key === '') continue
        map.delete(key)
        changed = true
      }
    }
    if (changed) this.emit('change')
  }

  // Written from now on to the feed with this key (hex): if it isn't the
  // one written to before, it has none of them.
  feed(key: string): void {
    if (key === this._feed) return
    this._feed = key
    this._fed.clear()
    this.emit('change')
  }

  // What's newer than our own devices' feed has: ours (key null) and each
  // key's, for the phone to write there.
  unfed(): { key: string | null; profile: Profile }[] {
    const unfed: { key: string | null; profile: Profile }[] = []
    if (this.mine !== null && this.mine.v > (this._fed.get('') ?? 0)) {
      unfed.push({ key: null, profile: this.mine })
    }
    for (const [key, profile] of this._theirs) {
      if (profile.v > (this._fed.get(key) ?? 0)) unfed.push({ key, profile })
    }
    return unfed
  }

  // Ours (key null) and every key's.
  all(): { key: string | null; profile: Profile }[] {
    const all: { key: string | null; profile: Profile }[] = []
    if (this.mine !== null) all.push({ key: null, profile: this.mine })
    for (const [key, profile] of this._theirs) all.push({ key, profile })
    return all
  }

  // Written to our own devices' feed.
  fed(key: string | null, v: number): void {
    if (v <= (this._fed.get(key ?? '') ?? 0)) return
    this._fed.set(key ?? '', v)
    this.emit('change')
  }

  // From the phone's feed, on a device linked to it: ours (key null) or a
  // contact's, if newer than what's here.
  mirror(key: string | null, profile: Profile): boolean {
    if (key !== null) return this.accept(key, profile)
    if (profile.v <= (this.mine?.v ?? 0)) return false
    this.mine = profile
    this.emit('mine', profile)
    return true
  }

  // Whether ours is still to go to that key: behind, and not sent yet.
  due(key: string): boolean {
    return this.behind(key) && (this._sent.get(key) ?? 0) < this.mine!.v
  }

  toJSON(): ProfilesJSON {
    return {
      format: 1,
      mine: this.mine === null ? null : toJSON(this.mine),
      theirs: [...this._theirs].map(([key, p]) => [key, toJSON(p)]),
      held: [...this._held],
      sent: [...this._sent],
      heard: [...this._heard],
      said: this._said,
      fed: [...this._fed],
      feed: this._feed
    }
  }

  // Saved profiles. Ones that break a limit are left out.
  static from(json: ProfilesJSON, opts: ProfilesOptions = {}): Profiles {
    if (json.format !== 1) throw new NewerError()
    const profiles = new Profiles(opts)
    const mine = json.mine === null ? null : fromJSON(json.mine)
    if (mine !== null && valid(mine)) profiles.mine = mine
    for (const [key, saved] of json.theirs) {
      const p = fromJSON(saved)
      if (valid(p)) profiles._theirs.set(key, p)
    }
    for (const [key, v] of json.held) profiles._held.set(key, v)
    for (const [key, v] of json.sent) profiles._sent.set(key, v)
    for (const [key, at] of json.heard ?? []) profiles._heard.set(key, at)
    profiles._said = json.said ?? 0
    for (const [key, v] of json.fed ?? []) profiles._fed.set(key, v)
    profiles._feed = json.feed ?? null
    return profiles
  }
}

export interface SavedProfile {
  v: number
  name: string
  about: string
  picture: string | null
}

export interface ProfilesJSON {
  format: 1
  mine: SavedProfile | null
  theirs: [string, SavedProfile][]
  held: [string, number][]
  sent: [string, number][]
  // Not in files saved before replays were guarded against.
  heard?: [string, number][]
  said?: number
  // Not in files saved before profiles went to linked devices.
  fed?: [string, number][]
  feed?: string | null
}

export function toJSON(p: Profile): SavedProfile {
  return { ...p, picture: p.picture === null ? null : b4a.toString(p.picture, 'base64') }
}

export function fromJSON(p: SavedProfile): Profile {
  return { ...p, picture: p.picture === null ? null : b4a.from(p.picture, 'base64') }
}

// Saved by a newer ekho: kept as it is, with profiles off, rather than
// replaced by an older format.
export class NewerError extends Error {
  constructor() {
    super('Profiles saved by a newer ekho')
  }
}
