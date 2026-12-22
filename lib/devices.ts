import EventEmitter from 'bare-events'
import b4a from 'b4a'
import Corestore from 'corestore'
import Hyperswarm from 'hyperswarm'
import BlindPairing from 'blind-pairing'
import crypto from 'hypercore-crypto'
import sodium from 'sodium-universal'
import { format, parse } from './code.ts'
import { open as unseal, seal } from './seal.ts'
import type { Entry } from './hub.ts'
import type { KeepEntry } from './keep.ts'
import type { Log } from './mirror.ts'
import type { Command } from './types.ts'
import type { Ask, Record } from 'anypath/history'

// A core someone else writes, as this device reads it: its key and its
// block encryption key, hex.
export interface Remote {
  key: string
  encryption: string
}

// A core that can fork: Hypercore says so, then closes it.
interface Forks {
  on(event: 'conflict' | 'peer-add', listener: () => void): unknown
  peers: unknown[]
}

// A device linked to this one, as the hub keeps it.
export interface Device {
  name: string
  outbox: Remote
  // Its swarm key, hex: only it is replicated with.
  swarm: string
  // Its Bluetooth key, hex, from devices that have one.
  ble?: string
  // Paths it runs itself: `irc`, for a device that's given the IRC login
  // (lib/keeping.ts), such as an always-on one.
  keeps?: string[]
  // Of one that keeps paths: its history core (what they did,
  // lib/linker.ts) and how far it's been read, and the core this device
  // asks it for sends in, made for it alone.
  history?: Remote & { read: number }
  asks?: { name: string; encryption: string }
  // How far its outbox has been done.
  done: number
  // Its history forked from the copy here: not read again, as Hypercore
  // won't, until it says it has new cores or links again.
  forked?: boolean
  // How many times it started its history afresh, as last heard: new cores
  // it says it has count only if newer (a `history` command).
  fresh?: number
}

// What's kept between runs. Keys are hex.
export interface Saved {
  // Bumped when what's saved, or the cores it names, change shape: an older
  // one is dropped and devices link again.
  version: number
  // This device's swarm key pair comes from this.
  seed: string
  // Block encryption keys for this device's own feed and outbox, and its
  // history core (missing from saves made before it).
  feed: string
  outbox: string
  history?: string
  // And for its keep core (lib/keep.ts).
  keep?: string
  // How many times this device's history was started afresh, as after it
  // forked (renew): each time, a new core under a new name.
  fresh?: number
  // What the core of the latest is named with, besides `fresh`.
  cores?: string
  // As a linked device: the `fresh` the hub was last told of, in the
  // outbox. Behind `fresh`, it's told again (lib/always-on.ts).
  told?: number
  // As the hub: the devices linked to this one.
  devices: Device[]
  // As a linked device: the hub's feed, and how far it's applied.
  // `synced` once a whole state from it has been applied, since linking.
  // `ble`: the hub's Bluetooth key, hex, from hubs that send it.
  // `asks`: on a device that keeps IRC, what the hub wants sent, and how far
  // it's done.
  // `swarm`: the hub's swarm key, hex: only it is replicated with.
  // `topic`: where to find it, hex. A device that keeps IRC has the hub's
  // keep core here instead of its feed, and none of its history.
  hub:
    | (Remote & {
        swarm: string
        topic: string
        applied: number
        synced?: boolean
        ble?: string
        asks?: Remote & { done: number }
      })
    | null
}

// 2: cores encrypted; 1 had them in the clear. 3: a linked device knows the
// hub's swarm key, and one that keeps IRC gets only what that takes.
export const VERSION = 3

// What a linking request may carry: names, keys, nothing big. Checked before
// it's parsed, as anyone holding the code can send one.
const REQUEST_MAX = 2048

// How long a linking code works for, and how long a device waits for an
// answer to one.
const OPEN = 10 * 60 * 1000

