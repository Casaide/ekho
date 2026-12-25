import EventEmitter from 'bare-events'
import b4a from 'b4a'
import { preview, host, rawImage, oembed } from './links.ts'
import type { Preview } from './links.ts'
import { jpegTurn } from './jpeg.ts'
import { drawn } from './drawn.ts'

// The slice of fetch that previews use.
export type Fetch = (
  url: string,
  opts: { headers?: Record<string, string>; redirect?: 'manual' }
) => Promise<Response>

export interface Response {
  ok: boolean
  status: number
  headers: { get(name: string): string | null }
  body: (AsyncIterable<Uint8Array> & { cancel(): Promise<void> }) | null
  text(): Promise<string>
  arrayBuffer(): Promise<ArrayBuffer>
}

// Keeps an image's bytes in a file, and gives the file's path: the native
// image view reads images from files.
export type Save = (name: string, bytes: Uint8Array) => Promise<string>

// One kept that way before, by its name; null if it's gone.
export type Read = (name: string) => Promise<{ file: string; bytes: Uint8Array } | null>

// Links, and pictures strangers name.
export interface Named {
  links: Set<string>
  pictures: Set<string>
}

// Where previews are kept between sessions, by link (lib/kept.ts, a
// Hyperbee), but for their pictures, which are files (lib/pictures.ts).
export interface Kept {
  get(url: string): Promise<KeptPreview | null>
  put(url: string, value: KeptPreview): Promise<unknown>
  prune(stays: (url: string, value: KeptPreview) => boolean): Promise<[string, KeptPreview][]>
}

export interface KeptPreview {
  // When it was fetched.
  at: number
  // Null: the link had nothing to show.
  preview: Preview | null
  // The name of its picture's file. Not there in one kept up to v0.89, which
  // held a small picture itself, base64, with its file extension.
  file?: string | null
  picture?: string | null
  ext?: string | null
}

// A link's preview is kept for good. How long a picture a stranger names is,
// as a camera's is another each time, and a link that had nothing to show up
// to v0.89, when a site in trouble counted as that.
const FRESH = 7 * 24 * 60 * 60 * 1000
const FRESH_NONE = 24 * 60 * 60 * 1000

// How new one kept is that no chat may seem to have yet.
const JUST = 60 * 60 * 1000

// The most read of a page, for its tags, and of an image; and how long to
// wait for each.
const PAGE = 512 * 1024
const IMAGE = 5 * 1024 * 1024
const TIMEOUT = 8000
// The most memory a picture may take once drawn: Android can't draw one over
// 104,857,600 bytes. A phone's 24 megapixel photo fits.
const DRAWN = 104_000_000

// Before the address of a picture a stranger names, where those are kept.
const PICTURE = 'picture '

// How many sites are asked at a time: a chat can open on forty links.
const AT_ONCE = 3

// The most times a link may send us on to another.
const HOPS = 5

// Image types the native image views decode on every platform.
const TYPES: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/gif': 'gif',
  'image/webp': 'webp'
}

// Link previews: a page's title, description and image, or a linked image
// itself. Fetched once each, and kept for the session; kept for good, with
// its picture, when given `kept` and `read`. A page that has nothing to show is
// remembered as null, and the link shows plain; one that can't be reached is
// tried again next session.
//
// Only https, for every step: a link, or what it redirects to, may name
// anything, a router on the home network too, and what's there has no
// certificate for the name, so nothing is asked of it. No more is read than
// a preview needs, whatever length the site says.
// Fetching tells the site this device's address, as any messenger's previews
// do.
//
// Events: preview (url), once a link has been tried: get says what it got.
// held (url), once what's kept has been looked at: held says what's there.
// cleared, when `cleared` changed.
export default class Previews extends EventEmitter {
  fetch: Fetch
  save: Save | null
  read: Read | null
  kept: Kept | null
  now: () => number
  // Cleared by the user: shown plain, and asked for again only at a tap
  // (`again`). Saved with ekho's state.
  cleared: Set<string>
  _known: Map<string, Preview | null>
  _pending: Set<string>
  // What's kept of links only looked up, never asked for.
  _held: Map<string, Preview | null>
  _looking: Set<string>
  // How many sites are being asked, and those to ask next, the latest first.
  _asking: number
  _waiting: (() => void)[]
  // How far each picture's file is to be turned, and the memory it takes.
  _drawn: Map<string, { turn: number; bytes: number }>

