import fs from 'bare-fs'
import path from 'bare-path'
import crypto from 'hypercore-crypto'
import b4a from 'b4a'
import type { FileRecord, Picked } from './files.ts'
import { jpegSize, jpegWithin } from './jpeg.ts'
import { SPARE } from './sizes.ts'

// Makes a small copy of the picture at `from`, a path or what `Place` calls a
// saved file: a JPEG at `to`, upright, at most `size` pixels a side and `max`
// bytes. Rejects for one that isn't a picture, or is too large to draw safely.
export type Shrink = (
  from: string,
  to: string,
  opts: { size: number; max: number }
) => Promise<void>

export interface PhotosOptions {
  // Bytes free on the disk.
  free?: () => Promise<number>
}

export interface Photo {
  // For the chat, how big it is in pixels, and for looking at it large: the same
  // one on a linked device, until the large one is here.
  file: string
  width: number
  height: number
  large: string
}

// How big each copy is: the large one fills a phone's screen, and drawn takes
// no more than 10 MB of memory.
export const LARGE = { size: 1600, max: 1024 * 1024 }
// One sent in a message, where every byte takes a while.
const SENT = 1280
export const SMALL = { size: 640, max: 200 * 1024 }
// A bigger file stays a file: no photo a phone takes is.
const MOST = 100 * 1024 * 1024

const KINDS = /\.(jpe?g|png|webp|gif|heic|heif|avif)$/i
// Beside the others: the user cleared this one's copies, so none are made again.
const CLEARED = /^((?:in|out)-[0-9a-f]{32})\.cleared$/
const NAME = /^((?:in|out)-[0-9a-f]{32})-(\d+)x(\d+)\.jpg$/

// Whether a file is a photo, by how its name ends.
export function isPhoto(name: string): boolean {
  return KINDS.test(name)
}

// A photo's name to send it by. Android's picker gives a number in place of its
// own, which says nothing: that one is named for now, as one just taken is, and
// `n` tells those sent together apart.
export function called(name: string, now: number, n: number): string {
  const numbered = /^\d+(\.\w+)$/.exec(name)
  if (numbered === null) return name
  const at = new Date(now)
  const two = (...parts: number[]) => parts.map((p) => String(p).padStart(2, '0')).join('')
  const day = at.getFullYear() + two(at.getMonth() + 1, at.getDate())
  const time = two(at.getHours(), at.getMinutes(), at.getSeconds())
  return 'photo-' + day + '-' + time + (n === 0 ? '' : '-' + (n + 1)) + numbered[1]
}

// The copies in `dir` put aside, when the chats they're in couldn't be read:
// they'd be cleared as nobody's, and ours are the only ones left.
export function setAside(dir: string): void {
  if (fs.existsSync(dir)) fs.renameSync(dir, dir + '.damaged-' + Date.now())
}

// Copies of the photos sent and got as files, small enough to draw, for as
// long as their lines are in a chat: ours is deleted once the other side has
// it, and theirs may be moved out of the downloads. Files are never read
// whole here, nor decoded: `Shrink` does that apart from ekho where it can.
// Without one, only copies made before are shown.
export default class Photos {
  dir: string

  _shrink: Shrink | null
  _free: () => Promise<number>
  _known: Map<string, Photo>
  _cleared: Set<string>
  // Tried this run, whatever came of it.
  _tried: Set<string>
  // Being copied as they're read, by file name.
  _copies: Set<string>
  // One at a time: each takes memory.
  _making: Promise<unknown>