// The P2P side of linking devices: a Corestore with this device's feed and
// outbox, a Hyperswarm to reach the others, and blind-pairing to link one by
// a short code. The code keys the pairing on both sides, so the other device
// rebuilds the invite from the code alone: the invite's seed comes from it,
// and so does the key it's for, which isn't the feed's (blind-pairing wants
// the discovery key to be the key's). The feed's key goes back to the linked
// device in the answer's signed additional data, with its block encryption
// key, sealed to the requester's swarm key: having the code and a copy of the
// answer isn't enough to read it. The code itself is stretched before it keys
// anything, so it can't be found by trying them all.
//
// A device that keeps IRC (an always-on one, maybe shared or someone else's)
// is given a core made for that (lib/keep.ts), never the feed or the history:
// what's said in conversations isn't its to read. A code is for one kind or
// the other, as the person linking it chose.
//
// Each transport has its own key pair, all from the one seed: Bluetooth
// advertises its key to anyone in the room, so it must never be the swarm's,
// which is this device's address on the DHT. Linking swaps both.
//
// Every core is block encrypted: blocks are stored and sent encrypted, and a
// peer, mirror or blind peer without the key sees only ciphertext. The keys
// sit in the app's own storage, with the cores.
//
// Events: linked (device), as the hub; closed, when a code stops working;
// change, when what's saved changed.
export default class Devices extends EventEmitter {
  saved: Saved
  store: any
  swarm: any
  // For a ble-swarm: never the swarm's key pair.
  bleKeyPair: { publicKey: Uint8Array; secretKey: Uint8Array }
  pairing: any
  feed: Log<Entry> & { key: Uint8Array; discoveryKey: Uint8Array }
  outbox: Log<Command> & { key: Uint8Array }
  // What this device's own paths did (anypath's history).
  history: Log<Record> & Forks & { key: Uint8Array }
  // What devices that keep IRC for this one are told.
  keep: Log<KeepEntry> & { key: Uint8Array }
  // The hub's feed (its keep core, on a device that keeps IRC), once linked
  // to one and ready.
  hubFeed: any
  // Saved by a version that linked devices another way: they have to be
  // linked again, and every core is a new one.
  dropped: boolean

  _member: any
  _expiry: ReturnType<typeof setTimeout> | null
  _replicating: WeakSet<object>

  // `bootstrap`: DHT nodes to use instead of the public ones, for tests.
  constructor(dir: string, saved: Saved | null = null, opts: { bootstrap?: unknown[] } = {}) {
    super()
    const old = saved !== null && saved.version !== VERSION
    this.dropped = old && ((saved.hub ?? null) !== null || (saved.devices?.length ?? 0) > 0)
    this.saved = saved !== null && !old ? saved : fresh()
    this.saved.history ??= random()
    this.saved.keep ??= random()
    this.store = new Corestore(dir)
    const seed = b4a.from(this.saved.seed, 'hex')
    this.bleKeyPair = crypto.keyPair(crypto.hash([b4a.from('ekho ble key pair'), seed]))
    this.swarm = new Hyperswarm({
      keyPair: crypto.keyPair(seed),
      bootstrap: opts.bootstrap
    })
    // Poll often: someone is waiting, code in hand.
    this.pairing = new BlindPairing(this.swarm, { poll: 5000 })
    // Named for the version: version 1's cores were in the clear.
    this.feed = this.store.get({
      name: 'feed-' + VERSION,
      valueEncoding: 'json',
      encryption: { key: b4a.from(this.saved.feed, 'hex') }
    })
    this.outbox = this.store.get({
      name: 'outbox-' + VERSION,
      valueEncoding: 'json',
      encryption: { key: b4a.from(this.saved.outbox, 'hex') }
    })
    // A device that started its history afresh has a new core, named for it.
    const renewed = this.saved.fresh ? '-' + this.saved.fresh + '-' + this.saved.cores : ''
    this.history = this.store.get({
      name: 'history-' + VERSION + renewed,
      valueEncoding: 'json',
      encryption: { key: b4a.from(this.saved.history, 'hex') }
    })
    this.keep = this.store.get({
      name: 'keep-' + VERSION,
      valueEncoding: 'json',
      encryption: { key: b4a.from(this.saved.keep, 'hex') }
    })

    this.hubFeed = null
    this._member = null
    this._expiry = null
    this._replicating = new WeakSet()

    // Replicate with devices we know, and the hub; pairing has its own
    // channel on the same connections.
    this.swarm.on('connection', (conn: any) => {
      // A peer dropping is ordinary: without a listener, its error would be
      // thrown, and every connection gets one, replicated or not.
      conn.on('error', noop)
      this._replicate(conn)
    })
  }

