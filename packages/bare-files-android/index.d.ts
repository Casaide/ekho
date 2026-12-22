declare namespace files {
  // A file the user picked, open for reading: `fd` is the caller's to close.
  // `size` is null when its owner doesn't say.
  interface Picked {
    fd: number
    name: string
    size: number | null
  }
}

declare const files: {
  pick(): Promise<files.Picked | null>
  // A new file in Downloads, hidden until `commit`, by its address.
  create(name: string): string
  // It open for writing, from its start: the caller's to close.
  write(uri: string): number
  commit(uri: string): void
  discard(uri: string): void
  // Open one in whichever app takes its kind.
  open(uri: string): void
}

export = files
