import EventEmitter from 'bare-events'
import Devices, { keepsIrc } from './devices.ts'
import type { Device, Remote, Saved } from './devices.ts'
import Hub from './hub.ts'
import Keep from './keep.ts'
import type { Around } from './hub.ts'
import Mirror from './mirror.ts'
import type Messenger from './messenger.ts'
import type { LinkState } from './ui/linking.ts'
import { Recorder, RemoteCarrier } from 'anypath/history'
import type { Record } from 'anypath/history'
import b4a from 'b4a'
import type { KeepSetup } from './keeping.ts'
import type { Command } from './types.ts'
import type { PushSetup, PushState } from './wakes.ts'
import type Profiles from './profiles.ts'
import type { Profile } from './profiles.ts'

// What Hypercore's closing a forked core is told as.
const FORKED = 'forked'

// Linking devices, as the app uses it: the P2P side (Devices), with this
// device either the hub, writing its feed and doing what linked devices ask,
// or linked, mirroring a hub's feed.
//
// Events: change, when the state shown or what's saved changed; role (role),
// when this device becomes linked or stops being; around (around), as linked,
// with what the hub sees; channel (name, join), as the hub, when a linked
// device joins or leaves an IRC channel; place (cell, follow, name), topic
// (url, follow) and link (channel, cell, link), as the hub, when a linked
// device follows a place or topic or links a place into a channel; runner
// (device), as the hub, when a device that runs IRC itself links; unreadable
// (name, error) and renewed (name), as the hub, when a linked device's
// history can't be read, and when it started a new one.
//
// History (anypath's): as the hub, this device records what its own paths do
// into its history core, and each linked device that keeps IRC is a path of
// its own here (`irc via pi`), read from its history core as replication
// brings it, and sending through it by an asks core made for it.
export default class Linker extends EventEmitter {
  messenger: Messenger
  devices: Devices
  name: string
  hub: Hub | null
  mirror: Mirror | null
  // As the hub: what this device's own paths do, into its history core.
  recorder: Recorder | null
  // As the hub: what devices that keep IRC are told.
  kept: Keep
  code: string | null
  // The code is for a device that keeps IRC.
  codeKeeps: boolean
  joining: boolean
  // As a linked device: connected to the phone right now.
  online: boolean
  error: string | null
  // As the hub: how each device that stays on says waking this phone goes,
  // read from its history (its `push` carrier).
  pushes: Map<string, RemoteCarrier>
  // Yours and your contacts': as the hub, written to the feed as they
  // change; as linked, taken from it. Set before `ready`, once loaded.
  profiles: Profiles | null
  _sleep: Promise<void>
  _pushed: Map<string, string>
  // Undoes what following each linked device set up, by its swarm key.
  _stops: Map<string, (() => void)[]>
  // Likewise for the history of one that keeps IRC, which it may start anew.
  _cuts: Map<string, () => void>
  _unreadables: WeakSet<Device>
  // As a linked device, before its outbox is open: what was done here, to
  // ask of the phone once it is.
  _waiting: Command[]
  _onirc: () => void

  constructor(
    messenger: Messenger,
    dir: string,
    saved: Saved | null,
    opts: { name?: string; bootstrap?: unknown[] } = {}
  ) {
    super()
    this.messenger = messenger
    this.devices = new Devices(dir, saved, { bootstrap: opts.bootstrap })
    this.name = opts.name ?? 'device'
    this.hub = null
    this.mirror = null
    this.recorder = null
    this.kept = new Keep(this.devices.keep)
    this.code = null
    this.codeKeeps = false
    this.joining = false
    this.online = false
    this.error = null
    this.pushes = new Map()
    this.profiles = null
    this._sleep = Promise.resolve()
    this._pushed = new Map()
    this._stops = new Map()
    this._cuts = new Map()
    this._unreadables = new WeakSet()
    this._waiting = []
    this._onirc = () => this._tellIrc()
    if (this.linked) this._hold()

    this.devices.on('change', () => this.emit('change'))
    this.devices.on('closed', () => {
      this.code = null
      this.emit('change')
    })
    this.devices.on('linked', (device: Device) => {
      // The same one linked again: nothing of the link before goes on.
      this._detach(device.swarm)
      this._attach(device)
      this._tellIrc()
      if (keepsIrc(device)) this.emit('runner', device)
      // It starts from the whole state, whatever the feed held before.
      else this.hub?.snapshot()
    })
  }

  get linked(): boolean {
    return this.devices.saved.hub !== null
  }

