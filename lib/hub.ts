import EventEmitter from 'bare-events'
import b4a from 'b4a'
import type Messenger from './messenger.ts'
import type { SavedState, Status } from './messenger.ts'
import type { Command, Contact, Message, RadioChannel } from './types.ts'
import type { Log, Outbox } from './mirror.ts'
import type { Seen } from './presence.ts'
import type { Whois } from './irc.ts'
import type { Battery } from './battery.ts'
import type { Spot } from './where.ts'
import type { Unlocked } from './radio-lock.ts'
import { cleanName } from 'anypath/ways'
import { bytes } from './live.ts'
import type Live from './live.ts'
import type { Hello } from './live.ts'
import { readCommand, writeEntry } from './older.ts'
import { PREFER, isName, lastKnown } from './messenger.ts'
import { isMachine, isNotify } from './contacts.ts'
import { toJSON } from './profiles.ts'
import type Profiles from './profiles.ts'
import type { Profile, SavedProfile } from './profiles.ts'

// Hidden lines sent for a chat at most: enough to see what was hidden,
// never a flood's worth, since the feed keeps everything written to it.
export const HIDDEN_SENT = 20

// How long what's to be told over live connections gathers, in milliseconds:
// all of it takes one save; and how long after one the next may be.
const GATHER = 100
const APART = 1000

// How many bytes may gather.
const GATHERED = 4 * 1024 * 1024

// How long after a save that failed, as on a full disk, it's tried again.
const AGAIN = 10_000

// How long a linked device waits for what it asked for to be done first, in
// milliseconds, when that doesn't come.
const UNREAD = 10_000

// The feed's format: entries carry it, so a device reading a feed from a
// newer ekho stops instead of guessing at what it doesn't know.
// 2 added `around`, which a device reading format 1 would take for a status.
// 3 added `whois`.
// 4 added `keep`, the IRC login for a linked device that runs IRC itself.
// 5 added `sealed`: what only one linked device may read, the IRC login and
// where to push to, sealed to it (lib/seal.ts), so others reading the feed
// can't. Both now go in a core of their own (lib/keep.ts), never in the feed.
// 6 added `read` and `hidden`, and hidden lines in `state`: a device reading
// format 5 would take either for a status.
// 7 added `profile`: yours (key null) or a contact's, newest per key, so a
// linked device shows the pictures the phone has.
export const FORMAT = 7

// What the phone sees around it, beyond the conversations: its radio's
// channels, the server's channel list, who it is, the nodes it knows with
// when each was last heard, and who's in each IRC channel.
export interface Around extends Seen {
  radioChannels: RadioChannel[]
  server: { name: string; users: number; topic: string }[] | null
  heard: Record<string, number>
  // Places a bridge copies onto a channel, by the channel's id, not yet
  // linked: offered on every device.
  bridges?: Record<string, string>
  // Saved contacts whose phone is linked over Bluetooth now, by id.
  near?: string[]
  // Contacts near it on Bitchat's mesh, by id.
  meshed?: string[]
  // Those connected to it directly over the internet instead, by id.
  across?: string[]
  // Whether a radio message to each person goes locked to their radio alone
  // now, by id, or why not (missing from an older phone).
  locks?: Record<string, 'locked' | Unlocked>
  // The phone's radio's battery, once it said.
  battery?: Battery | null
  // Where radios last said they were (lib/where.ts), only when that changed.
  // Here rather than an entry of its own, which an older ekho takes for
  // something else.
  where?: Record<string, Spot>
  // The last release told of (lib/updates.ts), only when there's another and
  // once each start: a linked device has no relays of its own to hear it on.
  release?: unknown
  // The phone's Nostr key, which its own pictures in a channel are signed by.
  me?: string | null
  // It takes `react`, and `reply` in `send` (missing from an older phone).
  answers?: boolean
  // It takes `machine` (missing from an older phone). Not a newer format,
  // which would stop an older linked device: that one shows a machine as any
  // contact.
  machines?: boolean
  // It takes `drop` (missing from an older phone).
  drops?: boolean
  // It takes `cancel` (missing from an older phone).
  cancels?: boolean
  // It takes a machine that's on Nostr relays (missing from an older phone).
  relayMachines?: boolean
  // It takes `notify` (missing from an older phone).
  notifies?: boolean
}

