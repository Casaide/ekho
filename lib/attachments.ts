import EventEmitter from 'bare-events'
import { proven } from './agreements.ts'
import { TYPE } from './files.ts'
import type Files from './files.ts'
import type { FileRecord, Picked } from './files.ts'
import type Messenger from './messenger.ts'
import { called } from './photos.ts'
import type { Asked } from './photo-link.ts'
import type { default as Photos, Photo } from './photos.ts'
import type { Contact, LinkKind, Message } from './types.ts'

// Why no file can go to someone: this is a linked device or a computer that
// can't, it's a chat with everyone or a machine, or they're not connected on
// ekho, or not in your contacts.
export type NoFile = 'linked' | 'computer' | 'channel' | 'machine' | 'unconnected' | 'unsaved'

// Photos the user chose, and how many more couldn't be opened.
export interface Chosen {
  files: Picked[]
  left: number
}

export interface AttachmentsOptions {
  // Ask the user for a file: null if they'd rather not. Without it, this
  // device sends none.
  pick?: (() => Promise<Picked | null>) | null
  // Ask them for photos they have, several at once: none if they'd rather not.
  // Without it, photos are picked as files.
  choose?: (() => Promise<Chosen>) | null
  // Have them take a photo now, the same way. Without it, there's no camera
  // to ask here.
  take?: (() => Promise<Picked | null>) | null
  // Open one that was saved.
  open?: (ref: string) => void
  // Whether a contact's phone is close by, over Bluetooth.
  near?: (contact: Contact) => boolean
  // Shows photos in the chat; without it they're files like any other.
  photos?: Photos | null
}

// More than a photo takes.
const PHOTO = 50 * 1024 * 1024

interface Link {
  conn: any
  by: string
  kind: LinkKind
}

// Files in private chats: between the Messenger, which shows each as a line
// and carries what the two sides say about it, and Files, which moves them.
//
// Events: update; wake (contact id) as Files says it; photo (file id) once one
// can be shown; missing (which), on a linked device, for one to ask the phone
// for (lib/linked-photos.ts); warning (err).
export default class Attachments extends EventEmitter {
  files: Files

  _messenger: Messenger
  _pick: (() => Promise<Picked | null>) | null
  _choose: (() => Promise<Chosen>) | null
  _take: (() => Promise<Picked | null>) | null
  _open: (ref: string) => void
  _near: (contact: Contact) => boolean
  _photos: Photos | null
  // Links proved, and whether Files has each: one to someone met just now
  // is theirs once they're saved.
  _links: Map<Link, boolean>
  // Said and not taken by a relay yet: whose file, by how it went.
  _saying: Map<string, string>
  // On a linked device: photos the phone has none to show for yet.
  _absent: Set<string>
  // What's being heard now, for the line it makes.
  _hearing: any

  constructor(messenger: Messenger, files: Files, opts: AttachmentsOptions = {}) {
    super()
    this.files = files

    this._messenger = messenger
    this._pick = opts.pick ?? null
    this._choose = opts.choose ?? null
    this._take = opts.take ?? null
    this._open = opts.open ?? noop
    this._near = opts.near ?? (() => false)
    this._photos = opts.photos ?? null
    this._links = new Map()
    this._saying = new Map()
    this._absent = new Set()
    this._hearing = null

    messenger.on('data', (m: any, contact: any) => {
      if (m.data.type === TYPE) this._hear(m, contact)
    })
    messenger.paths.on('sent', (sent: any) => {
      const key = sent.via + ':' + sent.id
      const id = this._saying.get(key)
      if (id === undefined || sent.state === 'sending') return
      this._saying.delete(key)
      if (sent.state === 'failed') files.missed(id)
    })
    messenger.on('merged', (from: any, to: any) => files.moved(from, to))
    messenger.on('left', (contact: any) => files.missed(contact.id))
    messenger.on('forgotten', (id: any) => {
      files.drop(id)
      this._sweep()
    })
    // A file on its way keeps its line.
    messenger.needs = (msg) => {
      const record = this.of(msg)
      return record !== null && record !== undefined && live(record)
    }
    for (const event of ['cleared', 'replaced']) messenger.on(event, () => this._sweep())
    messenger.on('contacts', () => this._known())
    files.on('offered', (record: any) => this._line(record))
    files.on('got', (record: any) => this._arrived(record))
    files.on('update', () => this.emit('update'))
    files.on('wake', (id) => this.emit('wake', id))
    // Offered or got, but ekho closed before its line, or that, was saved.
    for (const record of files.records) {
      if (live(record)) this._line(record)
      else if (record.way === 'out' && record.state === 'done') this._arrived(record)
    }
    this._known()
    this._sweep()
  }

  // Tell a contact where a file is, over whichever private way reaches them
  // now: whether one took it.
  say(id: string, body: string): boolean {
    const contact = this._messenger.contacts.get(id)
    if (contact === null) return false
    const peer = this._messenger.peerOf(contact)
    const { paths } = this._messenger
    const way = paths.options(peer, { data: true }).find((o) => o.reach === 'now')
    if (way === undefined) return false
    const sent = paths.send(peer, { text: '', data: { type: TYPE, body } }, { via: way.carrier })
    if (sent.state === 'failed') return false
    if (sent.state === 'sending') this._saying.set(sent.via + ':' + sent.id, id)
    return true
  }