  state(): LinkState {
    return {
      role: this.linked ? 'linked' : this.devices.saved.devices.length > 0 ? 'hub' : 'alone',
      code: this.code,
      codeKeeps: this.codeKeeps,
      devices: this.devices.saved.devices.map((d) => d.name),
      keeper: this.devices.saved.devices.find(keepsIrc)?.name ?? null,
      joining: this.joining,
      online: this.online,
      error: this.error
    }
  }

  async ready(): Promise<void> {
    await this.devices.ready()
    if (this.linked) await this._mirror(true)
    else await this._hub()
  }

  // `keeper`: the code is for a device that keeps IRC.
  open(opts: { keeper?: boolean } = {}): void {
    this.error = null
    this.code = this.devices.open(opts)
    this.codeKeeps = opts.keeper === true
    this.emit('change')
  }

  close(): void {
    this.devices.close()
  }

  async join(code: string): Promise<void> {
    this.joining = true
    this.error = null
    this.emit('change')
    try {
      await this.devices.join(code, this.name)
      this._hold()
      this.hub?.close()
      this.hub = null
      this.messenger.paths.off('update', this._onirc)
      this.recorder?.close()
      this.recorder = null
      for (const swarm of [...this._stops.keys()]) this._detach(swarm)
      await this._mirror()
      this.emit('role', 'linked')
    } catch (err) {
      this.error = 'could not link: ' + (err as Error).message
    }
    this.joining = false
    this.emit('change')
  }

  async unlink(): Promise<void> {
    this.online = false
    this.mirror?.close()
    this.mirror = null
    // Unlinked before the outbox opened: nothing waits for it any more.
    this.messenger.relay = null
    this._waiting = []
    this.devices.unlink()
    await this._hub()
    this.emit('role', 'alone')
  }

  forget(name: string): void {
    const device = this.devices.saved.devices.find((d) => d.name === name)
    if (device === undefined) return
    this.error = null
    this.devices.forget(device)
    this._detach(device.swarm)
  }

  // As the hub: give every linked device that runs IRC itself the login.
  keep(setup: KeepSetup): void {
    for (const device of this.devices.saved.devices) {
      if (keepsIrc(device)) this.kept.setup(device.swarm, setup)
    }
  }

  // As the hub: tell every linked device that stays on how to wake this
  // phone, or (null) not to. Only when it changed: each goes in the feed.
  push(setup: PushSetup | null): void {
    if (this.hub === null) return
    const json = JSON.stringify(setup)
    for (const device of this.devices.saved.devices) {
      if (!keepsIrc(device) || this._pushed.get(device.swarm) === json) continue
      this._pushed.set(device.swarm, json)
      this.kept.push(device.swarm, setup)
    }
  }

  // How waking this phone goes, as the devices that stay on last said: the
  // best of them, or null if none has said yet.
  pushState(): PushState | null {
    const order: PushState[] = ['on', 'waiting', 'failing', 'gone']
    let best: PushState | null = null
    for (const remote of this.pushes.values()) {
      const seen = remote.peers().find((p) => p.address === 'phone')
      const state = seen?.detail.push as PushState | undefined
      if (state === undefined) continue
      if (best === null || order.indexOf(state) < order.indexOf(best)) best = state
    }
    return best
  }

  // Whether a linked device runs IRC itself. Then a session holding our nick
  // may well be its, so ours never takes it over: it waits its turn.
  runsIrc(): boolean {
    return this.devices.saved.devices.some(keepsIrc)
  }

  // Whether a linked device has IRC up for us, so ours needn't be.
  remoteIrc(): boolean {
    return this.messenger.paths.carriers.some(
      (c) => c instanceof RemoteCarrier && c.network === 'irc' && c.live()
    )
  }

  // Suspends and resumes run one after the other, never two at once.
  suspend(): Promise<void> {
    this._sleep = this._sleep.then(() => this.devices.suspend())
    return this._sleep
  }

  resume(): Promise<void> {
    this._sleep = this._sleep.then(() => this.devices.resume())
    return this._sleep
  }

  async destroy(): Promise<void> {
    for (const swarm of [...this._stops.keys()]) this._detach(swarm)
    this.hub?.close()
    await this.hub?.flushed()
    this.hub = null
    this.recorder?.close()
    await this.recorder?.flushed()
    this.recorder = null
    this.messenger.paths.off('update', this._onirc)
    await this.kept.flushed()
    return this.devices.destroy()
  }