  // Without `save`, previews have no images; without `kept`, they last the
  // session.
  constructor(
    fetch: Fetch,
    opts: {
      save?: Save
      read?: Read
      kept?: Kept
      cleared?: string[]
      now?: () => number
    } = {}
  ) {
    super()
    this.fetch = fetch
    this.save = opts.save ?? null
    this.read = opts.read ?? null
    this.kept = opts.kept ?? null
    this.now = opts.now ?? Date.now
    this.cleared = new Set(opts.cleared ?? [])
    this._known = new Map()
    this._pending = new Set()
    this._held = new Map()
    this._looking = new Set()
    this._asking = 0
    this._waiting = []
    this._drawn = new Map()
  }

  // Whether a link's preview has been tried: then `get` says what it is,
  // a preview or none.
  tried(url: string): boolean {
    return this._known.has(url) || this.cleared.has(url)
  }

  // The preview if it's ready; null otherwise, starting to fetch it.
  get(url: string): Preview | null {
    if (this.cleared.has(url)) return null
    const known = this._known.get(url)
    if (known !== undefined) return known
    if (!this._pending.has(url)) this._load(url, HOPS)
    return null
  }

  // What's already here of a link, however old, asking no site for anything:
  // null for nothing, undefined while that's looked up.
  held(url: string): Preview | null | undefined {
    if (this.cleared.has(url)) return null
    const known = this._known.get(url)
    if (known) return known
    const held = this._held.get(url)
    if (held === undefined && !this._looking.has(url)) this._look(url)
    return held
  }

  // The files of these links' pictures, those that have one, and of the
  // pictures strangers name.
  async files({ links, pictures }: Named): Promise<Set<string>> {
    const files = new Set<string>()
    for (const key of keysOf(links, pictures)) {
      const file = (await this.kept!.get(key))?.file
      if (file) files.add(file)
    }
    return files
  }

  // Nothing kept of these, or of any. A link shows plain until `again`, in every
  // chat that has it; a picture a stranger names loads again once it's shown.
  // Gives the names of the files nothing needs now.
  async clear(named: Named | null): Promise<string[]> {
    const wanted = named === null ? null : keysOf(named.links, named.pictures)
    const files = new Set<string>()
    const left = await this.kept!.prune((key, { file }) => {
      if (wanted !== null && !wanted.has(key)) return true
      if (!key.startsWith(PICTURE)) this.cleared.add(key)
      this._known.delete(key)
      this._held.delete(key)
      if (file) files.add(file)
      return false
    })
    // Two pages may show one picture.
    for (const [, { file }] of left) if (file) files.delete(file)
    this.emit('cleared')
    return [...files]
  }

  // One cleared, wanted after all.
  again(url: string): void {
    if (!this.cleared.delete(url)) return
    this.emit('cleared')
    this.get(url)
  }

  // Only what's kept of these links, and of the pictures strangers name at
  // `pictures`: the rest are in no chat any more. Gives the names of the files
  // still wanted.
  async prune(urls: Iterable<string>, pictures: Iterable<string>): Promise<Set<string>> {
    const wanted = keysOf(urls, pictures)
    // One kept just now may be of a message that came since.
    const from = this.now() - JUST
    const left = await this.kept!.prune((key, { at }) => wanted.has(key) || at > from)
    for (const key of this.cleared) if (!wanted.has(key)) this.cleared.delete(key)
    const files = new Set<string>()
    for (const [key, { file, picture, ext }] of left) {
      if (file) files.add(file)
      // Written out again each time it's shown.
      else if (picture) files.add(name(key.replace(PICTURE, '')) + '.' + ext)
    }
    return files
  }

  async _look(url: string): Promise<void> {
    this._looking.add(url)
    let found: Preview | null = null
    try {
      const kept = (await this.kept?.get(url)) ?? null
      if (kept !== null) found = await this._unpack(url, kept)
    } catch {
      // Not readable: as if it weren't there.
    }
    if (found?.image) Object.assign(found, this._drawn.get(found.image))
    this._looking.delete(url)
    this._held.set(url, found)
    this.emit('held', url)
  }

  // The same for a picture a stranger names: only a picture, from that address
  // and nowhere it sends us on to. Kept apart, so a page one names as a picture
  // still has its preview.
  picture(url: string): Preview | null {
    const known = this._known.get(PICTURE + url)
    if (known !== undefined) return known
    if (!this._pending.has(PICTURE + url)) this._load(url, 0)
    return null
  }

