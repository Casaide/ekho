import EventEmitter from 'bare-events'
import b4a from 'b4a'
import sodium from 'sodium-universal'
import { newId } from './notes.ts'
import type Notes from './notes.ts'
import type { Body } from './notes.ts'

// The most a secret may be, in bytes, and its name.
export const LONGEST = 2000
export const LONGEST_NAME = 100

// The phone's fingerprint or screen lock (packages/bare-secret-lock-android).
// `seal` and `open` ask for it, and give null if the user would rather not;
// `open` throws with the code GONE once the phone's key is no longer there.
export interface Lock {
  ready(): boolean
  seal(name: string, data: Uint8Array, title: string): Promise<Uint8Array | null>
  open(name: string, sealed: Uint8Array, title: string): Promise<Uint8Array | null>
  // Whether the phone still has that key, without asking for anything.
  has(name: string): boolean
  forget(name: string): void
  // Not shown as it's copied, and off the clipboard after `ms`.
  copy(words: string, ms: number): void
}

export interface Secret {
  id: string
  name: string
  at: number
  edited: number | null
  // Whether the key here opens it: not one locked before starting again.
  opens: boolean
}

// What there is to do before a secret can be written or opened:
// `lockless`, the phone has no screen lock; `new`, there's no key yet;
// `restored`, the key came in a backup and this phone hasn't locked it;
// `unbacked`, no backup has it; `gone`, the phone lost it, and `open`, nothing.
export type Standing = 'lockless' | 'new' | 'restored' | 'unbacked' | 'gone' | 'open'

// Passwords, codes and the like, kept among your notes but locked once more:
// to a key whose other half only the phone's fingerprint or screen lock lets
// out, each time. So writing one asks for nothing, and reading one always asks.
// What it's called is as safe as a note, to find it by.
//
// Events: update.
export default class Secrets extends EventEmitter {
  gone: boolean

  _notes: Notes
  _lock: Lock

  constructor(notes: Notes, lock: Lock) {
    super()
    this.gone = false
    this._notes = notes
    this._lock = lock
  }

  get standing(): Standing {
    const { vault } = this._notes
    if (this.gone || (vault !== null && vault.sealed === null && vault.open === null)) return 'gone'
    if (!this._lock.ready()) return 'lockless'
    if (vault === null) return 'new'
    if (vault.open !== null) return 'restored'
    return vault.backed ? 'open' : 'unbacked'
  }

  // Those there are, by name.
  list(): Secret[] {
    const ours = this._notes.vault?.public
    return this._notes
      .bodies()
      .filter((body) => typeof body.name === 'string' && typeof body.locked === 'string')
      .map((body) => ({
        id: body.id,
        name: body.name as string,
        at: body.at,
        edited: body.edited,
        opens: body.to === ours
      }))
      .sort((a, b) => a.name.localeCompare(b.name))
  }

  // A key made, or the one from a backup, locked by this phone. Whether it
  // was: not if the user would rather not.
  async setUp(): Promise<boolean> {
    const { vault } = this._notes
    this.check()
    // One that works is never replaced, nor one that only seemed lost.
    if (vault !== null && vault.sealed !== null && this._there()) return true
    if (vault === null || vault.open === null) return this._hold(keys(), false)
    return this._hold({ public: vault.public, open: b4a.from(vault.open, 'hex') }, vault.backed)
  }

  // Whether the phone still has the key: it goes with the screen lock, and
  // what's written after would open for nobody but a backup's.
  check(): void {
    const { vault } = this._notes
    if (this.gone || vault === null || vault.sealed === null) return
    if (this._lock.has(vault.name!)) return
    this.gone = true
    this.emit('update')
  }

  // Whether the phone has the key, looked for again if it was lost.
  _there(): boolean {
    if (this.gone && this._lock.has(this._notes.vault!.name!)) {
      this.gone = false
      this.emit('update')
    }
    return !this.gone
  }

  // Whether some are locked with a key from before, which a backup made now
  // doesn't have.
  get older(): boolean {
    return this.list().some((secret) => !secret.opens)
  }

  // Whether there's a screen lock to keep them behind now.
  get lockable(): boolean {
    return this._lock.ready()
  }

  // The key a backup had, brought back without the rest of it: the phone's
  // again if it's the one in use, and if it's one from before, what it opens
  // is locked to the one in use. Whether it was: not if the user would rather
  // not. Throws OTHER_KEY if it opens nothing here.
  async recover({ public: mine, open }: { public: string; open: string }): Promise<boolean> {
    const { vault } = this._notes
    const theirs = this._notes.bodies().filter((body) => body.to === mine)
    if (vault?.public !== mine && theirs.length === 0) throw coded('OTHER_KEY')
    if (vault?.public === mine && this.standing !== 'gone') return true
    const key = b4a.from(open, 'hex')
    if (this.standing === 'gone' || vault === null) {
      return this._hold({ public: mine, open: key }, true)
    }
    for (const body of theirs) {
      const words = unlock(body, mine, key)
      if (words !== null) this._put(body, body.name as string, words)
    }
    sodium.sodium_memzero(key)
    this.emit('update')
    return true
  }