// What a linked device is told, over a live connection or in the feed, in order:
// the whole state first, then each change. `next`, the next message number, is
// for an older ekho, which numbers on from the feed's last entry.
export type Entry = { format?: number; next?: number } & (
  | {
      type: 'state'
      state: ReturnType<Messenger['toJSON']>
      status: Status
      // Lines hidden in public chats, by chat: never in the saved state.
      hidden?: Record<string, Message[]>
      // Only over a live connection: how far this device's outbox was read.
      done?: number
    }
  | { type: 'message'; contact: Contact; msg: Message }
  | { type: 'update'; msg: Message }
  // `parted`: the channels, places and topics left whose messages are still
  // here. `dropped`: those whose messages went. Neither is there from an ekho
  // up to v0.90.
  | {
      type: 'contacts'
      contacts: Contact[]
      parted?: SavedState['parted']
      dropped?: string[]
    }
  | { type: 'status'; status: Status }
  | { type: 'around'; around: Around }
  | { type: 'whois'; nick: string; info: Whois | null }
  // Read up to a message, by its id.
  | { type: 'read'; contact: string; id: number }
  // A public chat's hidden lines, all of them.
  | { type: 'hidden'; contact: string; lines: Message[] }
  // Yours (key null) or a saved contact's, by the key it came from. Each
  // version is written once; a device linking later reads them from the
  // start of the feed like everything else.
  | { type: 'profile'; key: string | null; profile: SavedProfile }
  // A private chat's messages written before then were removed, but for those
  // not read or sent. An older ekho passes it over, and keeps them.
  | { type: 'trimmed'; contact: string; before: number; kept: number[] }
  // Only over a live connection: the one sent with this number there isn't sent,
  // as it can't be.
  | { type: 'refused'; local: number }
  // Only over a live connection: what's below `upTo` in its outbox (that core's
  // key, hex) was done, and won't be asked for again.
  | { type: 'clear'; outbox: string; upTo: number }
)

// A linked device told over a live connection.
type Told = { live: Live; profiles: Map<string, number>; since: number }

// On the device holding the radio and IRC: linked devices are told everything the
// Messenger does over their live connections (lib/live.ts), and what they ask
// for, in an outbox of their own each, is done here. While one is linked whose
// ekho is too old for that, the same goes into a feed it replicates. Each message gets a number, its
// `ref`, by which both sides name it.
//
// Events: done (key, index), once a device's outbox has been read that far;
// channel (name, join), when a linked device joins or leaves an IRC channel;
// channels, when it asks for the server's list;
// place (cell, follow, name), topic (url, follow) and link (channel, cell,
// link), when it follows a place or topic, or links a place into a channel.
export default class Hub extends EventEmitter {
  messenger: Messenger
  // Null while no linked device reads one: then nothing is written.
  feed: Log<Entry> | null
  // The linked devices told over a live connection, by swarm key, each over the
  // one it last said hello on, with the version of each profile it has and the
  // newest message.
  lives: Map<string, Told>
  // At most one `around` per this many milliseconds: IRC joins and parts in
  // a busy channel would otherwise fill the feed.
  every: number
  // Yours and your contacts', written as each changes.
  profiles: Profiles | null

  // Those to be told all of it, once it could be saved.
  _behind: Set<string>
  // How far each device's outbox was read, and those waiting on theirs to be.
  _done: Map<string, number>
  _greeting: Map<
    string,
    { live: Live; upTo: number; start: () => void; timer: ReturnType<typeof setTimeout> }
  >
  // Where each device said which outbox of its starts, and what's following
  // each.
  _starts: Map<string, { key?: string; start?: number }>
  _following: Map<string, { moved: () => void; clear: () => void }>
  // Kept with what's saved, so no number is given twice.
  _numbers: { next?: number }
  // Saves what the Messenger has, `lasting` on the disk for good. Says whether
  // it could.
  _save: (lasting: boolean) => boolean
  // Resolves once what came of the outboxes until now is on the disk for good.
  _stored: () => Promise<void>
  // Told once saved: a phone that stopped before that would tell the device
  // later that it never happened, and what came would be gone from both.
  _out: Uint8Array[]
  _size: number
  // More than that did: nothing more does until all of it is told.
  _over: boolean
  _outTimer: ReturnType<typeof setTimeout> | null
  _outAt: number
  _unsaved: boolean
  // The linked device's own number for the message being sent for it.
  _local: number | null
  _status: string
  _tail: Promise<unknown>
  _listeners: [string, (...args: any[]) => void][]
  _around: Around | null
  _aroundJson: string
  _aroundAt: number
  _aroundTimer: ReturnType<typeof setTimeout> | null
  // Chats left whose messages went, not yet said.
  _dropped: string[]
  _where: Record<string, Spot> | null
  _whereJson: string
  _release: { id: string } | null
  // Chats whose hidden lines changed, written at most once per `every`.
  _hidden: Set<string>
  _hiddenAt: number
  _hiddenTimer: ReturnType<typeof setTimeout> | null
  _onprofile: () => void
  // Profiles on their way into the feed, by key ('' for yours): written,
  // they count as fed.
  _writing: Map<string, number>

