import EventEmitter from 'bare-events'
import b4a from 'b4a'
import Corestore from 'corestore'
import Hyperswarm from 'hyperswarm'
import BlindPairing from 'blind-pairing'
import Protomux from 'protomux'
import c from 'compact-encoding'
import crypto from 'hypercore-crypto'
import sodium from 'sodium-universal'
import { format, parse } from './code.ts'
import { open as unseal, seal } from './seal.ts'
import Strangers from './strangers.ts'
import type { StrangersOptions } from './strangers.ts'
import unreachable from './unreachable.ts'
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

// What's before `from` of a history is gone here, but for `said`: where each
// carrier last spoke of itself, by its network.
export interface Cleared {
  from?: number
  // About how many bytes that was.
  freed?: number
  said?: { [network: string]: number }
}

// A history a device started afresh from: read from `read` up to `length`.
export type Past = Remote & Cleared & { read: number; length: number }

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
  history?: Remote & Cleared & { read: number }
  // Ones before it with lines still to read, oldest first.
  past?: Past[]
  asks?: { name: string; encryption: string }
  // How far its outbox has been done.
  done: number
  // Of one that reads the feed: it can go on from where that starts anew, and
  // the last such start it has read past. Missing up to v0.91.
  starts?: number
  // When it said so.
  startsAt?: number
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
  // The feed is named for its key, as one started afresh is.
  named?: boolean
  // Where linked devices find this one, hex, when it isn't by its feed: one
  // started afresh since they were linked.
  topic?: string
  // Names of cores nobody reads any more, still to be deleted, and keys of
  // others' cores, hex.
  gone?: string[]
  goneKeys?: string[]
  // As the hub: how big the feed was once it last started anew, what that
  // took, in bytes, and up to which entry it's gone.
  feedFrom?: { bytes: number; size: number; cleared: number; freed?: number }
  // Deleted, with the disk's space not given back yet: when that was last
  // tried, or 0.
  loose?: number
  // And for its keep core (lib/keep.ts).
  keep?: string
  // How many times this device's history was started afresh, as after it
  // forked (renew), and the ones before it since it was linked, with how much
  // of each can be read.
  fresh?: number
  past?: (Remote & { length: number })[]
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
        // The last start of the feed read past, told to the hub; and what's before
        // `from` is gone here.
        start?: number
        from?: number
        freed?: number
        synced?: boolean
        // Whether the hub can delete a chat at once, as it last said.
        drops?: boolean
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

// And the most it may be as it comes, sealed with the code: that and what
// sealing and signing add. Checked before it's opened.
const SEALED_MAX = REQUEST_MAX + 512

// How many histories started afresh from are told of: one that starts afresh
// that often has a worse problem.
const PAST_MAX = 8

// How long the network is kept once nothing needs it: what was announced is
// taken back over it, and what's turned off may be turned on again at once.
const LINGER = 30 * 1000

// What can need the network: devices linked, a code shown, one being used,
// and someone agreed with to connect directly (lib/direct.ts).
export type Need = 'linked' | 'code' | 'join' | 'direct' | 'controls'

// How long a linking code works for, and how long a device waits for an
// answer to one.
const OPEN = 10 * 60 * 1000

// How long until waking the network is tried again.
const RETRY = 5 * 1000

// How long closing waits for what's being deleted.
const CLOSE = 10_000