  async ready(): Promise<void> {
    await this.feed.ready()
    await this.outbox.ready()
    await this.history.ready()
    await this.keep.ready()
    if (this.saved.devices.length > 0) this.swarm.join(this.feed.discoveryKey)
    if (this.saved.hub !== null) await this._follow()
  }

  // As the hub: a code for one other device to type, open for ten minutes.
  // `keeper`: it's for a device that keeps IRC, and any other is refused.
  open(opts: { keeper?: boolean } = {}): string {
    this.close()

    const code = format(crypto.randomBytes(10))
    const { seed, key } = keys(parse(code)!)
    const { publicKey, discoveryKey } = BlindPairing.createInvite(key, { seed })
    // Who has it, once someone does.
    let taken: Device | null = null

    const member = this.pairing.addMember({
      discoveryKey,
      onadd: async (candidate: any) => {
        candidate.open(publicKey)
        const asked = request(candidate.userData)
        if (asked === null || (opts.keeper === true && !keepsIrc(asked))) return candidate.deny()
        // The code stays open a moment, for its answer: another device is
        // refused, and the same one asking again (its request comes by more
        // than one way) is answered the same, and linked once.
        if (taken !== null && taken.swarm !== asked.swarm) return candidate.deny()
        const again = taken !== null
        const device: Device = taken ?? this._device(asked)
        taken = device
        const box = seal(device.swarm, await this._answer(device))
        if (this._member !== member) return
        if (box === null) return candidate.deny()
        const data = b4a.from(box, 'base64')
        const { additional } = BlindPairing.createInvite(key, { seed, data })
        candidate.confirm({ key, additional })
        if (again) return

        this.saved.devices = [...this.saved.devices.filter((d) => d.swarm !== device.swarm), device]
        this.swarm.join(this.feed.discoveryKey)
        this._replicateAll()
        // Once the answer is on its way: it goes out after this returns. By
        // then another code may be open: that one stays.
        setTimeout(() => {
          if (this._member === member) this.close()
        }, 2000)
        this.emit('change')
        this.emit('linked', device)
      }
    })
    this._member = member
    this._expiry = setTimeout(() => this.close(), OPEN)
    return code
  }

  // Resolves once an open code can be found by the other device.
  announced(): Promise<void> {
    return this._member === null ? Promise.resolve() : this._member.flushed()
  }

  // Stop accepting a code.
  close(): void {
    if (this._expiry !== null) clearTimeout(this._expiry)
    this._expiry = null
    if (this._member === null) return
    this._member.close()
    this._member = null
    this.emit('closed')
  }