  constructor(
    messenger: Messenger,
    feed: Log<Entry> | null,
    // `feedKey`: the feed's key, hex, for which profiles it has.
    opts: {
      every?: number
      profiles?: Profiles | null
      feedKey?: string
      numbers?: { next?: number }
      save?: (lasting: boolean) => boolean
      stored?: () => Promise<void>
    } = {}
  ) {
    super()
    this.messenger = messenger
    this.feed = feed
    this.every = opts.every ?? 15_000
    this.profiles = opts.profiles ?? null
    if (opts.feedKey !== undefined) this.profiles?.feed(opts.feedKey)

    this.lives = new Map()
    this._behind = new Set()
    this._done = new Map()
    this._greeting = new Map()
    this._starts = new Map()
    this._following = new Map()
    // From the clock: past any number given before the last save was lost.
    this._numbers = opts.numbers ?? {}
    this._numbers.next = Math.max(this._numbers.next ?? 1, Date.now() * 1000)
    this._save = opts.save ?? (() => true)
    this._stored = opts.stored ?? (() => Promise.resolve())
    this._out = []
    this._size = 0
    this._over = false
    this._outTimer = null
    this._outAt = 0
    this._unsaved = false
    this._local = null
    this._status = ''
    this._tail = Promise.resolve()
    this._around = null
    this._aroundJson = ''
    this._aroundAt = 0
    this._aroundTimer = null
    this._dropped = []
    this._where = null
    this._whereJson = ''
    this._release = null
    this._hidden = new Set()
    this._hiddenAt = 0
    this._hiddenTimer = null
    this._writing = new Map()

    this._listeners = [
      [
        'message',
        (msg: Message, contact: Contact) => {
          const local = this._local
          this._number(msg)
          if (local !== null) msg.local = local
          this._local = null
          this._append({ type: 'message', contact, msg: { ...msg } })
        }
      ],
      [
        'update',
        (msg: Message) => {
          this._number(msg)
          this._append({ type: 'update', msg: { ...msg } })
        }
      ],
      ['dropped', (id: string) => this._dropped.push(id)],
      [
        'contacts',
        () =>
          this._append({
            type: 'contacts',
            contacts: messenger.contacts.all(),
            parted: messenger.savedParted(),
            dropped: this._dropped.splice(0)
          })
      ],
      // Messages moved between conversations: the whole state again, with
      // only the profiles the feed doesn't have yet (each holds a picture).
      ['linked', () => this.snapshot({ profiles: false })],
      ['status', () => this._appendStatus()],
      [
        'read',
        (contact: Contact) => {
          const id = messenger.lastRead(contact)
          if (id !== null) this._append({ type: 'read', contact: contact.id, id })
        }
      ],
      ['hidden', (contact: Contact) => this._hiddenChanged(contact)],
      [
        'trimmed',
        (contact: Contact, before: number) => {
          const kept = messenger.keptFrom(contact, before).map((m) => {
            this._number(m)
            return m.ref!
          })
          this._append({ type: 'trimmed', contact: contact.id, before, kept })
        }
      ]
    ]
    for (const [name, fn] of this._listeners) messenger.on(name, fn)
    this._onprofile = () => {
      this._appendProfiles()
      this._tellProfiles()
    }
    this.profiles?.on('mine', this._onprofile)
    this.profiles?.on('update', this._onprofile)
  }

  // Stop writing the feed: this device is linking to another instead.
  close(): void {
    for (const [name, fn] of this._listeners) this.messenger.off(name, fn)
    this.profiles?.off('mine', this._onprofile)
    this.profiles?.off('update', this._onprofile)
    if (this._aroundTimer !== null) clearTimeout(this._aroundTimer)
    if (this._hiddenTimer !== null) clearTimeout(this._hiddenTimer)
    if (this._outTimer !== null) clearTimeout(this._outTimer)
    for (const key of [...this._greeting.keys()]) this._greeted(key)
    for (const { live } of this.lives.values()) live.close()
    this.lives.clear()
  }

  // A linked device says hello: told over this connection from now on, once
  // what it asked for before is done, so what it's told has that in it. If its
  // outbox doesn't come, it's told all the same. `done`: how far that was read
  // before.
  hello(key: string, live: Live, hello: Hello, done = 0): void {
    this.bye(key, live)
    this.lives.delete(key)
    if (!this._done.has(key)) this._done.set(key, done)
    const profiles = new Map(Object.entries(hello.profiles))
    const since = hello.chats === this.messenger.chats ? (hello.since ?? 0) : 0
    const start = () => {
      this._greeted(key)
      // What gathered is for those told until now: all of it is in the state.
      this._flush()
      this.lives.set(key, { live, profiles, since })
      this.retell(key)
    }
    this._starts.set(key, { key: hello.key, start: hello.start })
    if (this._done.get(key)! >= hello.outbox) return start()
    this._greeting.set(key, { live, upTo: hello.outbox, start, timer: setTimeout(start, UNREAD) })
    this._following.get(key)?.moved()
  }

  // Its connection closed, unless it's told over another by now.
  bye(key: string, live: Live): void {
    if (this._greeting.get(key)?.live === live) this._greeted(key)
    if (this.lives.get(key)?.live === live) this.lives.delete(key)
  }

  // Its outbox was read this far: far enough, if it waits on that.
  _greet(key: string): void {
    const greeting = this._greeting.get(key)
    if (greeting !== undefined && this._done.get(key)! >= greeting.upTo) greeting.start()
  }

  _greeted(key: string): void {
    clearTimeout(this._greeting.get(key)?.timer)
    this._greeting.delete(key)
  }

  // All there is, to a device that just said hello, or whose connection couldn't
  // keep up. Every change until then is in it.
  retell(key: string): void {
    if (this.lives.has(key)) this._behind.add(key)
    this._flush()
  }

