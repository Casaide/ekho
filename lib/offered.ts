import type Messenger from './messenger.ts'
import type { Contact, Message } from './types.ts'
import { displayName, onlyInPlaces } from './contacts.ts'
import { isTopic } from './messenger.ts'

// How many chats are given to Android, which picks a few among every app's;
// and how many of them are the latest, pinned or not.
const MOST = 8
const LATEST = 4

// A chat in Android's share menu, as it shows outside ekho.
export interface Offer {
  id: string
  name: string
  picture: string | null
  person: boolean
  // It takes photos and files too.
  files: boolean
  // Talked in since the last time, which some phones rank it by.
  used: boolean
}

export interface OfferedOptions {
  on?: boolean
  pinned?: (contact: Contact) => boolean
  // Off the chats list, put away by hand.
  away?: (contact: Contact) => boolean
  files?: (contact: Contact) => boolean
  picture?: (contact: Contact) => string | null
  // How long changes have to come together, in milliseconds.
  gather?: number
}

// The chats Android's share menu offers by name (`packages/bare-files-android`):
// the latest first, and pinned ones even when they aren't among them. Their
// names show outside ekho, so never one whose notifications are off, nor one
// you neither wrote in nor pinned: a busy channel or a stranger never gets there
// by itself.
export default class Offered {
  on: boolean

  _messenger: Messenger
  _give: (offers: Offer[]) => void
  _pinned: (contact: Contact) => boolean
  _away: (contact: Contact) => boolean
  _files: (contact: Contact) => boolean
  _picture: (contact: Contact) => string | null
  _gather: number
  _timer: ReturnType<typeof setTimeout> | null
  // What was given last, so the same isn't again unless it was used.
  _given: string | null
  _used: Set<string>

  constructor(messenger: Messenger, give: (offers: Offer[]) => void, opts: OfferedOptions = {}) {
    this.on = opts.on ?? true
    this._messenger = messenger
    this._give = give
    this._pinned = opts.pinned ?? (() => false)
    this._away = opts.away ?? (() => false)
    this._files = opts.files ?? (() => false)
    this._picture = opts.picture ?? (() => null)
    this._gather = opts.gather ?? 2000
    this._timer = null
    this._given = null
    this._used = new Set()

    messenger.on('message', (msg: Message, contact: Contact) => {
      if (talk(msg, contact)) this._used.add(contact.id)
      this.check()
    })
    messenger.on('contacts', () => this.check())
  }

  set(on: boolean): void {
    this.on = on
    this.update()
  }

  // Something changed: looked at once it's quiet.
  check(): void {
    if (this._timer === null) this._timer = setTimeout(() => this.update(), this._gather)
  }

  update(): void {
    if (this._timer !== null) clearTimeout(this._timer)
    this._timer = null
    const offers = this.on ? this._offers() : []
    const key = JSON.stringify(offers)
    const used = this._used
    this._used = new Set()
    if (key === this._given && !offers.some((o) => used.has(o.id))) return
    this._give(offers.map((o) => ({ ...o, used: used.has(o.id) })))
    this._given = key
  }

  _offers(): Omit<Offer, 'used'>[] {
    const last = new Map<Contact, number>()
    for (const contact of this._messenger.contacts.all()) {
      if (!this._may(contact)) continue
      const at = this._last(contact)
      if (at > 0 || this._pinned(contact)) last.set(contact, at)
    }
    const latest = [...last.keys()].sort((a, b) => last.get(b)! - last.get(a)!)
    const rest = latest.slice(LATEST)
    const chosen = new Set([
      ...latest.slice(0, LATEST),
      ...rest.filter((c) => this._pinned(c)),
      ...rest
    ])
    const kept = new Set([...chosen].slice(0, MOST))
    return latest
      .filter((contact) => kept.has(contact))
      .map((contact) => ({
        id: contact.id,
        name: displayName(contact),
        picture: this._picture(contact),
        person: !contact.channel,
        files: this._files(contact)
      }))
  }

  _may(contact: Contact): boolean {
    if (contact.fleet !== null || isTopic(contact) || onlyInPlaces(contact)) return false
    if (this._messenger.isRequest(contact) || this._away(contact)) return false
    return !contact.channel || this._messenger.notifies(contact) !== 'none'
  }

  // When we last talked. 0 where we never wrote.
  _last(contact: Contact): number {
    const thread = this._messenger.thread(contact)
    if (thread.every((m) => m.state === 'received')) return 0
    return thread.findLast((m) => talk(m, contact))!.time
  }
}

// Whether a message is the two of you talking: theirs only from a person, as
// what a channel or a machine says is no word from you, nor is ekho's own.
function talk(msg: Message, contact: Contact): boolean {
  if (msg.state !== 'received') return true
  return !contact.channel && contact.machine === null && msg.notice !== true
}
