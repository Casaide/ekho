import EventEmitter from 'bare-events'

interface State {
  distributor: string | null
  endpoint: string | null
  p256dh?: string
  auth?: string
  status: 'none' | 'on' | 'failed' | 'gone'
  reason: string | null
}

interface UnifiedPush extends EventEmitter {
  ready(): void
  distributors(): { id: string; name: string }[]
  state(): State
  register(distributor: string, vapid: string, about?: string): void
  unregister(): void
  conversations(map: Record<string, { id: number; name: string }>): void
  addSender(id: string, distributor: string, vapid: string, about?: string): void
  removeSender(id: string): void
  senders(): {
    p256dh: string | null
    auth: string | null
    senders: Record<
      string,
      { distributor: string; endpoint: string | null; status: string; reason: string | null }
    >
  }
  setOpener(
    opener: { secret: string; names: Record<string, { id: number; name: string }> } | null
  ): void
  waiting(): { name: string; body: string }[]
  taken(names: string[]): void
  onScreen(on: boolean): void
  on(event: 'senders' | 'messages', listener: () => void): this
  on(event: 'endpoint', listener: (endpoint: string) => void): this
  on(event: 'failed', listener: (reason: string | null) => void): this
  on(event: 'unregistered', listener: () => void): this
  on(event: 'wake', listener: (wake: Record<string, unknown>) => void): this
}

declare const push: UnifiedPush

export = push
