import EventEmitter from 'bare-events'
import { proven } from './agreements.ts'
import { TYPE } from './files.ts'
import type Files from './files.ts'
import type { FileRecord, Picked } from './files.ts'
import type Messenger from './messenger.ts'
import type { Contact, Message } from './types.ts'

export interface AttachmentsOptions {
  // Ask the user for a file: null if they'd rather not. Without it, this
  // device sends none.
  pick?: (() => Promise<Picked | null>) | null
  // Open one that was saved.
  open?: (ref: string) => void
  // Whether a contact's phone is close by, over Bluetooth.
  near?: (contact: Contact) => boolean
}

interface Link {
  conn: any
  by: string
  kind: 'ble' | 'direct'
}

// Files in private chats: between the Messenger, which shows each as a line
// and carries what the two sides say about it, and Files, which moves them.
//
// Events: update; wake (contact id) as Files says it.
export default class Attachments extends EventEmitter {
  files: Files

  _messenger: Messenger
  _pick: (() => Promise<Picked | null>) | null
  _open: (ref: string) => void
  _near: (contact: Contact) => boolean
  // Links proved, and whether Files has each: one to someone met just now
  // is theirs once they're saved.
  _links: Map<Link, boolean>
  // Said and not taken by a relay yet: whose file, by how it went.
  _saying: Map<string, string>
  // What's being heard now, for the line it makes.
  _hearing: any

  constructor(messenger: Messenger, files: Files, opts: AttachmentsOptions = {}) {
    super()
    this.files = files

    this._messenger = messenger
    this._pick = opts.pick ?? null
    this._open = opts.open ?? noop
    this._near = opts.near ?? (() => false)
    this._links = new Map()
    this._saying = new Map()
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
    messenger.on('forgotten', (id: any) => files.drop(id))
    messenger.on('contacts', () => this._known())
    files.on('offered', (record: any) => this._line(record))
    files.on('update', () => this.emit('update'))
    files.on('wake', (id) => this.emit('wake', id))
    // Offered, but ekho closed before its line was saved.
    for (const record of files.records) if (live(record)) this._line(record)
    this._known()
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
  link(conn: any, by: string, kind: 'ble' | 'direct'): void {
    const link = { conn, by, kind }
    this._links.set(link, false)
    conn.on('close', () => this._links.delete(link))
    this._known()
  }

  // Why no file can go to a contact, in words for the user, or null when
  // one can.
  why(contact: Contact): string | null {
    if (this._messenger.mirrored) return 'send it from your phone'
    if (this._pick === null) return "this computer can't yet"
    if (contact.channel) return 'only in private chats for now'
    if (!contact.saved) return 'only to people in your contacts'
    if (contact.nostr.length === 0 && contact.ble.length === 0) {
      return 'connect with them on ekho first'
    }
    return null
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
  // with EMPTY or NO_SPACE, or as the picker does.
  async send(contact: Contact): Promise<boolean> {
    const picked = await this._pick!()
    if (picked === null) return false
    await this.offer(contact, picked)
    return true
  }

  // Offer one the user chose already, here or in another app. Rejects as
  // `send` does.
  async offer(contact: Contact, picked: Picked): Promise<void> {
    const { state } = await this.files.offer(contact.id, picked)
    if (state === 'offered' || state === 'wanted') this.allow(contact)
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
