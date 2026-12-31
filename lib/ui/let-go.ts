// Android ends an app that holds more than 51,200 references from native code
// ("global reference table overflow"), and bare-native holds some for every
// view until the garbage collector has seen that it's gone, destroyed or not.
// The collector goes by JavaScript's own memory, where a view is small: left
// alone, it let 49,000 pile up between two collections, with settings open.

// How many references may be made before old ones are let go of. The screens
// showing hold some 7,000, and collecting takes a moment while more are made.
export const MANY = 15_000

// Bigger than what starts a collection (64 MB), never touched, so it takes no
// memory of its own.
const PRESSURE = 128 * 1024 * 1024

// Asks for a collection soon. JavaScript has no way to say so, but memory held
// outside its heap counts towards one.
export function collect(): void {
  try {
    new ArrayBuffer(PRESSURE)
  } catch {
    // No room for it: the collector has run already, looking for some.
  }
}

// Counts references as views are made, and lets go of old ones in time.
export default class LetGo {
  made: number
  many: number
  collect: () => void

  constructor(opts: { many?: number; collect?: () => void } = {}) {
    this.made = 0
    this.many = opts.many ?? MANY
    this.collect = opts.collect ?? collect
  }

  add(references: number): void {
    this.made += references
    if (this.made < this.many) return
    this.made = 0
    this.collect()
  }
}