  _tellAll(key: string): void {
    const { live, since } = this.lives.get(key)!
    const state = (from: number) =>
      live.state(this._told({ ...this._state(from), done: this._done.get(key) }))
    // Away for so long that all it missed is too much: the newest of it.
    if (!state(since) && !state(0)) console.error('linked device: too many messages to tell it')
    this._following.get(key)?.clear()
    if (this._around !== null) {
      const around = {
        ...this._around,
        ...(this._where === null ? {} : { where: this._where }),
        ...(this._release === null ? {} : { release: this._release })
      }
      live.entry(bytes(this._told({ type: 'around', around: around as Around })))
    }
    this._tellProfiles()
  }

  // Each live device the profiles it doesn't have yet.
  _tellProfiles(): void {
    for (const { live, profiles } of this.lives.values()) {
      for (const { key, profile } of this.profiles?.all() ?? []) {
        if ((profiles.get(key ?? '') ?? 0) >= profile.v) continue
        profiles.set(key ?? '', profile.v)
        live.entry(bytes(this._told({ type: 'profile', key, profile: toJSON(profile) })))
      }
    }
  }

  // What's around changed: written now, or once `every` has passed since the
  // last, and only if it differs from what was written.
  around(value: Around): void {
    this._around = value
    if (this._aroundTimer !== null) return
    const wait = this._aroundAt + this.every - Date.now()
    if (wait <= 0) return this._appendAround()
    this._aroundTimer = setTimeout(() => {
      this._aroundTimer = null
      this._appendAround()
    }, wait)
  }

  // Where radios are, if any moved, along with what's around: asked for less
  // often than `around`, which changes every minute on a busy mesh and is much
  // smaller.
  where(spots: Record<string, Spot>): void {
    const json = JSON.stringify(spots)
    if (json === this._whereJson) return
    this._whereJson = json
    this._where = spots
    this._appendWhere()
  }

  // A newer ekho is out, by its signed event: which device it's for, each
  // works out.
  release(event: { id: string }): void {
    if (event.id === this._release?.id) return
    this._release = event
    this._appendRelease()
  }

  // Write to this feed from now on: a device that reads it is linked.
  open(feed: Log<Entry>, feedKey: string): Promise<unknown> {
    this.feed = feed
    this._writing.clear()
    this.profiles?.feed(feedKey)
    return this.ready()
  }

  // Write no more: nobody reads it.
  shut(): void {
    this.feed = null
  }

  // Start the feed with the whole state if it's new, messages came from before
  // it, or saved lines changed at start.
  async ready(): Promise<unknown> {
    const unnumbered = this.messenger.contacts
      .all()
      .some((contact) => this.messenger.thread(contact).some((msg) => msg.ref === undefined))
    if (this.feed === null) return
    // Lines found at start to be our own echoes change what devices have.
    if (this.feed.length === 0 || unnumbered || this.messenger.rechecked > 0) this.snapshot()
    // Changed while no feed was being written, as before this ekho wrote
    // them at all.
    this._appendProfiles()
    return this.flushed()
  }

  // The whole state, as it is now: a linked device applying it has every
  // conversation, whatever it missed. Told when messages left or moved, and
  // written when the feed starts, when a device that reads it links, and when
  // one asks.
  snapshot({ profiles = true }: { profiles?: boolean } = {}): void {
    for (const key of this.lives.keys()) this._behind.add(key)
    if (this._behind.size > 0) this._flush()
    if (this.feed === null) return
    const entry = this._state()
    this._status = JSON.stringify(entry.status)
    this._hidden.clear()
    this._write(entry)
    if (this._where !== null) this._appendWhere()
    else if (this._around !== null) this._append({ type: 'around', around: this._around })
    this._appendRelease()
    // Every profile again: a device that dropped one, as with profiles off
    // that run, has them back from the whole state.
    if (!profiles) return this._appendProfiles()
    for (const entry of this.profiles?.all() ?? []) this._appendProfile(entry.key, entry.profile)
  }

  // Numbered first, all of it. `since`: the newest message a device has.
  _state(since = 0): Extract<Entry, { type: 'state' }> {
    const { messenger } = this
    const hidden: Record<string, Message[]> = {}
    for (const contact of messenger.contacts.all()) {
      const lines = messenger.hidden(contact)
      if (lines.length > 0) hidden[contact.id] = lines.slice(-HIDDEN_SENT)
    }
    this._numberAll()
    return { type: 'state', state: messenger.recent(since), status: messenger.status(), hidden }
  }

  flushed(): Promise<unknown> {
    return this._tail
  }

