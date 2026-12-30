import EventEmitter from 'bare-events'
import { proven } from './agreements.ts'
import b4a from 'b4a'
import crypto from 'hypercore-crypto'
import { TYPE, clean } from './files.ts'
import type Files from './files.ts'
import type { FileRecord, Picked } from './files.ts'
import { isAsked } from './contacts.ts'
import { isNear } from './messenger.ts'
import type Messenger from './messenger.ts'
import { called, isPhoto } from './photos.ts'
import { pickedAt } from './downloads.ts'
import type { Recorded } from './recorder.ts'
import { longest, noteName, LONGEST } from './voice.ts'
import type Voices from './voices.ts'
import type { Asked } from './photo-link.ts'
import type { default as Photos, Photo } from './photos.ts'
import type { Contact, LinkKind, Message } from './types.ts'

// Why no file can go to someone: this is a linked device or a computer that
// can't, it's a chat with everyone or a machine, or they're not connected on
// ekho, haven't added you back, or not in your contacts. For someone on Bitchat: they aren't close by, or
// their app is too old to take one.
export type NoFile =
  | 'linked'
  | 'computer'
  | 'channel'
  | 'machine'
  | 'unconnected'
  | 'asked'
  | 'unsaved'
  | 'away'
  | 'old'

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
  // Keeps voice notes, to be played in the chat; without it they're files like
  // any other.
  voices?: Voices | null
}

// More than a photo takes.
const PHOTO = 50 * 1024 * 1024

// How many voice notes from one person come by themselves with none of them
// played: more wait for a tap.
const UNHEARD = 20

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
// for (lib/linked-photos.ts), and silent (which) for a voice note; voice (file id)
// once one is here to be played; warning (err).
export default class Attachments extends EventEmitter {
  files: Files

