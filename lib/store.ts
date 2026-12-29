import fs from 'bare-fs'
import path from 'bare-path'
import b4a from 'b4a'

// ekho's saved state as one JSON file on the device: contacts, threads and
// settings. Written to a temporary file first and renamed, so a crash
// mid-write never leaves a half-written file. Nothing saved is ever lost to
// a start that can't read it: a damaged file, or a part of it that won't
// load, is copied aside first (`state.json.<reason>-<time>`).
export default class Store {
  // Whether anything saved was put aside this run, in any of them.
  static aside = false

  file: string
  damaged: boolean
  _sync: boolean
  _kept: Set<string>

  // `sync`: on the disk for good once `save` returns, even if the battery
  // goes: slower, for what someone else acts on.
  constructor(file: string, opts: { sync?: boolean } = {}) {
    this.file = file
    this.damaged = false
    this._sync = opts.sync ?? false
    this._kept = new Set()
  }

  // The saved state, or null on first run or when the file is damaged (then
  // kept aside, and `damaged` set).
  load(): any {
    if (!fs.existsSync(this.file)) return null
    const text = b4a.toString(fs.readFileSync(this.file))
    try {
      return JSON.parse(text)
    } catch {
      this.damaged = true
      this.keep('damaged')
      return null
    }
  }

  // Copy the saved file aside, once per reason, before what it holds is
  // dropped or written over.
  keep(reason: string): void {
    if (this._kept.has(reason) || !fs.existsSync(this.file)) return
    // Even if there's no room for the copy: what it holds is dropped anyway.
    Store.aside = true
    fs.copyFileSync(this.file, this.file + '.' + reason + '-' + Date.now())
    this._kept.add(reason)
  }

  save(data: unknown, opts: { sync?: boolean } = {}): void {
    const lasting = opts.sync ?? this._sync
    fs.mkdirSync(path.dirname(this.file), { recursive: true })

    const tmp = this.file + '.tmp'
    fs.writeFileSync(tmp, JSON.stringify(data))
    if (lasting) sync(tmp)
    fs.renameSync(tmp, this.file)
    if (lasting) sync(path.dirname(this.file))
  }
}

function sync(file: string): void {
  const fd = fs.openSync(file, 'r')
  try {
    fs.fsyncSync(fd)
  } finally {
    fs.closeSync(fd)
  }
}
