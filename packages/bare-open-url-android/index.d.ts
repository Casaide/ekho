declare function open(url: string): void

declare namespace open {
  function opened(): string | null
}

export = open
