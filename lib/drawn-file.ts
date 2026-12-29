import fs from 'bare-fs'
import path from 'bare-path'

// Those asked for since ekho started: their paths are held on to, by a listener
// that runs while ekho is closed too, so they aren't to go (lib/leftovers.ts).
export const used = new Set<string>()

// A picture ekho draws, as the file `name` in `dir`, drawn once. `held`: its path
// is given out, so it stays.
export function drawnFile(dir: string, name: string, draw: () => Uint8Array, held = true): string {
  const file = path.join(dir, name)
  if (!fs.existsSync(file)) {
    fs.mkdirSync(dir, { recursive: true })
    // Whole or not at all: half of one would be kept for good.
    fs.writeFileSync(file + '.new', draw())
    fs.renameSync(file + '.new', file)
  }
  if (held) used.add(name)
  return file
}
