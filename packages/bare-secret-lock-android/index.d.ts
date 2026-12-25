declare const lock: {
  ready(): boolean
  seal(name: string, data: Uint8Array, title: string): Promise<Uint8Array | null>
  open(name: string, sealed: Uint8Array, title: string): Promise<Uint8Array | null>
  has(name: string): boolean
  forget(name: string): void
  copy(words: string, ms: number): void
  hide(view: unknown, on: boolean): void
}

export = lock