  // As a linked device: use a hub's code. Resolves once linked, rejects if
  // no hub answers within `timeout`. `code` as parse() gives it.
  // `keeps`: the paths this device keeps for the others, as an always-on one.
  async join(
    code: string,
    name: string,
    opts: { timeout?: number; keeps?: string[] } = {}
  ): Promise<void> {
    const timeout = opts.timeout ?? OPEN
    const { seed, key } = keys(code)
    const { invite } = BlindPairing.createInvite(key, { seed })
    const userData = b4a.from(
      JSON.stringify({
        name: name.slice(0, 40),
        // Where each starts for this link: what's in it is from one before.
        outbox: {
          key: b4a.toString(this.outbox.key, 'hex'),
          encryption: this.saved.outbox,
          length: this.outbox.length
        },
        swarm: b4a.toString(this.swarm.keyPair.publicKey, 'hex'),
        ble: b4a.toString(this.bleKeyPair.publicKey, 'hex'),
        ...(opts.keeps === undefined
          ? {}
          : {
              keeps: opts.keeps,
              history: { ...this._mine(), length: this.history.length },
              fresh: this.saved.fresh ?? 0
            })
      })
    )

    let candidate: any = null
    let timer: ReturnType<typeof setTimeout> | null = null
    const result = await new Promise<any>((resolve, reject) => {
      timer = setTimeout(() => {
        candidate.close().catch(noop)
        reject(new Error('no answer from the other device. both need the newest ekho'))
      }, timeout)
      candidate = this.pairing.addCandidate({ invite, userData, onadd: resolve })
      candidate.request.on('rejected', (err: Error & { code?: string }) => {
        if (err.code !== 'PAIRING_REJECTED') return
        candidate.close().catch(noop)
        reject(new Error('that code is used, or for an always-on device'))
      })
    }).finally(() => clearTimeout(timer!))
    // Signed with the invite's key, which only the code gives: blind-pairing
    // checks that before this. And sealed to this device.
    const feed = unseal<any>(this.swarm.keyPair, b4a.toString(result.data, 'base64'))
    if (feed === null) throw new Error('the other device runs another version of ekho')

    this.saved.hub = {
      key: feed.key,
      encryption: feed.encryption,
      swarm: feed.swarm,
      topic: feed.topic,
      applied: 0
    }
    if (isHex(feed.ble)) this.saved.hub.ble = feed.ble
    if (isRemote(feed.asks)) this.saved.hub.asks = { ...pick(feed.asks), done: 0 }
    this.emit('change')
    this._replicateAll()
    await this._follow()
  }

  // Another device's core, as this one reads it: its history or its asks.
  // `onconflict`: called if it forks, listened for before it opens, as it
  // may be found forked the moment it replicates.
  async remoteLog<T>(
    remote: Remote,
    opts: { onconflict?: () => void } = {}
  ): Promise<Log<T> & { peers: unknown[] }> {
    const core = this.store.get(open(remote))
    if (opts.onconflict) core.on('conflict', opts.onconflict)
    await core.ready()
    core.download({ start: 0, end: -1 })
    return core
  }

  // A device about to be linked, from its request: under a name no other has,
  // as that's how the user tells them apart.
  _device(asked: Device): Device {
    const taken = this.saved.devices.filter((d) => d.swarm !== asked.swarm).map((d) => d.name)
    let name = asked.name
    for (let n = 2; taken.includes(name); n++) name = asked.name + ' ' + n
    const device: Device = { ...asked, name }
    if (keepsIrc(device)) device.asks = { name: random(), encryption: random() }
    return device
  }

  // This device's history core, as the hub opens it.
  _mine(): Remote {
    return { key: b4a.toString(this.history.key, 'hex'), encryption: this.saved.history! }
  }

  // What a device being linked is given.
  async _answer(device: Device): Promise<object> {
    const shared = {
      topic: b4a.toString(this.feed.discoveryKey, 'hex'),
      swarm: b4a.toString(this.swarm.keyPair.publicKey, 'hex'),
      ble: b4a.toString(this.bleKeyPair.publicKey, 'hex')
    }
    if (!keepsIrc(device)) {
      return { ...shared, key: b4a.toString(this.feed.key, 'hex'), encryption: this.saved.feed }
    }
    const asks = await this.asksOf(device)
    return {
      ...shared,
      key: b4a.toString(this.keep.key, 'hex'),
      encryption: this.saved.keep,
      asks: { key: b4a.toString(asks.key, 'hex'), encryption: device.asks!.encryption }
    }
  }

