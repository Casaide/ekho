declare namespace files {
  // A file the user picked, open for reading: `fd` is the caller's to close.
  // `size` is null when its owner doesn't say.
  interface Picked {
    fd: number
    name: string
    size: number | null
  }

  // What another app shared: words, files, or both, and how many files
  // couldn't be opened.
  interface Shared {
    text: string
    files: Picked[]
    left: number
    // The chat picked in the share menu itself, by its id.
    to: string | null
  }

  // A chat in the share menu: `picture` is an image file, `files` whether it
  // takes more than words, `link` what opens it.
  interface Offer {
    id: string
    name: string
    picture: string | null
    person: boolean
    files: boolean
    link: string
  }
}

declare const files: {
  pick(): Promise<files.Picked | null>
  // Photos the user has, none if they cancelled, and how many couldn't be
  // opened.
  photos(): Promise<{ files: files.Picked[]; left: number }>
  // A photo taken now in the phone's camera app.
  take(): Promise<files.Picked | null>
  // A folder on this phone to write to from now on, by its address: rejects
  // with NOT_HERE for one that's elsewhere.
  folder(): Promise<{ uri: string } | null>
  release(folder: string): void
  // A new file in it, by its address; `write` opens it too.
  createIn(folder: string, name: string): string
  read(uri: string): number
  remove(uri: string): void
  // What was shared since last asked, once.
  shared(): files.Shared | null
  // Called when something is shared while the app runs.
  onshared(fn: () => void): void
  // The chats in the share menu, the first to come first, in place of those
  // before.
  offer(chats: files.Offer[]): void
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
