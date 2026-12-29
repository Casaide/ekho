import { isName } from './messenger.ts'
import type Messenger from './messenger.ts'
import { proven } from './agreements.ts'
import type { Contact, ReadsState } from './types.ts'

// Which messages were read, told to whoever wrote them once both want that, as
// data for the app (anypath's `Outgoing.data`), never as a chat line.
export const TYPE = 'ekho/read'

const MAX = 4096
// How far ahead of our clock an `at` may be (it's a time).
const AHEAD = 24 * 60 * 60_000
// The most messages named in one: the newest.
const NAMED = 20
// Of those told already, how many are named again, in case one was lost.
const AGAIN = 3
// How long what's read has to come together: it's one message, not one for each.
const GATHER = 1500
// How long until one that couldn't be sent is tried again.
const RETRY = 60_000

const NONE = { theirs: null, said: 0, last: null }

// As saved: whether it's on, and since when.
export interface ReadsJSON {
  on: boolean
  at: number
}

export interface ReadsOptions {
  state?: ReadsJSON | null
  // Off on a device linked to a phone: the phone tells and hears.
  off?: boolean
  gather?: number
}

interface Said extends ReadsJSON {
  read: string[]
}

// As received, at `now`: null unless every field is what it should be.
export function hear(body: string, now: number): Said | null {
  if (body.length > MAX) return null
  let s: any
  try {
    s = JSON.parse(body)
  } catch {
    return null
  }
  if (typeof s !== 'object' || s === null || s.v !== 1 || typeof s.on !== 'boolean') return null
  if (!Number.isSafeInteger(s.at) || s.at <= 0 || s.at > now + AHEAD) return null
  if (!Array.isArray(s.read) || s.read.length > NAMED || !s.read.every(isName)) return null
  return { on: s.on, at: s.at, read: s.read }
}

// Read marks: off until turned on, and nobody sees any of the other's before
// both have. It's for everyone, but where one person's was chosen apart
// (`setWith`). Someone who has it on says so to a contact the first time there's
// something of theirs to tell, and what was read is named only to those who said
// so too (`Contact.reads`). It goes over whatever private way reaches them now
// (Nostr, a conversation's log), never by radio or IRC.
//
// It goes by what's so now: `settle` works out what a contact should have heard
// and says it if they haven't.
//
// Events of its own there are none: what changed is saved with the contacts.
export default class Reads {
  on: boolean
  at: number
  off: boolean

  _messenger: Messenger
  // Said, and not taken yet, by how it went.
  _saying: Map<string, { contact: string; at: number; last: string | null }>
  // Read a moment ago, by contact.
  _gathering: Map<string, ReturnType<typeof setTimeout>>
  _gather: number
  // Those it couldn't be said to, and when to try again.
  _owed: Map<string, number>

  constructor(messenger: Messenger, opts: ReadsOptions = {}) {
    this.on = opts.state?.on ?? false
    // None on a phone just restored (lib/restore.ts): on as of now.
    this.at = opts.state?.at || (this.on ? messenger.now() : 0)
    this.off = opts.off ?? false

    this._messenger = messenger
    this._saying = new Map()
    this._gathering = new Map()
    this._gather = opts.gather ?? GATHER
    this._owed = new Map()

    // The same for those chosen apart.
    for (const { reads } of messenger.contacts.all()) {
      if (reads?.mine?.at === 0) reads.mine.at = messenger.now()
    }

    messenger.on('read', (contact: any) => this._onread(contact))
    messenger.on('data', (m: any, contact: any) => {
      if (m.data.type === TYPE) this._onsaid(m, contact)
    })
    messenger.paths.on('sent', (sent: any) => this._onsent(sent))
    // A way to someone came up.
    messenger.paths.on('update', () => this._again())
    this._everyone()
  }

  set(on: boolean): void {
    if (this.off || on === this.on) return
    this.on = on
    this.at = Math.max(this._messenger.now(), this.at + 1)
    this._everyone()
  }

  // As it is with one person: as chosen for them, else as for everyone.
  with(contact: Contact): ReadsJSON {
    return contact.reads?.mine ?? this.toJSON()
  }

  // For one person, whatever it is for everyone.
  setWith(contact: Contact, on: boolean): void {
    if (this.off || on === this.with(contact).on) return
    const known = contact.reads ?? NONE
    // Later than what they were told last, or they'd take it for an old one.
    const at = Math.max(
      this._messenger.now(),
      this.at + 1,
      known.said + 1,
      this.with(contact).at + 1
    )
    contact.reads = { ...known, mine: { on, at } }
    this._messenger.emit('contacts')
    this.settle(contact)
  }

