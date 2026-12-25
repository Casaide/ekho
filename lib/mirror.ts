import EventEmitter from 'bare-events'
import type Messenger from './messenger.ts'
import { FORMAT } from './hub.ts'
import { unlessClosed } from './closed.ts'
import { readEntry, writeCommand } from './older.ts'
import type { Entry } from './hub.ts'
import type { Command } from './types.ts'
import { fromJSON, valid } from './profiles.ts'
import type { Profile } from './profiles.ts'

// The slice of a Hypercore with JSON values that the feed and outboxes use.
export interface Log<T> {
  readonly length: number
  append(value: T): Promise<unknown>
  get(index: number): Promise<T>
  on(event: 'append', listener: () => void): unknown
  off(event: 'append', listener: () => void): unknown
}

// On a linked device: the Messenger shows what the hub's feed says, and what
// the user sends goes into this device's outbox for the hub to do.
//
// Events: applied (index), once the feed has been applied that far; synced,
// once a whole state from the hub has been applied; whois (nick, info), an
// answer the hub asked its IRC for; around (around), with
// what the hub sees around it (lib/hub.ts); profile (key, profile), yours
// (key null) or a contact's, as the phone has it; newer,
// when the feed comes from a newer ekho, and applying stops there; older,
// when something done here needs a newer ekho on the phone, and isn't sent.
export default class Mirror extends EventEmitter {
  messenger: Messenger
  feed: Log<Entry>
  outbox: Log<Command>
  applied: number
  // Where the feed last started anew, as far as it's read.
  start: number
  // The phone's feed format, as its last entry said; 0 until known.
  format: number
  // Whether the phone takes machines, null until it says what's around it.
  machines: boolean | null
  // And ones on Nostr relays.
  relayMachines: boolean | null
  // Whether the phone takes what notifies you in a channel, as it last said;
  // null until known.
  notifies: boolean | null

  _applying: boolean
  _closed: boolean
  _onappend: () => void
  _tail: Promise<unknown>

  constructor(
    messenger: Messenger,
    feed: Log<Entry>,
    outbox: Log<Command>,
    opts: { applied?: number; start?: number; drops?: boolean } = {}
  ) {
    super()
    this.messenger = messenger
    this.feed = feed
    this.outbox = outbox
    this.applied = opts.applied ?? 0
    this.start = opts.start ?? 0
    this.format = 0
    this.machines = null
    this.relayMachines = null
    this.notifies = null

    this._applying = false
    this._closed = false
    this._onappend = () => this.update()
    this._tail = Promise.resolve()

    // As it last said.
    messenger.drops = opts.drops === true
    messenger.relay = (command: Command) => {
      // A phone too old to do it would skip it, and the change here would
      // be undone without a word: said instead.
      const old = this.format !== 0 && this.format < needs(command)
      const skips =
        (command.type === 'machine' &&
          ('relays' in command ? this.relayMachines : this.machines) === false) ||
        (command.type === 'notify' && this.notifies === false)
      if (old || skips) {
        this.emit('older')
        return
      }
      this._tail = this._tail.then(() => outbox.append(writeCommand(command)))
    }
<<<<<<< HEAD
    feed.on('append', this._onappend)
=======
    feed.on('append', () => this.update().catch(unlessClosed))
>>>>>>> origin/main
  }

  // Apply what's new in the feed. Resolves once caught up.
  async update(): Promise<void> {
    if (this._applying) return
    this._applying = true
    if (this.format === 0 && this.feed.length > 0) {
      const last = await this._get(this.feed.length - 1)
      // After a restart the format is the last entry's.
      this.format = last?.format ?? 1
      // From where the feed last started anew is all of it: what's before may
      // be gone.
      this.applied = Math.max(this.applied, last?.start ?? 0)
    }
    while (this.applied < this.feed.length) {
      const entry = await this._get(this.applied)
      if (entry === null) break
      if ((entry.format ?? FORMAT) > FORMAT) {
        this.emit('newer')
        break
      }
      this.format = entry.format ?? 1
      this._apply(entry)
      this.applied++
      this.emit('applied', this.applied)
      if ((entry.start ?? 0) > this.start) {
        this.start = entry.start!
        this.emit('start', this.start)
      }
    }
    this._applying = false
  }