  // With no `hops`, only a picture.
  async _load(url: string, hops: number): Promise<void> {
    const key = hops === 0 ? PICTURE + url : url
    this._pending.add(key)
    let result: Preview | null = null
    try {
      const kept = await this._fromKept(key, url, hops)
      if (kept !== undefined) {
        result = kept
      } else {
        result = hops === 0 ? await this._pictured(url) : await this._preview(url)
        await this._keepFor(key, result)
      }
    } catch {
      // Unreachable, slow or refused: the link shows plain, and is tried
      // again next session.
    }
    if (result?.image) Object.assign(result, this._drawn.get(result.image))
    this._pending.delete(key)
    this._held.delete(key)
    this._known.set(key, result)
    this.emit('preview', url)
  }

  async _preview(url: string): Promise<Preview | null> {
    const raw = rawImage(url)
    if (raw !== null) {
      const image = await this._image(raw)
      if (image === null) return null
      return { url, site: host(url), title: null, description: null, imageUrl: raw, image }
    }
    const embed = oembed(url)
    if (embed !== null) return this._embed(url, embed)

    const headers = { accept: 'text/html, image/*', 'user-agent': 'ekho (link preview)' }
    const found = await this._get(url, headers, (res) => this._page(url, res))
    if (found === null || found.imageUrl === null || found.image !== null) return found
    // The page's image is a bonus: the preview shows without it if it fails.
    await this._illustrate(found)
    return found
  }

  // A page's picture, from where it says that is. One that can't be shown is
  // never asked for again; one that couldn't be had is.
  async _illustrate(found: Preview, hops = HOPS): Promise<void> {
    try {
      found.image = await this._image(found.imageUrl!, hops)
      if (found.image === null && this.save !== null) found.imageUrl = null
    } catch {}
  }

  async _pictured(url: string): Promise<Preview | null> {
    const image = await this._image(url, 0)
    if (image === null) return null
    return { url, site: host(url), title: null, description: null, imageUrl: url, image }
  }