  // Tells a contact what they should have heard and haven't: that it's on, once
  // there's something read to tell; what was, once they have it on too; and that
  // it's off, if they were told it's on.
  settle(contact: Contact): void {
    if (this.off || !contact.saved || contact.channel || contact.machine !== null) return
    const { theirs = null, said = 0, last = null } = contact.reads ?? {}
    const { on, at } = this.with(contact)
    const read = on ? this._messenger.namesRead(contact, at, NAMED) : []
    const both = on && theirs?.on === true
    const news = both && read.length > 0 && read.at(-1) !== last
    const changed = said !== at && (on ? both || read.length > 0 : said > 0)
    if (!news && !changed) return
    if ([...this._saying.values()].some((s) => s.contact === contact.id)) return
    this._say(contact, both ? read.slice(Math.max(0, read.lastIndexOf(last!) - AGAIN)) : [])
  }

  _onread(from: Contact): void {
    const { id } = from
    if (!this.with(from).on || this._gathering.has(id)) return
    const settle = () => {
      this._gathering.delete(id)
      const contact = this._messenger.contacts.get(id)
      if (contact !== null) this.settle(contact)
    }
    if (this._gather === 0) return settle()
    this._gathering.set(id, setTimeout(settle, this._gather))
  }

  toJSON(): ReadsJSON {
    return { on: this.on, at: this.at }
  }

  _everyone(): void {
    for (const contact of this._messenger.contacts.all()) this.settle(contact)
  }

  _again(): void {
    const now = this._messenger.now()
    // A copy: one that still can't be said is owed again, at the end.
    for (const [id, at] of [...this._owed]) {
      if (at > now) continue
      this._owed.delete(id)
      const contact = this._messenger.contacts.get(id)
      if (contact !== null) this.settle(contact)
    }
  }

  _say(contact: Contact, read: string[]): void {
    const { paths } = this._messenger
    const peer = this._messenger.peerOf(contact)
    const way = paths.options(peer, { data: true }).find((o) => o.reach === 'now')
    if (way === undefined) {
      this._owed.set(contact.id, 0)
      return
    }
    const { on, at } = this.with(contact)
    const body = JSON.stringify({ v: 1, on, at, read })
    const sent = paths.send(peer, { text: '', data: { type: TYPE, body } }, { via: way.carrier })
    const saying = { contact: contact.id, at, last: read.at(-1) ?? null }
    if (sent.state === 'sending') this._saying.set(sent.via + ':' + sent.id, saying)
    else this._answered(saying, sent.state !== 'failed')
  }

  _onsent(sent: any): void {
    const saying = this._saying.get(sent.via + ':' + sent.id)
    if (saying === undefined || sent.state === 'sending') return
    this._saying.delete(sent.via + ':' + sent.id)
    this._answered(saying, sent.state !== 'failed')
  }

  _answered(
    { contact: id, at, last }: { contact: string; at: number; last: string | null },
    took: boolean
  ): void {
    const contact = this._messenger.contacts.get(id)
    if (contact === null) return
    if (!took) {
      this._owed.set(id, this._messenger.now() + RETRY)
      return
    }
    const known = contact.reads ?? NONE
    contact.reads = { ...known, said: at, last: last ?? known.last }
    this._messenger.emit('contacts')
    // Read since it was said.
    this.settle(contact)
  }

  // Only from someone saved (the Messenger drops the rest), and for someone we
  // met, over a path that proves it's them.
  _onsaid(m: any, contact: Contact): void {
    const now = this._messenger.now()
    const said = hear(m.data.body, now)
    if (said === null || this.off) return
    if (contact.verified !== null && !proven(contact, m, now)) return
    const known = contact.reads ?? NONE
    // Relays replay old ones.
    if (known.theirs !== null && said.at < known.theirs.at) return
    if (known.theirs?.at !== said.at) {
      contact.reads = { ...known, theirs: { on: said.on, at: said.at } }
      this._messenger.emit('contacts')
    }
    if (this.with(contact).on && said.on) this._messenger.noteRead(contact, said.read)
    this.settle(contact)
  }
}

// Two contacts made one: what you chose for either still holds, and off for
// either is off, told again as it's later than anything they heard.
export function joinedReads(one: ReadsState | null, two: ReadsState | null): ReadsState | null {
  const base = one ?? two
  if (base === null) return null
  const said = Math.max(one?.said ?? 0, two?.said ?? 0)
  const kept = { ...base, theirs: one?.theirs ?? two?.theirs ?? null, said }
  const chosen = [one?.mine, two?.mine].filter((mine) => mine !== undefined)
  if (chosen.length === 0) return kept
  const at = Math.max(...chosen.map((mine) => mine.at), said + 1)
  return { ...kept, mine: { on: chosen.every((mine) => mine.on), at } }
}
