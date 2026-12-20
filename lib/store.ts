import fs from 'bare-fs'
import path from 'bare-path'
import b4a from 'b4a'

// ekho's saved state as one JSON file on the device: contacts, threads and
// settings. Written to a temporary file first and renamed, so a crash
// mid-write never leaves a half-written file. Nothing saved is ever lost to
// a start that can't read it: a damaged file, or a part of it that won't
// load, is copied aside first (`state.json.<reason>-<time>`).
export default class Store {
  file: string
  damaged: boolean
  _kept: Set<string>

  constructor(file: string) {
    this.file = file
    this.damaged = false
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
    this._kept.add(reason)
    fs.copyFileSync(this.file, this.file + '.' + reason + '-' + Date.now())
  }

  save(data: unknown): void {
    fs.mkdirSync(path.dirname(this.file), { recursive: true })

    const tmp = this.file + '.tmp'
    fs.writeFileSync(tmp, JSON.stringify(data))
    fs.renameSync(tmp, this.file)
  }
}
