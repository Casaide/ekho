import EventEmitter from 'bare-events'
import b4a from 'b4a'
import type Messenger from './messenger.ts'
import type { Adopting } from './messenger.ts'
import { FORMAT } from './hub.ts'
import { unlessClosed, wasClosed } from './closed.ts'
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
}

// An outbox: what the hub has done goes from it, on both ends.
export interface Outbox extends Log<Command> {
  readonly key: Uint8Array
  has(index: number): Promise<boolean>
  clear(start: number, end: number): Promise<unknown>
}

// On a linked device: the Messenger shows what the hub says, over a live
// connection (`hear`) or, from an ekho too old for one, in its feed. What the
// user sends goes into this device's outbox for the hub to do.
//
// Events: applied (index), once the feed has been applied that far; synced,
// once a whole state from the hub has been applied; taken (chats), once one from
// a live connection was, with the id of its chats; others, when that's of other
// chats than this device follows, which are left as they are; told (chats,
// since), when all of those up to a message are here; whois (nick, info), an
// answer the hub asked its IRC for; around (around), with
// what the hub sees around it (lib/hub.ts); profile (key, profile), yours
// (key null) or a contact's, as the phone has it; newer,
// when the feed comes from a newer ekho, and applying stops there; older,
// when something done here needs a newer ekho on the phone, and isn't sent.
export default class Mirror extends EventEmitter {
  messenger: Messenger
  // Null once the hub tells it all over a live connection.
  feed: Log<Entry> | null
  outbox: Outbox
  applied: number
  // The phone's feed format, as its last entry said; 0 until known.
  format: number
  // Whether the phone takes machines, null until it says what's around it.
  machines: boolean | null
  // And ones on Nostr relays.
  relayMachines: boolean | null
  // Whether the phone takes what notifies you in a channel, as it last said;
  // null until known.
  notifies: boolean | null

  // Whether a whole state was ever applied since linking, and the id of the
  // chats it had, if the hub said.
  synced: boolean
  chats: string | null

  // What came over the connection followed now, still to apply.
  _heard: Entry[]
  _hearing: unknown
  _taking: boolean
  // Sent, but not in the outbox yet, by their numbers here.
  _asking: Set<number>
  _applying: boolean
  _start: number
  _tail: Promise<unknown>