  // Read a linked device's outbox from `done`, now and as it grows. What it
  // cleared was done, though a state saved before that doesn't know: passed
  // over, as waiting for it would hold up all that comes after. Returns
  // what stops it. `onerror`: it can't be read any further.
  follow(
    outbox: Outbox,
    key: string,
    done = 0,
    onerror: (err: Error) => void = () => {}
  ): () => void {
    let reading = false
    let stopped = false
    let again: ReturnType<typeof setTimeout> | null = null
    let skip = () => {}
    const id = b4a.toString(outbox.key, 'hex')
    // Linked again, it may still have said where the one before starts.
    const start = () => {
      const said = this._starts.get(key) ?? {}
      return said.key === id ? (said.start ?? 0) : 0
    }
    // What's saved as done goes from both ends. Only once our copy is on the
    // disk too: one that lost its end can't follow on over what's gone there.
    const clear = async () => {
      const upTo = done
      try {
        await this._stored()
        if (stopped) return
        await outbox.clear(0, upTo)
        const entry = this._told({ type: 'clear', outbox: id, upTo })
        this.lives.get(key)?.live.entry(bytes(entry))
      } catch (err) {
        // Left for the next time.
        if (!stopped) console.error('linked device: its outbox could not be cleared', err)
      }
    }
    const read = async () => {
      if (reading) return
      reading = true
      while (!stopped && done < outbox.length) {
        if (done < start()) {
          done = start()
          this._done.set(key, done)
          this.emit('done', key, done)
          this._greet(key)
          continue
        }
        let command: Command | null = null
        try {
          const skipped = new Promise<null>((resolve) => (skip = () => resolve(null)))
          command = await Promise.race([outbox.get(done), skipped])
        } catch (err) {
          if (stopped) return
          // One that came and isn't JSON is passed over like any other that
          // isn't a request.
          if ((err as { code?: string }).code !== 'DECODING_ERROR') return onerror(err as Error)
        }
        if (stopped) return
        if (done < start()) continue
        done++
        this._done.set(key, done)
        this.emit('done', key, done)
        // Saved as done before it goes out: a phone that stops meanwhile sends
        // it never rather than twice, and the device is told it failed. If that
        // can't be saved, it waits.
        if (goesOut(command) && !this._save(true)) {
          done--
          this._done.set(key, done)
          this.emit('done', key, done)
          again = setTimeout(read, AGAIN)
          break
        }
        if (goesOut(command)) clear()
        // One that fails is passed over, or nothing after it is ever read.
        try {
          if (command !== null) this.run(readCommand(command))
        } catch (err) {
          console.error('linked device: a request failed', err)
        }
        this._greet(key)
      }
      reading = false
    }
    this._done.set(key, done)
    this._greet(key)
    this._following.set(key, {
      moved: () => done < start() && skip(),
      clear
    })
    outbox.on('append', read)
    read()
    return () => {
      stopped = true
      if (again !== null) clearTimeout(again)
      this._done.delete(key)
      this._starts.delete(key)
      this._following.delete(key)
      outbox.off('append', read)
    }
  }

  // A linked device's request. From another device's core, so checked:
  // anything that isn't one is skipped. The one sending is told if nothing came
  // of it.
  run(command: Command): void {
    this._local = command?.type === 'send' && Number.isInteger(command.local) ? command.local : null
    try {
      this._run(command)
    } finally {
      if (this._local !== null) this._tell({ type: 'refused', local: this._local })
      this._local = null
    }
  }

