import EventEmitter from 'bare-events'
import fs from 'bare-fs'
import path from 'bare-path'
import b4a from 'b4a'
import { isBackup, normal, open, seal, suggest } from './backup.ts'
import { pickedAt } from './downloads.ts'
import type { Picked, Place, Saving } from './files.ts'
import { drop, partsOf, stage, unstage } from './restore.ts'

export interface BackupsOptions {
  // ekho's folder.
  dir: string
  // Each file of it to back up, as it would be saved now (lib/restore.ts).
  saved: () => Record<string, unknown> | Promise<Record<string, unknown>>
  // Where a backup is saved to.
  place: Place
  // Ask the user for a backup: null where there's no picker.
  pick: (() => Promise<Picked | null>) | null
  // Whether what's in one asks for a longer passphrase: secrets do.
  strong?: () => boolean
  // What the restored state has to say about this install (`stage`).
  here?: () => Record<string, unknown>
  now?: () => Date
}

// `asking`: a file is picked and waits for its passphrase. `ready`: it takes
// over once ekho is opened again.
export type Restoring = 'none' | 'copying' | 'asking' | 'opening' | 'ready'

// How many words guard a backup with secrets in it: 72 bits.
const STRONG = 12

// Making a backup and restoring one, as the screens show it. A picked file
// is copied in first: it's read again for each try at its passphrase, and
// may be somewhere that gives it only once.
//
// Events: update.
export default class Backups extends EventEmitter {
  making: boolean
  // A passphrase to use, the same until another is asked for.
  suggested: string
  // What the last one made is called.
  made: string | null
  // The passphrase that opens it: said beside it, whatever's typed since.
  opens: string | null
  // Why it couldn't be made, or restored, as lib/backup.ts and the disk say.
  failed: string | null
  restoring: Restoring
  // The name of the one picked.
  picked: string | null
  wrong: string | null

  _opts: BackupsOptions
  _file: string
  // Called off while it was busy: undone once it's not.
  _off: boolean

  constructor(opts: BackupsOptions) {
    super()
    this.making = false
    this.suggested = suggest()
    this.made = null
    this.opens = null
    this.failed = null
    this.restoring = 'none'
    this.picked = null
    this.wrong = null

    this._opts = opts
    this._off = false
    this._file = path.join(opts.dir, 'picked.ekho')
    // From a run that ended before it was used.
    drop(this._file)
  }

  get picks(): boolean {
    return this._opts.pick !== null
  }

  // All of it a screen shows, so one that shows it already can stay as it
  // is, with the words being typed on it.
  get shown(): string {
    const { making, made, failed, restoring, picked, wrong } = this
    return JSON.stringify([making, made, failed, restoring, picked, wrong])
  }

  // The words to begin with: more of them once there are secrets.
  suggestion(): string {
    if (this._opts.strong?.() && this.suggested.split(' ').length < STRONG) this.another()
    return this.suggested
  }

  another(): void {
    this.suggested = suggest(this._opts.strong?.() ? STRONG : undefined)
  }

  async make(passphrase: string): Promise<void> {
    if (this.making) return
    this.making = true
    this.made = this.opens = this.failed = null
    this.emit('update')
    const { place, saved, now = () => new Date() } = this._opts
    const name = 'ekho-backup-' + stamp(now()) + '.ekho'
    let saving: Saving | null = null
    try {
      // It may ask for the fingerprint first: no file is begun until it has.
      const parts = partsOf(await saved())
      saving = await place.create(name)
      for await (const piece of seal(parts, passphrase)) await saving.write(piece)
      await saving.commit()
      this.made = name
      this.opens = normal(passphrase)
    } catch (err) {
      this.failed = (err as Error).message
      if (saving !== null) await discard(place, saving)
    }
    this.making = false
    this.emit('update')
  }

  // Have the user pick a backup to restore.
  async choose(): Promise<void> {
    if (this.restoring === 'copying' || this.restoring === 'opening') return
    this._off = false
    let picked: Picked | null = null
    try {
      picked = await this._opts.pick!()
      if (picked === null) return
      this._to('copying', null)
      await this._copy(picked)
      this.picked = picked.name
      this._to('asking', null)
    } catch (err) {
      drop(this._file)
      this._to('none', (err as Error).message)
    } finally {
      picked?.close()
      if (this._off) this.cancel()
    }
  }

  async restore(passphrase: string): Promise<void> {
    if (this.restoring !== 'asking') return
    this._to('opening', null)
    const file = pickedAt(this._file)
    try {
      await stage(this._opts.dir, open(file.chunks, passphrase), this._opts.here?.())
      drop(this._file)
      this._to('ready', null)
    } catch (err) {
      this._to('asking', (err as Error).message)
    } finally {
      file.close()
      if (this._off) this.cancel()
    }
  }

  // Not this one after all, even once it's ready.
  cancel(): void {
    if (this.restoring === 'copying' || this.restoring === 'opening') {
      this._off = true
      return
    }
    this._off = false
    if (this.restoring === 'none' && this.wrong === null) return
    unstage(this._opts.dir)
    drop(this._file)
    this._to('none', null)
  }

  _to(restoring: Restoring, wrong: string | null): void {
    this.restoring = restoring
    this.wrong = wrong
    this.emit('update')
  }

  async _copy({ chunks }: Picked): Promise<void> {
    const fd = fs.openSync(this._file, 'w')
    let start = b4a.alloc(0)
    let known = false
    try {
      for await (const chunk of chunks) {
        // Said at once, before a film is copied whole.
        if (!known) {
          start = b4a.concat([start, chunk])
          const is = isBackup(start)
          if (is === false) throw new Error('NOT_A_BACKUP')
          known = is === true
        }
        for (let at = 0; at < chunk.byteLength;) at += await fs.write(fd, chunk, at)
      }
    } finally {
      fs.closeSync(fd)
    }
    if (!known) throw new Error('NOT_A_BACKUP')
  }
}

// `2026-01-02-090507`, by the phone's clock: each has its own name, as each
// may have its own passphrase.
function stamp(at: Date): string {
  const two = (n: number) => String(n).padStart(2, '0')
  const day = [at.getFullYear(), two(at.getMonth() + 1), two(at.getDate())].join('-')
  return day + '-' + two(at.getHours()) + two(at.getMinutes()) + two(at.getSeconds())
}

async function discard(place: Place, saving: Saving): Promise<void> {
  try {
    saving.close()
  } catch {
    // Closed by a commit that failed.
  }
  await place.discard(saving.ref).catch(noop)
}

function noop() {}
