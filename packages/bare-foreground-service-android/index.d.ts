export interface StartOptions {
  title: string
  body?: string
  channel?: string
  awake?: boolean
  stopped?: string | null
}

export function start(opts: StartOptions): void
export function update(opts: StartOptions): void
export function stop(): void
export function background(): void
export function unrestricted(): boolean
export function askUnrestricted(): void