  async _hub(): Promise<void> {
    const hub = new Hub(this.messenger, this.devices.feed, {
      profiles: this.profiles,
      feedKey: b4a.toString(this.devices.feed.key, 'hex')
    })
    this.hub = hub
    hub.on('done', (key: string, done: number) => {
      const device = this.devices.saved.devices.find((d) => d.swarm === key)
      if (device === undefined) return
      device.done = done
      this.emit('change')
    })
    hub.on('channel', (name: string, join: boolean) => this.emit('channel', name, join))
    hub.on('history', (from: string, fresh: number, history: Remote) => {
      this._renewed(from, fresh, history)
    })
    hub.on('place', (...args: unknown[]) => this.emit('place', ...args))
    hub.on('topic', (...args: unknown[]) => this.emit('topic', ...args))
    hub.on('link', (...args: unknown[]) => this.emit('link', ...args))
    this.recorder = new Recorder(this.messenger.paths, this.devices.history)
    this.messenger.paths.on('update', this._onirc)
    this._tellIrc()
    await hub.ready()
    await Promise.all(this.devices.saved.devices.map((device) => this._attach(device)))
  }

  // Follow a linked device: what it wants done here, and the IRC of one that
  // keeps it. Each on its own: one whose cores won't open, or that's off,
  // costs only that device.
  async _attach(device: Device): Promise<void> {
    // Linked while the ones saved were being followed.
    if (this._stops.has(device.swarm)) return
    this._stops.set(device.swarm, [])
    const key = device.history?.key
    try {
      await this._follow(device)
      if (!keepsIrc(device)) return
      if (device.forked === true) this._unreadable(device, new Error(FORKED), key)
      else await this._remote(device)
    } catch (err) {
      this._unreadable(device, err as Error, key)
    }
  }

  // Forgotten, or linked again: nothing more is read, done or sent.
  _detach(swarm: string): void {
    this._cut(swarm)
    for (const stop of this._stops.get(swarm) ?? []) stop()
    this._stops.delete(swarm)
    this._pushed.delete(swarm)
  }

  // Forgotten, linked again or not the hub any more, while its cores opened.
  _gone(device: Device): boolean {
    return this.hub === null || !this.devices.saved.devices.includes(device)
  }

  // Its history is read no more, and its IRC is no path of this one's.
  _cut(swarm: string): void {
    this._cuts.get(swarm)?.()
    this._cuts.delete(swarm)
  }

  // A linked device's cores can't be read: its history forked (it no longer
  // matches what this one already has, as when it lost the end of its data
  // and wrote again), or one failed to open. Its paths go, so nothing here
  // takes it as holding IRC on the strength of what it last said.
  // The first reason is the one said: closing a forked core fails what was
  // reading it too. Remembered, since a forked core opens again as if fine.
  // `key`: the history core it's about, as the device may have moved on to a
  // new one since (_renewed).
  _unreadable(device: Device, err: Error, key: string | undefined): void {
    if (this._gone(device)) return
    if (key !== device.history?.key || this._unreadables.has(device)) return
    this._unreadables.add(device)
    if (err.message === FORKED) device.forked = true
    this._cut(device.swarm)
    this.error =
      err.message === FORKED
        ? device.name +
          "'s history broke, a power cut perhaps: it starts new history by itself. If this stays, forget it and link it again"
        : "couldn't read " + device.name + ': ' + err.message
    this.emit('unreadable', device.name, err)
    this.emit('change')
  }

  // A linked device whose history forked or was cut short started a new core
  // and said so in its outbox: read that from the start, with nobody having
  // to link it again.
  async _renewed(from: string, fresh: number, history: Remote): Promise<void> {
    const device = this.devices.saved.devices.find((d) => d.swarm === from)
    // An older one, read again, is passed over.
    if (device === undefined || fresh <= (device.fresh ?? 0)) return
    // All at once, so what's saved never has the new count with an old core.
    const forked = this._unreadables.delete(device) || device.forked === true
    if (forked) this.error = null
    delete device.forked
    device.fresh = fresh
    const ref = { ...history, read: 0 }
    device.history = ref
    this.emit('renewed', device.name)
    this.emit('change')
    // What's still to read in the old core, unless it forked, before it's
    // let go: cut short, it holds all it had.
    const old = this.messenger.paths.get(remoteName(device)) as RemoteCarrier | null
    if (old !== null && !forked) {
      await Promise.race([
        old.update().catch(noop),
        new Promise((resolve) => setTimeout(resolve, 10_000))
      ])
    }
    // A newer core since, or forgotten: that's for whoever did it.
    if (device.history !== ref || this._gone(device)) return
    this._cut(from)
    this._remote(device).catch((err: Error) => this._unreadable(device, err, history.key))
  }

