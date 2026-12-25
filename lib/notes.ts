import EventEmitter from 'bare-events'
import b4a from 'b4a'
import sodium from 'sodium-universal'
import Rooms, { label } from 'anypath/rooms'
import type { RoomRecord, RoomsState } from 'anypath/rooms'
import RoomRelays from 'anypath/rooms/nostr'
import type { RelaysState, Socket } from 'anypath/rooms/nostr'

// The most a note may be, in bytes: it goes in one record, with room to spare.
export const LONGEST = 8000
// How many there may be, with those deleted, as what says so is kept too.
export const MOST = 20_000

const ROOM = 'notes'

export interface Note {
  id: string
  text: string
  // When it was written, and last changed (null if never), in ms.
  at: number
  edited: number | null
  // Whose message it was, in words, for one saved from a chat.
  from?: string
}

// The key secrets are locked to (lib/secrets.ts), in hex: `public` locks, and
// its other half opens, itself locked by this phone as `sealed` under the
// phone's key `name`. Only in a backup, and on a phone just restored, is it
// there as it is: `open`.
export interface Vault {
  public: string
  name: string | null
  sealed: string | null
  open: string | null
  // Whether a backup holds it.
  backed: boolean
}

// What a record holds, beside a note's: a secret's (lib/secrets.ts).
export interface Body {
  id: string
  at: number
  edited: number | null
  [field: string]: unknown
}

export interface NotesJSON {
  format: 1
  secret: string
  // The relay they're copied to; null for none.
  relay: string | null
  // Whether a backup holds the secret, and the relay the last one names.
  backed: boolean
  named: string | null
  // Come from a backup that names no relay, though they may be on one.
  astray: boolean
  rooms: RoomsState
  relays: RelaysState
  vault: Vault | null
}

// What `state` is in a backup: from then on there is one. What the relay
// holds is asked for again, as a restored phone may be far behind.
//
// `open`: the key that opens the secrets, or null if there is none to give.
export function backedUp(saved: NotesJSON, open: string | null = null): NotesJSON {
  const { relay } = saved
  const vault =
    // One this ekho can't read goes as it is.
    !isVault(saved.vault)
      ? saved.vault
      : { ...saved.vault, name: null, sealed: null, open, backed: open !== null }
  return { ...saved, vault, backed: true, named: relay, astray: relay === null, relays: {} }
}

// Notes to yourself: nobody else has the key, which only a backup of ekho
// takes off this phone. Each is a record of a room with nobody else in it
// (anypath's Rooms), so the newest change wins and a deleted one stays
// deleted, whichever way it comes back.
//
// They can be copied to one relay, sealed, under a key made for them alone:
// it sees how many there are, how big and when they changed, and that they come
// over the same connection as your messages, never what they say.
//
// Events: change, when a note is added, changed or taken away; update, when
// what the relay holds is known better. Both are something to save.
export default class Notes extends EventEmitter {
  now: () => number
  relay: string | null
  backed: boolean
  named: string | null
  astray: boolean
  vault: Vault | null

  // What a newer ekho saved beside what this one knows, kept for it.
  _more: object
  _secret: Uint8Array
  _rooms: Rooms
  _relays: RoomRelays
  _socket: Socket | null
  // By date, until one changes.
  _bodies: Body[] | null
  _list: Note[] | null
  _waiting: number | null

  // `saved`: what `toJSON` gave. Without it a new secret is made: save it at
  // once. Saved by a newer ekho, it throws.
  constructor(opts: { saved?: NotesJSON | null; now?: () => number } = {}) {
    super()

    const saved = opts.saved ?? null
    if (saved !== null && saved.format !== 1) {
      throw new Error(saved.format > 1 ? 'saved by a newer ekho' : 'not saved notes')
    }

    this.now = opts.now ?? Date.now
    this.relay = saved?.relay ?? null
    this.backed = saved?.backed ?? false
    this.named = saved?.named ?? null
    this.astray = saved?.astray ?? false
    this.vault = isVault(saved?.vault) ? saved!.vault : null

    if (saved !== null && !/^[0-9a-f]{64}$/.test(saved.secret)) throw new Error('not saved notes')
    const { rooms: _rooms, relays: _relays, ...more } = saved ?? ({} as NotesJSON)
    this._more = more
    this._secret = saved === null ? random(32) : b4a.from(saved.secret, 'hex')
    // Only ever what this wrote itself, so not checked again at each start.
    this._rooms = new Rooms(label(this._secret, 'ekho notes author'), {
      now: this.now,
      most: MOST,
      each: MOST,
      trusted: true,
      // A phone that starts with its clock behind must undo nothing.
      steady: true,
      state: saved?.rooms ?? {}
    })
    this._rooms.follow(ROOM, this._secret)
    this._relays = this._copying(saved?.relays ?? {})
    this._socket = null
    this._bodies = null
    this._list = null
    this._waiting = null

    this._rooms.on('change', () => {
      this._bodies = null
      this._list = null
      this._waiting = null
      this.emit('change')
    })
  }

  toJSON(): NotesJSON {
    return {
      ...this._more,
      format: 1,
      secret: b4a.toString(this._secret, 'hex'),
      relay: this.relay,
      backed: this.backed,
      named: this.named,
      astray: this.astray,
      rooms: this._rooms.toJSON(),
      relays: this._relays.toJSON(),
      // One we can't read stays as it was.
      vault: this.vault ?? (this._more as NotesJSON).vault ?? null
    }
  }

  // Every note, the oldest first.
  list(): Note[] {
    this._list ??= this.bodies().filter(
      (body): body is Body & Note => typeof body.text === 'string'
    )
    return this._list
  }

