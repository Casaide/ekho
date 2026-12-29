import type Messenger from './messenger.ts'
import type { Contact } from './types.ts'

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

// As received: whether they know already that you have their key, or null when it
// isn't what it should be.
export function hear(body: string): boolean | null {
  if (body.length > MAX) return null
  let s: any
  try {
    s = JSON.parse(body)
  } catch {
    return null
  }
  if (typeof s !== 'object' || s === null || s.v !== 1 || typeof s.has !== 'boolean') return null
  return s.has
}

// Keeps `Contact.added` until both have each other's key. Said again, less and
// less often, while nothing is heard: relays keep it only so long.
export default class Added {
  off: boolean

  _messenger: Messenger
  // Said, and not taken by a relay yet, by how it went.
  _saying: Map<string, { contact: string; has: boolean }>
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
      if (this.off || m.data !== undefined || contact.added?.key !== m.from) return
      this._done(contact)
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

  // Say what's still to be said, to everyone it's time for.
  settle(): void {
    if (this.off || this._settling || this._messenger.nostr?.live() !== true) return
    this._settling = true
    try {
      for (const contact of this._messenger.contacts.all()) this._say(contact)
    } finally {
      this._settling = false
    }
  }

  _say(contact: Contact): void {
    const { added } = contact
    if (added === null || !contact.saved) return
    const now = this._messenger.now()
    const wait = Math.max(DAY, added.sent - added.at)
    if (!added.theirs && added.sent !== 0 && now - added.sent < wait) return
    if ((this._retry.get(contact.id) ?? 0) > now) return
    if ([...this._saying.values()].some((s) => s.contact === contact.id)) return
    const peer = { channel: false, addresses: { nostr: [added.key] } }
    const { nostr, paths } = this._messenger
    if (nostr!.reaches(peer) !== 'now') return

    const body = JSON.stringify({ v: 1, has: added.theirs })
    const sent = paths.send(peer, { text: '', data: { type: TYPE, body } }, { via: 'nostr' })
    const saying = { contact: contact.id, has: added.theirs }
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

  _answered({ contact: id, has }: { contact: string; has: boolean }, took: boolean): void {
    const contact = this._messenger.contacts.get(id)
    if (contact === null || contact.added === null) return
    const now = this._messenger.now()
    if (!took) {
      this._retry.set(id, now + RETRY)
      return
    }
    this._retry.delete(id)
    contact.added.sent = now
    // They know that you know: nothing is left to say.
    if (has) contact.added = null
    this._messenger.emit('contacts')
  }

  // Only from someone saved: the Messenger drops the rest.
  _onsaid(m: any, contact: Contact): void {
    const has = hear(m.data.body)
    if (has === null || this.off) return
    if (has) {
      // Not one from before, which a relay had kept: they may have taken you out
      // since. A clock may be a day off.
      const { added } = contact
      const old = m.written !== undefined && m.written < (added?.at ?? 0) - DAY
      if (added?.key === m.from && !old) this._done(contact)
      return
    }
    // They don't know yet that you have theirs, so they're told.
    const asked = contact.added !== null && !contact.added.theirs
    const at = this._messenger.now()
    contact.added = { key: m.from, at, sent: 0, theirs: true }
    if (asked) this._messenger.addedYou(contact)
    this._messenger.emit('contacts')
  }

  _done(contact: Contact): void {
    const asked = !contact.added!.theirs
    contact.added = null
    if (asked) this._messenger.addedYou(contact)
    this._messenger.emit('contacts')
  }
}