  // The IRC a linked device keeps, as a path of this one: its history read
  // from where it was left.
  async _remote(device: Device): Promise<void> {
    const ref = device.history!
    // Hypercore closes a forked core's sessions: nothing more comes from it.
    const history = await this.devices.remoteLog<Record>(ref, {
      onconflict: () => this._unreadable(device, new Error(FORKED), ref.key)
    })
    const asks = await this.devices.asksOf(device)
    // Forked as it opened, moved on to a new core, or opened already.
    if (this._gone(device) || this._unreadables.has(device)) return
    if (device.history !== ref || this._cuts.has(device.swarm)) return
    // It knows the phone by the key of the core it was given: that's who its
    // answers to the asks are for.
    const self = b4a.toString(this.devices.keep.key, 'hex')
    const remote = new RemoteCarrier(remoteName(device), 'irc', history, asks, {
      self,
      caps: this.messenger.ircCarrier.caps,
      start: ref.read,
      // Replicating with it now: what it last said of its IRC is current.
      reachable: () => history.peers.length > 0
    })
    const reach = () => remote.emit('update')
    ;(history as any).on('peer-add', reach)
    ;(history as any).on('peer-remove', reach)
    // Into the record of this core, never a newer one it moved on to.
    remote.on('read', (read: number) => {
      ref.read = read
      this.emit('change')
    })
    this.messenger.paths.add(remote)
    // Its push carrier, read for how waking this phone goes; not a path.
    const push = new RemoteCarrier('push via ' + device.name, 'push', history, asks, {
      self,
      caps: remote.caps,
      start: ref.read
    })
    push.on('update', () => this.emit('change'))
    this.pushes.set(device.name, push)
    this._cuts.set(device.swarm, () => {
      remote.close()
      push.close()
      ;(history as any).off('peer-add', reach)
      ;(history as any).off('peer-remove', reach)
      this.messenger.paths.remove(remote.name)
      this.pushes.delete(device.name)
    })
    // Not waited for: what's missing comes once the device can be reached,
    // which may be never.
    const unreadable = (err: Error) => this._unreadable(device, err, ref.key)
    remote.update().catch(unreadable)
    push.update().catch(unreadable)
  }

  // Whether this phone's own IRC is up, for the devices that keep it: they
  // connect only while it isn't.
  _tellIrc(): void {
    if (this.hub !== null && this.runsIrc()) this.kept.irc(this.messenger.ircCarrier.live())
  }

  // What a linked device wants done here: of one that keeps IRC, only to
  // say where its history is.
  async _follow(device: Device): Promise<void> {
    const outbox = await this.devices.outboxOf(device)
    if (this._gone(device)) return
    const keeper = keepsIrc(device)
    this._stops
      .get(device.swarm)!
      .push(this.hub!.follow(outbox, device.swarm, device.done, { keeper }))
  }

  // Linked, with the outbox not open yet: what's done here waits for it.
  _hold(): void {
    this.messenger.relay = (command: Command) => {
      this._waiting.push(command)
    }
  }

  // `catchUp`: on starting up already linked, rather than just linked, when
  // the hub has only now written its whole state.
  async _mirror(catchUp = false): Promise<void> {
    const link = this.devices.saved.hub!
    // Whether the phone is reachable: it's the only peer with its feed.
    const feed: any = this.devices.hubFeed
    const peers = () => {
      this.online = feed.peers.length > 0
      this.emit('change')
    }
    feed.on('peer-add', peers)
    feed.on('peer-remove', peers)
    const mirror = new Mirror(this.messenger, this.devices.hubFeed!, this.devices.outbox, {
      applied: link.applied
    })
    this.mirror = mirror
    for (const command of this._waiting.splice(0)) this.messenger.relay!(command)
    mirror.on('newer', () => {
      this.error = 'your phone runs a newer ekho: update this one'
      this.emit('change')
    })
    mirror.on('older', () => {
      this.error = 'your phone runs an older ekho: update it, so what you change here reaches it'
      this.emit('change')
    })
    mirror.on('synced', () => {
      link.synced = true
      this.emit('change')
    })
    mirror.on('around', (around: Around) => this.emit('around', around))
    mirror.on('where', (spots: unknown) => this.emit('where', spots))
    mirror.on('whois', (nick: string, info: unknown) => this.emit('whois', nick, info))
    mirror.on('profile', (key: string | null, profile: Profile) =>
      this.profiles?.mirror(key, profile)
    )
    mirror.on('applied', (applied: number) => {
      link.applied = applied
      this.emit('change')
    })
    await mirror.update()
    // Linked by an older ekho, or before the hub wrote its whole state on
    // linking: ask for it once.
    if (catchUp && !link.synced) mirror.sync()
  }
}

// The path a linked device's IRC is, here.
function remoteName(device: Device): string {
  return 'irc via ' + device.name
}

function noop() {}
