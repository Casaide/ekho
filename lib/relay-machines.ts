import EventEmitter from 'bare-events'
import { hello } from 'anypath/ways'
import { machineRelays, picturesThrough } from './contacts.ts'
import type Messenger from './messenger.ts'
import type { Contact } from './types.ts'

// What a machine was told: where we read, when, and whether it wrote since,
// which is the only sign that it knows.
export interface Told {
  address: string
  at: number
  heard: boolean
  // It wrote before it was told something new since: it knows us.
  knows?: boolean
}

// Whether a machine on relays can write to us: `off` our Nostr is off; `away`
// none of its relays is connected; `telling` it's being told where we read;
// `told` a relay has that, and it hasn't written since; `on` it has.
export type RelayStatus = 'off' | 'away' | 'telling' | 'told' | 'on'

export interface RelayMachinesOptions {
  // Our key.
  own: string
  // What machines see us as.
  name: () => string
  // Whether our Nostr is on.
  nostr: () => boolean
  // Our relays, which a machine's pictures may come through.
  ownRelays: () => string[]
  // Linked to another device, whose machines these are then.
  linked: () => boolean
  told?: Record<string, Told>
  now: () => number
}

const RETRY = 30_000
const RETRY_MOST = 30 * 60_000
// A relay that hasn't answered in this long took nothing, as far as we know.
const ANSWER = 60_000
// Told again this often until it writes, as a relay may drop what it holds.
const TELL = 24 * 60 * 60_000
// One that sends pictures though they're off is told again, this often at most.
const OFF = 5 * 60_000

// Machines reached over Nostr relays: the ones each named in its link, which
// it reads and we do too. Messages go and come as anyone's do (Messenger and
// anypath's NostrCarrier). All that's left is to tell each our key and where
// we read, once its link was added here: sealed, through its own relays.
//
// Events: change, when what's saved changed.
export default class RelayMachines extends EventEmitter {
  told: Record<string, Told>

  _messenger: Messenger
  _opts: RelayMachinesOptions
  // Being told, by the send's id.
  _telling: Map<number, { key: string; address: string; at: number }>
  // When each last wrote, and since when it's being told: it may write before
  // the relay's answer reaches us.
  _wrote: Map<string, number>
  // When each was last told something, by the date on it (ms).
  _dated: Map<string, number>
  // When one was last to be told again that pictures are off, up or not.
  _corrected: Map<string, number>
  _tried: Map<string, { address: string; at: number }>
  // Those a relay took nothing for: tried again then, longer each time.
  _refused: Map<string, { until: number; wait: number }>
  _timer: ReturnType<typeof setTimeout> | null

  constructor(messenger: Messenger, opts: RelayMachinesOptions) {
    super()

    this.told = { ...opts.told }

    this._messenger = messenger
    this._opts = opts
    this._telling = new Map()
    this._wrote = new Map()
    this._dated = new Map()
    this._corrected = new Map()
    this._tried = new Map()
    this._refused = new Map()
    this._timer = null

    messenger.on('contacts', () => this.sync())
    // A relay came up.
    messenger.paths.on('update', () => this.sync())
    messenger.paths.on('sent', (sent: any) => {
      if (sent.via === 'nostr' && sent.state !== 'sending') this._onsent(sent)
    })
    messenger.on('machine-wrote', ((contact: Contact) => this._onwrote(contact)) as never)
    // Added, or added again: it's to hear where we read.
    messenger.on('machine', ((contact: Contact) => this._forget(contact.machine!.key)) as never)
    messenger.on('machine-pictures', ((contact: Contact) => this._again(contact)) as never)
    messenger.on('machine-pictures-off', ((contact: Contact) => {
      const { key } = contact.machine!
      const now = this._opts.now()
      const at = Math.max(this._dated.get(key) ?? 0, this._corrected.get(key) ?? 0)
      if (now - at < OFF) return
      this._corrected.set(key, now)
      this._again(contact)
      this.sync()
    }) as never)
  }

  all(): Contact[] {
    if (this._opts.linked()) return []
    const { contacts } = this._messenger
    return contacts.all().filter((c) => c.saved && machineRelays(c).length > 0)
  }

  status(contact: Contact): RelayStatus {
    const { nostr } = this._messenger
    if (nostr === null || !this._opts.nostr()) return 'off'
    if (!machineRelays(contact).some((url) => nostr.up(url))) return 'away'
    const told = this.told[contact.machine!.key]
    if (told?.knows === true) return 'on'
    if (told?.address !== this._address(contact)) return 'telling'
    return told.heard ? 'on' : 'told'
  }

