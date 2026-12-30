import EventEmitter from 'bare-events'
import PrivateNtfyCarrier from 'anypath/ntfy/private'
import { hello } from 'anypath/ways'
import { vapidKeys } from 'anypath/push'
import { displayName, inboxOf, machineRelays } from './contacts.ts'
import RelayMachines from './relay-machines.ts'
import type { RelayStatus, Told } from './relay-machines.ts'
import type { Ntfy } from 'anypath/ntfy'
import type { Post, Subscription, Vapid } from 'anypath/push'
import type { PrivateNtfyState } from 'anypath/ntfy/private'
import type Messenger from './messenger.ts'
import type { Contact } from './types.ts'

// How one sender's address stands with the push app.
export interface SenderState {
  distributor: string
  endpoint: string | null
  // none until the push app answers, then on, failed or gone.
  status: string
  reason: string | null
}

// The slice of bare-unifiedpush-android this uses: an address for each sender,
// apart from the one the device that stays on has.
//
// Events: senders, when any of them changed; messages, when one came;
// broken (reason), when a call failed.
export interface SenderPush extends EventEmitter {
  distributors(): { id: string; name: string }[]
  state(): { distributor: string | null }
  senders(): { p256dh: string | null; auth: string | null; senders: Record<string, SenderState> }
  // Again for one it has asks again, and keeps its address.
  addSender(id: string, distributor: string, vapid: string, about: string): void
  removeSender(id: string): void
  // What opens their messages while ekho is closed, and what to show them as.
  setOpener(opener: Opener | null): void
  // Those that came, as they were sent, until they're `taken`.
  waiting(): { name: string; body: string }[]
  taken(names: string[]): void
  // While ekho is in front it shows what comes; else the addon does.
  onScreen(on: boolean): void
}

export interface Opener {
  secret: string
  // By machine's key: its notification, and its name.
  // By machine's key: its notification, its name, the conversation it's from
  // as Android knows it, and an image file of its face.
  names: Record<string, { id: number; name: string; key: string; picture: string | null }>
}

// What's kept between runs. `told`: by machine's key, those on ntfy, and
// `relays` those on Nostr relays. `app`: the push app chosen.
export interface MachinesState {
  vapid: Vapid | null
  app: string | null
  told: Record<string, Told>
  relays?: Record<string, Told>
  seen: PrivateNtfyState | null
}

// Whether a machine can write to this phone: `elsewhere` this device has no
// push apps; `broken` the push addon failed; `app` no push app installed;
// `choose` several, none chosen; `starting` waiting for the push app;
// `refused` it said no; `telling` the machine is being told where to write;
// `told` its server has that, and it hasn't written since; `on` it has. For
// one on Nostr relays only the last three, `off` and `away`
// (lib/relay-machines.ts).
export type MachineStatus =
  'elsewhere' | 'broken' | 'app' | 'choose' | 'starting' | 'refused' | RelayStatus

export interface MachinesOptions {
  // Our key as hex, as the addon takes it, and as bytes.
  secret: Uint8Array
  secretHex: string
  ntfy: Ntfy
  post: Post
  // The push addon, loaded only once there's a machine; null where there's none.
  load: (() => Promise<SenderPush>) | null
  // What machines see us as.
  name: () => string
  notificationId: (contact: Contact) => number
  // An image file of its face, for notifications.
  picture?: (contact: Contact) => string | null
  // Write everything down, now, for good. False if it couldn't be.
  save: () => boolean
  // Linked to another device, whose machines these are then.
  linked?: () => boolean
  // Whether our Nostr is on, for machines on relays.
  nostr?: () => boolean
  // Our Nostr relays.
  ownRelays?: () => string[]
  // What's here is about to be replaced (a restore): what comes waits in the
  // addon, for the ekho that starts next.
  leaving?: () => boolean
  state?: MachinesState | null
  now?: () => number
}

const RETRY = 30_000
const RETRY_MOST = 30 * 60_000
// An address is asked for again this often, as push apps drop them without a
// word (removed, reinstalled, their data cleared); sooner when it's known to be
// gone. One it still has stays the same.
const ASK = 60 * 60_000
const ASK_GONE = 60_000
// A machine that was off longer than its server keeps messages missed what it
// was told, so it's told again.
const TELL = 24 * 60 * 60_000
// Taken in and saved this many at once: fewer than the ids the carrier
// remembers, so dying in between shows none twice.
const BATCH = 500