  // A link proved to be whoever has the key `by`.
  link(conn: any, by: string, kind: LinkKind): void {
    const link = { conn, by, kind }
    this._links.set(link, false)
    conn.on('close', () => this._links.delete(link))
    this._known()
  }

  // Whether photos can be chosen here, apart from files.
  get chooses(): boolean {
    return this._choose !== null
  }

  // Whether a photo can be taken here.
  get takes(): boolean {
    return this._take !== null
  }

  // Why no file can go to a contact, or null when one can: said by the screens
  // (lib/ui/unsendable.ts).
  why(contact: Contact): NoFile | null {
    if (this._messenger.mirrored) return 'linked'
    if (this._pick === null) return 'computer'
    if (contact.channel) return 'channel'
    if (contact.machine !== null) return 'machine'
    // Before being saved, as connecting does that too.
    if (contact.nostr.length === 0 && contact.ble.length === 0) return 'unconnected'
    return contact.saved ? null : 'unsaved'
  }

  // Whether a file to or from them means saying yes to connecting directly,
  // where each sees the other's internet address.
  connects(contact: Contact): boolean {
    return contact.direct?.on !== true && !this._near(contact)
  }

  // Whether one of theirs waits for an answer.
  offered(contact: Contact): boolean {
    const asks = (r: FileRecord) => r.way === 'in' && r.state === 'offered'
    return this.files.records.some((r) => r.contact === contact.id && asks(r))
  }

  // Have the user pick a file, and offer it. False if they didn't. Rejects
  // with EMPTY or NO_SPACE, NOBODY if it can't go to them any more, or as the
  // picker does.
  send(contact: Contact): Promise<boolean> {
    return this._ask(contact, this._pick!)
  }

  // The same with a photo they take now. Rejects with NO_CAMERA or NO_PHOTO
  // too.
  async take(contact: Contact): Promise<boolean> {
    // Before, as the photo is nowhere else.
    await this.files.room(PHOTO)
    return this._ask(contact, this._take!)
  }

  // Have the user choose photos they have, for whoever's to be offered them
  // then, one after another. Rejects with NOBODY as `send` does.
  async choose(contact: Contact): Promise<Chosen & { to: Contact | null }> {
    const { picked, to } = await this._whose(contact, this._choose!)
    const { files, left } = picked
    // None chosen is no failure, whoever it was for.
    if (to === null && files.length > 0) {
      for (const file of files) file.close()
      throw new Error('NOBODY')
    }
    const now = Date.now()
    return { to, files: files.map((f, n) => ({ ...f, name: called(f.name, now, n) })), left }
  }

  async _ask(contact: Contact, ask: () => Promise<Picked | null>): Promise<boolean> {
    const { picked, to } = await this._whose(contact, ask)
    if (picked === null) return false
    if (to === null) {
      picked.close()
      throw new Error('NOBODY')
    }
    await this.offer(to, picked)
    return true
  }

  // What the user picks, and who it's for by then: null when it can't go to
  // them any more.
  async _whose<T>(
    contact: Contact,
    ask: () => Promise<T>
  ): Promise<{ picked: T; to: Contact | null }> {
    let { id } = contact
    // Joined with someone while they choose: it's theirs.
    const merged = (from: any, to: any) => {
      if (from === id) id = to
    }
    this._messenger.on('merged', merged)
    let picked: T
    try {
      picked = await ask()
    } finally {
      this._messenger.off('merged', merged)
    }
    const now = this._messenger.contacts.get(id)
    return { picked, to: now === null || this.why(now) !== null ? null : now }
  }

  // Offer one the user chose already, here or in another app. Rejects as
  // `send` does.
  async offer(contact: Contact, picked: Picked): Promise<void> {
    // Its picture is taken on the way: the file is deleted once they have it.
    const copy = this._photos?.copying(picked) ?? null
    let record: FileRecord | null = null
    try {
      record = await this.files.offer(contact.id, copy?.picked ?? picked)
    } finally {
      // Not waited for: the next file can go meanwhile.
      const file = record === null ? null : (copy?.file() ?? null)
      const made = file === null ? Promise.resolve() : this._make(record!, file)
      made.then(() => copy?.done()).catch(noop)
    }
    if (record.state === 'offered' || record.state === 'wanted') this.allow(contact)
  }

  // Yes to one of theirs, or try again.
  get(record: FileRecord): void {
    this.allow(this._messenger.contacts.get(record.contact)!)
    this.files.want(record)
  }

  open(record: FileRecord): void {
    this._open(record.saved!)
  }

  // The file a line is about, null once it's long over, or on a linked
  // device.
  of(msg: Message): FileRecord | null {
    if (msg.file === undefined) return null
    return this.files.get(msg.contact, msg.state === 'received' ? 'in' : 'out', msg.file.id)
  }