  _run(command: Command): void {
    if (!valid(command)) return
    if (command.type === 'state') return this.snapshot()
    if (command.type === 'channel') {
      this.emit('channel', command.name, command.join)
      return
    }
    if (command.type === 'place') {
      this.emit('place', command.cell, command.follow, command.name)
      return
    }
    if (command.type === 'topic') {
      this.emit('topic', command.url, command.follow)
      return
    }
    if (command.type === 'link') {
      this.emit('link', command.channel, command.cell, command.link)
      return
    }
    if (command.type === 'whois') return this._whois(command.nick)
    if (command.type === 'channels') {
      this.emit('channels')
      return
    }
    const { messenger } = this
    if (command.type === 'mute') return messenger.muteSender(command.key, command.name)
    if (command.type === 'unmute') return messenger.unmute(command.key)
    if (command.type === 'always') {
      return messenger.alwaysSender(command.key, command.name, command.on)
    }
    if (command.type === 'contact') {
      const { contacts } = messenger
      if (contacts.get(command.id) !== null) return
      // Only addresses nobody here has: a second holder of a nick or node
      // would make who's who ambiguous. "Same person as" joins the rest.
      const nodes = command.nodes.filter((node) => contacts.byNode(node) === null)
      const nicks = command.nicks.filter((nick) => contacts.byNick(nick) === null)
      const geo = (command.geo ?? []).filter(({ key }) => contacts.byGeo(key) === null)
      const bitchat = (command.bitchat ?? []).filter((key) => contacts.byBitchat(key) === null)
      // Joined into someone here meanwhile: nobody new.
      if (nodes.length + nicks.length + geo.length + bitchat.length === 0) return
      messenger.addContact({ id: command.id, name: command.name, nodes, nicks, geo, bitchat })
      return
    }
    if (command.type === 'drop') {
      // Joined again since, or left anew: the device that asked has it back.
      if (!messenger.dropParted(command.contact, command.at)) this.snapshot()
      return
    }
    if (command.type === 'machine') {
      const { key, name } = command
      const where = 'relays' in command ? { relays: command.relays } : { inbox: command.inbox }
      messenger.addMachine({ key, ...where, name: cleanName(name) })
      return
    }
    if (command.type === 'join') {
      const contact = messenger.contacts.get(command.contact)
      const other = messenger.contacts.get(command.other)
      if (contact === null || other === null || contact === other) return
      if (contact.channel || other.channel) return
      // Too old to know a machine on relays, or a room, it took one for a
      // person.
      if ([contact, other].some((c) => c.machine !== null || c.fleet !== null)) {
        this.snapshot({ profiles: false })
        return
      }
      // It hadn't seen who they are: it gets everything as it is here.
      if (command.offered && other.nodes.some((node) => messenger.holds(node, contact) !== null)) {
        this.snapshot({ profiles: false })
        return
      }
      messenger.join(contact, other)
      return
    }
    if (
      command.type === 'save' ||
      command.type === 'rename' ||
      command.type === 'direct' ||
      command.type === 'notify' ||
      command.type === 'forget' ||
      command.type === 'read' ||
      command.type === 'address'
    ) {
      const contact = messenger.contacts.get(command.contact)
      if (contact === null) return
      // Too old to know a room, it took one for a person: it's added and
      // removed here, where it's controlled, and has no address of theirs.
      if (contact.fleet !== null && !['rename', 'notify', 'read'].includes(command.type)) {
        this.snapshot({ profiles: false })
        return
      }
      if (command.type === 'save') messenger.save(contact, command.saved)
      else if (command.type === 'rename') messenger.rename(contact, command.alias)
      else if (command.type === 'direct') messenger.setDirect(contact, command.on)
      else if (command.type === 'notify') messenger.setNotify(contact, command.notify)
      else if (command.type === 'read') messenger.readTo(contact, command.id)
      else if (command.type === 'address') {
        if (contact.channel) return
        if (command.offered && command.node !== null) {
          const added = messenger.addRadio(contact, command.node)
          if (!added) this.snapshot({ profiles: false })
          return
        }
        messenger.link(contact, {
          ...(command.node === null ? {} : { node: command.node }),
          ...(command.nick === null ? {} : { nick: command.nick })
        })
      } else if (
        // A request deleted, or someone from a private channel, as it was when
        // deleted: never someone saved since, nor a newer request under the
        // same id (as when the same command is read again after a restart).
        messenger.isForgettable(contact) &&
        lastKnown(messenger.thread(contact)) === command.last
      ) {
        messenger.forget(contact)
      }
      return
    }
    if (command.type === 'send') {
      const { called } = command
      const there = messenger.contacts.get(command.contact)
      // Written to another channel than is there now: it goes where that is.
      const moved = called !== undefined && called !== there?.name
      const contact = moved ? messenger.movedTo(called) : there
      if (contact === null) return
      const answered = command.reply === undefined ? null : this._find(command.reply)
      if (answered !== null && answered.contact === contact.id) {
        messenger.reply(answered, command.text, {
          ...(command.wrote === undefined ? {} : { wrote: command.wrote }),
          ...(command.sealed === true ? { sealed: true } : {})
        })
        return
      }
      messenger.send(contact, command.text, {
        ...(command.via === null ? {} : { via: command.via }),
        ...(command.action === true ? { action: true } : {}),
        ...(isName(command.answers) ? { answers: command.answers } : {}),
        ...(command.wrote === undefined ? {} : { wrote: command.wrote }),
        ...(command.sealed === true ? { sealed: true } : {})
      })
      return
    }
    const msg = this._find(command.ref)
    if (msg === null) return
    if (command.type === 'react') {
      // Shown there as private, and it can't be now: it's taken back there.
      const contact = messenger.contacts.get(msg.contact)!
      if (command.sealed === true && !messenger.sealsNow(contact)) messenger.emit('update', msg)
      else messenger.react(msg, command.emoji)
    } else if (command.type === 'retry') messenger.retry(msg)
    else if (command.type === 'cancel') messenger.cancel(msg)
    else if (command.type === 'heard') messenger.noteHeard(msg)
    else messenger.sendViaIrc(msg)
  }

  _find(ref: number): Message | null {
    for (const contact of this.messenger.contacts.all()) {
      const msg = this.messenger.thread(contact).find((m) => m.ref === ref)
      if (msg !== undefined) return msg
    }
    return null
  }

  _numberAll(): void {
    for (const thread of this.messenger.threads().values()) {
      for (const msg of thread) this._number(msg)
    }
  }

  _number(msg: Message): void {
    if (msg.ref === undefined) msg.ref = this._numbers.next!++
  }

  _appendStatus(): void {
    const status = this.messenger.status()
    const json = JSON.stringify(status)
    if (json === this._status) return
    this._status = json
    this._append({ type: 'status', status })
  }

  // Asked of our IRC, the answer into the feed; nothing without IRC.
  _whois(nick: string): void {
    const irc = this.messenger.irc
    if (irc === null || !irc.ready) return this._append({ type: 'whois', nick, info: null })
    const wanted = nick.toLowerCase()
    const answer = (got: string, info: Whois | null) => {
      if (got.toLowerCase() !== wanted) return
      irc.off('whois', answer)
      this._append({ type: 'whois', nick, info })
    }
    irc.on('whois', answer)
    irc.whois(nick)
  }

