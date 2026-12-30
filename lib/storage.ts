import EventEmitter from 'bare-events'
import fs from 'bare-fs'
import path from 'bare-path'
import b4a from 'b4a'
import { wanted } from './wanted.ts'
import type Messenger from './messenger.ts'
import type Photos from './photos.ts'
import type Pictures from './pictures.ts'
import type Previews from './previews.ts'
import type { Message } from './types.ts'

// What ekho takes on the disk, in bytes.
export interface Sizes {
  total: number
  // Left on the disk.
  free: number
  photos: number
  // How many photos those are.
  pictured: number
  previews: number
  // Voice notes. Missing up to v0.95.
  voices?: number
  // Streets of the map, kept as they're seen. Missing up to v0.96.
  streets?: number
  // Each language's, by its pair: `bg-en`.
  languages: Record<string, number>
  // Shared with linked devices. Missing up to v0.91.
  linked?: number
  // On their way between two people.
  files: number
  // Each chat's, by its id.
  chats: Record<string, ChatSizes>
}

export interface ChatSizes {
  photos: number
  previews: number
  messages: number
  voices?: number
}

export interface StorageOptions {
  messenger: Messenger
  previews: Previews
  pictures: Pictures
  photos: () => Photos | null
  free: () => Promise<number>
  linked: () => number
  // Stop translating with a pair's model, so it can go.
  stop: (pair: string) => Promise<unknown>
  // What it took last time it was counted.
  sizes?: Sizes | null
}

// The file of a photo as Photos names it: which, of its two sizes.
const PHOTO = /^((?:in|out)-[0-9a-f]{32})(?:-\d+x\d+)?\.jpg$/

// What ekho takes on the disk, counted when asked, and what the user clears of
// it by hand. What was counted last is there meanwhile.
//
// Events: change, when it was counted.
export default class Storage extends EventEmitter {
  dir: string
  sizes: Sizes | null

  _messenger: Messenger
  _previews: Previews
  _pictures: Pictures
  _photos: () => Photos | null
  _free: () => Promise<number>
  _linked: () => number
  _stop: (pair: string) => Promise<unknown>
  _counting: Promise<void> | null

  constructor(dir: string, opts: StorageOptions) {
    super()
    this.dir = dir
    this.sizes = opts.sizes ?? null

    this._messenger = opts.messenger
    this._previews = opts.previews
    this._pictures = opts.pictures
    this._photos = opts.photos
    this._free = opts.free
    this._linked = opts.linked
    this._stop = opts.stop
    this._counting = null
  }

  // Counted anew. One at a time: asked for meanwhile, it's the one running.
  count(): Promise<void> {
    this._counting ??= this._count().finally(() => {
      this._counting = null
    })
    return this._counting
  }

  async _count(): Promise<void> {
    const photos = await this._files('photos')
    const previews = await this._files('previews')
    const voices = await this._files('voice')
    const models = await this._files('models')
    const sizes: Sizes = {
      total: sum(await this._files('.')),
      free: await this._free(),
      photos: sum(photos),
      pictured: new Set([...photos.keys()].map(photoOf).filter(Boolean)).size,
      previews: sum(previews),
      voices: sum(voices),
      streets: sum(await this._files('streets')),
      languages: {},
      linked: this._linked(),
      files: sum(await this._files('files')),
      chats: {}
    }
    for (const [name, bytes] of models) {
      const pair = name.split(path.sep)[0]
      sizes.languages[pair] = (sizes.languages[pair] ?? 0) + bytes
    }

    const copies = new Map<string, number>()
    for (const [name, bytes] of photos) {
      const key = photoOf(name)
      if (key !== null) copies.set(key, (copies.get(key) ?? 0) + bytes)
    }
    for (const [id, thread] of this._messenger.threads()) {
      const files = await this._previews.files(await wanted(of(id, thread)))
      sizes.chats[id] = {
        photos: fileKeys(thread).reduce((all, key) => all + (copies.get(key) ?? 0), 0),
        previews: [...files].reduce((all, f) => all + (previews.get(f) ?? 0), 0),
        messages: b4a.byteLength(JSON.stringify(thread)),
        voices: fileKeys(thread).reduce((all, key) => all + (voices.get(key + '.m4a') ?? 0), 0)
      }
      // The screen first: a long chat takes a moment.
      await new Promise((resolve) => setImmediate(resolve))
    }
    this.sizes = sizes
    this.emit('change')
  }

  // Seen again, they're fetched again.
  async clearStreets(): Promise<void> {
    await fs.promises.rm(path.join(this.dir, 'streets'), { recursive: true, force: true })
    await this._recount()
  }

  async clearPreviews(): Promise<void> {
    await this._pictures.remove(await this._previews.clear(null))
    await this._recount()
  }

  // A chat's photos and previews. Its messages stay, voice notes too, and files
  // saved to the downloads.
  async clearChat(id: string): Promise<void> {
    const thread = this._messenger.threads().get(id) ?? []
    await this._photos()?.clear(fileKeys(thread))
    await this._pictures.remove(await this._previews.clear(await wanted(of(id, thread))))
    await this._recount()
  }

  async removeLanguage(pair: string): Promise<void> {
    await this._stop(pair)
    await fs.promises.rm(path.join(this.dir, 'models', pair), { recursive: true, force: true })
    await this._recount()
  }

  async dropChat(id: string): Promise<void> {
    this._messenger.dropParted(id)
    await this._recount()
  }

  // One running may have passed what's gone now.
  async _recount(): Promise<void> {
    await this._counting?.catch(() => {})
    await this.count()
  }

  // Every file in one of ekho's folders, by its path there, with its bytes.
  async _files(folder: string): Promise<Map<string, number>> {
    const files = new Map<string, number>()
    const root = path.join(this.dir, folder)
    const walk = async (dir: string): Promise<void> => {
      for (const entry of await entries(dir)) {
        const file = path.join(dir, entry.name)
        if (entry.isDirectory()) await walk(file)
        else files.set(path.relative(root, file), await bytesOf(file))
      }
    }
    await walk(root)
    return files
  }
}

function of(id: string, thread: Message[]): [string, Message][] {
  return thread.map((msg) => [id, msg])
}

function photoOf(name: string): string | null {
  return PHOTO.exec(name)?.[1] ?? null
}

function fileKeys(thread: Message[]): string[] {
  return thread
    .filter((msg) => msg.file !== undefined)
    .map((msg) => (msg.state === 'received' ? 'in-' : 'out-') + msg.file!.id)
}

function sum(files: Map<string, number>): number {
  return [...files.values()].reduce((all, bytes) => all + bytes, 0)
}

async function entries(dir: string): Promise<{ name: string; isDirectory(): boolean }[]> {
  try {
    return (await fs.promises.readdir(dir, { withFileTypes: true })) as any[]
  } catch {
    // Not made yet, or gone since.
    return []
  }
}

async function bytesOf(file: string): Promise<number> {
  try {
    return (await fs.promises.stat(file)).size
  } catch {
    return 0
  }
}
