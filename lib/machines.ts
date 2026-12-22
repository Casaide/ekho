import EventEmitter from 'bare-events'
import PrivateNtfyCarrier from 'anypath/ntfy/private'
import { hello } from 'anypath/ways'
import { vapidKeys } from 'anypath/push'
import { displayName } from './contacts.ts'
import type { Ntfy } from 'anypath/ntfy'
import type { Post, Subscription, Vapid } from 'anypath/push'
import type { PrivateNtfyState } from 'anypath/ntfy/private'
import type Messenger from './messenger.ts'
import type { Contact, MachineAddress } from './types.ts'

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
  names: Record<string, { id: number; name: string }>
}

// What's kept between runs. `told`: the address each machine last took, by its
// key, so it's told again only once that changes. `app`: the push app chosen.
export interface MachinesState {
  vapid: Vapid | null
  app: string | null
  told: Record<string, string>
  seen: PrivateNtfyState | null
}

// Whether a machine can write to this phone: `elsewhere` this device has no
// push apps; `broken` the push addon failed; `app` no push app installed;
// `choose` several, none chosen; `starting` waiting for the push app;
// `refused` it said no; `telling` the machine doesn't know where to write yet;
// `on` it does.
export type MachineStatus =
  'elsewhere' | 'broken' | 'app' | 'choose' | 'starting' | 'refused' | 'telling' | 'on'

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
  // Write everything down, now. False if it couldn't be.
  save: () => boolean
  // Linked to another device, whose machines these are then.
  linked?: () => boolean
  state?: MachinesState | null
  now?: () => number
}

const RETRY = 30_000
const RETRY_MOST = 30 * 60_000

// Machines that write to you: a server, a script, a home, each a contact with
// a key of its own. Messages are sealed and signed (anypath's
// PrivateNtfyCarrier): ours go to a topic the machine reads, and its own come
// to an address of ours made for it alone by the phone's push app, which wakes
// this phone while ekho is closed. Removing a machine ends its address.
//
// The addon keeps what comes in files and shows it itself while ekho is off
// screen. Here they're taken in, and deleted only once saved.
//
// Nothing here throws: what goes wrong is in `error`, and the rest of ekho
// carries on.
//
// Events: change, when a machine's status or what's saved changed.
export default class Machines extends EventEmitter {
  messenger: Messenger
  carrier: PrivateNtfyCarrier
  push: SenderPush | null
  state: MachinesState
  error: string | null

