import fs from 'bare-fs'
import path from 'bare-path'

// The most room the pictures of link previews may take.
const MAX = 200 * 1024 * 1024

// The pictures of link previews, a file each: the system's image views read
// files. Kept for good, but for the oldest once there are too many.
export default class Pictures {
  dir: string
  max: number
  // Done once what's to go is gone: nothing is read or saved meanwhile.
  _trimmed: Promise<void>

  constructor(dir: string, opts: { max?: number } = {}) {
    this.dir = dir
    this.max = opts.max ?? MAX
    this._trimmed = Promise.resolve()
  }

  async save(name: string, bytes: Uint8Array): Promise<string> {
    await this._trimmed
    await fs.promises.mkdir(this.dir, { recursive: true })
    const file = path.join(this.dir, name)
    await fs.promises.writeFile(file, bytes)
    return file
  }

  // One saved before; null if it's gone.
  async read(name: string): Promise<{ file: string; bytes: Uint8Array } | null> {
    await this._trimmed
    const file = path.join(this.dir, name)
    try {
      return { file, bytes: (await fs.promises.readFile(file)) as Uint8Array }
    } catch {
      return null
    }
  }

  // The oldest gone, until the rest fit.
  trim(): Promise<void> {
    const trimming = this._trim()
    this._trimmed = trimming.catch(() => {})
    return trimming
  }

  async _trim(): Promise<void> {
    await fs.promises.mkdir(this.dir, { recursive: true })
    const files: { file: string; size: number; at: number }[] = []
    for (const name of await fs.promises.readdir(this.dir)) {
      const file = path.join(this.dir, name as string)
      const { size, mtimeMs } = await fs.promises.stat(file)
      files.push({ file, size, at: mtimeMs })
    }
    files.sort((a, b) => b.at - a.at)
    let left = this.max
    for (const { file, size } of files) {
      left -= size
      if (left < 0) await fs.promises.unlink(file)
    }
  }
}