  // Notes and secrets alike, the oldest first.
  bodies(): Body[] {
    this._bodies ??= this._rooms
      .records(ROOM)
      .map(read)
      .filter((body) => body !== null)
      .sort((a, b) => a.at - b.at)
    return this._bodies
  }

  get(id: string): Note | null {
    return this.list().find((note) => note.id === id) ?? null
  }

  // Those with every word of `words` in them.
  find(words: string): Note[] {
    const wanted = words.toLowerCase().split(/\s+/).filter(Boolean)
    return this.list().filter((note) => {
      const text = note.text.toLowerCase()
      return wanted.every((word) => text.includes(word))
    })
  }

  // No more fit: the oldest would make way for a new one, and none is lost.
  get full(): boolean {
    return this._rooms.records(ROOM).length >= MOST
  }

  // `from`: whose message it was, if it's one saved from a chat.
  add(text: string, from?: string): Note {
    const note: Note = { id: newId(), text, at: this.now(), edited: null }
    if (from !== undefined) note.from = from
    this.put(note)
    return note
  }

  edit(id: string, text: string): void {
    this.put({ ...this.get(id)!, text, edited: this.now() })
  }

  // The note taken away, for `putBack`.
  remove(id: string): Body {
    const body = this.bodies().find((body) => body.id === id)!
    this._rooms.put(ROOM, id, new Uint8Array(0))
    return body
  }

  putBack(body: Body): void {
    this.put(body)
  }

  put({ id, edited, ...rest }: Body | Note): void {
    const body = { v: 1, ...rest, ...(edited === null ? {} : { edited }) }
    this._rooms.put(ROOM, id, b4a.from(JSON.stringify(body)))
  }

  // Whether it holds a key to secrets, one this ekho can read or not.
  get guarded(): boolean {
    return this.vault !== null || ((this._more as NotesJSON).vault ?? null) !== null
  }

  setVault(vault: Vault): void {
    const { vault: before = null } = this._more as NotesJSON
    // It may be read yet, by a newer ekho or by hand.
    if (this.vault === null && before !== null) this._more = { ...this._more, unread: before }
    this.vault = vault
    this.emit('change')
  }

  // Copied to this relay from now on, or to none: once a backup has the key,
  // as nothing else could open the copy. What was copied to another stays
  // there, sealed.
  setRelay(url: string | null): void {
    if (url === this.relay) return
    this._detach()
    this.relay = url
    this.astray = false
    this._relays = this._copying({})
    this._waiting = null
    this.emit('update')
  }

  // They were never on a relay: not asked again.
  settle(): void {
    this.astray = false
    this.emit('update')
  }

  // A backup was made with these in it, copied to `named` then, and the key
  // of the vault `held`.
  setBacked(named: string | null, held: string | null = null): void {
    const { vault } = this
    const locks = vault !== null && !vault.backed && vault.public === held
    if (this.backed && this.named === named && !locks) return
    if (locks) this.vault = { ...vault, backed: true }
    this.named = named
    if (!this.backed) {
      this.backed = true
      if (this._socket !== null) this._relays.attach(this.relay!, this._socket)
    }
    this.emit('update')
  }

  // A relay connected, and is gone again: only the one chosen gets anything.
  attach(url: string, socket: Socket): void {
    if (url !== this.relay) return
    this._detach()
    this._socket = socket
    if (this.backed) this._relays.attach(url, socket)
  }

  detach(url: string): void {
    if (url === this.relay) this._detach()
  }

  // Every minute or so: what the relay put off is tried again.
  check(): void {
    this._relays.check()
  }

  // How many notes the relay isn't known to hold as they are now: none are on
  // their way until there's a backup.
  get waiting(): number {
    if (this.relay === null || !this.backed) return 0
    this._waiting ??= this._rooms
      .events(ROOM)
      .filter((event) => this._relays.stored(event) === 0).length
    return this._waiting
  }

  // Why the relay won't take or give them, in its own words, or null.
  get refusal(): string | null {
    return this.relay === null ? null : this._relays.refusal(this.relay)
  }

  _copying(state: RelaysState): RoomRelays {
    const relays = new RoomRelays(this._rooms, { now: this.now, state })
    relays.on('update', () => {
      if (relays !== this._relays) return
      this._waiting = null
      this.emit('update')
    })
    return relays
  }

  _detach(): void {
    if (this._socket === null) return
    this._socket = null
    if (this.backed) this._relays.detach(this.relay!)
  }
}

// How long a note is as it's kept, counted against `LONGEST`.
export function length(text: string): number {
  return b4a.byteLength(JSON.stringify(text)) - 2
}

// What's kept, or null for one taken away, or that a newer ekho wrote.
function read({ slot, data }: RoomRecord): Body | null {
  if (data.byteLength === 0) return null
  try {
    const { v, at, edited = null, ...rest } = JSON.parse(b4a.toString(data))
    if (v !== 1 || !Number.isFinite(at)) return null
    return { ...rest, id: slot, at, edited: Number.isFinite(edited) ? edited : null }
  } catch {
    return null
  }
}

export function isVault(value: unknown): value is Vault {
  const { public: mine, name, sealed, open, backed } = (value ?? {}) as Vault
  const hex = (it: unknown) => typeof it === 'string' && /^([0-9a-f]{2})+$/.test(it)
  return (
    hex(mine) &&
    mine.length === 64 &&
    (name === null || typeof name === 'string') &&
    (sealed === null || (hex(sealed) && name !== null)) &&
    (open === null || (hex(open) && open.length === 64)) &&
    typeof backed === 'boolean'
  )
}

// The name of a new one.
export function newId(): string {
  return b4a.toString(random(16), 'hex')
}

function random(size: number): Uint8Array {
  const bytes = b4a.alloc(size)
  sodium.randombytes_buf(bytes)
  return bytes
}