  // The core this device asks one that keeps paths for sends in. One each,
  // new with each link: what's sent through one is nothing to the next.
  async asksOf(device: Device): Promise<Log<Ask> & { key: Uint8Array }> {
    const { name, encryption } = device.asks!
    const core = this.store.get({
      name: 'asks-' + name,
      valueEncoding: 'json',
      encryption: { key: b4a.from(encryption, 'hex') }
    })
    await core.ready()
    return core
  }

  // A linked device's outbox, as the hub reads it.
  async outboxOf(device: Device): Promise<Log<Command>> {
    const core = this.store.get(open(device.outbox))
    await core.ready()
    core.download({ start: 0, end: -1 })
    return core
  }

  forget(device: Device): void {
    this.saved.devices = this.saved.devices.filter((d) => d !== device)
    this._drop(device.swarm)
    if (this.saved.devices.length === 0) this.swarm.leave(this.feed.discoveryKey)
    this.emit('change')
  }

  // As a linked device whose own history forked or lost its end (a power
  // cut): Hypercore won't take either version again, so the next run opens a
  // new core under a new name, and tells the hub. The old one is kept.
  renew(): void {
    // Counted up, and from the clock once it's set, so it rises even past a
    // saved state put back after the hub heard of a later one.
    this.saved.fresh = Math.max((this.saved.fresh ?? 0) + 1, Math.floor(Date.now() / 1000))
    // Named apart too: a saved state put back could count the same again.
    this.saved.cores = random().slice(0, 16)
    this.saved.history = random()
    this.emit('change')
  }

  // As a linked device: tell the hub of a new core, if it wasn't yet. Again
  // after any crash before it was.
  // Told only once the hub reads the new history: one too old to know the
  // command passes over it, so it's said again each start until one does.
  async tell(): Promise<void> {
    const fresh = this.saved.fresh ?? 0
    if (fresh === 0 || this.saved.told === fresh) return
    await this.outbox.append({ type: 'history', fresh, history: this._mine() })
    const read = () => {
      if (this.history.peers.length === 0 || this.saved.told === fresh) return
      this.saved.told = fresh
      this.emit('change')
    }
    this.history.on('peer-add', read)
    read()
  }

  unlink(): void {
    if (this.saved.hub !== null) {
      this.swarm.leave(b4a.from(this.saved.hub.topic, 'hex'))
      this._drop(this.saved.hub.swarm)
    }
    this.saved.hub = null
    this.hubFeed = null
    this.emit('change')
  }

  // Asleep with the app, when nothing keeps it running in the background: an
  // app the OS has paused mustn't hold sockets and storage open. Storage is
  // let go first, as the OS may stop the app at any moment, then the network.
  async suspend(): Promise<void> {
    await this.store.suspend()
    await this.swarm.suspend()
  }

  async resume(): Promise<void> {
    await this.store.resume()
    await this.swarm.resume()
  }

  async destroy(): Promise<void> {
    this.close()
    await this.pairing.close()
    await this.swarm.destroy()
    await this.store.close()
  }

  async _follow(): Promise<void> {
    const feed = this.store.get(open(this.saved.hub!))
    await feed.ready()
    feed.download({ start: 0, end: -1 })
    this.swarm.join(b4a.from(this.saved.hub!.topic, 'hex'))
    this.hubFeed = feed
  }

  // Whether a connection's key is a device linked to this one, by its swarm
  // or its Bluetooth key.
  knows(key: Uint8Array): boolean {
    const hex = b4a.toString(key, 'hex')
    const { hub } = this.saved
    if (hub !== null && (hub.swarm === hex || hub.ble === hex)) return true
    return this.saved.devices.some((d) => d.swarm === hex || d.ble === hex)
  }

  _replicate(conn: any): void {
    if (this._replicating.has(conn) || !this.knows(conn.remotePublicKey)) return
    this._replicating.add(conn)
    this.store.replicate(conn)
  }

