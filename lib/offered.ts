import type Messenger from './messenger.ts'
import type { Contact } from './types.ts'
import { displayName, onlyInPlaces } from './contacts.ts'
import { isTopic } from './messenger.ts'

// How many chats the share menu has room for, among every other app's.
const MOST = 4

// A chat in Android's share menu, as it shows outside ekho.
export interface Offer {
  id: string
  name: string
  picture: string | null
  person: boolean
  // It takes photos and files too.
  files: boolean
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
// pinned ones first, then those you last wrote in. Their names show outside
// ekho, so never one whose notifications are off, nor one you haven't
// written in: a busy channel or a stranger never gets there by itself.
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
  // What was given last, so the same isn't again.
  _given: string | null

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

    messenger.on('message', () => this.check())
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
    if (key === this._given) return
    this._give(offers)
    this._given = key
  }

  _offers(): Offer[] {
    const wrote = new Map<Contact, number>()
    for (const contact of this._messenger.contacts.all()) {
      if (!this._may(contact)) continue
      const at = this._wrote(contact)
      if (at > 0 || this._pinned(contact)) wrote.set(contact, at)
    }
    const pinned = (c: Contact) => Number(this._pinned(c))
    return [...wrote.keys()]
      .sort((a, b) => pinned(b) - pinned(a) || wrote.get(b)! - wrote.get(a)!)
      .slice(0, MOST)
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

  // When we last wrote there.
  _wrote(contact: Contact): number {
    const thread = this._messenger.thread(contact)
    for (let i = thread.length - 1; i >= 0; i--) {
      if (thread[i].state !== 'received') return thread[i].time
    }
    return 0
  }
}
