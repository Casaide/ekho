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
    const restored = vault !== null && vault.open !== null
    const pair = restored ? { public: vault.public, open: b4a.from(vault.open!, 'hex') } : keys()
    // A name of its own, so one that's in use is never written over.
    const name = 'ekho-secrets-' + newId()
    const sealed = await this._lock.seal(name, pair.open, 'Lock your secrets')
    sodium.sodium_memzero(pair.open)
    if (sealed === null) return false
    this._notes.setVault({
      public: pair.public,
      name,
      sealed: b4a.toString(sealed, 'hex'),
      open: null,
      backed: restored && vault.backed
    })
    this.gone = false
    this.emit('update')
    return true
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
    const { name, locked } = this._body(id)
    const open = await this.key('Open ' + name)
    if (open === null) return null
    const box = b4a.from(locked as string, 'base64')
    const words = b4a.alloc(box.byteLength - sodium.crypto_box_SEALBYTES)
    const mine = b4a.from(this._notes.vault!.public, 'hex')
    const opened = sodium.crypto_box_seal_open(words, box, mine, open)
    sodium.sodium_memzero(open)
    if (!opened) throw new Error('DAMAGED')
    return b4a.toString(words)
  }

  // The key that opens them, for a backup or to read one; null if the user
  // would rather not. Throws GONE once the phone lost it.
  async key(title: string): Promise<Uint8Array | null> {
    const { open, name, sealed } = this._notes.vault!
    if (open !== null) return b4a.from(open, 'hex')
    if (sealed === null) throw gone()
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

  _put(body: { id: string; at: number; edited: number | null }, name: string, words: string): void {
    const to = this._notes.vault!.public
    const said = b4a.from(words)
    const box = b4a.alloc(said.byteLength + sodium.crypto_box_SEALBYTES)
    sodium.crypto_box_seal(box, said, b4a.from(to, 'hex'))
    this._notes.put({ ...body, name, to, locked: b4a.toString(box, 'base64') })
  }
}

function keys(): { public: string; open: Uint8Array } {
  const mine = b4a.alloc(sodium.crypto_box_PUBLICKEYBYTES)
  const open = b4a.alloc(sodium.crypto_box_SECRETKEYBYTES)
  sodium.crypto_box_keypair(mine, open)
  return { public: b4a.toString(mine, 'hex'), open }
}

function gone(): Error {
  return Object.assign(new Error('The key is gone'), { code: 'GONE' })
}

// How long a copied one stays on the clipboard, in ms.
const CLEARED = 60_000