// How long until giving the disk its space back is tried again: it writes all
// that's left once more, so not at every start of a phone that's full.
const COMPACT_RETRY = 24 * 60 * 60 * 1000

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
// what's said in conversations isn't its to read. A code made for one lets
// nothing else in.
//
// Each transport has its own key pair, all from the one seed: Bluetooth
// advertises its key to anyone in the room, so it must never be the swarm's,
// which is this device's address on the DHT. Linking swaps both.
//
// Every core is block encrypted: blocks are stored and sent encrypted, and a
// peer, mirror or blind peer without the key sees only ciphertext. The keys
// sit in the app's own storage, with the cores.
//
// Only linked devices are let in, unless a code still answers or is being
// used: whoever has it is a stranger until then (lib/strangers.ts). Not with Hyperswarm's own
// firewall, which never lets a key in again once it refused it, and a device
// that was forgotten may be linked again.
//
// The network, a Hyperswarm, shows strangers' computers this device's internet
// address, so it's made only once something needs it (`need`), and quiet
// again once nothing does (`done`).
//
// Events: linked (device), as the hub; renewed (device), as the hub, when one
// that keeps IRC started its history afresh; closed, when a code stops working;
// change, when what's saved changed; warning (err), when the network couldn't
// be woken or let go.
export default class Devices extends EventEmitter {
  saved: Saved
  store: any
  // This device's address there, whether or not the network is made.
  keyPair: { publicKey: Uint8Array; secretKey: Uint8Array }
  // Null until something needs them.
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
  // What's being downloaded of each of the others' cores.
  _ranges: WeakMap<object, { destroy(): void }>
  // Connected while linking, and not known yet.
  _strangers: Strangers
  _bootstrap: unknown[] | undefined
  _needs: Set<Need>
  _linger: number
  // Until it's let go, once nothing needs the network.
  _letting: ReturnType<typeof setTimeout> | null
  // Asleep with the app.
  _asleep: boolean
  // It couldn't be woken last time, and until the next try.
  _broken: boolean
  _retry: number
  _retrying: ReturnType<typeof setTimeout> | null
  // The network going quiet and coming back, one after the other.
  _turning: Promise<void>
  _sweeping: Promise<void>
  _closing: boolean
  save: () => boolean

  // `bootstrap`: DHT nodes to use instead of the public ones, and `linger`:
  // how long the network is kept, and `retry`: how long until waking it is
  // tried again, in ms, and `strangers`: what one may do while linking, for
  // tests.
  constructor(
    dir: string,
    saved: Saved | null = null,
    opts: {
      bootstrap?: unknown[]
      linger?: number
      retry?: number
      strangers?: StrangersOptions
      save?: () => boolean
    } = {}
  ) {
    super()
    const old = saved !== null && saved.version !== VERSION
    this.dropped = old && ((saved.hub ?? null) !== null || (saved.devices?.length ?? 0) > 0)
    this.saved = saved !== null && !old ? saved : fresh()
    this.saved.history ??= random()
    this.saved.keep ??= random()
    this.store = new Corestore(dir)
    const seed = b4a.from(this.saved.seed, 'hex')
    this.bleKeyPair = crypto.keyPair(crypto.hash([b4a.from('ekho ble key pair'), seed]))
    this.keyPair = crypto.keyPair(seed)
    this.swarm = null
    this.pairing = null
    // The first is named for the version: version 1's cores were in the clear.
    this.feed = this.saved.named
      ? this._own('feed', this.saved.feed)
      : this.store.get({
          name: 'feed-' + VERSION,
          valueEncoding: 'json',
          encryption: { key: b4a.from(this.saved.feed, 'hex') }
        })
    this.outbox = this._own('outbox', this.saved.outbox)
    this.history = this._own('history', this.saved.history)
    this.keep = this.store.get({
      name: 'keep-' + VERSION,
      valueEncoding: 'json',
      encryption: { key: b4a.from(this.saved.keep, 'hex') }
    })

    this.hubFeed = null
    this._member = null
    this._expiry = null
    this._replicating = new WeakSet()
    this._ranges = new WeakMap()
    this._strangers = new Strangers(opts.strangers)
    this._bootstrap = opts.bootstrap
    this._needs = new Set()
    this._linger = opts.linger ?? LINGER
    this._letting = null
    this._asleep = false
    this._broken = false
    this._retry = opts.retry ?? RETRY
    this._retrying = null
    this._turning = Promise.resolve()
    this._sweeping = Promise.resolve()
    this._closing = false
    this.save = opts.save ?? (() => true)

    this._needLinks()
  }

  // The DHT, once something needed the network.
  get dht(): any {
    return this.swarm === null ? null : this.swarm.dht
  }

