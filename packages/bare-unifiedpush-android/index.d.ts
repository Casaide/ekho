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
  on(event: 'endpoint', listener: (endpoint: string) => void): this
  on(event: 'failed', listener: (reason: string | null) => void): this
  on(event: 'unregistered', listener: () => void): this
  on(event: 'wake', listener: (wake: Record<string, unknown>) => void): this
}

declare const push: UnifiedPush

export = push
