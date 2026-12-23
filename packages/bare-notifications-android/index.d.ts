import EventEmitter from 'bare-events'

interface Notifications extends EventEmitter {
  readonly granted: boolean
  ready(channel?: string): void
  allowed(names: string[]): boolean
  request(names?: string[]): Promise<boolean>
  show(
    id: number,
    opts: {
      title: string
      body?: string
      quiet?: boolean
      person?: { key: string; name: string; picture?: string | null } | null
    }
  ): void
  cancel(id?: number): void
  opened(): number | null
  on(event: 'open', listener: (id: number) => void): this
  on(event: 'permission', listener: (granted: boolean) => void): this
}

declare const notifications: Notifications

export = notifications
