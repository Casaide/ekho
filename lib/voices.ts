import fs from 'bare-fs'
import path from 'bare-path'
import b4a from 'b4a'
import crypto from 'hypercore-crypto'
import { Folder } from './downloads.ts'
import type { FileRecord, Place, Saving } from './files.ts'

const NAME = /^((?:in|out)-[0-9a-f]{32})\.m4a$/

// Voice notes, ours and theirs, kept in ekho's own folder for as long as their
// lines are in a chat, and not among the user's downloads. Theirs are saved here
// as they arrive (`create`), ours once sent.
export default class Voices implements Place {
  dir: string

  _folder: Folder
  _here: Set<string>
  // Being recorded, or not sent yet, by file name: nobody's until then.
  _fresh: Set<string>

  constructor(dir: string) {
    this.dir = dir

    this._folder = new Folder(dir)
    this._fresh = new Set()
    fs.mkdirSync(dir, { recursive: true })
    const names = (fs.readdirSync(dir) as string[]).map((name) => NAME.exec(name)?.[1])
    this._here = new Set(names.filter((key) => key !== undefined))
  }

  // Where the next one is recorded.
  fresh(): string {
    const name = b4a.toString(crypto.randomBytes(8), 'hex') + '.new'
    this._fresh.add(name)
    return path.join(this.dir, name)
  }

  // One that wasn't sent after all.
  async drop(file: string): Promise<void> {
    this._fresh.delete(path.basename(file))
    await fs.promises.rm(file, { force: true })
  }

  // Where one is, to be played; null when it isn't here.
  get(way: FileRecord['way'], id: string): string | null {
    const key = way + '-' + id
    return this._here.has(key) ? this._file(key) : null
  }

  has(key: string): boolean {
    return this._here.has(key)
  }

  // One just recorded is this file's.
  async add({ way, id }: FileRecord, from: string): Promise<void> {
    const key = way + '-' + id
    await fs.promises.rename(from, this._file(key))
    this._fresh.delete(path.basename(from))
    this._here.add(key)
  }

  // One the phone has, on a linked device.
  async take(key: string, data: Uint8Array): Promise<void> {
    const part = path.join(this.dir, key + '.part')
    await fs.promises.writeFile(part, data)
    await fs.promises.rename(part, this._file(key))
    this._here.add(key)
  }

  // As it arrives. Never two under one name, so it's kept as what it is.
  async create(_name: string, { way, id }: FileRecord): Promise<Saving> {
    const key = way + '-' + id
    await fs.promises.rm(this._file(key), { force: true })
    const saving = await this._folder.create(key + '.m4a')
    return {
      ...saving,
      commit: async () => {
        const file = await saving.commit()
        this._here.add(key)
        return file
      }
    }
  }

  discard(ref: string): Promise<void> {
    return this._folder.discard(ref)
  }

  // Deletes these, by `<way>-<id>`.
  async clear(keys: string[]): Promise<void> {
    for (const key of keys) {
      if (this._here.delete(key)) await fs.promises.rm(this._file(key), { force: true })
    }
  }

  // Deletes all but what `wanted` says, by `<way>-<id>`: their lines are gone.
  async keep(wanted: () => Set<string>): Promise<void> {
    const names = (await fs.promises.readdir(this.dir)) as string[]
    // Asked after, as a line is there before its file is.
    const keys = wanted()
    for (const name of names) {
      const key = name.replace(/\..*$/, '')
      if (this._fresh.has(name) || keys.has(key)) continue
      this._here.delete(key)
      await fs.promises.rm(path.join(this.dir, name), { force: true })
    }
  }

  _file(key: string): string {
    return path.join(this.dir, key + '.m4a')
  }
}
