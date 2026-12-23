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

// Where previews are kept between sessions, by link (lib/kept.ts, a
// Hyperbee): small, so a picture is kept only up to SMALL.
export interface Kept {
  get(url: string): Promise<KeptPreview | null>
  put(url: string, value: KeptPreview): Promise<unknown>
}

export interface KeptPreview {
  // When it was fetched.
  at: number
  // Null: the link had nothing to show.
  preview: Preview | null
  // The picture, base64, with its file extension, if small enough to keep.
  picture: string | null
  ext: string | null
}

// The biggest picture kept, and how long a preview, or a link with none,
// is kept before it's fetched again.
const SMALL = 64 * 1024
const FRESH = 7 * 24 * 60 * 60 * 1000
const FRESH_NONE = 24 * 60 * 60 * 1000

// The most read of a page, for its tags, and of an image; and how long to
// wait for each.
const PAGE = 512 * 1024
const IMAGE = 5 * 1024 * 1024
const TIMEOUT = 8000
// The most memory a picture may take once drawn: Android can't draw one over
// 104,857,600 bytes. A phone's 24 megapixel photo fits.
const DRAWN = 104_000_000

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
// itself. Fetched once each, and kept for the session; kept beyond it too,
// with a small picture, when given `kept`. A page that has nothing to show is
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
export default class Previews extends EventEmitter {
  fetch: Fetch
  save: Save | null
  kept: Kept | null
  now: () => number
  _known: Map<string, Preview | null>
  _pending: Set<string>
  // The picture of each preview fetched this session, to keep with it.
  _pictures: Map<string, { bytes: Uint8Array; ext: string }>
  // How far each picture's file is to be turned, and the
  // memory it takes.
  _drawn: Map<string, { turn: number; bytes: number }>

  // Without `save`, previews have no images; without `kept`, they last the
  // session.
  constructor(fetch: Fetch, opts: { save?: Save; kept?: Kept; now?: () => number } = {}) {
    super()
    this.fetch = fetch
    this.save = opts.save ?? null
    this.kept = opts.kept ?? null
    this.now = opts.now ?? Date.now
    this._known = new Map()
    this._pending = new Set()
    this._pictures = new Map()
    this._drawn = new Map()
  }

  // Whether a link's preview has been tried: then `get` says what it is,
  // a preview or none.
  tried(url: string): boolean {
    return this._known.has(url)
  }

  // The preview if it's ready; null otherwise, starting to fetch it.
  get(url: string): Preview | null {
    const known = this._known.get(url)
    if (known !== undefined) return known
    if (!this._pending.has(url)) this._load(url, HOPS)
    return null
  }

  // The same for a picture a stranger names: only a picture, from that address
  // and nowhere it sends us on to.
  picture(url: string): Preview | null {
    const known = this._known.get(url)
    if (known !== undefined) return known
    if (!this._pending.has(url)) this._load(url, 0)
    return null
  }

  // With no `hops`, only a picture.
  async _load(url: string, hops: number): Promise<void> {
    this._pending.add(url)
    let result: Preview | null = null
    try {
      const kept = await this._fromKept(url, hops)
      if (kept !== undefined) {
        result = kept
      } else {
        result = hops === 0 ? await this._pictured(url) : await this._preview(url)
        await this._keepFor(url, result)
      }
    } catch {
      // Unreachable, slow or refused: the link shows plain, and is tried
      // again next session.
    }
    if (result?.image) Object.assign(result, this._drawn.get(result.image))
    // Only wanted for keeping it.
    this._pictures.delete(result?.imageUrl ?? url)
    this._pending.delete(url)
    this._known.set(url, result)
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
    try {
      found.image = await this._image(found.imageUrl)
    } catch {}
    return found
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
    if (found.imageUrl === null) return found
    try {
      found.image = await this._image(found.imageUrl)
    } catch {}
    return found
  }

  // A preview kept from before, if fresh: its picture written back to a
  // file to show. Undefined if there's none to use.
  async _fromKept(url: string, hops: number): Promise<Preview | null | undefined> {
    if (this.kept === null) return undefined
    const kept = await this.kept.get(url)
    if (kept === null) return undefined
    const age = this.now() - kept.at
    if (age > (kept.preview === null ? FRESH_NONE : FRESH)) return undefined
    if (kept.preview === null) return null
    const found = { ...kept.preview, image: null as string | null }
    if (kept.picture !== null && this.save !== null) {
      found.image = await this._write(url, kept.ext!, b4a.from(kept.picture, 'base64'))
    } else if (found.imageUrl !== null) {
      // Too big to keep: fetched again.
      try {
        found.image = await this._image(found.imageUrl, hops)
      } catch {}
    }
    return found.title === null && found.image === null ? null : found
  }

  async _keepFor(url: string, found: Preview | null): Promise<void> {
    if (this.kept === null) return
    const picture = this._pictures.get(found?.imageUrl ?? url) ?? null
    const small = picture !== null && picture.bytes.byteLength <= SMALL
    await this.kept.put(url, {
      at: this.now(),
      preview: found === null ? null : { ...found, image: null },
      picture: small ? b4a.toString(picture.bytes, 'base64') : null,
      ext: small ? picture.ext : null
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
    let at = url
    for (let hop = 0; hop <= hops; hop++) {
      if (!/^https:\/\//i.test(at)) throw new Error('not https')
      const asked = this.fetch(at, { headers, redirect: 'manual' })
      let to: string | null
      try {
        const res = await timed(asked)
        to = res.status >= 300 && res.status <= 399 ? res.headers.get('location') : null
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
    this._pictures.set(url, { bytes, ext: TYPES[type] })
    return this._write(url, TYPES[type], bytes)
  }

  // A picture's file to show, and which way up it is: null for one too big to
  // draw, one kept from before too.
  async _write(url: string, ext: string, bytes: Uint8Array): Promise<string | null> {
    const size = drawn(bytes)
    if (size === null || size > DRAWN) return null
    const file = await this.save!(name(url) + '.' + ext, bytes)
    this._drawn.set(file, { turn: jpegTurn(bytes), bytes: size })
    return file
  }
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