  // Connections opened before a link was made, such as the pairing's own.
  _replicateAll(): void {
    for (const conn of this.swarm.connections) this._replicate(conn)
  }

  // No longer linked: a connection open now would go on replicating.
  _drop(swarm: string): void {
    for (const conn of [...this.swarm.connections]) {
      if (b4a.toString(conn.remotePublicKey, 'hex') === swarm) conn.destroy()
    }
  }
}

// What a code keys: the invite's seed, and the key the invite is for, whose
// discovery key both sides look for each other on, where anyone can see it.
// Argon2id, a moment and 64 MB for each code tried: without it, all of them
// can be tried against what was seen.
function keys(code: string): { seed: Uint8Array; key: Uint8Array } {
  const out = b4a.alloc(64)
  sodium.crypto_pwhash(
    out,
    b4a.from(code),
    crypto.hash(b4a.from('ekho link code')).subarray(0, sodium.crypto_pwhash_SALTBYTES),
    sodium.crypto_pwhash_OPSLIMIT_INTERACTIVE,
    sodium.crypto_pwhash_MEMLIMIT_INTERACTIVE,
    sodium.crypto_pwhash_ALG_ARGON2ID13
  )
  return { seed: out.subarray(0, 32), key: out.subarray(32) }
}

// Whether a device keeps IRC for the others, so gets only what that takes.
export function keepsIrc(device: { keeps?: string[] }): boolean {
  return device.keeps?.includes('irc') === true
}

function fresh(): Saved {
  const random = () => b4a.toString(crypto.randomBytes(32), 'hex')
  return {
    version: VERSION,
    seed: random(),
    feed: random(),
    outbox: random(),
    devices: [],
    hub: null
  }
}

// Options to open a core someone else writes.
function open(remote: Remote): object {
  return {
    key: b4a.from(remote.key, 'hex'),
    valueEncoding: 'json',
    encryption: { key: b4a.from(remote.encryption, 'hex') }
  }
}

// A linking request's user data, or null if it isn't one: too big, not
// JSON, or not the fields a request has. From the network, so checked.
function request(data: Uint8Array): Device | null {
  if (data.byteLength > REQUEST_MAX) return null
  let asked: any
  try {
    asked = JSON.parse(b4a.toString(data))
  } catch {
    return null
  }
  if (typeof asked?.name !== 'string' || asked.name.length > 40) return null
  if (!isHex(asked.swarm) || !isHex(asked.outbox?.key) || !isHex(asked.outbox?.encryption)) {
    return null
  }
  const device: Device = {
    name: asked.name,
    swarm: asked.swarm,
    outbox: pick(asked.outbox),
    done: length(asked.outbox)
  }
  // Older versions send none; one that isn't a key is left out.
  if (isHex(asked.ble) && asked.ble !== asked.swarm) device.ble = asked.ble
  // Only paths a device can keep; anything else is left out.
  if (Array.isArray(asked.keeps) && asked.keeps.includes('irc')) {
    if (!isRemote(asked.history)) return null
    device.keeps = ['irc']
    device.history = { ...pick(asked.history), read: length(asked.history) }
    if (Number.isInteger(asked.fresh) && asked.fresh > 0) device.fresh = asked.fresh
  }
  return device
}

// How long a core was when its device asked to link: read from there on.
function length(asked: { length?: unknown }): number {
  return Number.isSafeInteger(asked.length) && (asked.length as number) > 0
    ? (asked.length as number)
    : 0
}

// A core's key and its encryption key, as another device sends them.
function isRemote(value: any): value is Remote {
  return isHex(value?.key) && isHex(value?.encryption)
}

function pick(remote: Remote): Remote {
  return { key: remote.key, encryption: remote.encryption }
}

function random(): string {
  return b4a.toString(crypto.randomBytes(32), 'hex')
}

// A 32-byte key, hex.
function isHex(value: unknown): value is string {
  return typeof value === 'string' && /^[0-9a-f]{64}$/.test(value)
}

function noop() {}