  _opts: MachinesOptions
  _linked: () => boolean
  // Asked for an address this run: asked again each run, as push apps expect.
  _asked: Set<string>
  // Addresses on their way to machines, by the sending's id.
  _telling: Map<number, { key: string; address: string }>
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
    this._asked = new Set()
    this._telling = new Map()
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
        return contact === null || !contact.saved ? null : { topic: contact.machine!.inbox }
      }
    })
    this.carrier.on('sent', (sent: any) => this._onsent(sent))
    messenger.setMachines(this.carrier as never)
    messenger.on('contacts', () => {
      // Said for every change to anyone.
      const known = JSON.stringify(this.all().map((c) => [c.machine, displayName(c)]))
      if (known === this._known) return
      this._known = known
      void this.sync()
    })
    // Added, or added again: it's to hear where to write.
    messenger.on('machine', ((contact: Contact) => {
      delete this.state.told[contact.machine!.key]
      this._known = ''
    }) as never)
  }

  // Whether ekho is in front.
  onScreen(on: boolean): void {
    this._front = on
    if (this.push !== null) this._safe(() => this.push!.onScreen(on), undefined)
    if (on) void this.sync()
  }

  // Whether machines can reach this device at all.
  get here(): boolean {
    return this._opts.load !== null
  }

  all(): Contact[] {
    if (this._linked()) return []
    return this.messenger.contacts.all().filter((c) => c.machine !== null && c.saved)
  }

  status(contact: Contact): MachineStatus {
    if (this._opts.load === null) return 'elsewhere'
    if (this.error !== null) return 'broken'
    const push = this.push
    if (push === null) return 'starting'
    return this._safe(() => {
      const { key } = contact.machine!
      const all = push.senders()
      const sender = all.senders[key]
      if (sender?.status === 'failed') return 'refused'
      if (this._app(push) === null) return push.distributors().length === 0 ? 'app' : 'choose'
      const address = addressOf(all, key)
      if (address === null) return 'starting'
      return this.state.told[key] === tellable(address, contact.machine!) ? 'on' : 'telling'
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
    if (this._opts.load === null) return
    if (this.all().length === 0 && this.state.vapid === null) return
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
    return { ...this.state, seen: this.carrier.toJSON() }
  }

  close(): void {
    if (this._timer !== null) clearTimeout(this._timer)
    this._timer = null
  }

  _settle(push: SenderPush): void {
    const machines = this.all()
    const { senders } = push.senders()
    // What came goes in first; from a machine since removed, it's dropped.
    this._take(push)
    for (const key of Object.keys(senders)) {
      if (machines.some((c) => c.machine!.key === key)) continue
      push.removeSender(key)
      this._asked.delete(key)
      delete this.state.told[key]
    }
    this._setOpener(push, machines)
    if (machines.length === 0) {
      this.state.vapid = null
      return
    }
    const app = this._app(push)
    if (app === null) return
    this.state.vapid ??= vapidKeys()
    for (const contact of machines) {
      const { key } = contact.machine!
      if (this._asked.has(key)) continue
      this._asked.add(key)
      push.addSender(key, app, this.state.vapid.publicKey, displayName(contact))
    }
    this._tell(push)
  }

  // Before any address is asked for, so nothing comes that can't be opened.
  _setOpener(push: SenderPush, machines: Contact[]): void {
    const names: Opener['names'] = {}
    for (const contact of machines) {
      names[contact.machine!.key] = {
        id: this._opts.notificationId(contact),
        name: displayName(contact)
      }
    }
    const opener = machines.length === 0 ? null : { secret: this._opts.secretHex, names }
    const json = JSON.stringify(opener)
    if (json === this._opener) return
    push.setOpener(opener)
    this._opener = json
  }

  // The push app to use: the one chosen here, else the one that wakes this
  // phone for the device that stays on, else the only one there is.
  _app(push: SenderPush): string | null {
    const found = push.distributors().map((d) => d.id)
    const chosen = [this.state.app, push.state().distributor].find(
      (id) => id !== null && found.includes(id)
    )
    return chosen ?? (found.length === 1 ? found[0] : null)
  }

  // Tell each machine where to write, if it doesn't know yet.
  _tell(push: SenderPush): void {
    const all = push.senders()
    const { vapid } = this.state
    if (vapid === null) return
    const telling = [...this._telling.values()]
    for (const contact of this.all()) {
      const { key } = contact.machine!
      const address = addressOf(all, key)
      if (address === null) continue
      const said = tellable(address, contact.machine!)
      if (this.state.told[key] === said) continue
      if (telling.some((t) => t.key === key && t.address === said)) continue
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
    this.state.told[told.key] = told.address
    this._changed()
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
    const waiting = push.waiting()
    if (waiting.length === 0) return
    for (const { body } of waiting) this.carrier.take(read(body))
    if (this._opts.save()) push.taken(waiting.map((w) => w.name))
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

function addressOf(all: ReturnType<SenderPush['senders']>, key: string): Subscription | null {
  const endpoint = all.senders[key]?.endpoint ?? null
  if (endpoint === null || all.p256dh === null || all.auth === null) return null
  return { endpoint, p256dh: all.p256dh, auth: all.auth }
}

// An address and where it was sent: either changing, it's sent again.
function tellable(address: Subscription, machine: MachineAddress): string {
  return [address.endpoint, address.p256dh, address.auth, machine.inbox].join(' ')
}

function read(body: string): unknown {
  try {
    return JSON.parse(body)
  } catch {
    return null
  }
}