  // The photo a line is about, once it can be shown: one of theirs is made from
  // the file saved, the first time it's asked for.
  photo(msg: Message): Photo | null {
    if (msg.file === undefined || this._photos === null) return null
    const key = (msg.state === 'received' ? 'in-' : 'out-') + msg.file.id
    if (this._messenger.mirrored) {
      if (this.coming(msg)) this.emit('missing', { key, large: false })
      return this._photos.get(msg.state === 'received' ? 'in' : 'out', msg.file.id)
    }
    const record = this.of(msg)
    if (record?.way === 'in') {
      // Not here yet, whatever else came under the same id.
      if (record.state !== 'done' || record.saved === null) return null
      if (this._photos.wants(record)) void this._make(record, record.saved)
    }
    return this._photos.get(msg.state === 'received' ? 'in' : 'out', msg.file.id)
  }

  // Whether it's a photo a linked device waits for, or would once it's shown.
  coming(msg: Message): boolean {
    if (!this._messenger.mirrored || this._photos === null || msg.file === undefined) return false
    const key = (msg.state === 'received' ? 'in-' : 'out-') + msg.file.id
    return this._photos.lacks(key, msg.file.name) && !this._absent.has(key)
  }

  // A photo opened: on a linked device, the large one is asked for.
  look(msg: Message, photo: Photo): void {
    if (!this._messenger.mirrored || photo.large !== photo.file) return
    const key = (msg.state === 'received' ? 'in-' : 'out-') + msg.file!.id
    this.emit('missing', { key, large: true })
  }

  // The photo a linked device asks for, by its key, made now if it can be and
  // null until then.
  find(key: string): Photo | null {
    if (this._photos === null) return null
    const [way, id] = key.split('-') as [FileRecord['way'], string]
    const photo = this._photos.get(way, id)
    if (photo !== null || way === 'out') return photo
    const record = this.files.records.find((r) => r.way === way && r.id === id)
    if (record?.state === 'done' && record.saved !== null && this._photos.wants(record)) {
      void this._make(record, record.saved)
    }
    return null
  }

  // One the phone sent, on a linked device: empty while it has none to show, as
  // for a photo not downloaded there. It sends that one later by itself.
  async lent({ key, large }: Asked, data: Uint8Array): Promise<void> {
    if (this._photos === null) return
    if (data.byteLength === 0) this._absent.add(key)
    else await this._photos.take(key, large, data)
    // Its line can go meanwhile.
    if (!this._shown().has(key)) return this._sweep()
    this.emit('photo', key.slice(key.indexOf('-') + 1))
  }

  // It stays a file when it can't be shown.
  async _make(record: FileRecord, from: string): Promise<void> {
    try {
      await this._photos!.make(record, from)
      // Its line can go while it's made.
      if (!this._shown().has(record.way + '-' + record.id)) return this._sweep()
      this.emit('photo', record.id)
    } catch (err) {
      this.emit('warning', err)
    }
  }

  // Photos whose lines are gone go too.
  _sweep(): void {
    this._photos?.keep(() => this._shown()).catch((err) => this.emit('warning', err))
  }

  // The files with a line, as Photos keys them.
  _shown(): Set<string> {
    const keys = this._messenger.contacts
      .all()
      .flatMap((c) => this._messenger.thread(c))
      .filter((m) => m.file !== undefined)
      .map((m) => (m.state === 'received' ? 'in-' : 'out-') + m.file!.id)
    return new Set(keys)
  }

  // Yes to connecting directly, where that's how it goes.
  allow(contact: Contact): void {
    if (this.connects(contact)) this._messenger.setDirect(contact, true)
  }

  // Only from someone saved (the Messenger drops the rest), and for someone
  // we met, over a path that proves it's them.
  _hear(m: any, contact: Contact): void {
    if (this._messenger.mirrored) return
    if (contact.verified !== null && !proven(contact, m, this._messenger.now())) return
    this._hearing = m
    try {
      this.files.hear(contact.id, m.data.body)
    } finally {
      this._hearing = null
    }
  }

  _line({ contact: id, id: file, way, name, size }: FileRecord): void {
    const contact = this._messenger.contacts.get(id)
    if (contact === null) return
    const m = way === 'out' ? null : (this._hearing ?? { via: 'nostr' })
    this._messenger.file(contact, { id: file, name, size }, m)
  }

  _arrived({ contact: id, id: file }: FileRecord): void {
    const contact = this._messenger.contacts.get(id)
    if (contact !== null) this._messenger.fileArrived(contact, file)
  }

  // Links of contacts go to Files, and files of someone no longer one end.
  _known(): void {
    const { contacts } = this._messenger
    for (const [link, given] of this._links) {
      if (given) continue
      const contact = contacts.byBle(link.by) ?? contacts.byNostr(link.by)
      if (contact === null || !contact.saved) continue
      this._links.set(link, true)
      this.files.add(link.conn, contact.id, link.kind)
    }
    for (const id of new Set(this.files.records.filter(live).map((r) => r.contact))) {
      if (contacts.get(id)?.saved !== true) this.files.drop(id)
    }
  }
}

function live(record: FileRecord): boolean {
  return ['packing', 'offered', 'wanted'].includes(record.state)
}

function noop() {}