// Machines that write to you: a server, a script, a home, each a contact with
// a key of its own. Messages are sealed and signed (anypath's
// PrivateNtfyCarrier): ours go to a topic the machine reads, and its own come
// to an address of ours made for it alone by the phone's push app, which wakes
// this phone while ekho is closed. Removing a machine ends its address.
//
// The addon keeps what comes in files and shows it itself while ekho is off
// screen. Here they're taken in, and deleted only once saved.
//
// Those on Nostr relays need none of that, nor a push app: `relays` tells them
// where we read.
//
// Nothing here throws: what goes wrong is in `error`, and the rest of ekho
// carries on.
//
// Events: change, when a machine's status or what's saved changed.
export default class Machines extends EventEmitter {
  messenger: Messenger
  carrier: PrivateNtfyCarrier
  relays: RelayMachines
  push: SenderPush | null
  state: MachinesState
  error: string | null

  _opts: MachinesOptions
  _linked: () => boolean
  // When each address was last asked for, this run.
  _asked: Map<string, number>
  _now: () => number
  // Addresses on their way to machines, by the sending's id.
  _telling: Map<number, { key: string; address: string }>
  // The address each machine is being told, since when, and when it last
  // wrote: it may write before its server's answer reaches us.
  _tried: Map<string, { address: string; at: number }>
  _wrote: Map<string, number>
  _opener: string
  _syncing: boolean
  _again: boolean
  _timer: ReturnType<typeof setTimeout> | null
  _wait: number
  _known: string
  _front: boolean

  constructor(messenger: Messenger, opts: MachinesOptions) {
    super()

    this.messenger = messenger
    this.push = null
    this.state = {
      vapid: opts.state?.vapid ?? null,
      app: opts.state?.app ?? null,
      told: { ...opts.state?.told },
      seen: null
    }
    this.error = null

    this._opts = opts
    this._linked = opts.linked ?? (() => false)
    this._asked = new Map()
    this._now = opts.now ?? Date.now
    this._telling = new Map()
    this._tried = new Map()
    this._wrote = new Map()
    this._opener = ''
    this._syncing = false
    this._again = false
    this._timer = null
    this._wait = RETRY
    this._known = ''
    this._front = true

    this.carrier = new PrivateNtfyCarrier(opts.secret, opts.ntfy, opts.post, {
      now: opts.now,
      state: opts.state?.seen ?? undefined,
      // Only machines you added.
      strangerLimit: 0,
      way: (key) => {
        const contact = messenger.contacts.byMachine(key)
        const inbox = contact === null || !contact.saved ? null : inboxOf(contact)
        return inbox === null ? null : { topic: inbox }
      }
    })
    this.carrier.on('message', (msg: any) => this._onheard(msg.from))
    this.carrier.on('sent', (sent: any) => this._onsent(sent))
    messenger.setMachines(this.carrier as never)
    this.relays = new RelayMachines(messenger, {
      own: this.carrier.publicKey,
      name: opts.name,
      nostr: opts.nostr ?? (() => true),
      ownRelays: opts.ownRelays ?? (() => []),
      linked: this._linked,
      told: opts.state?.relays,
      now: this._now
    })
    this.relays.on('change', () => this._changed())
    messenger.on('contacts', () => {
      // Said for every change to anyone.
      const known = JSON.stringify(this._onNtfy().map((c) => [c.machine, displayName(c)]))
      if (known === this._known) return
      this._known = known
      void this.sync()
    })
    // Added, or added again: it's to hear where to write.
    messenger.on('machine', ((contact: Contact) => {
      delete this.state.told[contact.machine!.key]
      this._tried.delete(contact.machine!.key)
      this._known = ''
    }) as never)
  }

  // Whether ekho is in front.
  onScreen(on: boolean): void {
    this._front = on
    if (this.push !== null) this._safe(() => this.push!.onScreen(on), undefined)
    if (on) void this.sync()
  }

  // Whether machines on ntfy can reach this device at all.
  get here(): boolean {
    return this._opts.load !== null
  }

  all(): Contact[] {
    if (this._linked()) return []
    return this.messenger.contacts.all().filter((c) => c.machine !== null && c.saved)
  }

  _onNtfy(): Contact[] {
    return this.all().filter((c) => inboxOf(c) !== null)
  }

  status(contact: Contact): MachineStatus {
    if (machineRelays(contact).length > 0) return this.relays.status(contact)
    if (this._opts.load === null) return 'elsewhere'
    if (this.error !== null) return 'broken'
    const push = this.push
    if (push === null) return 'starting'
    return this._safe(() => {
      const { key } = contact.machine!
      const all = push.senders()
      const app = this._app(push)
      if (app === null) return push.distributors().length === 0 ? 'app' : 'choose'
      const address = addressOf(all, key, app)
      if (address === null) {
        return all.senders[key]?.status === 'failed' ? 'refused' : 'starting'
      }
      const told = this.state.told[key]
      if (told?.address !== tellable(address, inboxOf(contact)!, this.carrier.publicKey)) {
        return 'telling'
      }
      return told.heard ? 'on' : 'told'
    }, 'broken')
  }

