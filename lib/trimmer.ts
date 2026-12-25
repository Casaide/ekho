import EventEmitter from 'bare-events'
import { isPerson } from './contacts.ts'
import type Messenger from './messenger.ts'
import type { Contact, Kept, Message } from './types.ts'

const DAY = 24 * 60 * 60_000
export const MONTH = 30 * DAY

// A date further ahead than this since it last looked is a phone that was off,
// or a clock that's wrong: nothing goes until a day later.
const JUMP = 7 * DAY

export interface TrimmerJSON {
  kept: Kept | null
  at: number | null
  wait: number | null
  linked?: boolean
}

export interface TrimmerOptions {
  state?: TrimmerJSON | null
  now?: () => number
  // Writes everything down now: whether it could.
  save?: () => boolean
}

// How long private chats are kept on this phone: a month, or all of it. Until
// the user has chosen, all of it. What goes is gone for good here, and at linked
// devices once they hear of it (`Messenger.trim`); the other person keeps theirs.
//
// Events: update.
export default class Trimmer extends EventEmitter {
  // Null until chosen.
  kept: Kept | null
  // To a phone: it chooses.
  linked: boolean

  _messenger: Messenger
  _now: () => number
  _save: () => boolean
  // When it last looked, and until when nothing goes.
  _at: number | null
  _wait: number | null

  constructor(messenger: Messenger, opts: TrimmerOptions = {}) {
    super()
    this.kept = opts.state?.kept ?? null
    this.linked = opts.state?.linked === true
    this._messenger = messenger
    this._now = opts.now ?? Date.now
    this._save = opts.save ?? (() => true)
    this._at = opts.state?.at ?? null
    this._wait = opts.state?.wait ?? null
  }

  // Whether to ask: there are private chats, and nobody chose yet.
  get asks(): boolean {
    return this.kept === null && this._people().some((c) => this._messenger.thread(c).length > 0)
  }

  // What holds for one chat: its own, or that of all of them.
  keptIn(contact: Contact): Kept {
    return contact.kept ?? this.kept ?? 'all'
  }

  // How many messages keeping a month would remove now: in one chat, or in all
  // that have no choice of their own.
  older(contact: Contact | null = null): number {
    const before = this._now() - MONTH
    const chats = contact === null ? this._people().filter((c) => c.kept === null) : [contact]
    return chats.reduce((sum, c) => sum + this._messenger.trimmable(c, before).length, 0)
  }

  // For every private chat with no choice of its own.
  choose(kept: Kept): void {
    this.kept = kept
    this._at ??= this._now()
    this._trim(this._people().filter((c) => c.kept === null))
    this._logs()
    this.emit('update')
  }

  // For one: null as the rest.
  chooseFor(contact: Contact, kept: Kept | null): void {
    this._messenger.setKept(contact, kept)
    this._at ??= this._now()
    this._trim([contact])
    this._logs()
    this.emit('update')
  }

  // All of one chat that can go, by hand.
  clear(contact: Contact): void {
    this._messenger.trim([contact], Infinity)
    this._logs()
    this.emit('update')
  }

  // A linked device follows its phone. Alone again it has the phone's chats, and
  // whoever has it is asked anew: they may be the only copy left.
  role(linked: boolean): void {
    if (linked === this.linked) return
    this.linked = linked
    this.kept = null
    this._at = null
    this._wait = null
    if (!linked) {
      for (const contact of this._people()) {
        if (contact.kept === 'month') this._messenger.setKept(contact, null)
      }
    }
    this.emit('update')
  }

  // Now and then: what's older than a month goes, where that's what is kept.
  run(): void {
    // Its phone's to do.
    if (this.linked || this._messenger.mirrored || this._messenger.relay !== null) return
    const now = this._now()
    const last = this._at
    this._at = now
    // Put back since: what it was ahead doesn't count.
    if (last !== null && now < last) this._wait = null
    if (last !== null && now - last > JUMP) this._wait = now + DAY
    if (this._wait === null || now >= this._wait) {
      this._wait = null
      this._trim(this._people())
    }
    this._logs()
    this.emit('update')
  }

  toJSON(): TrimmerJSON {
    return { kept: this.kept, at: this._at, wait: this._wait, linked: this.linked }
  }

  _trim(chats: Contact[]): void {
    const month = chats.filter((c) => this.keptIn(c) === 'month')
    if (month.length === 0) return
    this._messenger.trim(month, this._now() - MONTH)
  }

  // The logs shared with them, once the chats are written down without what went.
  _logs(): void {
    const logged = this._people().filter(
      (c) => c.conversations.length > 0 && this._messenger.wasTrimmed(c)
    )
    if (logged.length === 0 || !this._save()) return
    for (const contact of logged) this._messenger.trimLogs(contact)
  }

  _people(): Contact[] {
    return this._messenger.contacts.all().filter(isPerson)
  }
}

// Whether a message can go by itself: nothing not read yet, nor still to be
// sent. `read`: it's above where the chat was last read.
export function goes(msg: Message, read: boolean): boolean {
  if (msg.state === 'received') return read && msg.unseen !== true && msg.later !== true
  if (msg.state === 'sending' || msg.state === 'failed') return false
  // In a log, waiting for them to come by.
  return !(msg.via === 'log' && msg.state === 'relayed')
}
