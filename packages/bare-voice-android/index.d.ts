import EventEmitter from 'bare-events'

export class Microphone extends EventEmitter {
  constructor(permission: { granted(): boolean; ask(): Promise<boolean> })
  readonly granted: boolean
  ask(): Promise<boolean>
  start(file: string): Promise<void>
  level(): number
  stop(): Promise<void>
}

export class Speaker extends EventEmitter {
  play(file: string, opts?: { at?: number; speed?: number }): Promise<void>
  at(): number
  setSpeed(speed: number): void
  stop(): void
}