  async _page(url: string, res: Response): Promise<Preview | null> {
    if (!res.ok) return null
    const type = (res.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase()
    const length = Number(res.headers.get('content-length') ?? 0)

    // A link to an image: the image is the preview.
    if (type in TYPES) {
      const image = length <= IMAGE ? await this._keep(url, type, res) : null
      if (image === null) return null
      return { url, site: host(url), title: null, description: null, imageUrl: url, image }
    }

    if (!type.includes('html') || length > PAGE) return null
    return preview(url, b4a.toString(await start(res, PAGE)))
  }

  // A video's title, channel and thumbnail, from its oEmbed JSON.
  async _embed(url: string, from: string): Promise<Preview | null> {
    const about = await this._get(from, { accept: 'application/json' }, async (res) =>
      res.ok ? JSON.parse(b4a.toString(await start(res, PAGE))) : {}
    )
    if (typeof about.title !== 'string') return null
    const found: Preview = {
      url,
      site: typeof about.provider_name === 'string' ? about.provider_name : host(url),
      title: about.title,
      description: typeof about.author_name === 'string' ? about.author_name : null,
      imageUrl: typeof about.thumbnail_url === 'string' ? about.thumbnail_url : null,
      image: null
    }
    if (found.imageUrl !== null) await this._illustrate(found)
    return found
  }

  // A preview kept from before, with its picture. Undefined if there's none to
  // use.
  async _fromKept(key: string, url: string, hops: number): Promise<Preview | null | undefined> {
    if (this.kept === null) return undefined
    const kept = await this.kept.get(key)
    if (kept === null) return undefined
    const good = hops > 0 && (kept.preview !== null || kept.file !== undefined)
    const age = this.now() - kept.at
    if (!good && age > (kept.preview === null ? FRESH_NONE : FRESH)) return undefined
    const found = await this._unpack(url, kept)
    if (found === null) return null
    // Not had then, or let go since.
    if (found.image === null && found.imageUrl !== null) {
      await this._illustrate(found, hops)
      // Here to show, whether or not it could be kept.
      await this._keepFor(key, found).catch(noop)
    }
    return found.title === null && found.image === null ? null : found
  }

  // One kept, with its picture if that's here too.
  async _unpack(url: string, kept: KeptPreview): Promise<Preview | null> {
    if (kept.preview === null) return null
    const found = { ...kept.preview, image: null as string | null }
    if (kept.file) {
      const picture = this.read === null ? null : await this.read(kept.file)
      if (picture !== null) found.image = this._measure(picture.file, picture.bytes)
    } else if (kept.picture && this.save !== null) {
      found.image = await this._write(url, kept.ext!, b4a.from(kept.picture, 'base64'))
    }
    return found
  }

  async _keepFor(key: string, found: Preview | null): Promise<void> {
    if (this.kept === null) return
    await this.kept.put(key, {
      at: this.now(),
      preview: found === null ? null : { ...found, image: null },
      file: found?.image?.split('/').at(-1) ?? null
    })
  }

  // What `use` makes of a site's answer, which is closed after, read or not.
  // Redirects are followed here rather than by fetch, so that each is checked.
  async _get<T>(
    url: string,
    headers: Record<string, string>,
    use: (res: Response) => Promise<T>,
    hops = HOPS
  ): Promise<T> {
    if (this._asking === AT_ONCE) await new Promise<void>((resolve) => this._waiting.push(resolve))
    else this._asking++
    try {
      return await this._follow(url, headers, use, hops)
    } finally {
      // Its turn goes to the latest that waits: the end of a chat is what's
      // on show.
      const next = this._waiting.pop()
      if (next === undefined) this._asking--
      else next()
    }
  }

  async _follow<T>(
    url: string,
    headers: Record<string, string>,
    use: (res: Response) => Promise<T>,
    hops: number
  ): Promise<T> {
    let at = url
    for (let hop = 0; hop <= hops; hop++) {
      if (!/^https:\/\//i.test(at)) throw new Error('not https')
      const asked = this.fetch(at, { headers, redirect: 'manual' })
      let to: string | null
      try {
        const res = await timed(asked)
        to = res.status >= 300 && res.status <= 399 ? res.headers.get('location') : null
        // In trouble now: asked again next session.
        if (res.status === 429 || res.status >= 500) throw new Error('not now')
        if (to === null) return await use(res)
      } finally {
        // One that answers after we've given up is closed too.
        asked.then(close, noop)
      }
      at = new URL(to, at).href
    }
    throw new Error('too many redirects')
  }

  _image(url: string, hops = HOPS): Promise<string | null> {
    const headers = { accept: 'image/*' }
    const keep = async (res: Response) => {
      const type = (res.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase()
      const length = Number(res.headers.get('content-length') ?? 0)
      if (!res.ok || !(type in TYPES) || length > IMAGE) return null
      return this._keep(url, type, res)
    }
    return this._get(url, headers, keep, hops)
  }

  async _keep(url: string, type: string, res: Response): Promise<string | null> {
    if (this.save === null) return null
    // One byte over says it's too big.
    const bytes = await start(res, IMAGE + 1)
    if (bytes.byteLength > IMAGE) return null
    return this._write(url, TYPES[type], bytes)
  }

  // A picture's file to show, and which way up it is: null for one too big to
  // draw, one kept from before too.
  async _write(url: string, ext: string, bytes: Uint8Array): Promise<string | null> {
    if (memory(bytes) === null) return null
    return this._measure(await this.save!(name(url) + '.' + ext, bytes), bytes)
  }

  _measure(file: string, bytes: Uint8Array): string | null {
    const size = memory(bytes)
    if (size === null) return null
    this._drawn.set(file, { turn: jpegTurn(bytes), bytes: size })
    return file
  }
}

// What each is kept under.
function keysOf(links: Iterable<string>, pictures: Iterable<string>): Set<string> {
  return new Set([...links, ...[...pictures].map((url) => PICTURE + url)])
}

// What a picture takes once drawn; null for one too big to.
function memory(bytes: Uint8Array): number | null {
  const size = drawn(bytes)
  return size === null || size > DRAWN ? null : size
}

// The start of what a site sends, up to `max` bytes: the rest is never read.
// One that sends too slowly is given up on.
function start(res: Response, max: number): Promise<Uint8Array> {
  return timed(read(res, max, Date.now() + TIMEOUT))
}

async function read(res: Response, max: number, until: number): Promise<Uint8Array> {
  const chunks: Uint8Array[] = []
  let size = 0
  if (res.body === null) return b4a.alloc(0)
  for await (const chunk of res.body) {
    chunks.push(chunk)
    size += chunk.byteLength
    if (size >= max || Date.now() > until) break
  }
  return b4a.concat(chunks).subarray(0, max)
}

function close(res: Response): void {
  res.body?.cancel().catch(noop)
}

function noop(): void {}

// A promise, or an error once it's taken too long.
function timed<T>(promise: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | null = null
  const late = new Promise<never>((resolve, reject) => {
    timer = setTimeout(() => reject(new Error('timed out')), TIMEOUT)
  })
  return Promise.race([promise, late]).finally(() => clearTimeout(timer!))
}

// A file name for an address: the same address, the same file.
function name(url: string): string {
  let hash = 5381
  for (let i = 0; i < url.length; i++) hash = ((hash * 33) ^ url.charCodeAt(i)) >>> 0
  return hash.toString(16) + url.length.toString(16)
}
