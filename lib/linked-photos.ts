import fs from 'bare-fs'
import b4a from 'b4a'
import type Attachments from './attachments.ts'
import PhotoLink, { PHOTOS, VOICES } from './photo-link.ts'
import type { Asked, Lent } from './photo-link.ts'

// The most asked for and not here yet, on either end: past it the first asked
// for go, and stay files until the next run.
const ASKED = 1000

// The photos in chats on a linked device, which has none of the files: it asks
// the phone for each as it's shown, small, and large once opened, and keeps
// what it gets as the phone does (lib/photos.ts). One the phone can't show yet
// comes once it can. With `voices`, the same for voice notes, each asked for as
// it's played.
export default class LinkedPhotos {
  attachments: Attachments

  _lent: Lent
  // Where one is on the phone, and one that came kept here.
  _find: (which: Asked) => string | null
  _keep: (which: Asked, data: Uint8Array) => Promise<void>
  _onerror: (err: Error) => void
  // As a linked device: connections to the phone, the last opened last, and
  // what's asked for.
  _links: PhotoLink[]
  _wanted: Map<string, Asked>
  // Here, and being saved.
  _taking: Set<string>
  // As the phone: what each connection asked for and couldn't be sent yet.
  _waiting: Map<PhotoLink, Map<string, Asked>>

  constructor(
    attachments: Attachments,
    onerror: (err: Error) => void,
    { voices = false }: { voices?: boolean } = {}
  ) {
    this.attachments = attachments

    this._lent = voices ? VOICES : PHOTOS
    this._find = ({ key, large }) => {
      if (voices) return attachments.findVoice(key)
      const photo = attachments.find(key)
      return photo === null ? null : large ? photo.large : photo.file
    }
    this._keep = (which, data) =>
      voices ? attachments.lentVoice(which, data) : attachments.lent(which, data)
    this._onerror = onerror
    this._links = []
    this._wanted = new Map()
    this._taking = new Set()
    this._waiting = new Map()

    attachments.on(voices ? 'silent' : 'missing', (which: any) => this._want(which))
    // One was made here, or a file came that one can be made from.
    for (const event of ['photo', 'voice', 'update']) attachments.on(event, () => this._look())
  }

  // As a linked device: a connection to the phone.
  ask(conn: unknown): void {
    const link = new PhotoLink(conn, this._lent)
    link.on('open', () => {
      this._links.push(link)
      for (const which of this._wanted.values()) link.ask(which)
    })
    link.on('close', () => {
      this._links = this._links.filter((l) => l !== link)
      // On its way over that one, maybe.
      const other = this._links.at(-1)
      if (other !== undefined) for (const which of this._wanted.values()) other.ask(which)
    })
    link.on('photo', (which: any, data: any) => {
      // Only what was asked for, once. Empty, it comes later.
      if (this._wanted.has(name(which))) this._take(which, data).catch(this._onerror)
    })
  }

  // As the phone: a connection to a linked device. `linked`: whether it still is
  // once it asks.
  answer(conn: unknown, linked: () => boolean): void {
    PhotoLink.await(
      conn,
      () => {
        if (!linked()) return
        const link = new PhotoLink(conn, this._lent)
        const waiting = new Map<string, Asked>()
        this._waiting.set(link, waiting)
        let sending = Promise.resolve()
        link.on('close', () => this._waiting.delete(link))
        link.on('ask', (which: any) => {
          if (!linked()) return
          const file = this._find(which)
          if (file === null) add(waiting, which)
          sending = sending.then(() => this._send(link, which, file)).catch(this._onerror)
        })
      },
      this._lent
    )
  }

  _want(which: Asked): void {
    if (this._wanted.has(name(which))) return
    add(this._wanted, which)
    this._links.at(-1)?.ask(which)
  }

  // Wanted until it's saved, so what's drawn meanwhile doesn't ask again.
  async _take(which: Asked, data: Uint8Array): Promise<void> {
    if (data.byteLength === 0) return this._keep(which, data)
    const key = name(which)
    if (this._taking.has(key)) return
    this._taking.add(key)
    try {
      await this._keep(which, data)
    } finally {
      this._taking.delete(key)
      this._wanted.delete(key)
    }
  }

  _look(): void {
    for (const [link, waiting] of this._waiting) {
      for (const [key, which] of waiting) {
        if (this._find(which) === null) continue
        waiting.delete(key)
        link.emit('ask', which)
      }
    }
  }

  async _send(link: PhotoLink, which: Asked, file: string | null): Promise<void> {
    if (!link.opened) return
    let data: Uint8Array = b4a.alloc(0)
    try {
      if (file !== null) data = (await fs.promises.readFile(file)) as Uint8Array
    } finally {
      // It's told either way.
      await link.send(which, data)
    }
  }
}

function name({ key, large }: Asked): string {
  return key + (large ? '-large' : '')
}

function add(to: Map<string, Asked>, which: Asked): void {
  to.set(name(which), which)
  if (to.size > ASKED) to.delete(to.keys().next().value!)
}
