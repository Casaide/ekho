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
export function bars(dark: boolean): void
export function unrestricted(): boolean
export function askUnrestricted(): void
export function check(minutes: number): void
export interface LastStop {
  reason: 'killed' | 'swiped' | 'boot' | 'update'
  at: number
}
export function lastStop(): LastStop | null
export interface Exit {
  process: string
  reason: string
  status: number
  description: string
  importance: number
  memory: number
  at: number
  stack?: string
  trace?: string
}
export function exits(): Exit[]
// What the listener watches while the app is closed: the Nostr key messages
// come to and its secret (hex), the relays, saved contacts' keys by name, and
// those who get through without being contacts, and the files offered that the app has already.
export interface Listen {
  pub: string
  secret: string
  relays: string[]
  names: Record<string, string>
  chats: Record<
    string,
    {
      id: number
      person: string | null
      picture: string | null
      called: string[]
      files: boolean
    }
  >
  others: string[]
  offered: string[]
}
export function listen(config: Listen | null, bound?: boolean): void
export function listenWrite(config: Listen | null): void