  constructor(
    messenger: Messenger,
    feed: Log<Entry> | null,
    outbox: Outbox,
    opts: { applied?: number; synced?: boolean; chats?: string | null } = {}
  ) {
    super()
    this.messenger = messenger
    this.feed = feed
    this.outbox = outbox
    this.applied = opts.applied ?? 0
    this.format = 0
    this.machines = null
    this.relayMachines = null
    this.notifies = null

    this.synced = opts.synced ?? false
    this.chats = opts.chats ?? null

    this._heard = []
    this._hearing = null
    this._taking = false
    this._asking = new Set()
    this._applying = false
    this._start = 0
    this._tail = Promise.resolve()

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
      const local = command.type === 'send' ? command.local : null
      if (local !== null) this._asking.add(local)
      this._tail = this._tail
        .then(() => outbox.append(writeCommand(command)))
        .then(() => local !== null && this._asking.delete(local))
    }
    feed?.on('append', () => this.update().catch(unlessClosed))
  }

  // Follow this connection (anything that stands for it), and no other before
  // it: what's left to apply of theirs is let go of, as this one starts anew.
  listen(connection: unknown): void {
    this._hearing = connection
    this._heard = []
  }

  // What came over a connection. A whole state is applied at once or not at all,
  // and what comes after it waits for it.
  hear(connection: unknown, entry: Entry): void {
    if (connection !== this._hearing || !isEntry(entry)) return
    this._heard.push(entry)
    if (!this._taking) this._take().catch(unlessClosed)
  }

  async _take(): Promise<void> {
    this._taking = true
    try {
      while (this._heard.length > 0) {
        const connection = this._hearing
        const entry = this._heard.shift()!
        if ((entry.format ?? FORMAT) > FORMAT) {
          this.emit('newer')
          continue
        }
        if (entry.type === 'clear') {
          await this._clear(entry)
          continue
        }
        if (entry.type !== 'state') {
          this._told(entry)
          continue
        }
        const unread = await this._unread(entry.done ?? 0)
        // Another is followed by now, with a state of its own to come.
        if (connection !== this._hearing) continue
        try {
          this._takeState(entry, unread)
        } catch (err) {
          console.error('linked device: the chats could not be applied', err)
        }
      }
    } finally {
      this._taking = false
    }
  }

  // One that can't be applied costs only itself.
  _told(entry: Entry): void {
    // Before its state, or after one of other chats: not ours to apply.
    if (this.feed !== null) return
    this.format = entry.format ?? FORMAT
    try {
      this._apply(entry)
      if (entry.type === 'message') this._upTo(entry)
    } catch (err) {
      console.error('linked device: a change could not be applied', err)
    }
  }

  // `next` is the number the phone gives its next message.
  _upTo(entry: Entry): void {
    if (this.chats !== null) this.emit('told', this.chats, entry.next! - 1)
  }

  _takeState(told: Extract<Entry, { type: 'state' }>, unread: Set<number>): void {
    const { chats } = told.state
    if (this.chats !== null && chats !== this.chats) {
      this._heard = []
      this._hearing = null
      this.emit('others')
      return
    }
    this.feed = null
    this.format = told.format ?? FORMAT
    this._applyState(told, { unread, first: !this.synced })
    this.chats = chats ?? null
    this._upTo(told)
    this.emit('taken', this.chats)
  }

  // What was sent here that the hub hadn't read when it had read the outbox up
  // to `done`.
  async _unread(done: number): Promise<Set<number>> {
    const unread = new Set<number>()
    done = Math.max(done, await this.start())
    for (; done < this.outbox.length; done++) {
      try {
        const command = await this.outbox.get(done)
        if (command?.type === 'send') unread.add(command.local)
      } catch {
        // One that can't be read asks for nothing: the hub passes over it too.
      }
    }
    for (const local of this._asking) unread.add(local)
    return unread
  }

  // What the hub has done, and won't ask for again.
  async _clear({ outbox, upTo }: Extract<Entry, { type: 'clear' }>): Promise<void> {
    // One from before this was linked again.
    if (outbox !== b4a.toString(this.outbox.key, 'hex')) return
    try {
      await this.outbox.clear(0, Math.min(upTo, this.outbox.length))
    } catch (err) {
      // Left for the next time.
      if (!wasClosed(err)) console.error('linked device: its outbox could not be cleared', err)
    }
  }

  // Where what's still in the outbox starts.
  async start(): Promise<number> {
    // Its own count: two may be looking at once.
    let at = this._start
    while (at < this.outbox.length && !(await this.outbox.has(at))) at++
    this._start = Math.max(this._start, at)
    return this._start
  }

  // Apply what's new in the feed. Resolves once caught up.
  async update(): Promise<void> {
    const { feed } = this
    if (this._applying || feed === null) return
    this._applying = true
    // After a restart the format is the last entry's.
    if (this.format === 0 && feed.length > 0) {
      this.format = (await feed.get(feed.length - 1)).format ?? 1
    }
    while (this.applied < feed.length) {
      const entry = await feed.get(this.applied)
      // Told over a live connection by now: older than that.
      if (this.feed === null) break
      if ((entry.format ?? FORMAT) > FORMAT) {
        this.emit('newer')
        break
      }
      this.format = entry.format ?? 1
      this._apply(entry)
      this.applied++
      this.emit('applied', this.applied)
    }
    this._applying = false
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
    this.messenger.relay = null
    this.messenger.mirrored = false
    this.messenger.drops = true
    this.messenger.cancels = true
    this.messenger.near = new Set()
    this.messenger.meshed = new Set()
    this.messenger.across = new Set()
    this.messenger.phone = null
    this.messenger.setRemote(null)
  }

  _apply(told: Entry): void {
    const entry = readEntry(told)
    const { messenger } = this
    if (entry.type === 'state') {
      this._applyState(entry, { first: !this.synced })
    } else if (entry.type === 'message') {
      messenger.receive(entry.contact, entry.msg)
    } else if (entry.type === 'update') {
      messenger.change(entry.msg)
    } else if (entry.type === 'contacts') {
      messenger.setContacts(entry.contacts, entry.parted, entry.dropped)
    } else if (entry.type === 'around') {
      messenger.setRadioChannels(entry.around.radioChannels)
      messenger.near = new Set(entry.around.near ?? [])
      messenger.meshed = new Set(entry.around.meshed ?? [])
      messenger.across = new Set(entry.around.across ?? [])
      messenger.answers = entry.around.answers === true
      messenger.drops = entry.around.drops === true
      messenger.cancels = entry.around.cancels === true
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
    } else if (entry.type === 'trimmed') {
      const contact = messenger.contacts.get(entry.contact)
      if (contact !== null) messenger.trimmed(contact, entry.before, entry.kept)
    } else if (entry.type === 'refused') {
      messenger.refused(entry.local)
    } else if (entry.type === 'whois') {
      const { nick, info, answered } = entry
      this.emit('whois', nick, info, info !== null || answered === true)
    } else if (entry.type === 'profile') {
      const profile = readProfile(entry)
      if (profile !== null) this.emit('profile', entry.key, profile)
    } else if (entry.type === 'status') {
      messenger.setRemote(entry.status)
    }
  }

  _applyState(told: Extract<Entry, { type: 'state' }>, how: Adopting = {}): void {
    const { messenger } = this
    const { state, hidden, status } = readEntry(told) as typeof told
    messenger.adopt(state, how)
    for (const [id, lines] of Object.entries(hidden ?? {})) {
      const contact = messenger.contacts.get(id)
      if (contact !== null) messenger.setHidden(contact, lines)
    }
    messenger.setRemote(status)
    this.synced = true
    this.emit('synced')
  }
}

// What came over a connection: a state has chats in it, or nothing is touched.
function isEntry(entry: any): boolean {
  if (typeof entry.type !== 'string' || !Number.isSafeInteger(entry.next)) return false
  if (entry.type !== 'state') return true
  const { state } = entry
  return (
    Array.isArray(state?.contacts) &&
    typeof state.threads === 'object' &&
    state.threads !== null &&
    Object.values(state.threads).every(Array.isArray)
  )
}

// The feed format a phone needs to do a command: 6 brought everything but
// sending, retries, joins, whois and asking for the state.
function needs(command: Command): number {
  return ['send', 'retry', 'irc', 'state', 'channel', 'channels', 'whois'].includes(command.type)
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
