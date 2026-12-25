import EventEmitter from 'bare-events'

// A while after start, when nothing's waited for any more; then once a day.
const FIRST = 2 * 60 * 1000
const EVERY = 24 * 60 * 60 * 1000

// Deletes by itself what nobody needs any more, one kind after another, each on
// its own: one that fails costs only that kind, until the next day.
//
// Events: failed (name, error).
export default class Cleaner extends EventEmitter {
  jobs: Record<string, () => unknown>
  first: number
  every: number

  _timer: ReturnType<typeof setTimeout> | null
  _running: Promise<void> | null
  _again: boolean
  _closed: boolean

  constructor(jobs: Record<string, () => unknown>, opts: { first?: number; every?: number } = {}) {
    super()
    this.jobs = jobs
    this.first = opts.first ?? FIRST
    this.every = opts.every ?? EVERY

    this._timer = null
    this._running = null
    this._again = false
    this._closed = false
  }

  start(): void {
    this._wait(this.first)
  }

  // Now, as after something was deleted by hand; once more after the one
  // running, which may have passed it already.
  run(): Promise<void> {
    if (this._running !== null) this._again = true
    else this._running = this._run()
    return this._running
  }

  close(): Promise<void> {
    this._closed = true
    if (this._timer !== null) clearTimeout(this._timer)
    this._timer = null
    return this._running ?? Promise.resolve()
  }

  _wait(ms: number): void {
    if (this._timer !== null) clearTimeout(this._timer)
    this._timer = this._closed ? null : setTimeout(() => this.run(), ms)
  }

  async _run(): Promise<void> {
    // Said to be running before a job is, as one may ask for another run.
    await null
    do {
      this._again = false
      for (const [name, job] of Object.entries(this.jobs)) {
        if (this._closed) break
        try {
          await job()
        } catch (err) {
          this.emit('failed', name, err)
        }
      }
    } while (this._again && !this._closed)
    this._running = null
    this._wait(this.every)
  }
}