  constructor(dir: string, shrink: Shrink | null, opts: PhotosOptions = {}) {
    this.dir = dir

    this._shrink = shrink
    this._free = opts.free ?? (async () => Infinity)
    this._known = new Map()
    this._cleared = new Set()
    this._tried = new Set()
    this._copies = new Set()
    this._making = Promise.resolve()

    fs.mkdirSync(dir, { recursive: true })
    const names = new Set(fs.readdirSync(dir) as string[])
    for (const name of names) {
      const cleared = CLEARED.exec(name)?.[1]
      if (cleared !== undefined) this._cleared.add(cleared)
      const [, key, width, height] = NAME.exec(name) ?? []
      if (key !== undefined) {
        const photo = this._photo(key, Number(width), Number(height))
        this._known.set(key, names.has(key + '.jpg') ? photo : { ...photo, large: photo.file })
      }
    }
  }

  get(way: FileRecord['way'], id: string): Photo | null {
    return this._known.get(way + '-' + id) ?? null
  }

  // Whether a file's photo could be made and hasn't been tried.
  wants({ way, id, name, size }: FileRecord): boolean {
    const key = way + '-' + id
    if (this._shrink === null || this._cleared.has(key)) return false
    return isPhoto(name) && size <= MOST && !this._known.has(key) && !this._tried.has(key)
  }

  // On a linked device: whether the phone may have a photo this one lacks.
  lacks(key: string, name: string): boolean {
    const over = this._known.has(key) || this._cleared.has(key) || this._tried.has(key)
    return isPhoto(name) && !over
  }

  // A copy as the phone made it, to keep here. Rejects for one that isn't what
  // the phone makes, or can't be saved, and it isn't lacking again this run.
  take(key: string, large: boolean, data: Uint8Array): Promise<void> {
    const taking = this._making.then(async () => {
      const size = jpegSize(data)
      if (size === null || !jpegWithin(data, (large ? LARGE : SMALL).size)) {
        this._tried.add(key)
        throw new Error('UNREADABLE')
      }
      const known = this._known.get(key)
      // Cleared while it was on its way.
      if (this._cleared.has(key) || (large && known === undefined)) return
      const photo = known ?? this._photo(key, size.width, size.height)
      const to = large ? path.join(this.dir, key + '.jpg') : photo.file
      const part = path.join(this.dir, key + '.part')
      try {
        await fs.promises.writeFile(part, data)
        await fs.promises.rename(part, to)
      } catch (err) {
        await remove(part)
        this._tried.add(key)
        throw err
      }
      this._known.set(key, { ...photo, large: large ? to : (known?.large ?? photo.file) })
    })
    this._making = taking.catch(noop)
    return taking
  }

  // Makes a file's copies from the whole of it at `from`. Rejects if it can't.
  make(record: FileRecord, from: string): Promise<void> {
    const key = record.way + '-' + record.id
    this._tried.add(key)
    const making = this._making.then(() => this._make(key, from))
    this._making = making.catch(noop)
    return making
  }

  async _make(key: string, from: string): Promise<void> {
    const large = path.join(this.dir, key + '.jpg')
    const part = path.join(this.dir, key + '.part')
    try {
      await this._shrink!(from, large, LARGE)
      // From the first, so the photo itself is read once.
      await this._shrink!(large, part, SMALL)
      const size = jpegSize((await fs.promises.readFile(part)) as Uint8Array)
      if (size === null) throw new Error('UNREADABLE')
      const photo = this._photo(key, size.width, size.height)
      await fs.promises.rename(part, photo.file)
      this._known.set(key, photo)
    } catch (err) {
      await remove(part)
      await remove(large)
      throw err
    }
  }