  // Tell each machine what it doesn't know yet, or may not.
  sync(): void {
    const { nostr } = this._messenger
    if (nostr === null) return
    const now = this._opts.now()
    for (const [id, { at }] of this._telling) if (now - at > ANSWER) this._telling.delete(id)
    const telling = [...this._telling.values()]
    const machines = this.all()
    for (const key of [...this._refused.keys()]) {
      if (!machines.some((c) => c.machine!.key === key)) this._refused.delete(key)
    }
    for (const contact of machines) {
      const { key } = contact.machine!
      const address = this._address(contact)
      const told = this.told[key]
      if (told?.address === address && (told.heard || now - told.at < TELL)) continue
      if (telling.some((t) => t.key === key && t.address === address)) continue
      if (now < (this._refused.get(key)?.until ?? 0)) continue
      const peer = { channel: false, addresses: { nostr: [key] } }
      if (nostr.reaches(peer) !== 'now') continue
      if (this._tried.get(key)?.address !== address) this._tried.set(key, { address, at: now })
      const pictures = this._pictures(contact) ?? undefined
      const way = { relays: machineRelays(contact) }
      const data = hello({ name: this._opts.name(), way, pictures })
      // Dated by the second, and the newest counts: never two in the same one.
      // Nor before the last run's, should our clock have been put back.
      const last = Math.max(this._dated.get(key) ?? 0, told?.at ?? 0)
      const written = Math.max(now, last + 1000)
      this._dated.set(key, written)
      const sent = nostr.send(peer, { text: '', data, written })
      if (sent.state === 'failed') this._later(key)
      else this._telling.set(sent.id, { key, address, at: now })
    }
    this._check()
  }

  close(): void {
    if (this._timer !== null) clearTimeout(this._timer)
    this._timer = null
  }

  // Where we read, our key (a restore may bring another), and where pictures
  // go: any changing, it's told again.
  _address(contact: Contact): string {
    const pictures = this._pictures(contact)
    const all = [...machineRelays(contact), this._opts.own]
    return [...all, ...(pictures === null ? [] : ['pictures', pictures])].join(' ')
  }

  _pictures(contact: Contact): string | null {
    return picturesThrough(contact, this._opts.ownRelays())
  }

  // Pictures were turned on or off: told for sure, whatever it was being told
  // meanwhile.
  _again(contact: Contact): void {
    const { key } = contact.machine!
    const before = this.told[key]
    this._forget(key)
    if (before?.heard || before?.knows) {
      this.told[key] = { address: '', at: before.at, heard: false, knows: true }
    }
    this.emit('change')
  }

  _forget(key: string): void {
    delete this.told[key]
    this._tried.delete(key)
    this._wrote.delete(key)
    for (const [id, t] of this._telling) if (t.key === key) this._telling.delete(id)
    this._refused.delete(key)
  }

  _onsent(sent: { id: number; state: string }): void {
    const telling = this._telling.get(sent.id)
    if (telling === undefined) return
    this._telling.delete(sent.id)
    const { key, address } = telling
    if (sent.state === 'failed') {
      this._later(key)
      this._check()
      return
    }
    this._refused.delete(key)
    this._check()
    const before = this.told[key]
    const heard =
      (before?.address === address && before.heard) ||
      (this._wrote.get(key) ?? -Infinity) >= (this._tried.get(key)?.at ?? Infinity)
    const knows = before?.knows === true ? { knows: true } : {}
    this.told[key] = { address, at: this._opts.now(), heard, ...knows }
    this.emit('change')
  }

  _onwrote(contact: Contact): void {
    const { key } = contact.machine!
    this._wrote.set(key, this._opts.now())
    const told = this.told[key]
    if (told === undefined || told.heard) return
    told.heard = true
    this.emit('change')
  }

  _later(key: string): void {
    const wait = this._refused.get(key)?.wait ?? RETRY
    const until = this._opts.now() + wait
    this._refused.set(key, { until, wait: Math.min(wait * 2, RETRY_MOST) })
  }

  // Look again when the next of those is due, or one has gone unanswered.
  _check(): void {
    this.close()
    const due = [
      ...[...this._telling.values()].map((t) => t.at + ANSWER),
      ...[...this._refused.values()].map((r) => r.until)
    ].filter((at) => at >= this._opts.now())
    if (due.length === 0) return
    this._timer = setTimeout(
      () => {
        this._timer = null
        this.sync()
      },
      Math.min(...due) - this._opts.now() + 1000
    )
  }
}
