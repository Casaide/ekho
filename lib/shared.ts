import { clean } from './files.ts'
import type { Picked } from './files.ts'

// The most characters kept of what's shared: more than any message takes.
const LONGEST = 2000

// Something shared from another app, waiting for the user to say who it's
// for: words for the message box, files to send, or both.
export interface Shared {
  text: string
  // Only the start of its words was kept.
  cut: boolean
  files: Picked[]
  // How many files couldn't be opened.
  left: number
}

// As the other app gave it, `open` making a file of what stands for one. A
// message is one line, and in the box a new line sends: so is this.
export function shared<T extends { name: string }>(
  given: { text: string; files: T[]; left: number },
  open: (file: T) => Picked
): Shared {
  const chars = [...given.text.replace(/\s+/g, ' ').trim()]
  return {
    text: chars.slice(0, LONGEST).join(''),
    cut: chars.length > LONGEST,
    files: given.files.map((file) => ({ ...open(file), name: clean(file.name) })),
    left: given.left
  }
}

// Files nobody will send, let go.
export function drop(files: Picked[]): void {
  for (const file of files) file.close()
}
