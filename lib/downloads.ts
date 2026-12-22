import fs from 'bare-fs'
import path from 'bare-path'
import type { Picked, Place, Saving } from './files.ts'

// Where files are read from and saved to. Read this much at a time.
const CHUNK = 256 * 1024

// A file read from its start, a piece at a time: in order, never by
// position, as it may be a stream from an app that keeps its files elsewhere.
async function* chunks(fd: number): AsyncGenerator<Uint8Array> {
  while (true) {
    const chunk = new Uint8Array(CHUNK)
    const read = await fs.read(fd, chunk)
    if (read === 0) return
    yield chunk.subarray(0, read)
  }
}

// A file already open, for Files to read and close.
export function pickedFrom(fd: number, name: string, size: number | null): Picked {
  return { name, size, chunks: chunks(fd), close: () => fs.closeSync(fd) }
}

// One on this computer, by its path.
export function pickedAt(file: string): Picked {
  const fd = fs.openSync(file, 'r')
  return pickedFrom(fd, path.basename(file), fs.fstatSync(fd).size)
}

// How many bytes can still be written where `dir` is.
export async function free(dir: string): Promise<number> {
  const { bavail, bsize } = (await fs.promises.statfs(dir)) as any
  return Number(bavail) * Number(bsize)
}

async function finish(fd: number): Promise<void> {
  try {
    await fs.fsync(fd)
  } finally {
    fs.closeSync(fd)
  }
}

// All of it, however many writes that takes.
async function writeAll(fd: number, chunk: Uint8Array): Promise<void> {
  let at = 0
  while (at < chunk.byteLength) {
    at += await fs.write(fd, chunk, at)
  }
}

// A folder on a computer: saved under another name first, and renamed once
// it's whole, never over a file that's there.
export class Folder implements Place {
  dir: string

  constructor(dir: string) {
    this.dir = dir
  }

  async create(name: string): Promise<Saving> {
    fs.mkdirSync(this.dir, { recursive: true })
    const ref = this._unused(name + '.ekho-part')
    const fd = fs.openSync(ref, 'wx')
    return {
      ref,
      write: (chunk) => writeAll(fd, chunk),
      commit: async () => {
        await finish(fd)
        const to = this._unused(name)
        fs.renameSync(ref, to)
        return to
      },
      close: () => fs.closeSync(fd)
    }
  }

  async discard(ref: string): Promise<void> {
    await fs.promises.rm(ref, { force: true })
  }

  // `trip.jpg`, or `trip (1).jpg` where there is one.
  _unused(name: string): string {
    const ext = path.extname(name)
    const base = path.basename(name, ext)
    for (let n = 0; ; n++) {
      const file = path.join(this.dir, n === 0 ? name : base + ' (' + n + ')' + ext)
      if (!fs.existsSync(file)) return file
    }
  }
}

// The slice of bare-files-android this uses.
export interface AndroidFiles {
  create(name: string): string
  write(uri: string): number
  commit(uri: string): void
  discard(uri: string): void
}

// Android's Downloads, where a file is hidden until it's whole.
export class Downloads implements Place {
  files: AndroidFiles

  constructor(files: AndroidFiles) {
    this.files = files
  }

  async create(name: string): Promise<Saving> {
    const ref = this.files.create(name)
    let fd: number
    try {
      fd = this.files.write(ref)
    } catch (err) {
      this.files.discard(ref)
      throw err
    }
    return {
      ref,
      write: (chunk) => writeAll(fd, chunk),
      commit: async () => {
        await finish(fd)
        this.files.commit(ref)
        return ref
      },
      close: () => fs.closeSync(fd)
    }
  }

  async discard(ref: string): Promise<void> {
    this.files.discard(ref)
  }
}
