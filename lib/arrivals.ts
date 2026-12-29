import { isName } from './messenger.ts'
import type Messenger from './messenger.ts'
import { proven } from './agreements.ts'
import type { Contact } from './types.ts'

// Which messages are here, told to whoever sent them over Nostr, as data for the
// app (anypath's `Outgoing.data`): a relay only says that it took them. That
// it's here, never that it was read.
export const TYPE = 'ekho/got'

const MAX = 8192
// The most messages named in one, and owed to one person: the newest.
const NAMED = 50
const OWED = 500
// How long what comes together is gathered, and up to how much longer, at
// random: one answer for all of it, not one on the heels of each.
const GATHER = 2000
const SPREAD = 3000
// How long until one that couldn't be sent is tried again.
const RETRY = 60_000

// As saved: whether we answer, and what's still to be said, by contact.
export interface ArrivalsJSON {
  on: boolean
  owed: Record<string, string[]>
}

export interface ArrivalsOptions {
  state?: ArrivalsJSON | null
  // Off on a device linked to a phone: the phone says it.
  off?: boolean
  gather?: number
  // Keep what came for good, false if it couldn't be: only then is it said to
  // be here.
  save?: () => boolean
}

// As received: null unless it's what it should be.
export function hear(body: string): string[] | null {
  if (body.length > MAX) return null
  let s: any
  try {
    s = JSON.parse(body)
  } catch {
    return null
  }
  if (typeof s !== 'object' || s === null || s.v !== 1) return null
  if (!Array.isArray(s.got) || s.got.length > NAMED || !s.got.every(isName)) return null
  return s.got
}

// Tells saved contacts that what they sent over Nostr is here, once it's saved;
// and takes the same from them, as `delivered`. Someone with an older ekho or
// another app never answers, and theirs stay `sent`. A log says it by itself.
export default class Arrivals {
  on: boolean
  off: boolean

  _messenger: Messenger
  _save: () => boolean
  _gather: number
  _owed: Map<string, string[]>
  _timers: Map<string, ReturnType<typeof setTimeout>>
  // Said, and not taken yet, by how it went.
  _saying: Map<string, { contact: string; names: string[] }>
  // Those it couldn't be said to, and when to try again.
  _retry: Map<string, number>

  constructor(messenger: Messenger, opts: ArrivalsOptions = {}) {
    this.on = opts.state?.on ?? true
    this.off = opts.off ?? false

    this._messenger = messenger
    this._save = opts.save ?? (() => true)
    this._gather = opts.gather ?? GATHER
    this._owed = new Map(Object.entries(opts.state?.owed ?? {}))
    this._timers = new Map()
    this._saying = new Map()
    this._retry = new Map()

    messenger.on('took', (contact: any, name: any) => this._ontook(contact, name))
    messenger.on('data', (m: any, contact: any) => {
      if (m.data.type === TYPE) this._ongot(m, contact)
    })
    messenger.paths.on('sent', (sent: any) => this._onsent(sent))
    // A relay came up.
    messenger.paths.on('update', () => this._again())
    this._again()
  }

  set(on: boolean): void {
    this.on = on
    if (!on) this._owed.clear()
  }

  toJSON(): ArrivalsJSON {
    return { on: this.on, owed: Object.fromEntries(this._owed) }
  }

  _ontook(contact: Contact, name: string): void {
    if (!this.on || this.off || !contact.saved) return
    const owed = (this._owed.get(contact.id) ?? []).filter((other) => other !== name)
    this._owed.set(contact.id, [...owed, name].slice(-OWED))
    this._soon(contact.id)
  }

  _again(): void {
    for (const id of [...this._owed.keys()]) this._soon(id)
  }

  _soon(id: string): void {
    if (this.off || this._timers.has(id)) return
    if ((this._retry.get(id) ?? 0) > this._messenger.now()) return
    if (this._messenger.nostr?.live() !== true) return
    if (this._gather === 0) return this._say(id)
    const say = () => {
      this._timers.delete(id)
      this._say(id)
    }
    this._timers.set(id, setTimeout(say, this._gather + Math.random() * SPREAD))
  }

  _say(id: string): void {
    const { contacts, paths, nostr } = this._messenger
    if (this.off || [...this._saying.values()].some((s) => s.contact === id)) return
    const contact = contacts.get(id)
    // Taken out of your contacts, or turned off, since.
    if (contact === null || !contact.saved) this._owed.delete(id)
    const names = (this._owed.get(id) ?? []).slice(0, NAMED)
    if (names.length === 0) return
    const peer = this._messenger.peerOf(contact!)
    if (nostr?.reaches(peer) !== 'now') return
    if (!this._save()) return this._answered({ contact: id, names }, false)

    const body = JSON.stringify({ v: 1, got: names })
    const sent = paths.send(peer, { text: '', data: { type: TYPE, body } }, { via: 'nostr' })
    const saying = { contact: id, names }
    if (sent.state === 'sending') this._saying.set(sent.via + ':' + sent.id, saying)
    else this._answered(saying, sent.state !== 'failed')
  }

  _onsent(sent: any): void {
    const key = sent.via + ':' + sent.id
    const saying = this._saying.get(key)
    if (saying === undefined || sent.state === 'sending') return
    this._saying.delete(key)
    this._answered(saying, sent.state !== 'failed')
  }

  _answered({ contact: id, names }: { contact: string; names: string[] }, took: boolean): void {
    if (!took) {
      this._retry.set(id, this._messenger.now() + RETRY)
      return
    }
    this._retry.delete(id)
    const left = (this._owed.get(id) ?? []).filter((name) => !names.includes(name))
    if (left.length === 0) {
      this._owed.delete(id)
      return
    }
    this._owed.set(id, left)
    this._soon(id)
  }

  // Only from someone saved (the Messenger drops the rest), and for someone we
  // met, over a path that proves it's them.
  _ongot(m: any, contact: Contact): void {
    const names = hear(m.data.body)
    if (names === null || this.off) return
    if (contact.verified !== null && !proven(contact, m, this._messenger.now())) return
    this._messenger.noteArrived(contact, names)
  }
}
