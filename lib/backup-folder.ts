import EventEmitter from 'bare-events'
import b4a from 'b4a'
import sodium from 'sodium-universal'
import { fits, lockFor, lockUp, open, seal, wipe } from './backup.ts'
import type { Lock, Pair, Part } from './backup.ts'
import { stamp } from './backups.ts'
import type { Picked, Place } from './files.ts'
import { SECRETS, partsOf } from './restore.ts'

// How many of its own it leaves in the folder, one for each day it saved.
export const KEPT = 7
// Once a day, and a little early rather than a little later each time.
const EVERY = 20 * 60 * 60_000
const AGAIN = 60 * 60_000
// How long none could be saved before it's said outside its page.
const STALE = 7
const DAY = 24 * 60 * 60_000

// A folder the user picked, by its address. `here`: on this phone itself, so
// it goes with it.
export interface Chosen {
  uri: string
  name: string
  here: boolean
}

export interface Shelf extends Place {
  read(ref: string): Picked
}

export interface Shelves {
  // Null if they cancelled.
  pick(): Promise<Chosen | null>
  at(uri: string): Shelf
  // Not written to again.
  release(uri: string): void
}

export interface BackupFolderJSON {
  // Null while it's off.
  on: { folder: Chosen; lock: Lock; secrets: { public: string; locked: string } | null } | null
  // Those it made and may delete, the oldest first.
  files: { ref: string; at: number }[]
  // Begun, and not known to be whole.
  writing: string[]
  // When the newest was saved: by itself, and by hand.
  saved: number | null
  byHand: number | null
  failed: { why: string; at: number } | null
}

export interface BackupFolderOptions {
  state?: BackupFolderJSON | null
  // Something ekho had is lost since they were made: none of those there is
  // ever deleted, as they may be all that has it.
  lost?: boolean
  // Null where no folder can be picked.
  shelves: Shelves | null
  // Each file to back up as it is now, and what to do once it's saved whole,
  // with the secrets whose key is in it.
  saved: () => { files: Record<string, unknown>; done: (secrets: string | null) => void }
  // Which secrets there are, by their public key.
  secrets?: () => string | null
  // The key that opens them, asked of the user: null if it can't be had.
  key?: () => Promise<string | null>
  // Write this down, now: whether that worked.
  save: () => boolean
  // Whether now is a time to save one by itself.
  allowed?: () => boolean
  now?: () => number
}

// Backups saved by themselves, to a folder of the user's. The passphrase isn't
// kept: what's saved locks them, and only the passphrase opens them again
// (lib/backup.ts). The key to the secrets, which only a fingerprint gives, is
// locked the same way as this is turned on, and goes in each one as it is.
//
// One is only counted once it's read back whole, and only then does an older one
// go; one that fails takes nothing with it.
//
// Events: update.
export default class BackupFolder extends EventEmitter {
  state: BackupFolderJSON
  busy: boolean
  // Picked, and waiting for its passphrase.
  picked: Chosen | null

  _opts: BackupFolderOptions
  _now: () => number

  constructor(opts: BackupFolderOptions) {
    super()
    this.state = opts.state ?? {
      on: null,
      files: [],
      writing: [],
      saved: null,
      byHand: null,
      failed: null
    }
    if (opts.lost) {
      this.state.files = []
      this.state.writing = []
    }
    this.busy = false
    this.picked = null
    this._opts = opts
    this._now = opts.now ?? Date.now
  }

  get picks(): boolean {
    return this._opts.shelves !== null
  }

  get folder(): Chosen | null {
    return this.state.on?.folder ?? null
  }

  // When the newest was saved, either way.
  get newest(): number | null {
    const { saved, byHand } = this.state
    return saved === null || byHand === null ? (saved ?? byHand) : Math.max(saved, byHand)
  }

  // None for two days: not put off any longer.
  get late(): boolean {
    const { saved } = this.state
    return saved === null || this._now() - saved >= 2 * DAY
  }

  // How many days there's been none, once that's too long; else null.
  get stale(): number | null {
    const { on, saved, failed } = this.state
    if (on === null || saved === null || failed === null) return null
    const days = Math.floor((this._now() - saved) / DAY)
    return days < STALE ? null : days
  }

  // The secrets can't be opened with the ones it saves: begun since it was
  // turned on, or under another key.
  get lacking(): boolean {
    const mine = this._opts.secrets?.() ?? null
    return this.state.on !== null && mine !== null && this.state.on.secrets?.public !== mine
  }

  // All of it a screen shows.
  get shown(): string {
    const { on, saved, byHand, failed } = this.state
    return JSON.stringify([on?.folder, saved, byHand, failed, this.busy, this.picked, this.lacking])
  }

  async pick(): Promise<void> {
    if (this.busy) return
    try {
      const picked = await this._opts.shelves!.pick()
      if (picked === null) return
      this.drop()
      this.picked = picked
      this.state.failed = null
    } catch (err) {
      this._fail(err)
    }
    this.emit('update')
  }

  // Not that one after all.
  drop(): void {
    if (this.picked === null || this.busy) return
    const { uri } = this.picked
    this.picked = null
    if (uri !== this.folder?.uri) this._opts.shelves!.release(uri)
    this.emit('update')
  }

