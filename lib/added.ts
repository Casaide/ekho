import type Messenger from './messenger.ts'
import type { AddedState, Contact } from './types.ts'

// Adding someone by their Nostr key, as data for the app (anypath's
// `Outgoing.data`). Nobody's ekho takes anything from a key it wasn't given, so
// each has to add the other, like phone numbers. Whoever adds says so at once;
// it's dropped until the other adds them too, and only then does each know.
export const TYPE = 'ekho/added'

const DAY = 24 * 60 * 60_000
const MAX = 256
// How long until one no relay took is tried again.
const RETRY = 60_000

export interface AddedOptions {
  // Off on a device linked to a phone: the phone says it.
  off?: boolean
}

// What one says to the other: that they added them, and when (`at`, by their own
// clock); or that they know the other did, by the `at` it came with (`re`), so an
// old one a relay kept answers nothing.
export type Said = { has: false; at: number } | { has: true; re: number }

// As received, or null when it isn't what it should be.
export function hear(body: string): Said | null {
  if (body.length > MAX) return null
  let s: any
  try {
    s = JSON.parse(body)
  } catch {
    return null
  }
  if (typeof s !== 'object' || s === null || s.v !== 1) return null
  if (s.has === false && Number.isSafeInteger(s.at)) return { has: false, at: s.at }
  if (s.has === true && Number.isSafeInteger(s.re)) return { has: true, re: s.re }
  return null
}

interface Saying {
  key: string
  has: boolean
}

// Keeps `Contact.added` until both have each other's key. Said again, less and
// less often, while nothing is heard: relays keep it only so long.
export default class Added {
  off: boolean

  _messenger: Messenger
  // Said, and not taken by a relay yet, by how it went.
  _saying: Map<string, Saying>
  // When one no relay took is tried again, by key.
  _retry: Map<string, number>
  _settling: boolean

  constructor(messenger: Messenger, opts: AddedOptions = {}) {
    this.off = opts.off ?? false

    this._messenger = messenger
    this._saying = new Map()
    this._retry = new Map()
    this._settling = false

    // They wrote, so they have your key and take what you send.
    messenger.on('came', (m: any, contact: any) => {
      if (this.off || m.data !== undefined) return
      if (contact.added.some((a: AddedState) => a.key === m.from)) this._done(contact, m.from)
    })
    messenger.on('data', (m: any, contact: any) => {
      if (m.data.type === TYPE && m.via === 'nostr') this._onsaid(m, contact)
    })
    messenger.paths.on('sent', (sent: any) => this._onsent(sent))
    messenger.on('contacts', () => this.settle())
    // A relay came up.
    messenger.paths.on('update', () => this.settle())
    this.settle()
  }

  // No longer linked to a phone: this device has a Nostr key of its own now, that
  // nobody has added.
  own(): void {
    this.off = false
    const at = this._messenger.now()
    for (const contact of this._messenger.contacts.all()) {
      if (contact.channel) continue
      contact.added = contact.nostr.map((key) => ({ key, at, sent: 0, theirs: null }))
      contact.shown = false
    }
    this._messenger.emit('contacts')
  }

  // Say what's still to be said, to everyone it's time for.
  settle(): void {
    if (this.off || this._settling || this._messenger.nostr?.live() !== true) return
    this._settling = true
    try {
      for (const contact of this._messenger.contacts.all()) {
        if (contact.saved) for (const added of [...contact.added]) this._say(contact, added)
      }
    } finally {
      this._settling = false
    }
  }

  _say(contact: Contact, added: AddedState): void {
    const { key, theirs } = added
    // Theirs no longer.
    if (!contact.nostr.includes(key)) {
      contact.added = contact.added.filter((a) => a !== added)
      return
    }
    const now = this._messenger.now()
    const wait = Math.max(DAY, added.sent - added.at)
    // A clock put right may be behind when it was said.
    const since = Math.abs(now - added.sent)
    if (theirs === null && added.sent !== 0 && since < wait) return
    if ((this._retry.get(key) ?? 0) > now) return
    if ([...this._saying.values()].some((s) => s.key === key)) return
    const peer = { channel: false, addresses: { nostr: [key] } }
    const { nostr, paths } = this._messenger
    if (nostr!.reaches(peer) !== 'now') return

    const said: Said = theirs === null ? { has: false, at: added.at } : { has: true, re: theirs }
    const body = JSON.stringify({ v: 1, ...said })
    const sent = paths.send(peer, { text: '', data: { type: TYPE, body } }, { via: 'nostr' })
    const saying = { key, has: said.has }
    if (sent.state === 'sending') this._saying.set(sent.via + ':' + sent.id, saying)
    else this._answered(saying, sent.state !== 'failed')
  }

  _onsent(sent: any): void {
    const id = sent.via + ':' + sent.id
    const saying = this._saying.get(id)
    if (saying === undefined || sent.state === 'sending') return
    this._saying.delete(id)
    this._answered(saying, sent.state !== 'failed')
  }

  _answered({ key, has }: Saying, took: boolean): void {
    const contact = this._messenger.contacts.byNostr(key)
    const added = contact?.added.find((a) => a.key === key)
    if (contact === null || added === undefined) return
    const now = this._messenger.now()
    if (!took) {
      this._retry.set(key, now + RETRY)
      return
    }
    this._retry.delete(key)
    // Said before they added you: that's still to be answered.
    if (!has && added.theirs !== null) return
    added.sent = now
    // They know that you know: nothing is left to say.
    if (has) contact.added = contact.added.filter((a) => a !== added)
    this._messenger.emit('contacts')
  }

  // Only from someone saved: the Messenger drops the rest.
  _onsaid(m: any, contact: Contact): void {
    const said = hear(m.data.body)
    if (said === null || this.off) return
    const added = contact.added.find((a) => a.key === m.from)
    if (said.has) {
      if (added?.at === said.re) this._done(contact, m.from)
      return
    }
    // They don't know yet that you have theirs, so they're told.
    const asked = added !== undefined && added.theirs === null
    if (added !== undefined) added.theirs = said.at
    else {
      const at = this._messenger.now()
      contact.added.push({ key: m.from, at, sent: 0, theirs: said.at })
    }
    if (asked) this._messenger.addedYou(contact)
    this._messenger.emit('contacts')
  }

  _done(contact: Contact, key: string): void {
    const asked = contact.added.find((a) => a.key === key)!.theirs === null
    contact.added = contact.added.filter((a) => a.key !== key)
    // Someone you never added yourself is only in a channel with you.
    if (asked && contact.saved) this._messenger.addedYou(contact)
    this._messenger.emit('contacts')
  }
}
