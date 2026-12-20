import EventEmitter from 'bare-events'
import b4a from 'b4a'
import c from 'compact-encoding'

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
// The most an encoded profile may be, checked before it's decoded.
export const FRAME = 12 * 1024
// A version further ahead of our clock than this is refused, so a wrong
// clock can't put someone's profile out of reach of their next change.
export const AHEAD = 24 * 60 * 60 * 1000

// No picture goes as an empty one.
const NONE = new Uint8Array(0)

function picture(data: Uint8Array): Uint8Array | null {
  return data.byteLength === 0 ? null : data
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
    (p.picture === null || (p.picture.byteLength <= PICTURE && jpeg(p.picture)))
  )
}

// A JPEG starts FF D8 FF.
function jpeg(data: Uint8Array): boolean {
  return data.byteLength > 3 && data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff
}

export interface ProfilesOptions {
  now?: () => number
}

// Your own profile and the newest one from each key that sent one. Kept by
// key, not by person: a friend's new phone starts fresh instead of being
// ignored for an older version. Which keys are whose is the contacts'.
//
// Events: mine (Profile) when yours changes, update (key) when theirs does.
export default class Profiles extends EventEmitter {
  mine: Profile | null
  now: () => number

  _theirs: Map<string, Profile>
  // The version of ours each key last said it holds.
  _held: Map<string, number>
  // The version of ours last handed to a relay for each key: done, as a
  // relay keeps it for them, unless they ask again.
  _sent: Map<string, number>

  constructor(opts: ProfilesOptions = {}) {
    super()
    this.mine = null
    this.now = opts.now ?? Date.now

    this._theirs = new Map()
    this._held = new Map()
    this._sent = new Map()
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

  // What a key said it holds of ours, last: lower than before when they
  // lost it, which asks for ours again.
  held(key: string, v: number): void {
    this._held.set(key, v)
  }

  // Whether a key is still behind on ours.
  behind(key: string): boolean {
    return this.mine !== null && (this._held.get(key) ?? 0) < this.mine.v
  }

  // Ours went to a relay for that key.
  sent(key: string, v: number): void {
    if (v > (this._sent.get(key) ?? 0)) this._sent.set(key, v)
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
      sent: [...this._sent]
    }
  }

  // Saved profiles. Ones that break a limit are left out.
  static from(json: ProfilesJSON, opts: ProfilesOptions = {}): Profiles {
    if (json.format !== 1) throw new Error('Profiles saved by a newer ekho')
    const profiles = new Profiles(opts)
    const mine = json.mine === null ? null : fromJSON(json.mine)
    if (mine !== null && valid(mine)) profiles.mine = mine
    for (const [key, saved] of json.theirs) {
      const p = fromJSON(saved)
      if (valid(p)) profiles._theirs.set(key, p)
    }
    for (const [key, v] of json.held) profiles._held.set(key, v)
    for (const [key, v] of json.sent) profiles._sent.set(key, v)
    return profiles
  }
}

interface SavedProfile {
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
}

function toJSON(p: Profile): SavedProfile {
  return { ...p, picture: p.picture === null ? null : b4a.toString(p.picture, 'base64') }
}

function fromJSON(p: SavedProfile): Profile {
  return { ...p, picture: p.picture === null ? null : b4a.from(p.picture, 'base64') }
}