  // An entry, or null once closed, when the feed is deleted.
  async _get(index: number): Promise<Entry | null> {
    try {
      const entry = await this.feed.get(index)
      return this._closed ? null : entry
    } catch (err) {
      if (this._closed) return null
      throw err
    }
  }

  flushed(): Promise<unknown> {
    return this._tail
  }

  // Ask the hub for its whole state: it comes back through the feed.
  sync(): void {
    this.messenger.relay!({ type: 'state' })
  }

  // Back to a device of its own: sends go out its own radio and IRC again.
  close(): void {
    this._closed = true
    this.feed.off('append', this._onappend)
    this.messenger.relay = null
    this.messenger.mirrored = false
    this.messenger.drops = true
    this.messenger.near = new Set()
    this.messenger.across = new Set()
    this.messenger.phone = null
    this.messenger.setRemote(null)
  }

  _apply(told: Entry): void {
    const entry = readEntry(told)
    const { messenger } = this
    if (entry.type === 'state') {
      messenger.adopt(entry.state)
      for (const [id, lines] of Object.entries(entry.hidden ?? {})) {
        const contact = messenger.contacts.get(id)
        if (contact !== null) messenger.setHidden(contact, lines)
      }
      messenger.setRemote(entry.status)
      this.emit('synced')
    } else if (entry.type === 'message') {
      messenger.receive(entry.contact, entry.msg)
    } else if (entry.type === 'update') {
      messenger.change(entry.msg)
    } else if (entry.type === 'contacts') {
      messenger.setContacts(entry.contacts, entry.parted, entry.dropped)
    } else if (entry.type === 'around') {
      messenger.setRadioChannels(entry.around.radioChannels)
      messenger.near = new Set(entry.around.near ?? [])
      messenger.across = new Set(entry.around.across ?? [])
      messenger.answers = entry.around.answers === true
      messenger.drops = entry.around.drops === true
      this.machines = entry.around.machines === true
      this.relayMachines = entry.around.relayMachines === true
      this.notifies = entry.around.notifies === true
      messenger.phone = entry.around.me ?? null
      messenger.setBridges(entry.around.bridges ?? {})
      messenger.locks = entry.around.locks ?? {}
      this.emit('around', entry.around)
      if (entry.around.where !== undefined) this.emit('where', entry.around.where)
      if (entry.around.release !== undefined) this.emit('release', entry.around.release)
    } else if (entry.type === 'read' || entry.type === 'hidden') {
      const contact = messenger.contacts.get(entry.contact)
      if (contact === null) return
      if (entry.type === 'read') messenger.readTo(contact, entry.id)
      else messenger.setHidden(contact, entry.lines)
    } else if (entry.type === 'whois') {
      this.emit('whois', entry.nick, entry.info)
    } else if (entry.type === 'profile') {
      const profile = readProfile(entry)
      if (profile !== null) this.emit('profile', entry.key, profile)
    } else {
      messenger.setRemote(entry.status)
    }
  }
}

// The feed format a phone needs to do a command: 6 brought everything but
// sending, retries, joins, whois and asking for the state.
function needs(command: Command): number {
  return ['send', 'retry', 'irc', 'state', 'channel', 'whois', 'start'].includes(command.type)
    ? 1
    : 6
}

// A profile entry, checked like anything from another device's core: one
// that isn't one, or breaks a limit, is skipped.
function readProfile(entry: any): Profile | null {
  if (entry.key !== null && typeof entry.key !== 'string') return null
  const saved = entry.profile
  if (
    typeof saved !== 'object' ||
    saved === null ||
    typeof saved.v !== 'number' ||
    typeof saved.name !== 'string' ||
    typeof saved.about !== 'string' ||
    (saved.picture !== null && typeof saved.picture !== 'string')
  ) {
    return null
  }
  const profile = fromJSON({
    v: saved.v,
    name: saved.name,
    about: saved.about,
    picture: saved.picture
  })
  return valid(profile) ? profile : null
}
