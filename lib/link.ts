import EventEmitter from 'bare-events'

export type LinkState = 'off' | 'connecting' | 'on' | 'waiting' | 'failed'

// What an open connection gives back: a way to close it, and word when it
// closes by itself.
export interface Connection {
  close(): void
  on(event: 'close', fn: () => void): unknown
}

// A failure only the user can fix (a wrong password, Bluetooth blocked):
// retrying would fail the same way, so the link stops and says so.
export class FatalError extends Error {
  fatal: boolean

  constructor(message: string) {
    super(message)
    this.fatal = true
  }
}

// Word to a connection still opening that it's no longer wanted, so it lets
// go of what it holds at once (a radio, a port) rather than when it gives up.
export interface Stopping {
  stopped: boolean
  onstop: (() => void) | null
}

export interface Timers {
  setTimeout(fn: () => void, ms: number): unknown
  clearTimeout(timer: unknown): void
}

const RETRY = [5_000, 15_000, 60_000]
// How long a connection stays up before its next drop retries from the start.
const STEADY = 30_000

// One connection that should stay up while it's wanted: the radio, or IRC.
// It holds the single state the screen shows, and does the retrying.
//
// `connect` opens a connection, reporting progress through `detail`, and
// resolves once it's usable. Rejecting with a FatalError stops the link;
// any other rejection, or a close nobody asked for, retries after 5 s, 15 s,
// then every minute. Retrying starts over only once a connection has stayed
// up for `steady` (30 s): one that drops as soon as it opens (a server that
// takes the connection and hangs up) keeps backing off.
//
// Events: change (when state or detail change).
export default class Link<C extends Connection = Connection> extends EventEmitter {
  name: string
  state: LinkState
  detail: string
  wanted: boolean
  connection: C | null
  retry: number[]
  steady: number
  timers: Timers

  _connect: (detail: (text: string) => void, stopping: Stopping) => Promise<C>
  _stopping: Stopping | null
  _attempt: number
  _failures: number
  _timer: unknown
  _steadyTimer: unknown
  _paused: boolean
  // The wait before the try under way, and whether one after a wait failed.
  _waited: number
  _given: boolean

  constructor(
    name: string,
    connect: (detail: (text: string) => void, stopping: Stopping) => Promise<C>,
    opts: { retry?: number[]; steady?: number; timers?: Timers } = {}
  ) {
    super()

    this.name = name
    this.state = 'off'
    this.detail = ''
    this.wanted = false
    this.connection = null
    this.retry = opts.retry ?? RETRY
    this.steady = opts.steady ?? STEADY
    this.timers = opts.timers ?? {
      setTimeout: (fn, ms) => setTimeout(fn, ms),
      clearTimeout: (timer) => clearTimeout(timer as ReturnType<typeof setTimeout>)
    }

    this._connect = connect
    this._stopping = null
    this._attempt = 0
    this._failures = 0
    this._timer = null
    this._steadyTimer = null
    this._paused = false
    this._waited = 0
    this._given = false
  }

  // On its way up, with nothing yet saying it won't get there: false once a
  // try made after a wait failed too, until it's up again. The first ones fail
  // at once when the network is only just coming back.
  get settling(): boolean {
    return (this.state === 'connecting' || this.state === 'waiting') && !this._given
  }

  // Want the connection up, and keep it up. Starting again while connecting
  // or connected does nothing; from `waiting` or `failed` it tries now.
  start(): void {
    this.wanted = true
    if (this.state === 'connecting' || this.state === 'on') return
    this._failures = 0
    this._afresh()
    this._open()
  }

  // No longer wanted: close it, and stop retrying. `why`, if there's something
  // to say about it.
  stop(why = ''): void {
    this.wanted = false
    this._close()
    this._set('off', why)
  }

  // Close for now, as when Android pauses the app, but keep wanting it.
  pause(): void {
    if (this._paused) return
    this._paused = true
    this._close()
    if (this.wanted) this._set('off', 'paused')
  }

  // Back from a pause: reconnect if it's wanted.
  resume(): void {
    if (!this._paused) return
    this._paused = false
    if (this.wanted) {
      this._failures = 0
      this._afresh()
      this._open()
    }
  }

  _open(): void {
    this._cancelRetry()
    const attempt = ++this._attempt
    const stopping: Stopping = { stopped: false, onstop: null }
    this._stopping = stopping
    this._set('connecting', '')

    // One that throws before it's under way fails like one that rejects: a
    // bad setting stops this link, never the app.
    new Promise<C>((resolve) =>
      resolve(
        this._connect((text) => {
          if (attempt === this._attempt) this._set('connecting', text)
        }, stopping)
      )
    ).then(
      (connection) => {
        // Stopped, paused or restarted while this was opening.
        if (attempt !== this._attempt) return connection.close()

        this._stopping = null
        this.connection = connection
        this._afresh()
        this._steadyTimer = this.timers.setTimeout(() => {
          this._steadyTimer = null
          this._failures = 0
        }, this.steady)
        this._set('on', '')

        connection.on('close', () => {
          if (this.connection !== connection) return
          this.connection = null
          this._cancelSteady()
          this._dropped('connection closed')
        })
      },
      (err: Error & { fatal?: boolean }) => {
        if (attempt !== this._attempt) return
        this._stopping = null
        if (err.fatal) return this._set('failed', err.message)
        if (this._waited > 0) this._given = true
        this._dropped(err.message)
      }
    )
  }

  _dropped(reason: string): void {
    if (!this.wanted || this._paused) return this._set('off', '')

    const wait = this.retry[Math.min(this._failures++, this.retry.length - 1)]
    this._waited = wait
    this._set('waiting', reason + ', retrying in ' + Math.round(wait / 1000) + ' s')
    this._timer = this.timers.setTimeout(() => {
      this._timer = null
      this._open()
    }, wait)
  }

  _afresh(): void {
    this._waited = 0
    this._given = false
  }

  _close(): void {
    this._cancelRetry()
    this._cancelSteady()
    this._attempt++
    const stopping = this._stopping
    this._stopping = null
    if (stopping !== null) {
      stopping.stopped = true
      stopping.onstop?.()
    }
    const connection = this.connection
    this.connection = null
    if (connection !== null) connection.close()
  }

  _cancelRetry(): void {
    if (this._timer !== null) this.timers.clearTimeout(this._timer)
    this._timer = null
  }

  _cancelSteady(): void {
    if (this._steadyTimer !== null) this.timers.clearTimeout(this._steadyTimer)
    this._steadyTimer = null
  }

  _set(state: LinkState, detail: string): void {
    if (state === this.state && detail === this.detail) return
    this.state = state
    this.detail = detail
    this.emit('change')
  }
}