  // A chat's hidden lines changed: written now, or once `every` has passed
  // since the last, so a flood of hidden lines isn't a flood of entries.
  _hiddenChanged(contact: Contact): void {
    this._hidden.add(contact.id)
    if (this._hiddenTimer !== null) return
    const wait = this._hiddenAt + this.every - Date.now()
    if (wait <= 0) return this._appendHidden()
    this._hiddenTimer = setTimeout(() => {
      this._hiddenTimer = null
      this._appendHidden()
    }, wait)
  }

  _appendHidden(): void {
    this._hiddenAt = Date.now()
    for (const id of this._hidden) {
      const contact = this.messenger.contacts.get(id)
      const lines = contact === null ? [] : this.messenger.hidden(contact)
      this._append({ type: 'hidden', contact: id, lines: lines.slice(-HIDDEN_SENT) })
    }
    this._hidden.clear()
  }

  // With nothing around known yet, it goes with the first that is.
  _appendWhere(): void {
    if (this._around === null) return
    this._append({ type: 'around', around: { ...this._around, where: this._where! } })
  }

  _appendRelease(): void {
    if (this._around === null || this._release === null) return
    this._append({ type: 'around', around: { ...this._around, release: this._release } })
  }

  _appendAround(): void {
    const json = JSON.stringify(this._around)
    if (json === this._aroundJson) return
    const first = this._aroundJson === ''
    this._aroundJson = json
    this._aroundAt = Date.now()
    if (first && this._where !== null) this._appendWhere()
    else this._append({ type: 'around', around: this._around! })
    if (first) this._appendRelease()
  }

  // Each profile newer than the feed has, once.
  _appendProfiles(): void {
    if (this.feed === null) return
    for (const { key, profile } of this.profiles?.unfed() ?? []) {
      if ((this._writing.get(key ?? '') ?? 0) >= profile.v) continue
      this._appendProfile(key, profile)
    }
  }

  // Counted as fed only once it's in the feed.
  _appendProfile(key: string | null, profile: Profile): void {
    this._writing.set(key ?? '', Math.max(this._writing.get(key ?? '') ?? 0, profile.v))
    this._write({ type: 'profile', key, profile: toJSON(profile) })
    this._tail = this._tail.then(() => this.profiles!.fed(key, profile.v))
  }

  // To every linked device, whichever way it's told.
  _append(entry: Entry): void {
    this._write(entry)
    this._tell(entry)
  }

  // To those told over a live connection.
  _tell(entry: Entry): void {
    if (this.lives.size === 0 || this._over) return
    const data = bytes(this._told(entry))
    this._out.push(data)
    this._size += data.byteLength
    // Nothing could be saved for long: all of it instead, once it can.
    if (this._size > GATHERED) {
      this._empty()
      this._over = true
      for (const key of this.lives.keys()) this._behind.add(key)
    }
    this._unsaved ||= ['message', 'update', 'contacts'].includes(entry.type)
    this._outTimer ??= setTimeout(
      () => this._flush(),
      Math.max(GATHER, this._outAt + APART - Date.now())
    )
  }

  _empty(): Uint8Array[] {
    this._size = 0
    this._over = false
    return this._out.splice(0)
  }

  // What gathered, saved first; and all there is to whoever needs that instead.
  // While it can't be saved nobody is told, and it's tried again.
  _flush(): void {
    if (this._outTimer !== null) clearTimeout(this._outTimer)
    this._outTimer = null
    this._outAt = Date.now()
    if (this._behind.size > 0) {
      this._numberAll()
      this._unsaved = true
    }
    // For good, with all there is: what a device asked for is cleared after.
    if (this._unsaved && !this._save(this._behind.size > 0)) {
      this._outTimer = setTimeout(() => this._flush(), AGAIN)
      return
    }
    this._unsaved = false
    const out = this._empty()
    for (const data of out) for (const { live } of this.lives.values()) live.entry(data)
    const behind = [...this._behind]
    this._behind.clear()
    for (const key of behind) if (this.lives.has(key)) this._tellAll(key)
  }

  // Into the feed, in order: each append waits for the one before.
  _write(entry: Entry): void {
    const { feed } = this
    if (feed === null) return
    const told = this._told(entry)
    this._tail = this._tail.then(() => feed.append(told))
  }

  _told(entry: Entry): Entry {
    return writeEntry({ ...entry, format: FORMAT, next: this._numbers.next })
  }
}

// Whether doing it sends something.
function goesOut(command: Command | null): boolean {
  return ['send', 'react', 'retry', 'irc'].includes(command?.type as string)
}

