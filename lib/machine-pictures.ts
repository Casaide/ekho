import fs from 'bare-fs'
import path from 'bare-path'
import b4a from 'b4a'
import crypto from 'hypercore-crypto'

// A picture from a machine (a script, Claude's nudge), over Nostr, where one
// message holds 16 KB: in parts, each sent as app data and so sealed and
// signed like its words, put back together here. Only from a machine you
// added (Messenger drops the rest before this). Nothing is fetched from
// anywhere: the picture is in the parts.
//
// A relay gives each part once, in no order and maybe days late, so parts
// are kept in a folder as they come, for as long as a relay may still have
// the rest: ekho closing midway loses none.
//
// A part's body: { id, i, n, type, name, data } with `data` base64, `i` from
// 0 and `n` parts in all, the same `id`, `type` and `name` in each.
export const TYPE = 'ekho/picture'

// At most so many parts, each at most so big, so a picture is at most about
// 350 KB.
export const PARTS = 32
export const PART = 11 * 1024
// From one machine, unfinished: past this many bytes or pictures, the ones
// that got nothing for longest go. What's left of those is passed over when it
// comes: begun again they'd never be whole, and would push out ones that can be.
const HELD = 16 * 1024 * 1024
const OPEN = 1000
// One with nothing new for this long is forgotten.
const WAIT = 7 * 24 * 60 * 60_000
// A whole one's parts stay until its line in the chat is surely saved: if
// ekho ends before that, its last part comes again and finds the others.
const SETTLED = 10 * 60_000
const TYPES = ['image/jpeg', 'image/png', 'image/webp']
const INFO = 'info.json'
const GIVEN = 'given'
const OVER = 'over'

export interface Picture {
  name: string
  type: string
  data: Uint8Array
}

export interface Part {
  id: string
  i: number
  n: number
  type: string
  name: string
  data: Uint8Array
}

interface Coming {
  from: string
  type: string
  name: string
  // How big each is once it's in the folder, else the part itself; null for
  // one that hasn't come.
  parts: (Uint8Array | number | null)[]
  // When its newest part came, it was whole, or it was one too many.
  at: number
  state: 'coming' | 'given' | 'over'
}

export interface MachinePicturesOptions {
  now?: () => number
  // Where parts are kept until they're whole; without one, only while ekho runs.
  dir?: string | null
  warn?: (err: Error) => void
}

export default class MachinePictures {
  dir: string | null

  _now: () => number
  _warn: (err: Error) => void
  // By their name (`pictureName`), the one that got nothing for longest first. Null
  // until first needed, as most people have none.
  _coming: Map<string, Coming> | null

  constructor(opts: MachinePicturesOptions = {}) {
    this.dir = opts.dir ?? null

    this._now = opts.now ?? Date.now
    this._warn = opts.warn ?? (() => {})
    this._coming = null
  }

  // The whole picture once this was its last part, else null.
  take(from: string, part: Part): Picture | null {
    this.tidy()
    const all = this._all()
    const name = pictureName(from, part.id)
    let coming = all.get(name)
    if (coming === undefined) {
      const { type, name: called } = part
      coming = { from, type, name: called, parts: empty(part.n), at: 0, state: 'coming' }
      this._write(name, INFO, JSON.stringify({ from, type, name: called, n: part.n }))
    }
    const same =
      coming.parts.length === part.n && coming.type === part.type && coming.name === part.name
    if (!same || coming.state !== 'coming') return null
    if (coming.parts[part.i] === null) {
      const kept = this._write(name, String(part.i), part.data)
      coming.parts[part.i] = kept ? part.data.byteLength : part.data
    }
    coming.at = this._now()
    all.delete(name)
    all.set(name, coming)
    if (coming.parts.includes(null)) {
      this._limit(from)
      return null
    }

    const data = this._whole(name, coming)
    if (data === null) return null
    this._close(name, coming, 'given')
    return { name: coming.name, type: coming.type, data }
  }

  // What nothing more will come of.
  tidy(): void {
    const now = this._now()
    for (const [name, c] of this._all()) {
      if (now - c.at > (c.state === 'given' ? SETTLED : WAIT)) this._drop(name)
    }
  }

  // A machine you removed.
  forget(from: string): void {
    for (const [name, c] of this._all()) if (c.from === from) this._drop(name)
  }

  _limit(from: string): void {
    const theirs = [...this._all()].filter(
      ([, c]) => c.from === from && c.state === 'coming' && c.parts.includes(null)
    )
    let bytes = theirs.reduce((sum, [, c]) => sum + size(c), 0)
    let count = theirs.length
    for (const [name, c] of theirs) {
      if (bytes <= HELD && count <= OPEN) return
      bytes -= size(c)
      count--
      this._close(name, c, 'over')
    }
  }