  // The push apps to choose from, the one in use, and why it refused.
  apps(): { id: string; name: string }[] {
    const { push } = this
    return push === null ? [] : this._safe(() => push.distributors(), [])
  }

  app(): string | null {
    const { push } = this
    return push === null ? null : this._safe(() => this._app(push), null)
  }

  reason(contact: Contact): string | null {
    const { push } = this
    if (push === null) return null
    return this._safe(() => push.senders().senders[contact.machine!.key]?.reason ?? null, null)
  }

  // On starting, on coming back to ekho, and whenever contacts change: an
  // address for each machine and none for those removed, each machine told its
  // own, and what came taken in.
  async sync(): Promise<void> {
    this.relays.sync()
    if (this._opts.load === null) return
    if (this._onNtfy().length === 0 && this.state.vapid === null) return
    if (this._syncing) {
      this._again = true
      return
    }
    this._syncing = true
    this.error = null
    do {
      this._again = false
      await this._load()
      if (this.push !== null) this._safe(() => this._settle(this.push!), undefined)
    } while (this._again)
    this._syncing = false
    this._changed()
  }

  // The push app picked, or to be asked again after it refused.
  async use(app: string): Promise<void> {
    this.state.app = app
    this.error = null
    this._asked.clear()
    await this.sync()
  }

  toJSON(): MachinesState {
    return { ...this.state, relays: this.relays.told, seen: this.carrier.toJSON() }
  }

  close(): void {
    if (this._timer !== null) clearTimeout(this._timer)
    this._timer = null
    this.relays.close()
  }

  _settle(push: SenderPush): void {
    const machines = this._onNtfy()
    // What came goes in first; from a machine since removed, it's dropped.
    this._take(push)
    // Those asked for with a key that's lost (a damaged save) end
    // too: an address is tied to its key, so each machine gets a new one.
    const lost = this.state.vapid === null
    for (const key of Object.keys(push.senders().senders)) {
      if (!lost && machines.some((c) => c.machine!.key === key)) continue
      push.removeSender(key)
      this._asked.delete(key)
      delete this.state.told[key]
    }
    // The addon couldn't say what there is: nothing new on top of that.
    if (this.error !== null) return
    const { senders } = push.senders()
    this._setOpener(push, machines)
    if (machines.length === 0) {
      this.state.vapid = null
      return
    }
    const app = this._app(push)
    if (app === null) return
    // Kept to, whatever is installed later.
    this.state.app = app
    if (this.state.vapid === null) {
      // Saved first: an address is tied to the key it was asked for with.
      this.state.vapid = vapidKeys()
      this._opts.save()
    }
    for (const contact of machines) {
      const { key } = contact.machine!
      const sender = senders[key]
      const lost = sender === undefined || addressOf(push.senders(), key, app) === null
      const since = this._now() - (this._asked.get(key) ?? -Infinity)
      const moved = sender !== undefined && sender.distributor !== app
      if (!moved && since < (lost ? ASK_GONE : ASK)) {
        if (sender?.status === 'failed' || sender?.status === 'gone') this._later()
        continue
      }
      this._asked.set(key, this._now())
      push.addSender(key, app, this.state.vapid.publicKey, displayName(contact))
    }
    this._tell(push, app)
  }

  // Before any address is asked for, so nothing comes that can't be opened.
  _setOpener(push: SenderPush, machines: Contact[]): void {
    const names: Opener['names'] = {}
    for (const contact of machines) {
      names[contact.machine!.key] = {
        id: this._opts.notificationId(contact),
        name: displayName(contact),
        key: contact.id,
        picture: this._opts.picture?.(contact) ?? null
      }
    }
    const opener = machines.length === 0 ? null : { secret: this._opts.secretHex, names }
    const json = JSON.stringify(opener)
    if (json === this._opener) return
    push.setOpener(opener)
    this._opener = json
  }

  // The push app to use: the one chosen here, else the one machines have
  // already, else the one that wakes this phone for the device that stays on,
  // else the only one there is.
  _app(push: SenderPush): string | null {
    const found = push.distributors().map((d) => d.id)
    const used = Object.values(push.senders().senders).map((s) => s.distributor)
    const chosen = [this.state.app, ...used, push.state().distributor].find(
      (id) => id !== null && found.includes(id)
    )
    return chosen ?? (found.length === 1 ? found[0] : null)
  }

