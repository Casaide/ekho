import { clean } from './files.ts'
import type { Picked } from './files.ts'
import { pieces } from './pieces.ts'

// The most bytes kept of what's shared: as many as the longest message.
const LONGEST = 2000

// Something shared from another app, waiting for the user to say who it's
// for: words for the message box, files to send, or both.
export interface Shared {
  text: string
  // Only the start of its words was kept.
  cut: boolean
  files: Picked[]
  // How many files were left out: they couldn't be opened, or were too many.
  left: number
  // The chat picked in Android's own share menu, by its id.
  to?: string
  // One of your own notes, not from another app.
  note?: boolean
}

// As the other app gave it, `open` making a file of what stands for one. A
// message is one line, and in the box a new line sends: so is this.
export function shared<T extends { name: string }>(
  given: { text: string; files: T[]; left: number; to?: string | null },
  open: (file: T) => Picked
): Shared {
  const [start = '', ...rest] = pieces(given.text.replace(/\s+/g, ' ').trim(), LONGEST)
  return {
    text: start,
    cut: rest.length > 0,
    files: given.files.map((file) => ({ ...open(file), name: clean(file.name) })),
    left: given.left,
    ...(given.to ? { to: given.to } : {})
  }
}

// Files nobody will send, let go.
export function drop(files: Picked[]): void {
  for (const file of files) file.close()
}