  // Saves the first one, and opens it, before it counts as on. Those from
  // before stay for good: they open with their own passphrase.
  async turnOn(passphrase: string): Promise<boolean> {
    const folder = this.picked ?? this.folder
    if (this.busy || folder === null) return false
    this._begin()
    let pair: Pair | null = null
    try {
      const mine = this._opts.secrets?.() ?? null
      const key = mine === null ? null : await this._opts.key!()
      const [lock, both] = await lockFor(passphrase)
      pair = both
      const secrets =
        key === null
          ? null
          : { public: mine!, locked: b4a.toString(lockUp(lock, b4a.from(key, 'hex')), 'hex') }
      const on = { folder, lock, secrets }
      const file = await this._write(on, pair)
      const before = this.folder
      this.state.on = on
      this.state.files = []
      this.picked = null
      await this._keep(file)
      if (before !== null && before.uri !== folder.uri) this._opts.shelves!.release(before.uri)
    } catch (err) {
      this._fail(err)
    }
    if (pair !== null) wipe(pair)
    this._end()
    return this.state.failed === null
  }

  // The files stay.
  turnOff(): void {
    if (this.busy || this.state.on === null) return
    this._opts.shelves!.release(this.state.on.folder.uri)
    this.state.on = null
    this.state.failed = null
    this.state.files = []
    this.state.writing = []
    this._opts.save()
    this.emit('update')
  }

  async saveNow(): Promise<void> {
    if (this.busy || this.state.on === null) return
    this._begin()
    try {
      await this._keep(await this._write(this.state.on, null))
    } catch (err) {
      this._fail(err)
    }
    this._end()
  }

  // Now and then: one is saved if it's time to.
  async check(): Promise<void> {
    const { on, saved, failed } = this.state
    const now = this._now()
    // A date still to come is from a clock that was wrong.
    const past = (at: number, least: number) => at > now || now - at >= least
    if (on === null || (saved !== null && !past(saved, EVERY))) return
    if (failed !== null && !past(failed.at, AGAIN)) return
    if (this._opts.allowed?.() ?? true) await this.saveNow()
  }

  // One saved by hand, somewhere else.
  madeByHand(): void {
    this.state.byHand = this._now()
    this.emit('update')
  }

  // Whether that's the passphrase that opens what it saves.
  async opensWith(passphrase: string): Promise<boolean> {
    return this.state.on !== null && (await fits(this.state.on.lock, passphrase))
  }

  toJSON(): BackupFolderJSON {
    return this.state
  }

  _begin(): void {
    this.busy = true
    this.state.failed = null
    this.emit('update')
  }

  _end(): void {
    this.busy = false
    this._opts.save()
    this.emit('update')
  }

  _fail(err: unknown): void {
    const { message } = err as Error
    console.error('backup folder: ' + message)
    this.state.failed = { why: message, at: this._now() }
  }

  // One more, whole and read back, by its address. `pair`: it's opened too.
  async _write(on: NonNullable<BackupFolderJSON['on']>, pair: Pair | null): Promise<string> {
    const shelf = this._opts.shelves!.at(on.folder.uri)
    const { files, done } = this._opts.saved()
    // Its own only while they're the same secrets.
    const secrets = on.secrets?.public === (this._opts.secrets?.() ?? null) ? on.secrets : null
    const saving = await shelf.create('ekho-auto-' + stamp(new Date(this._now())) + '.ekho')
    let { ref } = saving
    let closed = false
    this.state.writing.push(ref)
    try {
      this._opts.save()
      const wrote = new Hash()
      for await (const piece of seal(withSecrets(files, secrets), on.lock)) {
        wrote.add(piece)
        await saving.write(piece)
      }
      closed = true
      ref = await saving.commit()
      if ((await hashOf(shelf.read(ref))) !== wrote.done()) throw new Error('NOT_WHOLE')
      if (pair !== null) await openWhole(shelf.read(ref), pair)
    } catch (err) {
      if (!closed) saving.close()
      this.state.writing = this.state.writing.filter((one) => one !== saving.ref)
      await shelf.discard(ref).catch(noop)
      throw err
    }
    done(secrets?.public ?? null)
    return ref
  }

  // It's there: written down first, and only then does an older one go. A
  // second on the same day takes the first one's place.
  async _keep(ref: string): Promise<void> {
    const at = this._now()
    const { files, writing, on } = this.state
    const old = writing.filter((one) => one !== ref)
    const last = files.at(-1)
    if (last !== undefined && day(last.at) === day(at)) old.push(files.pop()!.ref)
    files.push({ ref, at })
    old.push(...files.splice(0, files.length - KEPT).map((file) => file.ref))
    this.state.writing = []
    this.state.saved = at
    if (!this._opts.save()) return
    const shelf = this._opts.shelves!.at(on!.folder.uri)
    // One already gone, or that can't be deleted, is let be.
    for (const one of old) await shelf.discard(one).catch(noop)
  }
}

function* withSecrets(
  files: Record<string, unknown>,
  secrets: { locked: string } | null
): Generator<Part> {
  // Before the notes, which it goes in (lib/restore.ts).
  if (secrets !== null) {
    yield { name: SECRETS, bytes: b4a.from(secrets.locked, 'hex'), locked: true }
  }
  yield* partsOf(files)
}

async function openWhole(file: Picked, pair: Pair): Promise<void> {
  try {
    for await (const _ of open(file.chunks, pair));
  } finally {
    file.close()
  }
}

async function hashOf(file: Picked): Promise<string> {
  const read = new Hash()
  try {
    for await (const chunk of file.chunks) read.add(chunk)
  } finally {
    file.close()
  }
  return read.done()
}

class Hash {
  _state: Uint8Array

  constructor() {
    this._state = b4a.alloc(sodium.crypto_generichash_STATEBYTES)
    sodium.crypto_generichash_init(this._state, null, 32)
  }

  add(bytes: Uint8Array): void {
    sodium.crypto_generichash_update(this._state, bytes)
  }

  done(): string {
    const out = b4a.alloc(32)
    sodium.crypto_generichash_final(this._state, out)
    return b4a.toString(out, 'hex')
  }
}

function day(at: number): string {
  return new Date(at).toDateString()
}

function noop() {}
