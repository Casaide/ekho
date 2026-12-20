import EventEmitter from 'bare-events'

// Each feature starts on its own: one that throws gives its fallback (most
// often null, the feature off) and is said, never taking the app down with
// it. A path, an addon or a saved part that can't start is one feature.
//
// Events: failed (name, error), each time one doesn't start.
export default class Starts extends EventEmitter {
  failed: { name: string; error: string }[]

  constructor() {
    super()
    this.failed = []
  }

  run<T>(name: string, start: () => T, fallback: T): T {
    try {
      return start()
    } catch (err) {
      this._fail(name, err)
      return fallback
    }
  }

  async wait<T>(name: string, start: () => Promise<T>, fallback: T): Promise<T> {
    try {
      return await start()
    } catch (err) {
      this._fail(name, err)
      return fallback
    }
  }

  // What didn't start, one line each, for the banner; the whole error is
  // in `failed` and the log.
  message(): string {
    return this.failed
      .map((f) => f.name + " didn't start: " + f.error.split('\n')[0].slice(0, 100))
      .join('\n')
  }

  _fail(name: string, err: unknown): void {
    const error = err instanceof Error ? err.message : String(err)
    this.failed.push({ name, error })
    // Saying so must not undo the isolation.
    try {
      this.emit('failed', name, error)
    } catch {}
  }
}