  // Something needs the network now: made the first time, woken after.
  need(why: Need): void {
    this._needs.add(why)
    if (this._letting !== null) clearTimeout(this._letting)
    this._letting = null
    if (this.swarm === null) this._connect()
    this._turnSoon()
  }

  // It doesn't any more: with nothing else that does, the network goes quiet
  // in a moment.
  done(why: Need): void {
    if (!this._needs.delete(why)) return
    if (!this._linking()) this._strangers.clear()
    if (this._needs.size > 0) return
    this._letting = setTimeout(() => {
      this._letting = null
      this._turnSoon()
    }, this._linger)
  }

  // A code of ours still answers, or we're using one.
  _linking(): boolean {
    return this._needs.has('code') || this._needs.has('join')
  }

  _needLinks(): void {
    if (this.saved.devices.length > 0 || this.saved.hub !== null) this.need('linked')
    else this.done('linked')
  }

  _connect(): void {
    this.swarm = new Hyperswarm({ keyPair: this.keyPair, bootstrap: this._bootstrap })
    // For everything on this DHT: direct connections and rooms to control too.
    unreachable(this.swarm.dht)
    // Anyone not linked is refused before they're connected, unless linking:
    // by the server alone, as Hyperswarm's own firewall option bans them.
    const { server } = this.swarm
    const refuses = server.firewall
    server.firewall = (key: Uint8Array, ...rest: unknown[]) =>
      (!this.knows(key) && !this._linking()) || refuses(key, ...rest)
    // Poll often: someone is waiting, code in hand. Tests put their own first.
    this.pairing ??= new BlindPairing(this.swarm, { poll: 5000 })
    // Replicate with devices we know, and the hub; pairing has its own
    // channel on the same connections.
    this.swarm.on('connection', (conn: any) => {
      // A peer dropping is ordinary: without a listener, its error would be
      // thrown, and every connection gets one, replicated or not.
      conn.on('error', noop)
      if (this.knows(conn.remotePublicKey)) this._replicate(conn)
      else if (this._linking()) this._strangers.add(conn)
      // One we dialled, as found where our devices look for each other.
      else conn.destroy()
    })
  }

  _turnSoon(): void {
    this._turn().catch((err) => this.emit('warning', err))
  }

  // The network awake only while something needs it and the app is, by when
  // its turn comes. One that fails, as with no socket to be had, doesn't stop
  // the next.
  _turn(): Promise<void> {
    const turn = this._turning.then(async () => {
      if (this.swarm === null || this.swarm.destroyed) return
      const wanted = !this._asleep && (this._needs.size > 0 || this._letting !== null)
      if (this._broken) await this._repair()
      if (wanted) await this._wake()
      else await this.swarm.suspend()
    })
    this._turning = turn.catch(noop)
    return turn
  }

  async _wake(): Promise<void> {
    try {
      await this.swarm.resume()
    } catch (err) {
      this._broken = true
      this._again()
      throw err
    }
  }

  // After a wake that found no socket, the DHT says it's awake and keeps the
  // failure for good, so waking it again does nothing. Forget the failure and
  // put it properly to sleep, to be woken from there.
  async _repair(): Promise<void> {
    const { dht } = this.swarm
    dht.io._binding = null
    try {
      await dht.suspend()
    } catch (err) {
      this._again()
      throw err
    }
    this._broken = false
  }

  // Nothing else may ask for the network again, as with only a linked device.
  _again(): void {
    if (this._retrying !== null) clearTimeout(this._retrying)
    this._retrying = setTimeout(() => {
      this._retrying = null
      this._turnSoon()
    }, this._retry)
  }

  async ready(): Promise<void> {
    await this.feed.ready()
    await this.outbox.ready()
    await this.history.ready()
    await this.keep.ready()
    if (this.saved.devices.length > 0) this.swarm.join(this._topic())
    if (this.saved.hub !== null) await this._follow()
  }