  // Tell each machine where to write, if it doesn't know yet or may not.
  _tell(push: SenderPush, app: string): void {
    const all = push.senders()
    const { vapid } = this.state
    if (vapid === null) return
    const telling = [...this._telling.values()]
    for (const contact of this._onNtfy()) {
      const { key } = contact.machine!
      const address = addressOf(all, key, app)
      if (address === null) continue
      const said = tellable(address, inboxOf(contact)!, this.carrier.publicKey)
      const told = this.state.told[key]
      if (told?.address === said && this._now() - told.at < TELL) continue
      if (telling.some((t) => t.key === key && t.address === said)) continue
      if (this._tried.get(key)?.address !== said) {
        this._tried.set(key, { address: said, at: this._now() })
      }
      const data = hello({ name: this._opts.name(), way: { push: address, vapid } })
      const peer = { channel: false, addresses: { [this.carrier.name]: [key] } }
      const sent = this.carrier.send(peer, { text: '', data })
      if (sent.state === 'failed') this._later()
      else this._telling.set(sent.id, { key, address: said })
    }
  }

  _onsent(sent: { id: number; state: string }): void {
    const told = this._telling.get(sent.id)
    if (told === undefined) return
    this._telling.delete(sent.id)
    if (sent.state === 'failed') return this._later()
    this._wait = RETRY
    const before = this.state.told[told.key]
    // Gone if it was added again meanwhile.
    const tried = this._tried.get(told.key)
    const wrote = this._wrote.get(told.key) ?? -Infinity
    const heard =
      (before?.address === told.address && before.heard) ||
      (tried?.address === told.address && wrote >= tried.at)
    this.state.told[told.key] = { address: told.address, at: this._now(), heard }
    this._changed()
  }

  // It wrote, to the address it was last told.
  _onheard(key: string): void {
    this._wrote.set(key, this._now())
    const told = this.state.told[key]
    if (told !== undefined) told.heard = true
  }

  // Tried again after a while, longer each time.
  _later(): void {
    if (this._timer !== null) return
    this._timer = setTimeout(() => {
      this._timer = null
      void this.sync()
    }, this._wait)
    this._wait = Math.min(this._wait * 2, RETRY_MOST)
  }

  // What came: into the conversations, then gone from the addon's files once
  // it's saved here. One taken twice, if ekho closed in between, shows once.
  _take(push: SenderPush): void {
    if (this._opts.leaving?.()) return
    const waiting = push.waiting()
    for (let i = 0; i < waiting.length; i += BATCH) {
      const some = waiting.slice(i, i + BATCH)
      for (const { body } of some) this.carrier.take(read(body))
      if (!this._opts.save()) return
      push.taken(some.map((w) => w.name))
    }
  }

  async _load(): Promise<void> {
    if (this.push !== null) return
    try {
      const push = await this._opts.load!()
      push.on('senders', () => void this.sync())
      push.on('messages', () => {
        this._safe(() => this._take(push), undefined)
        this._changed()
      })
      push.on('broken', ((reason: string) => this._broke(reason)) as never)
      this.push = push
      this.error = null
      push.onScreen(this._front)
    } catch (err) {
      this._broke(err)
    }
  }

  _safe<T>(fn: () => T, fallback: T): T {
    try {
      return fn()
    } catch (err) {
      this._broke(err)
      return fallback
    }
  }

  _broke(err: unknown): void {
    if (this.error !== null) return
    this.error = err instanceof Error ? err.message : String(err)
    this._changed()
  }

  // Whoever listens must not undo the isolation.
  _changed(): void {
    try {
      this.emit('change')
    } catch {}
  }
}

// From the push app in use: one from another, gone or left behind, is dead.
function addressOf(
  all: ReturnType<SenderPush['senders']>,
  key: string,
  app: string
): Subscription | null {
  const sender = all.senders[key]
  const endpoint = sender?.distributor === app ? sender.endpoint : null
  if (endpoint === null || all.p256dh === null || all.auth === null) return null
  return { endpoint, p256dh: all.p256dh, auth: all.auth }
}

// An address, where it was sent and whose it is (a restore may bring another
// key): any of them changing, it's sent again.
function tellable(address: Subscription, inbox: string, own: string): string {
  return [address.endpoint, address.p256dh, address.auth, inbox, own].join(' ')
}

function read(body: string): unknown {
  try {
    return JSON.parse(body)
  } catch {
    return null
  }
}