function valid(command: any): boolean {
  if (command?.type === 'send') {
    return (
      Number.isInteger(command.local) &&
      typeof command.contact === 'string' &&
      typeof command.text === 'string' &&
      command.text.length <= 1000 &&
      (command.via === null || PREFER.includes(command.via)) &&
      (command.reply === undefined || Number.isInteger(command.reply)) &&
      (command.action === undefined || typeof command.action === 'boolean') &&
      (command.sealed === undefined || command.sealed === true) &&
      (command.called === undefined || typeof command.called === 'string') &&
      (command.wrote === undefined ||
        (typeof command.wrote === 'string' && command.wrote.length <= 1000))
    )
  }
  if (command?.type === 'react') {
    return (
      Number.isInteger(command.ref) &&
      short(command.emoji) &&
      (command.sealed === undefined || command.sealed === true)
    )
  }
  if (command?.type === 'save') {
    return typeof command.contact === 'string' && typeof command.saved === 'boolean'
  }
  if (command?.type === 'direct') {
    return typeof command.contact === 'string' && typeof command.on === 'boolean'
  }
  if (command?.type === 'notify') {
    return typeof command.contact === 'string' && isNotify(command.notify)
  }
  if (command?.type === 'rename') {
    return (
      typeof command.contact === 'string' &&
      (command.alias === null || (typeof command.alias === 'string' && command.alias.length <= 100))
    )
  }
  if (command?.type === 'drop') {
    return (
      typeof command.contact === 'string' && (command.at === null || Number.isFinite(command.at))
    )
  }
  if (command?.type === 'forget') {
    return (
      typeof command.contact === 'string' &&
      (command.last === null || Number.isInteger(command.last))
    )
  }
  if (command?.type === 'contact') {
    return (
      short(command.id) &&
      !command.id.startsWith('#') &&
      (command.name === null || short(command.name)) &&
      addresses(command.nodes) &&
      addresses(command.nicks) &&
      (command.geo === undefined || placeKeys(command.geo)) &&
      (command.bitchat === undefined ||
        (addresses(command.bitchat) && command.bitchat.every((k: string) => MESH.test(k)))) &&
      command.nodes.length +
        command.nicks.length +
        (command.geo?.length ?? 0) +
        (command.bitchat?.length ?? 0) >
        0
    )
  }
  if (command?.type === 'machine') {
    return (
      typeof command.name === 'string' &&
      command.name.length <= 200 &&
      isMachine(command) &&
      ('relays' in command || /^\S{1,500}$/.test(command.inbox))
    )
  }
  if (command?.type === 'address') {
    return (
      typeof command.contact === 'string' &&
      (command.node === null || short(command.node)) &&
      (command.nick === null || /^[^\s,#]{1,30}$/.test(command.nick)) &&
      (command.node !== null || command.nick !== null)
    )
  }
  if (command?.type === 'join') {
    return typeof command.contact === 'string' && typeof command.other === 'string'
  }
  if (command?.type === 'read') {
    return typeof command.contact === 'string' && Number.isInteger(command.id)
  }
  if (command?.type === 'mute') {
    return short(command.key) && short(command.name)
  }
  if (command?.type === 'unmute') return short(command.key)
  if (command?.type === 'always') {
    return (
      short(command.key) &&
      (command.name === null || short(command.name)) &&
      typeof command.on === 'boolean'
    )
  }
  if (command?.type === 'place') {
    return (
      typeof command.cell === 'string' &&
      /^[0-9b-hjkmnp-z]{1,12}$/.test(command.cell) &&
      typeof command.follow === 'boolean' &&
      (command.name === null || short(command.name))
    )
  }
  if (command?.type === 'topic') {
    return (
      typeof command.url === 'string' &&
      /^https?:\/\/\S{1,500}$/.test(command.url) &&
      typeof command.follow === 'boolean'
    )
  }
  if (command?.type === 'link') {
    return (
      typeof command.channel === 'string' &&
      typeof command.cell === 'string' &&
      /^[0-9b-hjkmnp-z]{1,12}$/.test(command.cell) &&
      typeof command.link === 'boolean'
    )
  }
  if (command?.type === 'whois') {
    return typeof command.nick === 'string' && /^[^\s,]{1,30}$/.test(command.nick)
  }
  if (['retry', 'irc', 'cancel', 'heard'].includes(command?.type)) {
    return Number.isInteger(command.ref)
  }
  if (command?.type === 'state' || command?.type === 'channels') return true
  if (command?.type === 'channel') {
    return (
      typeof command.name === 'string' &&
      /^#[^\s,]{1,49}$/.test(command.name) &&
      typeof command.join === 'boolean'
    )
  }
  return false
}

function short(value: unknown): boolean {
  return typeof value === 'string' && value.length > 0 && value.length <= 200
}

// A key on Bitchat's Bluetooth mesh.
const MESH = /^[0-9a-f]{64}$/

function addresses(value: unknown): boolean {
  return Array.isArray(value) && value.length <= 8 && value.every((a) => short(a))
}

function placeKeys(value: unknown): boolean {
  return (
    Array.isArray(value) &&
    value.length <= 8 &&
    value.every(
      (g) =>
        typeof g?.cell === 'string' &&
        /^[0-9b-hjkmnp-z]{1,12}$/.test(g.cell) &&
        typeof g.key === 'string' &&
        /^[0-9a-f]{64}$/.test(g.key) &&
        short(g.name)
    )
  )
}
