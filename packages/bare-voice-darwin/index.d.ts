import EventEmitter from 'bare-events'

export class Speaker extends EventEmitter {
  play(file: string, opts?: { at?: number; speed?: number }): Promise<void>
  at(): number
  setSpeed(speed: number): void
  stop(): void
}
