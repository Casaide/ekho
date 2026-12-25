import fs from 'bare-fs'
import path from 'bare-path'
import Hypercore from 'hypercore'

// A file as it travels: a Hypercore of its own, in a folder of its own, cut
// into blocks this long. Both sides work out from its size how many there
// are, so this can't change. Small, so a chat's messages on the same
// Bluetooth link never wait long behind one.
export const BLOCK = 16 * 1024

// How many blocks are written at a time.
const BATCH = 64

export function blocksOf(size: number): number {
  return Math.ceil(size / BLOCK)
}

// A connection a core goes over: whether all written to it so far has gone.
export interface Stream {
  flush(): Promise<boolean>
}

export interface Core {
  key: Uint8Array
  length: number
  byteLength: number
  contiguousLength: number
  ready(): Promise<void>
  append(blocks: Uint8Array[]): Promise<unknown>
  has(index: number): Promise<boolean>
  get(index: number, opts: { wait: false }): Promise<Uint8Array | null>
  download(range: { start: number; end: number }): { done(): Promise<boolean> }
  replicate(conn: unknown): unknown
  close(): Promise<void>
  on(event: 'download' | 'append', fn: () => void): void
  on(event: 'upload', fn: (index: number, bytes: number, to: { stream: Stream }) => void): void
}

export async function open(
  folder: string,
  key: Uint8Array | null,
  encryption: Uint8Array
): Promise<Core> {
  const core = new Hypercore(folder, key, { encryption: { key: encryption } }) as Core
  await core.ready()
  return core
}

// Fill a core of ours from `chunks`, never holding more than a batch of the
// file. Calls `wrote` with how much is in after each batch, and gives the
// size in the end.
export async function pack(
  core: Core,
  chunks: AsyncIterable<Uint8Array>,
  wrote: (bytes: number) => void
): Promise<number> {
  let block = new Uint8Array(BLOCK)
  let filled = 0
  let size = 0
  let batch: Uint8Array[] = []
  const flush = async () => {
    await core.append(batch)
    batch = []
    wrote(size)
  }
  for await (const chunk of chunks) {
    let at = 0
    while (at < chunk.byteLength) {
      const part = chunk.subarray(at, at + BLOCK - filled)
      block.set(part, filled)
      filled += part.byteLength
      at += part.byteLength
      size += part.byteLength
      if (filled < BLOCK) continue
      batch.push(block)
      block = new Uint8Array(BLOCK)
      filled = 0
      if (batch.length === BATCH) await flush()
    }
  }
  if (filled > 0) batch.push(block.subarray(0, filled))
  if (batch.length > 0) await flush()
  return size
}

// Whether all of it is here, and it's exactly as long as it was said to be.
export function whole(core: Core, size: number): boolean {
  const blocks = blocksOf(size)
  return core.length === blocks && core.byteLength === size && core.contiguousLength === blocks
}

// A core that's all here, written out block by block. Throws rather than
// come up short.
export async function unpack(
  core: Core,
  size: number,
  write: (chunk: Uint8Array) => Promise<void>
): Promise<void> {
  let bytes = 0
  for (let i = 0; i < blocksOf(size); i++) {
    const block = await core.get(i, { wait: false })
    if (block === null) throw new Error('INCOMPLETE')
    await write(block)
    bytes += block.byteLength
  }
  if (bytes !== size) throw new Error('INCOMPLETE')
}

// Delete a core's folder, once it's closed: moved out of the way first, so
// one half deleted is never opened again.
export async function discard(root: string, folder: string): Promise<void> {
  const from = path.join(root, folder)
  if (!fs.existsSync(from)) return
  const gone = path.join(root, 'gone-' + folder + '-' + Date.now())
  await fs.promises.rename(from, gone)
  await fs.promises.rm(gone, { recursive: true, force: true })
}

// Delete every folder but those in `keep`: left by a run that ended halfway.
export async function sweep(root: string, keep: Set<string>): Promise<void> {
  if (!fs.existsSync(root)) return
  for (const entry of await fs.promises.readdir(root, { withFileTypes: true })) {
    if (!entry.isDirectory() || keep.has(entry.name)) continue
    await fs.promises.rm(path.join(root, entry.name), { recursive: true, force: true })
  }
}