  // As the hub: a code for one other device to type, open for ten minutes.
  // `keeper`: it's for a device that keeps IRC, and any other is refused.
  open(opts: { keeper?: boolean } = {}): string {
    this.close()
    this.need('code')

    const code = format(crypto.randomBytes(10))
    const { seed, key } = keys(parse(code)!)
    const { publicKey, discoveryKey } = BlindPairing.createInvite(key, { seed })
    // Who has it, once someone does.
    let taken: Device | null = null
    let used = false

    const member = this.pairing.addMember({
      discoveryKey,
      onadd: async (candidate: any) => {
        // Made without the code: passed over.
        if (!unsealed(candidate, publicKey)) return
        const asked = request(candidate.userData)
        if (asked === null || (opts.keeper === true && !keepsIrc(asked))) return candidate.deny()
        // Too old to begin where the feed now does. Unanswered, it says that
        // both need the newest ekho.
        const cleared = (this.saved.feedFrom?.cleared ?? 0) > 0
        if (cleared && !keepsIrc(asked) && asked.starts === undefined) return
        // Once a device has it, any other is refused, and the same one asking
        // again (its request comes by more than one way) is answered the same,
        // and linked once.
        // The same request, that is: joining again makes new cores.
        if (taken !== null && taken.outbox.key !== asked.outbox.key) return candidate.deny()
        // Forgotten since: it has to be let in again.
        if (used && !this.saved.devices.includes(taken!)) return candidate.deny()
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

        used = true
        // Its cores of the link before: it made new ones.
        const before = this.saved.devices.find((d) => d.swarm === device.swarm)
        if (before !== undefined) this._leaveCores(before)
        this.saved.devices = [...this.saved.devices.filter((d) => d.swarm !== device.swarm), device]
        this._needLinks()
        this.swarm.join(this._topic())
        this._replicateAll()
        // Used up, so shown no more. Still listened on until it runs out, to
        // answer again, and to tell any other device no rather than nothing.
        if (this._member === member) this.emit('closed')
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
    this.done('code')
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
    this.need('join')
    try {
      await this._join(code, name, opts)
    } finally {
      this.done('join')
    }
  }

  async _join(
    code: string,
    name: string,
    opts: { timeout?: number; keeps?: string[] }
  ): Promise<void> {
    const timeout = opts.timeout ?? OPEN
    const { seed, key } = keys(code)
    const { invite } = BlindPairing.createInvite(key, { seed })
    // New cores for each link, so nothing said over one before is read or
    // done again, or handed to another phone. Taken up once it's linked.
    const outboxKey = random()
    const historyKey = random()
    const outbox = this._own('outbox', outboxKey)
    const history = this._own('history', historyKey)
    await outbox.ready()
    await history.ready()
    const userData = b4a.from(
      JSON.stringify({
        name: name.slice(0, 40),
        outbox: remote(outbox, outboxKey),
        swarm: b4a.toString(this.keyPair.publicKey, 'hex'),
        ble: b4a.toString(this.bleKeyPair.publicKey, 'hex'),
        ...(opts.keeps === undefined
          ? { starts: true }
          : { keeps: opts.keeps, history: remote(history, historyKey) })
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
    const feed = unseal<any>(this.keyPair, b4a.toString(result.data, 'base64'))
    if (feed === null) throw new Error('the other device runs another version of ekho')

    // Linked to another before: that one is let go only now.
    if (this.saved.hub !== null) this.unlink()
    // What an always-on device reads of the phone is never cleared.
    if (opts.keeps === undefined) await this.forgetCopy(feed.key)
    this._leave(ownName('outbox', this.saved.outbox))
    this._leave(ownName('history', this.saved.history!))
    this.saved.outbox = outboxKey
    this.saved.history = historyKey
    delete this.saved.fresh
    this._leavePast(this.saved.past ?? [])
    delete this.saved.past
    this.outbox = outbox
    this.history = history
    this.saved.hub = {
      key: feed.key,
      encryption: feed.encryption,
      swarm: feed.swarm,
      topic: feed.topic,
      applied: 0,
      start: 0
    }
    this.saved.goneKeys = this.saved.goneKeys?.filter((key) => key !== feed.key)
    if (isHex(feed.ble)) this.saved.hub.ble = feed.ble
    if (isRemote(feed.asks)) this.saved.hub.asks = { ...pick(feed.asks), done: 0 }
    this._needLinks()
    this.emit('change')
    this._replicateAll()
    await this._follow()
  }

  // The same phone linked to as before: a copy of its feed left from then may end
  // before where that now begins, and could never go on.
  async forgetCopy(key: string): Promise<void> {
    const old = this.store.get({ key: b4a.from(key, 'hex') })
    await old.ready()
    await old.purge()
  }

  // Another device's core, as this one reads it: its history or its asks.
  // `onconflict`: called if it forks, listened for before it opens, as it
  // may be found forked the moment it replicates.
  async remoteLog<T>(
    remote: Remote & { from?: number },
    opts: { onconflict?: () => void } = {}
  ): Promise<Log<T> & { peers: unknown[] }> {
    const core = this.store.get(open(remote))
    if (opts.onconflict) core.on('conflict', opts.onconflict)
    await core.ready()
    this._download(core, remote.from ?? 0)
    return core
  }

  _download(core: any, start: number): void {
    this._ranges.get(core)?.destroy()
    this._ranges.set(core, core.download({ start, end: -1 }))
  }

  // What's before `to` of a device's core, read and done with, gone here, but for
  // the entries in `keep`. Whether it is.
  async trim(core: any, ref: Cleared, to: number, keep: number[] = []): Promise<boolean> {
    if (to <= (ref.from ?? 0)) return false
    ref.freed = freed(core, ref.from ?? 0, ref.freed, to)
    ref.from = to
    // Saved first: read again from before, it would wait for what's gone.
    if (!this.save()) return false
    // Asked for from there on only, or it all comes again.
    this._download(core, to)
    let start = 0
    for (const index of keep.filter((k) => k < to).sort((a, b) => a - b)) {
      await core.clear(start, index)
      start = index + 1
    }
    await core.clear(start, to)
    this.saved.loose ??= 0
    this.emit('change')
    return true
  }

  // The same of this device's own feed.
  async trimFeed(to: number): Promise<void> {
    const { feedFrom } = this.saved
    if (feedFrom === undefined || to <= feedFrom.cleared) return
    feedFrom.freed = freed(this.feed, feedFrom.cleared, feedFrom.freed, to)
    feedFrom.cleared = to
    // Known first, so no device too old for it is linked to what's left.
    if (!this.save()) return
    await (this.feed as any).clear(0, to)
    this.saved.loose ??= 0
    this.emit('change')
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

  // One of this device's own cores, by its encryption key: a new key is a new
  // core.
  _own(kind: string, encryption: string): any {
    return this.store.get({
      name: ownName(kind, encryption),
      valueEncoding: 'json',
      encryption: { key: b4a.from(encryption, 'hex') }
    })
  }

  // Whether a linked device reads the feed: one that keeps IRC never does.
  get read(): boolean {
    return this.saved.devices.some((d) => !keepsIrc(d))
  }

  // Where linked devices find this one: the same for as long as any is linked,
  // whatever feed it writes.
  _topic(): Uint8Array {
    const { topic } = this.saved
    return topic === undefined ? this.feed.discoveryKey : b4a.from(topic, 'hex')
  }

  // A new, empty feed for the next device linked, which reads it from its
  // start. The one before goes with the next `sweep`.
  freshFeed(): void {
    const { feed, named, devices } = this.saved
    if (devices.length > 0) this.saved.topic = b4a.toString(this._topic(), 'hex')
    else delete this.saved.topic
    this._leave(named ? ownName('feed', feed) : 'feed-' + VERSION)
    this.saved.feed = random()
    delete this.saved.feedFrom
    this.saved.named = true
    this.feed = this._own('feed', this.saved.feed)
    this.emit('change')
  }

  // The same for this device's own history.
  freshHistory(): void {
    this._leave(ownName('history', this.saved.history!))
    this.saved.history = random()
    this.history = this._own('history', this.saved.history)
    this.emit('change')
  }

  leaveTheirs(keys: string[]): void {
    this.saved.goneKeys = [...(this.saved.goneKeys ?? []), ...keys]
  }

  // All there is here of a link that's over: linked again, it has new cores.
  _leaveCores(device: Device): void {
    const theirs = [device.outbox, device.history, ...(device.past ?? [])]
    this.leaveTheirs(theirs.filter((ref) => ref !== undefined).map((ref) => ref.key))
    if (device.asks !== undefined) this._leave('asks-' + device.asks.name)
  }

  // Histories of its own a device started afresh from.
  _leavePast(past: Remote[]): void {
    for (const { encryption } of past) this._leave(ownName('history', encryption))
  }

  _leave(name: string): void {
    this.saved.gone = [...(this.saved.gone ?? []), name]
  }

  // Delete the cores nobody reads any more, and give the disk their space
  // back, which deleting alone doesn't. What fails is tried again another run.
  sweep(): Promise<void> {
    const failed = (err: unknown): void => {
      this.emit('warning', err)
    }
    this._sweeping = this._sweeping.then(() => this._sweep()).catch(failed)
    return this._sweeping
  }

  async _sweep(): Promise<void> {
    await this._purge()
    const { loose } = this.saved
    if (this._closing || loose === undefined || Math.abs(Date.now() - loose) < COMPACT_RETRY) return
    this.saved.loose = Date.now()
    if (!this.save()) return
    await this.store.storage.compact({ reclaim: true })
    delete this.saved.loose
    this.emit('change')
  }

  async _purge(): Promise<void> {
    const gone = [...(this.saved.gone ?? [])]
    const theirs = [...(this.saved.goneKeys ?? [])]
    // Known to be gone first: one deleted and then opened again by its name
    // would fork for whoever has the old one.
    if (gone.length + theirs.length === 0 || !this.save()) return
    const cores = [
      ...gone.map((name) => ({ name })),
      ...theirs.map((key) => ({ key: b4a.from(key, 'hex') }))
    ]
    const kept = new Set<string>()
    for (const which of cores) {
      // One that fails is tried again another time, and keeps no other.
      try {
        const core = this.store.get(which as never) as any
        await core.ready()
        await core.purge()
      } catch (err) {
        kept.add('name' in which ? which.name : b4a.toString(which.key, 'hex'))
        this.emit('warning', err)
      }
    }
    if (kept.size < cores.length) this.saved.loose = 0
    this.saved.gone = this.saved.gone?.filter((name) => kept.has(name) || !gone.includes(name))
    this.saved.goneKeys = this.saved.goneKeys?.filter(
      (key) => kept.has(key) || !theirs.includes(key)
    )
    if (this.saved.gone?.length === 0) delete this.saved.gone
    if (this.saved.goneKeys?.length === 0) delete this.saved.goneKeys
    this.emit('change')
  }

  // What a device being linked is given.
  async _answer(device: Device): Promise<object> {
    const asks = keepsIrc(device) ? await this.asksOf(device) : null
    await this.feed.ready()
    // Read at once, as the feed may be another by the next moment.
    const shared = {
      topic: b4a.toString(this._topic(), 'hex'),
      swarm: b4a.toString(this.keyPair.publicKey, 'hex'),
      ble: b4a.toString(this.bleKeyPair.publicKey, 'hex')
    }
    if (asks === null) {
      return { ...shared, key: b4a.toString(this.feed.key, 'hex'), encryption: this.saved.feed }
    }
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
  // `onconflict`: as for remoteLog.
  async outboxOf(device: Device, opts: { onconflict?: () => void } = {}): Promise<Log<Command>> {
    const core = this.store.get(open(device.outbox))
    if (opts.onconflict) core.on('conflict', opts.onconflict)
    await core.ready()
    core.download({ start: 0, end: -1 })
    return core
  }

  forget(device: Device): void {
    this.saved.devices = this.saved.devices.filter((d) => d !== device)
    this._drop(device.swarm)
    this._leaveCores(device)
    if (this.saved.devices.length === 0) {
      this.swarm.leave(this._topic())
      // The next one linked is told where.
      delete this.saved.topic
    }
    this._needLinks()
    this.emit('change')
  }

  // As a linked device whose own history forked or lost its end (a power
  // cut): Hypercore won't take either version again, so the next run opens a
  // new core, and tells the hub on each connection. The old one is kept, for
  // the hub to read what it hasn't yet; `readable`: how much of it can be, none
  // if it forked.
  renew(readable: number): void {
    // Counted up, and from the clock once it's set, so it rises even past a
    // saved state put back after the hub heard of a later one.
    this.saved.fresh = Math.max((this.saved.fresh ?? 0) + 1, Math.floor(Date.now() / 1000))
    const old = { ...remote(this.history, this.saved.history!), length: readable }
    const past = [...(this.saved.past ?? []), old]
    this.saved.past = past.slice(-PAST_MAX)
    this._leavePast(past.slice(0, -PAST_MAX))
    this.saved.history = random()
    this.emit('change')
  }

  // As a linked device that started its history afresh, tell the hub where it
  // is now; as the hub, hear it. Said over the connection, which proves who
  // says it, and again on each one: a log could fork just as the history did.
  _tell(conn: any): void {
    const mux = Protomux.from(conn)
    const channel = mux.createChannel({ protocol: 'ekho/history/1' })
    if (channel === null) return
    const message = channel.addMessage({
      encoding: c.raw,
      onmessage: (data: Uint8Array) => {
        const said = renewal(data)
        if (said !== null) this._renewed(b4a.toString(conn.remotePublicKey, 'hex'), said)
      }
    })
    channel.open()
    const { hub, fresh, past } = this.saved
    if (hub === null || fresh === undefined) return
    const said = { fresh, history: remote(this.history, this.saved.history!), past }
    message.send(b4a.from(JSON.stringify(said)))
  }

  // Lines of the histories before that weren't read yet are kept to read.
  _renewed(swarm: string, said: Renewal): void {
    const device = this.saved.devices.find((d) => d.swarm === swarm)
    // One already heard of, or older, is passed over.
    if (device?.history === undefined || said.fresh <= (device.fresh ?? 0)) return
    const { history } = device
    const at = said.past.findIndex((p) => p.key === history.key)
    const since = at === -1 ? [] : said.past.slice(at)
    const left = since.map((p, i) =>
      i === 0 ? { ...history, length: p.length } : { ...p, read: 0 }
    )
    const before = [history, ...(device.past ?? [])]
    device.past = [...(device.past ?? []), ...left]
      .filter((p) => p.read < p.length)
      .slice(-PAST_MAX)
    // Those with nothing left to read.
    const reads = new Set(device.past.map((p) => p.key))
    this.leaveTheirs(before.map((p) => p.key).filter((key) => !reads.has(key)))
    device.history = { ...said.history, read: 0 }
    device.fresh = said.fresh
    delete device.forked
    this.emit('change')
    this.emit('renewed', device)
  }

  unlink(): void {
    if (this.saved.hub !== null) {
      this.swarm.leave(b4a.from(this.saved.hub.topic, 'hex'))
      this._drop(this.saved.hub.swarm)
      const { key, asks } = this.saved.hub
      this.leaveTheirs(asks === undefined ? [key] : [key, asks.key])
    }
    this.saved.hub = null
    this.hubFeed = null
    this._needLinks()
    this.emit('change')
  }

  // Asleep with the app, when nothing keeps it running in the background: an
  // app the OS has paused mustn't hold sockets and storage open. Storage is
  // let go first, as the OS may stop the app at any moment, then the network.
  async suspend(): Promise<void> {
    this._asleep = true
    await this.store.suspend()
    await this._turn()
  }

  async resume(): Promise<void> {
    this._asleep = false
    await this.store.resume()
    await this._turn()
  }

  async destroy(): Promise<void> {
    this._closing = true
    this.close()
    if (this._letting !== null) clearTimeout(this._letting)
    this._letting = null
    await this._turning
    if (this._retrying !== null) clearTimeout(this._retrying)
    this._retrying = null
    // With no socket, as after a wake that failed, the swarm refuses.
    try {
      if (this.swarm !== null) {
        await this.pairing.close()
        await this.swarm.destroy()
      }
    } finally {
      // Closed just as cores are deleted and compacted, RocksDB has ended the
      // process. Not waited for for good: asleep, what's left never is.
      await within(this._sweeping, CLOSE)
      await this.store.close()
    }
  }

  async _follow(): Promise<void> {
    const feed = this.store.get(open(this.saved.hub!))
    await feed.ready()
    this._download(feed, this.saved.hub!.from ?? 0)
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
    this._strangers.delete(conn)
    this.store.replicate(conn)
    this._tell(conn)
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

// What one of this device's own cores is called, by its encryption key.
function ownName(kind: string, encryption: string): string {
  const key = b4a.from(encryption, 'hex')
  const name = crypto.hash([b4a.from('ekho core name'), key])
  return kind + '-' + b4a.toString(name, 'hex').slice(0, 32)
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

// Whether a request to link was made with the code, opening it if so. Never
// throws: one that wasn't is passed over like any other.
function unsealed(candidate: any, publicKey: Uint8Array): boolean {
  try {
    if (candidate.requestData.data.byteLength > SEALED_MAX) return false
    candidate.open(publicKey)
    return true
  } catch {
    return false
  }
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
    // One of its own even where a state was lost and the store wasn't: written
    // again from its start, an old feed forks for whoever has it.
    named: true,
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
    ...(asked.starts === true ? { starts: 0 } : {}),
    name: asked.name,
    swarm: asked.swarm,
    outbox: pick(asked.outbox),
    done: 0
  }
  // Older versions send none; one that isn't a key is left out.
  if (isHex(asked.ble) && asked.ble !== asked.swarm) device.ble = asked.ble
  // Only paths a device can keep; anything else is left out.
  if (Array.isArray(asked.keeps) && asked.keeps.includes('irc')) {
    if (!isRemote(asked.history)) return null
    device.keeps = ['irc']
    device.history = { ...pick(asked.history), read: 0 }
  }
  return device
}

// Where a device's history is, since it started it afresh.
interface Renewal {
  fresh: number
  history: Remote
  past: (Remote & { length: number })[]
}

// The same as it came from the device, or null if it isn't one.
function renewal(data: Uint8Array): Renewal | null {
  if (data.byteLength > 2 * REQUEST_MAX) return null
  let said: any
  try {
    said = JSON.parse(b4a.toString(data))
  } catch {
    return null
  }
  if (!Number.isSafeInteger(said?.fresh) || !isRemote(said.history)) return null
  if (!Array.isArray(said.past) || said.past.length > PAST_MAX) return null
  if (!said.past.every((p: any) => isRemote(p) && Number.isSafeInteger((p as any).length))) {
    return null
  }
  return {
    fresh: said.fresh,
    history: pick(said.history),
    past: said.past.map((p: any) => ({ ...pick(p), length: p.length }))
  }
}

// One of this device's own cores, as another device opens it.
function remote(core: { key: Uint8Array }, encryption: string): Remote {
  return { key: b4a.toString(core.key, 'hex'), encryption }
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

// About how many bytes are gone once entries `from` to `to` are too, taking
// those left to be of a size.
function freed(core: any, from: number, before = 0, to: number): number {
  return Math.round(before + ((core.byteLength - before) * (to - from)) / (core.length - from))
}

function noop() {}

// Resolves once it's done, or after `ms`.
async function within(doing: Promise<void>, ms: number): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | null = null
  const late = new Promise<void>((resolve) => (timer = setTimeout(resolve, ms)))
  await Promise.race([doing, late])
  clearTimeout(timer!)
}
