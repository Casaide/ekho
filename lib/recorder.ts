import EventEmitter from 'bare-events'
import { shapeOf } from './voice.ts'
import type { Voice } from './types.ts'

// The microphone, as packages/bare-voice-android has it. Event: interrupted, once
// something else has it, as a call.
export interface Mic extends EventEmitter {
  // Whether the user lets ekho use it.
  readonly granted: boolean
  // Asks them: whether they do.
  ask(): Promise<boolean>
  // Records to a file: resolves once it's listening. Rejects when it can't, as
  // during a call.
  start(file: string): Promise<void>
  // How loud it was since last asked, 0 to 1.
  level(): number
  // Resolves once the file is whole. Rejects when there's nothing in it.
  stop(): Promise<void>
}

export interface Recorded {
  file: string
  voice: Voice
}

// `asking`: for the microphone, the first time. `recording`: from when it was
// asked to. `held`: over, and waiting for a yes to send it.
export type Recording = 'off' | 'asking' | 'recording' | 'held'

// Where notes are recorded: a file of its own for each, and one that isn't
// wanted after all.
export interface Tape {
  fresh(): string
  drop(file: string): Promise<void>
}

export interface RecorderOptions {
  now?: () => number
  every?: number
}

// How often the level is asked for.
const EVERY = 100
// Shorter than this there's nothing said.
const SHORTEST = 700

// One voice note at a time, from the microphone to a file.
//
// Events: change, when it starts or ends; level (0 to 1) as it goes, with how
// long it's been in `ms`; full, when it's as long as it may be: it's held.
export default class Recorder extends EventEmitter {
  mic: Mic
  tape: Tape
  state: Recording
  ms: number

  _now: () => number
  _every: number
  _file: string
  _levels: number[]
  _since: number
  _most: number
  _timer: ReturnType<typeof setInterval> | null
  // Listening, or failing to: what stopping it waits for.
  _starting: Promise<void>
  // The one before, still letting go of the microphone.
  _stopping: Promise<unknown>
  // Which recording it is, so one given up on touches no later one.
  _turn: number

  constructor(mic: Mic, tape: Tape, opts: RecorderOptions = {}) {
    super()
    this.mic = mic
    this.tape = tape
    this.state = 'off'
    this.ms = 0

    this._now = opts.now ?? Date.now
    this._every = opts.every ?? EVERY
    this._file = ''
    this._levels = []
    this._since = 0
    this._most = 0
    this._timer = null
    this._starting = Promise.resolve()
    this._stopping = Promise.resolve()
    this._turn = 0

    mic.on('interrupted', () => this.hold())
  }

  // Starts one of at most `most` ms, once the microphone is allowed: true when
  // it was already, and false when it had to be asked for, with nothing recorded.
  // Rejects with NOT_ALLOWED, or NO_MIC when it can't be had now.
  async start(most: number): Promise<boolean> {
    if (this.state !== 'off') return false
    if (!this.mic.granted) {
      this._turnTo('asking')
      let allowed = false
      try {
        allowed = await this.mic.ask()
      } finally {
        this._turnTo('off')
      }
      if (!allowed) throw new Error('NOT_ALLOWED')
      return false
    }
    const turn = ++this._turn
    this.ms = 0
    this._levels = []
    this._most = most
    this._since = this._now()
    const file = this.tape.fresh()
    this._file = file
    this._starting = this._stopping.catch(noop).then(() => this.mic.start(file))
    this._turnTo('recording')
    try {
      await this._starting
    } catch {
      // Given up on meanwhile: nobody waits to hear.
      if (turn !== this._turn || !this._records()) return true
      this._end('off')
      this._drop(file)
      throw new Error('NO_MIC')
    }
    if (turn !== this._turn || !this._records()) return true
    // From when it listens, not from when it was asked to.
    this._since = this._now()
    this._timer = setInterval(() => this._tick(), this._every)
    return true
  }

  // Over, and kept for a yes, as when ekho goes off screen or it's full.
  hold(): void {
    if (this.state !== 'recording') return
    this._tick(true)
    this._end('held')
    this._stop()
  }

  // Over: what was said, or null when that's too short to be anything. Rejects
  // with NO_MIC when it couldn't be saved.
  async finish(): Promise<Recorded | null> {
    if (this.state !== 'recording' && this.state !== 'held') return null
    if (this.state === 'recording') {
      this._tick(true)
      this._stop()
    }
    this._end('off')
    const file = this._file
    const voice = { ms: Math.round(this.ms), shape: shapeOf(this._levels) }
    if (voice.ms < SHORTEST) {
      this._drop(file)
      return null
    }
    try {
      await this._stopping
    } catch {
      this._drop(file)
      throw new Error('NO_MIC')
    }
    return { file, voice }
  }

  // One finished that couldn't be sent: it waits for a yes again, as it's all
  // there is of what was said. False once another was begun.
  back({ file }: Recorded): boolean {
    if (this.state !== 'off' || file !== this._file) return false
    this._turnTo('held')
    return true
  }

  cancel(): void {
    if (this.state !== 'recording' && this.state !== 'held') return
    if (this.state === 'recording') this._stop()
    this._end('off')
    this._drop(this._file)
  }

  // Once nothing writes to it any more.
  _drop(file: string): void {
    const drop = () => this.tape.drop(file)
    this._stopping.then(drop, drop).catch(noop)
  }

  // Asked after waiting, as it may be over by then.
  _records(): boolean {
    return this.state === 'recording'
  }

  _tick(last = false): void {
    if (this._timer === null) return
    this.ms = Math.min(this._most, this._now() - this._since)
    const level = this.mic.level()
    this._levels.push(level)
    this.emit('level', level)
    if (last || this.ms < this._most) return
    this.hold()
    this.emit('full')
  }

  _stop(): void {
    const stopping = this._starting.then(() => this.mic.stop())
    this._stopping = stopping
    stopping.catch(noop)
  }

  _end(state: Recording): void {
    if (this._timer !== null) clearInterval(this._timer)
    this._timer = null
    this._turnTo(state)
  }

  _turnTo(state: Recording): void {
    if (state === this.state) return
    this.state = state
    this.emit('change')
  }
}

function noop() {}
