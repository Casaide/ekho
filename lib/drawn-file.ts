import fs from 'bare-fs'
import path from 'bare-path'

// Those asked for since ekho started: their paths are held on to, by a listener
// that runs while ekho is closed too, so they aren't to go (lib/leftovers.ts).
export const used = new Set<string>()

const DAY = 24 * 60 * 60 * 1000

// A picture ekho draws, as the file `name` in `dir`, drawn once. `held`: its path
// is given out, so it stays. Its date says the day it was last wanted, for
// lib/leftovers.ts to go by.
export function drawnFile(dir: string, name: string, draw: () => Uint8Array, held = true): string {
  const file = path.join(dir, name)
  const found = fs.existsSync(file) ? fs.statSync(file) : null
  // One with nothing in it was never written out, as when the power went.
  if (found === null || found.size === 0) {
    fs.mkdirSync(dir, { recursive: true })
    // Whole or not at all: half of one would be kept for good.
    fs.writeFileSync(file + '.new', draw())
    fs.renameSync(file + '.new', file)
  } else if (Date.now() - found.mtimeMs > DAY) {
    const now = Date.now() / 1000
    fs.utimesSync(file, now, now)
  }
  if (held) used.add(name)
  return file
}