  async _hold(pair: { public: string; open: Uint8Array }, backed: boolean): Promise<boolean> {
    // A name of its own, so one that's in use is never written over.
    const name = 'ekho-secrets-' + newId()
    const before = this._notes.vault?.name ?? null
    const sealed = await this._lock.seal(name, pair.open, 'Lock your secrets')
    sodium.sodium_memzero(pair.open)
    if (sealed === null) {
      this._forget(name)
      return false
    }
    this._notes.setVault({
      public: pair.public,
      name,
      sealed: b4a.toString(sealed, 'hex'),
      open: null,
      backed
    })
    this.gone = false
    if (before !== null) this._forget(before)
    this.emit('update')
    return true
  }

  // One nothing needs any more. Left there, it does no harm.
  _forget(name: string): void {
    try {
      this._lock.forget(name)
    } catch (err) {
      console.warn('secrets: ' + (err as Error).message)
    }
  }

  add(name: string, words: string): void {
    this._put({ id: newId(), at: this._notes.now(), edited: null }, name, words)
  }

  edit(id: string, name: string, words: string): void {
    const { at } = this.get(id)!
    this._put({ id, at, edited: this._notes.now() }, name, words)
  }

  get(id: string): Secret | null {
    return this.list().find((secret) => secret.id === id) ?? null
  }

  // What one says, or null if the user would rather not.
  async read(id: string): Promise<string | null> {
    const body = this._body(id)
    const open = await this.key('Open ' + body.name)
    if (open === null) return null
    const words = unlock(body, this._notes.vault!.public, open)
    sodium.sodium_memzero(open)
    if (words === null) throw coded('DAMAGED')
    return words
  }

  // The key that opens them, for a backup or to read one; null if the user
  // would rather not. Throws GONE once the phone lost it.
  async key(title: string): Promise<Uint8Array | null> {
    const { open, name, sealed } = this._notes.vault!
    if (open !== null) return b4a.from(open, 'hex')
    if (sealed === null) throw coded('GONE')
    try {
      return await this._lock.open(name!, b4a.from(sealed, 'hex'), title)
    } catch (err) {
      if ((err as { code?: string }).code === 'GONE') {
        this.gone = true
        this.emit('update')
      }
      throw err
    }
  }

  // A secret taken away, for `putBack`.
  remove(id: string): Body {
    return this._notes.remove(id)
  }

  putBack(body: Body): void {
    this._notes.putBack(body)
  }

  copy(words: string): void {
    this._lock.copy(words, CLEARED)
  }

  _body(id: string): Body {
    return this._notes.bodies().find((body) => body.id === id)!
  }

  _put(
    { id, at, edited }: { id: string; at: number; edited: number | null },
    name: string,
    words: string
  ): void {
    const to = this._notes.vault!.public
    // With what it's for, so nobody with only the notes' key can pass one off
    // as another, and in steps, so how long it is says little.
    const text = JSON.stringify({ v: 1, id, name, words })
    const size = b4a.byteLength(text)
    const said = b4a.from(text + ' '.repeat((STEP - (size % STEP)) % STEP))
    const box = b4a.alloc(said.byteLength + sodium.crypto_box_SEALBYTES)
    sodium.crypto_box_seal(box, said, b4a.from(to, 'hex'))
    this._notes.put({ id, at, edited, name, to, locked: b4a.toString(box, 'base64') })
  }
}

function keys(): { public: string; open: Uint8Array } {
  const mine = b4a.alloc(sodium.crypto_box_PUBLICKEYBYTES)
  const open = b4a.alloc(sodium.crypto_box_SECRETKEYBYTES)
  sodium.crypto_box_keypair(mine, open)
  return { public: b4a.toString(mine, 'hex'), open }
}

// What one says, or null if the key doesn't open it, it was locked as another
// one, or whoever wrote it wrote no secret: the notes' key is enough to.
function unlock(body: Body, mine: string, open: Uint8Array): string | null {
  if (typeof body.locked !== 'string') return null
  try {
    const box = b4a.from(body.locked, 'base64')
    if (box.byteLength <= sodium.crypto_box_SEALBYTES) return null
    const said = b4a.alloc(box.byteLength - sodium.crypto_box_SEALBYTES)
    if (!sodium.crypto_box_seal_open(said, box, b4a.from(mine, 'hex'), open)) return null
    const { v, id, name, words } = JSON.parse(b4a.toString(said))
    const ours = v === 1 && id === body.id && name === body.name
    return ours && typeof words === 'string' ? words : null
  } catch {
    return null
  }
}

function coded(code: string): Error {
  return Object.assign(new Error(code), { code })
}

// What a secret's length is rounded up to, in bytes.
const STEP = 256

// How long a copied one stays on the clipboard, in ms.
const CLEARED = 60_000