  // A photo the user picked, copied to a file as it's read, since it can be
  // read only once: `file` is null when it isn't one, or couldn't be copied.
  // `done` deletes the copy.
  copying(picked: Picked): {
    picked: Picked
    file: () => string | null
    done: () => Promise<void>
  } {
    if (this._shrink === null || !isPhoto(picked.name.trim()) || (picked.size ?? 0) > MOST) {
      return { picked, file: () => null, done: async () => {} }
    }
    const name = b4a.toString(crypto.randomBytes(16), 'hex') + '.copy'
    const file = path.join(this.dir, name)
    this._copies.add(name)
    let whole = false
    const room = () => this._room(picked.size ?? MOST)
    async function* chunks() {
      let fd: number | null = null
      let bytes = 0
      try {
        if (await room()) fd = fs.openSync(file, 'w')
      } catch {}
      try {
        for await (const chunk of picked.chunks) {
          bytes += chunk.byteLength
          // Only the picture is lost if it can't be kept: the file still goes.
          if (fd !== null && (bytes > MOST || !(await written(fd, chunk)))) {
            shut(fd)
            fd = null
          }
          yield chunk
        }
        whole = fd !== null
      } finally {
        if (fd !== null) shut(fd)
      }
    }
    return {
      picked: { ...picked, chunks: chunks(), close: () => picked.close() },
      file: () => (whole ? file : null),
      done: async () => {
        await remove(file)
        this._copies.delete(name)
      }
    }
  }

  // A photo made small enough to go in a message of at most `max` bytes, as a
  // JPEG. Rejects if it can't.
  fit(from: string, max: number): Promise<Uint8Array> {
    const name = b4a.toString(crypto.randomBytes(16), 'hex') + '.copy'
    const file = path.join(this.dir, name)
    this._copies.add(name)
    const making = this._making.then(async () => {
      try {
        await this._shrink!(from, file, { size: SENT, max })
        return (await fs.promises.readFile(file)) as Uint8Array
      } finally {
        await remove(file)
        this._copies.delete(name)
      }
    })
    this._making = making.catch(noop)
    return making
  }

  // Deletes the copies of these, by `<way>-<id>`, for good: they're files like
  // any other from now on.
  clear(keys: string[]): Promise<void> {
    const clearing = this._making.then(async () => {
      for (const key of keys) {
        const photo = this._known.get(key)
        if (photo === undefined) continue
        await fs.promises.writeFile(path.join(this.dir, key + '.cleared'), '')
        this._cleared.add(key)
        this._known.delete(key)
        await remove(photo.file)
        await remove(photo.large)
      }
    })
    this._making = clearing.catch(noop)
    return clearing
  }

  // Deletes all but what `wanted` says, by `<way>-<id>`: their lines are gone.
  async keep(wanted: () => Set<string>): Promise<void> {
    this._forget(wanted())
    // Not under one being made, and asked again after it: its line may have
    // gone meanwhile.
    const sweeping = this._making.then(async () => {
      this._forget(wanted())
      for (const name of (await fs.promises.readdir(this.dir)) as string[]) {
        if (this._copies.has(name)) continue
        if (this._cleared.has(CLEARED.exec(name)?.[1] ?? '')) continue
        const key = NAME.exec(name)?.[1] ?? name.slice(0, -'.jpg'.length)
        if (!this._known.has(key)) await remove(path.join(this.dir, name))
      }
    })
    this._making = sweeping.catch(noop)
    return sweeping
  }

  _forget(keys: Set<string>): void {
    for (const known of [this._known, this._cleared]) {
      for (const key of known.keys()) if (!keys.has(key)) known.delete(key)
    }
  }

  // Whether a file that big can be here twice: it's sent from a copy too, and
  // that one comes first.
  async _room(bytes: number): Promise<boolean> {
    return bytes * 2 + SPARE <= (await this._free())
  }

  _photo(key: string, width: number, height: number): Photo {
    return {
      file: path.join(this.dir, key + '-' + width + 'x' + height + '.jpg'),
      width,
      height,
      large: path.join(this.dir, key + '.jpg')
    }
  }
}

async function written(fd: number, chunk: Uint8Array): Promise<boolean> {
  try {
    let at = 0
    while (at < chunk.byteLength) at += await fs.write(fd, chunk, at)
    return true
  } catch {
    return false
  }
}

function shut(fd: number): void {
  try {
    fs.closeSync(fd)
  } catch {}
}

async function remove(file: string): Promise<void> {
  await fs.promises.rm(file, { force: true }).catch(noop)
}

function noop() {}
