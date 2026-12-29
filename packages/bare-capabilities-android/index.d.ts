import EventEmitter from 'bare-events'

export interface Call {
  id: string
  // The package asking, signed with a key the app trusts.
  caller: string
  verb: string
  params: Record<string, unknown>
}

interface Capabilities extends EventEmitter {
  error: string | null
  ready(): boolean
  answer(id: string, value: unknown): void
  fail(id: string, code: 'away' | 'denied' | 'unknown' | 'failed', text: string): void
  news(event: string): void
  on(event: 'call', listener: (call: Call) => void): this
  on(event: 'broken', listener: (reason: string) => void): this
}

declare const capabilities: Capabilities
export default capabilities
