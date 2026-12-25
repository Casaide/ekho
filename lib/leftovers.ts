import fs from 'bare-fs'
import path from 'bare-path'

const DAY = 24 * 60 * 60 * 1000

// Pictures ekho draws itself and draws again when they're needed: a signal for
// a notification, a code to show.
const DRAWN = /^(signal|code)-.*\.bmp(\.new)?$/

// Copies put aside of what couldn't be read, with when (lib/store.ts,
// lib/photos.ts). Never your notes: a copy of those may hold the only key to
// what's on your relay.
const ASIDE = /^(?!notes\.json)(?:\w+\.json\.\w+|photos\.damaged)-(\d{13})$/

// Drawn pictures older than a week.
export async function dropDrawn(dir: string, now = Date.now()): Promise<void> {
  for (const name of await names(dir)) {
    if (!DRAWN.test(name)) continue
    const file = path.join(dir, name)
    const { mtimeMs } = await fs.promises.stat(file)
    if (now - mtimeMs > 7 * DAY) await fs.promises.unlink(file)
  }
}

// Copies put aside over a month ago.
export async function dropAside(dir: string, now = Date.now()): Promise<void> {
  for (const name of await names(dir)) {
    const at = ASIDE.exec(name)
    if (at === null || now - Number(at[1]) < 30 * DAY) continue
    await fs.promises.rm(path.join(dir, name), { recursive: true })
  }
}

async function names(dir: string): Promise<string[]> {
  if (!fs.existsSync(dir)) return []
  return (await fs.promises.readdir(dir)) as string[]
}