  _messenger: Messenger
  _pick: (() => Promise<Picked | null>) | null
  _choose: (() => Promise<Chosen>) | null
  _take: (() => Promise<Picked | null>) | null
  _open: (ref: string) => void
  _near: (contact: Contact) => boolean
  _photos: Photos | null
  _voices: Voices | null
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
    this._voices = opts.voices ?? null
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
    messenger.on('file', (contact: any, file: any, data: any, by: any) => {
      files.hold(contact.id, file, data, by)
    })
    messenger.paths.on('update', () => files.go())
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
    messenger.on('contacts', () => {
      this._known()
      files.go()
      this._fetch()
    })
    files.on('offered', (record: any) => {
      this._line(record)
      this._fetch()
    })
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
    // Once whoever says who's near knows of it too.
    queueMicrotask(() => this._fetch())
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
    if (this.goesNear(contact)) {
      const takes = this._messenger.nearTakes(contact)
      return takes === 'yes' ? null : takes
    }
    if (contact.channel) return 'channel'
    if (contact.machine !== null) return 'machine'
    // Before being saved, as connecting does that too.
    if (contact.nostr.length === 0 && contact.ble.length === 0) return 'unconnected'
    if (contact.ble.length === 0 && isAsked(contact)) return 'asked'
    return contact.saved ? null : 'unsaved'
  }

  // Whether a file to someone goes over Bitchat's Bluetooth mesh, whole in a
  // message: to everyone near, or to someone on Bitchat whose ekho we don't have.
  goesNear(contact: Contact): boolean {
    if (isNear(contact)) return true
    if (contact.bitchat.length === 0 || contact.ble.length > 0) return false
    return contact.nostr.length === 0 || this._messenger.nearTakes(contact) === 'yes'
  }

  // Whether a file to or from them means saying yes to connecting directly,
  // where each sees the other's internet address. Not where it goes by the relay
  // you two keep to: `record` for one there is, or its size, as not all of them do.
  connects(contact: Contact, record: FileRecord | null = null, bytes = 0): boolean {
    if (this.goesNear(contact)) return false
    const { files } = this
    const by = record === null ? files.relayFor(contact.id, bytes) : files.relayed(record)
    if (by !== null) return false
    return contact.direct?.on !== true && !this._near(contact)
  }

  // Whether one goes to them by the relay you two keep to.
  byRelay(contact: Contact, bytes = 0): boolean {
    return !this.goesNear(contact) && this.files.relayFor(contact.id, bytes) !== null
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
    const told = this.connects(contact)
    const { picked, to } = await this._whose(contact, ask)
    if (picked === null) return false
    if (to === null) {
      picked.close()
      throw new Error('NOBODY')
    }
    await this.offer(to, picked, told)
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
  // `send` does. `told`: they saw that it means connecting directly. If it turns
  // out to and they didn't, it waits for their yes in the chat.
  async offer(
    contact: Contact,
    picked: Picked,
    told = this.connects(contact, null, picked.size ?? 0)
  ): Promise<FileRecord> {
    if (this.goesNear(contact)) return this._offerNear(contact, picked)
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
    if (told && (record.state === 'offered' || record.state === 'wanted')) {
      this.allow(contact, record)
    }
    return record
  }

  // The longest voice note that can go to someone, in ms.
  longest(contact: Contact): number {
    return this.goesNear(contact) ? longest(this._messenger.bitchat!.caps.attached!) : LONGEST
  }

  // A voice note just recorded, which is kept here to be played too. Rejects as
  // `send` does, and it's still there then.
  async sendNote(
    contact: Contact,
    { file, voice }: Recorded,
    told = this.connects(contact)
  ): Promise<void> {
    const voices = this._voices!
    const to = this._messenger.contacts.get(contact.id)
    if (to === null || this.why(to) !== null) throw new Error('NOBODY')
    const name = noteName(this._messenger.now())
    const record = await this.offer(to, { ...pickedAt(file), name, voice }, told)
    // It went from a copy: without this one it just isn't played here.
    await voices.add(record, file).catch(() => voices.drop(file).catch(noop))
    this.emit('update')
  }

  // Where a voice note is, to be played; null when it isn't here.
  voice(msg: Message): string | null {
    if (msg.file?.voice === undefined || this._voices === null) return null
    return this._voices.get(msg.state === 'received' ? 'in' : 'out', msg.file.id)
  }

  // Whether voice notes are played here.
  get plays(): boolean {
    return this._voices !== null
  }

  // A voice note to play that isn't here: whether it can come by itself now. On
  // a linked device the phone is asked for it.
  fetch(msg: Message): boolean {
    if (this._messenger.mirrored) {
      this.emit('silent', { key: keyOf(msg), large: false })
      return !this._absent.has(keyOf(msg))
    }
    const record = this.of(msg)
    if (record === null || record.way === 'out') return false
    if (record.state !== 'offered' && record.state !== 'wanted') return false
    if (record.state === 'offered' || record.problem !== null) this.get(record)
    return true
  }

  // Whether the phone said it hasn't got one.
  absent(msg: Message): boolean {
    return this._absent.has(keyOf(msg))
  }

  // Voice notes come without a tap, unlike files: they're words, and small. Only
  // from contacts, and only where connecting takes no yes.
  _fetch(): void {
    if (this._voices === null || this._messenger.mirrored) return
    for (const record of this.files.records) {
      if (record.voice === undefined || record.near || record.way === 'out') continue
      const contact = this._messenger.contacts.get(record.contact)
      if (record.state !== 'offered' || contact === null || !contact.saved) continue
      if (this.connects(contact, record)) continue
      if (this._unheard(contact) < UNHEARD) this.files.want(record)
    }
  }

  // How many of theirs came, or are to, and weren't played.
  _unheard(contact: Contact): number {
    const waits = (msg: Message) =>
      msg.state === 'received' && msg.file?.voice !== undefined && msg.heard !== true
    const comes = (msg: Message) => this.voice(msg) !== null || this.of(msg)?.state === 'wanted'
    return this._messenger.thread(contact).filter((msg) => waits(msg) && comes(msg)).length
  }

  // The same over Bitchat, where one goes whole: a photo made as small as that
  // takes, and any other file only if it's small already. Rejects with TOO_BIG
  // too.
  async _offerNear(contact: Contact, picked: Picked): Promise<FileRecord> {
    const most = this._messenger.bitchat!.caps.attached!
    const copy = this._photos?.copying(picked) ?? null
    try {
      let name = clean(picked.name)
      let sent = await whole(copy?.picked ?? picked, most, isPhoto(name))
      const from = copy?.file() ?? null
      // A photo as it is can say where it was taken, and is slow to go.
      if (from === null && isPhoto(name)) throw new Error('NO_COPY')
      if (from !== null) {
        sent = await this._photos!.fit(from, most)
        name = name.replace(/\.[^.]*$/, '') + '.jpg'
      }
      if (sent === null) throw new Error('TOO_BIG')

      const now = this._messenger.contacts.get(contact.id)
      if (now === null) throw new Error('NOBODY')
      const id = b4a.toString(crypto.randomBytes(16), 'hex')
      const { voice } = picked
      const file = { id, name, size: sent.byteLength, ...(voice === undefined ? {} : { voice }) }
      const record = this.files.sending(now.id, file)
      this._messenger.file(now, file, null, 'bitchat')
      if (from !== null) await this._make(record, from)
      this._sendNear(now, record, { name, type: typeOf(name), data: sent })
      return record
    } finally {
      picked.close()
      copy?.done().catch(noop)
    }
  }

  _sendNear(
    contact: Contact,
    record: FileRecord,
    file: { name: string; type: string; data: Uint8Array }
  ): void {
    const sent = this._messenger.sendNear(contact, file)
    const settled = (s: { state: string; reason: string | null }): boolean => {
      if (s.state === 'sending') return false
      const old = s.reason === 'NO_FILES'
      const problem = s.state !== 'failed' ? null : old ? 'old' : 'away'
      this.files.went(record, problem, s.state === 'delivered')
      if (s.state === 'delivered') this._arrived(record)
      return true
    }
    if (settled(sent)) return
    const onsent = (s: any) => {
      if (s.via !== sent.via || s.id !== sent.id) return
      if (settled(s)) this._messenger.paths.off('sent', onsent)
    }
    this._messenger.paths.on('sent', onsent)
  }

  // Yes to one of theirs, or try again. Only the first says yes to connecting
  // directly, which is on screen with it.
  get(record: FileRecord): void {
    const contact = this._messenger.contacts.get(record.contact)!
    if (!record.near && record.state === 'offered') this.allow(contact, record)
    this.files.want(record)
  }

  // Connect for one again now, on both sides, rather than at the next try.
  retry(record: FileRecord): void {
    this.files.nudge(record)
    this.emit('wake', record.contact)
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
    const key = keyOf(msg)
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
    const key = keyOf(msg)
    return this._photos.lacks(key, msg.file.name) && !this._absent.has(key)
  }

  // A photo opened: on a linked device, the large one is asked for.
  look(msg: Message, photo: Photo): void {
    if (!this._messenger.mirrored || photo.large !== photo.file) return
    const key = keyOf(msg)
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
    else {
      this._absent.delete(key)
      await this._photos.take(key, large, data)
    }
    // Its line can go meanwhile.
    if (!this._shown().has(key)) return this._sweep()
    this.emit('photo', key.slice(key.indexOf('-') + 1))
  }

  // The same for a voice note: where it is, on the phone.
  findVoice(key: string): string | null {
    const [way, id] = key.split('-') as [FileRecord['way'], string]
    return this._voices?.get(way, id) ?? null
  }

  async lentVoice({ key }: Asked, data: Uint8Array): Promise<void> {
    if (this._voices === null) return
    if (data.byteLength === 0) this._absent.add(key)
    else {
      this._absent.delete(key)
      await this._voices.take(key, data)
    }
    if (!this._shown().has(key)) return this._sweep()
    this.emit('voice', key.slice(key.indexOf('-') + 1))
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
    for (const kept of [this._photos, this._voices]) {
      kept?.keep(() => this._shown()).catch((err) => this.emit('warning', err))
    }
  }

  // The files with a line, as Photos keys them: also in a chat left, whose
  // lines are back once it's joined again.
  _shown(): Set<string> {
    const messenger = this._messenger
    const chats = [...messenger.contacts.all(), ...messenger.parted(), ...messenger.strays()]
    const keys = chats
      .flatMap((c) => messenger.thread(c))
      .filter((m) => m.file !== undefined)
      .map(keyOf)
    return new Set(keys)
  }

  // Yes to connecting directly, where that's how it goes.
  allow(contact: Contact, record: FileRecord | null = null): void {
    if (this.connects(contact, record)) this._messenger.setDirect(contact, true)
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

  _line({ contact: id, id: file, way, name, size, voice }: FileRecord): void {
    const contact = this._messenger.contacts.get(id)
    if (contact === null) return
    const m = way === 'out' ? null : (this._hearing ?? { via: 'nostr' })
    const said = voice === undefined || this._voices === null ? {} : { voice }
    this._messenger.file(contact, { id: file, name, size, ...said }, m)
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
    const parted = new Set(this._messenger.parted().map((one) => one.id))
    for (const { contact: id, near } of this.files.records.filter(live)) {
      const contact = contacts.get(id)
      // The chat with everyone near, turned off, can come back.
      if (contact === null && near && parted.has(id)) continue
      // Over Bitchat anyone near may send one: it waits here for a tap.
      if (contact === null || (!contact.saved && !near)) this.files.drop(id)
    }
  }
}

// All of a file, or null when it's more than `most`: read to its end even so when
// `through`, for whoever copies it on the way.
async function whole(picked: Picked, most: number, through: boolean): Promise<Uint8Array | null> {
  const parts: Uint8Array[] = []
  let bytes = 0
  for await (const chunk of picked.chunks) {
    bytes += chunk.byteLength
    if (bytes <= most) parts.push(chunk)
    else if (!through) return null
  }
  if (bytes === 0) throw new Error('EMPTY')
  return bytes > most ? null : b4a.concat(parts)
}

// What Bitchat's apps call a file by, to show it as what it is.
const TYPES: Record<string, string> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  gif: 'image/gif',
  webp: 'image/webp',
  m4a: 'audio/mp4',
  mp3: 'audio/mpeg',
  pdf: 'application/pdf',
  txt: 'text/plain'
}

function typeOf(name: string): string {
  const ending = name.slice(name.lastIndexOf('.') + 1).toLowerCase()
  return TYPES[ending] ?? 'application/octet-stream'
}

function live(record: FileRecord): boolean {
  return ['packing', 'offered', 'wanted'].includes(record.state)
}

function noop() {}

// As Photos and Voices name them.
function keyOf(msg: Message): string {
  return (msg.state === 'received' ? 'in-' : 'out-') + msg.file!.id
}
