import fs from 'bare-fs'
import b4a from 'b4a'
import type Attachments from './attachments.ts'
import PhotoLink from './photo-link.ts'
import type { Asked } from './photo-link.ts'
import type { Photo } from './photos.ts'

// The most asked for and not here yet, on either end: past it the first asked
// for go, and are asked for again when next shown.
const ASKED = 300

// The photos in chats on a linked device, which has none of the files: it asks
// the phone for each as it's shown, small, and large once opened, and keeps
// what it gets as the phone does (lib/photos.ts). One the phone can't show yet
// comes once it can.
export default class LinkedPhotos {
  attachments: Attachments

  _onerror: (err: Error) => void
  // As a linked device: connections to the phone, the last opened last, and
  // what's asked for.
  _links: PhotoLink[]
  _wanted: Map<string, Asked>
  // As the phone: what each connection asked for and couldn't be sent yet.
  _waiting: Map<PhotoLink, Map<string, Asked>>

  constructor(attachments: Attachments, onerror: (err: Error) => void) {
    this.attachments = attachments

    this._onerror = onerror
    this._links = []
    this._wanted = new Map()
    this._waiting = new Map()

    attachments.on('missing', (which: any) => this._want(which))
    // One was made here, or a file came that one can be made from.
    for (const event of ['photo', 'update']) attachments.on(event, () => this._look())
  }

  // As a linked device: a connection to the phone.
  ask(conn: unknown): void {
    const link = new PhotoLink(conn)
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
      if (!this._wanted.has(name(which))) return
      if (data.byteLength > 0) this._wanted.delete(name(which))
      this.attachments.lent(which, data).catch(this._onerror)
    })
  }

  // As the phone: a connection to a linked device. `linked`: whether it still is
  // once it asks.
  answer(conn: unknown, linked: () => boolean): void {
    PhotoLink.await(conn, () => {
      if (!linked()) return
      const link = new PhotoLink(conn)
      const waiting = new Map<string, Asked>()
      this._waiting.set(link, waiting)
      let sending = Promise.resolve()
      link.on('close', () => this._waiting.delete(link))
      link.on('ask', (which: any) => {
        const photo = this.attachments.find(which.key)
        if (photo === null) add(waiting, which)
        sending = sending.then(() => this._send(link, which, photo)).catch(this._onerror)
      })
    })
  }

  _want(which: Asked): void {
    if (this._wanted.has(name(which))) return
    add(this._wanted, which)
    this._links.at(-1)?.ask(which)
  }

  _look(): void {
    for (const [link, waiting] of this._waiting) {
      for (const [key, which] of waiting) {
        if (this.attachments.find(which.key) === null) continue
        waiting.delete(key)
        link.emit('ask', which)
      }
    }
  }

  async _send(link: PhotoLink, which: Asked, photo: Photo | null): Promise<void> {
    if (!link.opened) return
    if (photo === null) return link.send(which, b4a.alloc(0))
    const file = which.large ? photo.large : photo.file
    await link.send(which, (await fs.promises.readFile(file)) as Uint8Array)
  }
}

function name({ key, large }: Asked): string {
  return key + (large ? '-large' : '')
}

function add(to: Map<string, Asked>, which: Asked): void {
  to.set(name(which), which)
  if (to.size > ASKED) to.delete(to.keys().next().value!)
}
