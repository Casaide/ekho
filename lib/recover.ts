import type Messenger from './messenger.ts'
import type { Log } from './mirror.ts'
import type { Entry } from './hub.ts'
import type { Contact, Message } from './types.ts'
import { readEntry } from './older.ts'

// Messages of chats with one person that ekho dropped, up to v0.91 all but the
// newest 500 of each, taken back out of the feed written for linked devices
// (lib/hub.ts), which has every one since the first was linked. Says how many
// came back. Safe to run again: what's in its chat already stays as it is.
// `wanted`: asked once it's read, before anything is put back; null if not.
export default async function recover(
  feed: Log<Entry>,
  messenger: Messenger,
  wanted: () => boolean = () => true
): Promise<number | null> {
  const told = new Told()
  const until = feed.length
  for (let i = 0; i < until; i++) {
    let entry: Entry | null = null
    try {
      entry = await feed.get(i)
    } catch (err) {
      // One that isn't JSON is passed over, as any that can't be read below.
      if ((err as { code?: string }).code !== 'DECODING_ERROR') throw err
    }
    try {
      told.add(readEntry(entry!))
    } catch (err) {
      console.error('recover: entry ' + i + ' passed over', (err as Error).message)
    }
  }
  if (!wanted()) return null
  told.keep(messenger.contacts.all())

  let back = 0
  for (const [id, lines] of told.chats()) {
    back += messenger.bringBack(messenger.contacts.get(id)!, lines, told.joined.has(id))
  }
  return back
}

// The chats with one person, as the feed tells them.
class Told {
  // Those that two chats became.
  joined: Set<string>

  _contacts: Map<string, Contact>
  // Each message as it was last, by its number, in the order they came.
  _lines: Map<number, { chat: string; msg: Message }>

  constructor() {
    this.joined = new Set()
    this._contacts = new Map()
    this._lines = new Map()
  }

  add(entry: Entry): void {
    if (entry.type === 'state') {
      this.keep(entry.state.contacts)
      for (const contact of entry.state.contacts) {
        for (const msg of entry.state.threads[contact.id] ?? []) this._put(contact, msg)
      }
    } else if (entry.type === 'contacts') {
      this.keep(entry.contacts)
    } else if (entry.type === 'message') {
      this._put(entry.contact, entry.msg)
    } else if (entry.type === 'update') {
      const line = this._lines.get(entry.msg.ref!)
      if (line !== undefined) line.msg = entry.msg
    }
  }

  // Only the chats of those still there. One joined with another goes on in
  // theirs; one deleted is gone for good.
  keep(contacts: Contact[]): void {
    const ids = new Set(contacts.map((c) => c.id))
    // As they are now: an address may have gone to someone else since.
    for (const c of contacts) if (this._contacts.has(c.id)) this._contacts.set(c.id, c)
    const moved = new Map<string, string | null>()
    for (const [id, was] of this._contacts) {
      if (ids.has(id)) continue
      const heir = contacts.find((c) => !c.channel && same(c, was)) ?? null
      moved.set(id, heir?.id ?? null)
      this._contacts.delete(id)
      if (heir === null) continue
      if (this._contacts.has(heir.id) || this.joined.has(id)) this.joined.add(heir.id)
      this._contacts.set(heir.id, heir)
    }
    if (moved.size === 0) return
    for (const [ref, line] of this._lines) {
      const to = moved.get(line.chat)
      if (to === null) this._lines.delete(ref)
      else if (to !== undefined) line.chat = to
    }
  }

  chats(): Map<string, Message[]> {
    const chats = new Map<string, Message[]>()
    for (const { chat, msg } of this._lines.values()) {
      if (!chats.has(chat)) chats.set(chat, [])
      chats.get(chat)!.push(msg)
    }
    return chats
  }

  _put(contact: Contact, msg: Message): void {
    if (contact.channel || msg.ref === undefined) return
    this._contacts.set(contact.id, contact)
    this._lines.set(msg.ref, { chat: contact.id, msg })
  }
}

// Whether they share an address. One as told long ago may lack a kind.
function same(a: Contact, b: Contact): boolean {
  return (['nodes', 'nicks', 'nostr', 'ble'] as const).some((kind) =>
    (a[kind] ?? []).some((one) => (b[kind] ?? []).includes(one))
  )
}
