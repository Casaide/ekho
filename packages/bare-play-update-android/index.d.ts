declare namespace update {
  interface State {
    state: 'none' | 'available' | 'downloading' | 'ready'
    // The new version's code, 0 when there's none.
    code: number
    percent: number
  }
}

declare const update: {
  installer(): string | null
  watch(fn: (state: update.State) => void): void
  check(): void
  start(): void
  finish(): void
}

export = update