  // Its parts together, or null when one can't be read: it may come again.
  _whole(name: string, coming: Coming): Uint8Array | null {
    const { parts } = coming
    const read = (part: Uint8Array | number | null, i: number) =>
      typeof part === 'number' ? fs.readFileSync(path.join(this.dir!, name, String(i))) : part
    try {
      return b4a.concat(parts.map(read) as Uint8Array[])
    } catch (err) {
      this._warn(err as Error)
      this._drop(name)
      return null
    }
  }

  // Takes no more parts. Those of one given stay in the folder a while; those of
  // one too many go.
  _close(name: string, coming: Coming, state: 'given' | 'over'): void {
    if (state === 'over') {
      this._remove(name)
      const { from, type, name: called, parts } = coming
      this._write(name, INFO, JSON.stringify({ from, type, name: called, n: parts.length }))
    }
    coming.state = state
    coming.at = this._now()
    coming.parts = empty(coming.parts.length)
    this._write(name, state === 'given' ? GIVEN : OVER, '')
  }

  _drop(name: string): void {
    this._all().delete(name)
    this._remove(name)
  }

  _remove(name: string): void {
    if (this.dir === null) return
    try {
      fs.rmSync(path.join(this.dir, name), { recursive: true, force: true })
    } catch (err) {
      this._warn(err as Error)
    }
  }

  // Whole or not at all: one cut short would spoil the picture.
  _write(name: string, file: string, data: string | Uint8Array): boolean {
    if (this.dir === null) return false
    try {
      const folder = path.join(this.dir, name)
      fs.mkdirSync(folder, { recursive: true })
      fs.writeFileSync(path.join(folder, file + '.new'), data)
      fs.renameSync(path.join(folder, file + '.new'), path.join(folder, file))
      return true
    } catch (err) {
      this._warn(err as Error)
      return false
    }
  }

  _all(): Map<string, Coming> {
    if (this._coming !== null) return this._coming
    this._coming = new Map()
    if (this.dir === null || !fs.existsSync(this.dir)) return this._coming
    const kept: [string, Coming][] = []
    for (const name of this._names()) {
      try {
        const coming = this._read(path.join(this.dir, name))
        if (coming === null) this._remove(name)
        else kept.push([name, coming])
      } catch (err) {
        this._warn(err as Error)
        this._remove(name)
      }
    }
    kept.sort((a, b) => a[1].at - b[1].at)
    for (const [name, coming] of kept) this._coming.set(name, coming)
    return this._coming
  }

  _names(): string[] {
    try {
      return fs.readdirSync(this.dir!) as string[]
    } catch (err) {
      this._warn(err as Error)
      return []
    }
  }

  // As it was kept. One given lately may be given again, as ekho may have ended
  // before that was saved; null for one given longer ago.
  _read(folder: string): Coming | null {
    const given = path.join(folder, GIVEN)
    if (fs.existsSync(given) && this._now() - fs.statSync(given).mtimeMs > SETTLED) return null
    const { from, type, name, n } = JSON.parse(
      b4a.toString(fs.readFileSync(path.join(folder, INFO)) as Uint8Array)
    )
    const parts = empty(n)
    const state = fs.existsSync(path.join(folder, OVER)) ? 'over' : 'coming'
    let at = fs.statSync(path.join(folder, INFO)).mtimeMs
    for (let i = 0; i < n; i++) {
      const file = path.join(folder, String(i))
      if (!fs.existsSync(file)) continue
      const { size, mtimeMs } = fs.statSync(file)
      // Cut short by the phone going off: it didn't come.
      if (size > 0) parts[i] = size
      at = Math.max(at, mtimeMs)
    }
    return { from, type, name, parts, at, state }
  }
}

// What a picture's line is known by, however its parts come and how often: so
// one shown before, or deleted, isn't shown again.
export function pictureName(from: string, id: string): string {
  return b4a.toString(crypto.hash(b4a.from(TYPE + ':' + from + ':' + id)), 'hex')
}

// A part as it came, or null for what isn't one.
export function readPart(body: string): Part | null {
  let p: any
  try {
    p = JSON.parse(body)
  } catch {
    return null
  }
  if (typeof p?.id !== 'string' || !/^[0-9a-f]{8,64}$/.test(p.id)) return null
  if (!Number.isInteger(p.n) || p.n < 1 || p.n > PARTS) return null
  if (!Number.isInteger(p.i) || p.i < 0 || p.i >= p.n) return null
  if (!TYPES.includes(p.type) || typeof p.name !== 'string' || p.name.length > 100) return null
  if (typeof p.data !== 'string') return null
  const data = b4a.from(p.data, 'base64')
  if (data.byteLength === 0 || data.byteLength > PART) return null
  return { id: p.id, i: p.i, n: p.n, type: p.type, name: p.name, data }
}

function empty(n: number): (Uint8Array | number | null)[] {
  return new Array(n).fill(null)
}

function size(c: Coming): number {
  const bytes = c.parts.map((part) => (typeof part === 'number' ? part : (part?.byteLength ?? 0)))
  return bytes.reduce((sum, n) => sum + n, 0)
}
