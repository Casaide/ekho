import EventEmitter from 'bare-events'

// What plays a sound, as packages/bare-voice-* have it.
export interface Speaker extends EventEmitter {
  // From `at` ms in, `speed` times as fast, in place of what's playing. Resolves
  // once it's heard; rejects when it can't be played.
  play(file: string, opts: { at: number; speed: number }): Promise<void>
  // How far in it is, in ms.
  at(): number
  setSpeed(speed: number): void
  stop(): void
}

export interface PlayerOptions {
  speed?: number
  every?: number
}

export const SPEEDS = [1, 1.5, 2]
// How often what's drawn hears how far in it is.
const EVERY = 100

// Voice notes played one at a time, by whatever `key` names each. One stopped
// halfway goes on from there.
//
// Events: change, when what's playing does; progress, as it goes; end (key), when
// one was played to its end; failed (key); speed, once chosen.
export default class Player extends EventEmitter {
  speaker: Speaker
  // What's playing.
  key: string | null
  speed: number

  // How far in each was stopped, in ms.
  _left: Map<string, number>
  _timer: ReturnType<typeof setInterval> | null
  _turn: number
  // Not heard yet: from where it will be.
  _from: number | null
  _every: number

  constructor(speaker: Speaker, opts: PlayerOptions = {}) {
    super()
    this.speaker = speaker
    this.key = null
    this.speed = SPEEDS.includes(opts.speed!) ? opts.speed! : 1

    this._left = new Map()
    this._timer = null
    this._turn = 0
    this._from = null
    this._every = opts.every ?? EVERY

    speaker.on('end', () => this._ended())
    // Something else needs to be heard, as a call.
    speaker.on('interrupted', () => this.stop())
  }

  // How far in one is, in ms: 0 for one not begun.
  at(key: string): number {
    if (key !== this.key) return this._left.get(key) ?? 0
    return this._from ?? this.speaker.at()
  }

  async play(key: string, file: string): Promise<void> {
    if (key === this.key) return
    const from = this._left.get(key) ?? 0
    this._halt()
    const turn = ++this._turn
    this.key = key
    this._from = from
    this.emit('change')
    try {
      await this.speaker.play(file, { at: from, speed: this.speed })
    } catch {
      if (turn !== this._turn) return
      this.key = null
      this._from = null
      this._left.delete(key)
      this.emit('change')
      this.emit('failed', key)
      return
    }
    if (turn !== this._turn) return
    this._from = null
    this._timer = setInterval(() => this.emit('progress'), this._every)
  }

  stop(): void {
    if (this.key === null) return
    this._halt()
    this._turn++
    this.speaker.stop()
    this.emit('change')
  }

  // The next speed, round again after the fastest.
  faster(): void {
    this.speed = SPEEDS[(SPEEDS.indexOf(this.speed) + 1) % SPEEDS.length]
    if (this.key !== null && this._from === null) this.speaker.setSpeed(this.speed)
    this.emit('speed')
  }

  // Remembers where it is.
  _halt(): void {
    if (this.key !== null) this._left.set(this.key, this.at(this.key))
    if (this._timer !== null) clearInterval(this._timer)
    this._timer = null
    this._from = null
    this.key = null
  }

  _ended(): void {
    // Of one stopped just before.
    if (this.key === null || this._from !== null) return
    const key = this.key
    this._halt()
    this._left.delete(key)
    this.emit('change')
    this.emit('end', key)
  }
}
