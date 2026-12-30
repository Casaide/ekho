import fs from 'bare-fs'
import path from 'bare-path'
import { used } from './drawn-file.ts'

const DAY = 24 * 60 * 60 * 1000

// Pictures ekho draws itself and draws again when they're needed: cards, a
// code to show, and signals from before there were cards.
const DRAWN = /^(signal|code|card)-.*\.bmp(\.new)?$/

// Copies put aside of what couldn't be read, with when (lib/store.ts,
// lib/photos.ts). Only those named here: another file's may hold the only key to
// something, as that of private notes does, and is never to go by itself.
const ASIDE =
  /^(?:(?:state|profiles|rooms|files)\.json\.[\w-]+|(?:photos|voice)\.damaged)-(\d{13})$/

// The most drawn pictures take together, those in use aside.
const MOST = 64 * 1024 * 1024

// Drawn pictures nothing has wanted for a week, and those wanted longest ago past
// `most` bytes, but those in use.
export async function dropDrawn(dir: string, now = Date.now(), most = MOST): Promise<void> {
  const kept: { file: string; size: number; at: number }[] = []
  for (const name of await names(dir)) {
    if (!DRAWN.test(name) || used.has(name)) continue
    const file = path.join(dir, name)
    const { mtimeMs, size } = await fs.promises.stat(file)
    kept.push({ file, size, at: mtimeMs })
  }
  kept.sort((a, b) => b.at - a.at)
  let total = 0
  for (const { file, size, at } of kept) {
    total += size
    if (now - at > 7 * DAY || total > most) await fs.promises.unlink(file)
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
