import fs from 'bare-fs'
import path from 'bare-path'
import b4a from 'b4a'

// The most each of the two files holds.
const MOST = 512 * 1024

// Warnings and errors in `errors.log`, for reading a run that died, with
// what came before it in `errors.previous.log`: the run before, or this one's
// earlier lines once the file is full. Never more than twice `most` bytes, and
// one that can't be written costs only the file.
export default class ErrorFile {
  file: string
  previous: string
  most: number

  _size: number

  constructor(dir: string, opts: { most?: number } = {}) {
    this.file = path.join(dir, 'errors.log')
    this.previous = path.join(dir, 'errors.previous.log')
    this.most = opts.most ?? MOST

    this._size = 0

    try {
      fs.mkdirSync(dir, { recursive: true })
      if (fs.existsSync(this.file)) fs.renameSync(this.file, this.previous)
      this._cut()
    } catch {}
  }

  add(line: string): void {
    const bytes = b4a.from(line + '\n').subarray(0, this.most)
    try {
      if (this._size + bytes.byteLength > this.most) {
        fs.renameSync(this.file, this.previous)
        this._size = 0
      }
      fs.appendFileSync(this.file, bytes)
      this._size += bytes.byteLength
    } catch {}
  }

  // The last `most` lines from before.
  before(most: number): string[] {
    try {
      const text = b4a.toString(fs.readFileSync(this.previous) as Uint8Array)
      return text.split('\n').filter(Boolean).slice(-most)
    } catch {
      return []
    }
  }

  // One written before there was a limit keeps its end, read without the rest.
  _cut(): void {
    if (!fs.existsSync(this.previous)) return
    const { size } = fs.statSync(this.previous)
    if (size <= this.most) return
    const end = b4a.alloc(this.most)
    const fd = fs.openSync(this.previous, 'r')
    try {
      fs.readSync(fd, end, 0, this.most, size - this.most)
    } finally {
      fs.closeSync(fd)
    }
    fs.writeFileSync(this.previous, end)
  }
}
