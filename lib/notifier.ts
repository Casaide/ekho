import type Messenger from './messenger.ts'
import type { Contact, Message } from './types.ts'
import { displayName } from './contacts.ts'

// The one notification all message requests share.
const REQUESTS = 1

// Where notifications go: the system's, on Android.
export interface Sink {
  // `quiet`: shown without sound or vibration. `person`: someone you met,
  // proven to be who it's from, so the system shows it as their
  // conversation, one the user can make a priority to get through Do Not
  // Disturb.
  show(
    id: number,
    opts: { title: string; body: string; quiet?: boolean; person?: { key: string; name: string } }
  ): void
  cancel(id: number): void
}

// What to tell the user while ekho is off screen: a notification per
// conversation for messages to you, and for channel lines that name you.
// Busy channels otherwise stay quiet. Message requests, from people not saved
// who wrote first, share one quiet notification. A conversation's
// notification goes once it's read.
export default class Notifier {
  messenger: Messenger
  sink: Sink
  // On screen: nothing is shown then, as the app shows it.
  foreground: boolean
  // Our names, matched in channel lines: the IRC nick and the radio's names.
  names: () => string[]

  _ids: Map<string, number>
  _contacts: Map<number, string>
  _counts: Map<string, number>
  _next: number
  // Messages in the requests notification, since it was last cleared.
  _requests: number
  // When a stranger last named us in each channel and it was shown.
  _named: Map<string, number>

  constructor(messenger: Messenger, sink: Sink, opts: { names?: () => string[] } = {}) {
    this.messenger = messenger
    this.sink = sink
    this.foreground = true
    this.names = opts.names ?? (() => [])

    this._ids = new Map()
    this._contacts = new Map()
    this._counts = new Map()
    this._next = REQUESTS + 1
    this._requests = 0
    this._named = new Map()

    messenger.on('message', (msg: Message, contact: Contact) => this._onmessage(msg, contact))
    messenger.on('read', (contact: Contact) => this.clear(contact))
  }

  // Whether a notification is the one for message requests.
  isRequests(id: number): boolean {
    return id === REQUESTS
  }

  // The conversation a notification is for, once it's tapped.
  contact(id: number): Contact | null {
    const contactId = this._contacts.get(id)
    return contactId === undefined ? null : this.messenger.contacts.get(contactId)
  }

  clear(contact: Contact): void {
    const id = this._ids.get(contact.id)
    if (id === undefined || !this._counts.has(contact.id)) return
    this._counts.delete(contact.id)
    this.sink.cancel(id)
  }

  _onmessage(msg: Message, contact: Contact): void {
    if (this.foreground || msg.state !== 'received') return
    // ntfy topics are notifications by nature; other channels only when they name you.
    if (contact.channel && msg.via !== 'ntfy' && !this._mentions(msg.text)) return
    // Anyone not proven naming you, at most once a minute a channel: anyone
    // can type a name.
    if (contact.channel && this.messenger.standing(contact, msg) !== 'trusted') {
      const now = this.messenger.now()
      if (now - (this._named.get(contact.id) ?? -Infinity) < 60_000) return
      this._named.set(contact.id, now)
    }
    if (this.messenger.isRequest(contact)) return this._request(msg, contact)

    let id = this._ids.get(contact.id)
    if (id === undefined) {
      id = this._next++
      this._ids.set(contact.id, id)
      this._contacts.set(id, contact.id)
    }

    const count = (this._counts.get(contact.id) ?? 0) + 1
    this._counts.set(contact.id, count)

    const name = displayName(contact)
    const title =
      (contact.channel ? msg.from + ' in ' + name : name) + (count > 1 ? ' · ' + count : '')
    // Through Do Not Disturb only when it's proven to be from someone you
    // met: anyone can use their nick.
    const proven = !contact.channel && this.messenger.trust(msg) === 'proven'
    const person = proven ? { person: { key: contact.id, name } } : {}
    this.sink.show(id, { title, body: msg.text, ...person })
  }

  _request(msg: Message, contact: Contact): void {
    this._requests++
    const people = this.messenger.requests().length
    const title = people === 1 ? 'message request' : 'message requests · ' + people + ' people'
    this.sink.show(REQUESTS, { title, body: displayName(contact) + ': ' + msg.text, quiet: true })
  }

  // Seen: the requests were opened.
  clearRequests(): void {
    if (this._requests === 0) return
    this._requests = 0
    this.sink.cancel(REQUESTS)
  }

  _mentions(text: string): boolean {
    const lower = text.toLowerCase()
    return this.names().some((name) => name.length > 1 && lower.includes(name.toLowerCase()))
  }
}
