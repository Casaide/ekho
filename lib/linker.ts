import EventEmitter from 'bare-events'
import Devices, { keepsIrc } from './devices.ts'
import type { Cleared, Device, Past, Remote, Saved } from './devices.ts'
import Hub from './hub.ts'
import Keep from './keep.ts'
import type { Around } from './hub.ts'
import Mirror from './mirror.ts'
import type Messenger from './messenger.ts'
import type { LinkState } from './ui/linking.ts'
import { RemoteCarrier } from 'anypath/history'
import type { Record } from 'anypath/history'
import b4a from 'b4a'
import type { KeepSetup } from './keeping.ts'
import type { Command } from './types.ts'
import type { PushSetup, PushState } from './wakes.ts'
import type Profiles from './profiles.ts'
import type { Profile } from './profiles.ts'

// How much the feed grows before it starts anew, in bytes.
const MOST = 16 * 1024 * 1024

const SETTLED = 10 * 60_000

// Fewer entries read of a history aren't worth clearing.
const TRIM_LEAST = 1000

// What undoes following one device: while it's in `_stops`, still followed.
type Stops = (() => void)[]

// How long a history a device started afresh from may take to bring the next
// line, with the device there, before it's given up on.
const STUCK = 30_000

// What Hypercore's closing a forked core is told as.
const FORKED = 'forked'

// Linking devices, as the app uses it: the P2P side (Devices), with this
// device either the hub, writing its feed and doing what linked devices ask,
// or linked, mirroring a hub's feed.
//
// Events: change, when the state shown or what's saved changed; role (role),
// when this device becomes linked or stops being; joined, on becoming
// linked, before anything from the phone is applied; around (around), as linked,
// with what the hub sees; channel (name, join), as the hub, when a linked
// device joins or leaves an IRC channel; place (cell, follow, name), topic
// (url, follow) and link (channel, cell, link), as the hub, when a linked
// device follows a place or topic or links a place into a channel; runner
// (device), as the hub, when a device that runs IRC itself links; forgot
// (device), as the hub, when one is forgotten; unreadable
// (name, error) and renewed (name), as the hub, when a linked device's
// history can't be read, and when it started a new one.
//
// Nothing is written that nobody reads: the feed only while a device that reads
// it is linked, and no history of this device's own.
//
// History (anypath's): as the hub, each linked device that keeps IRC is a path of
// its own here (`irc via pi`), read from its history core as replication
// brings it, and sending through it by an asks core made for it.
export default class Linker extends EventEmitter {
  messenger: Messenger
  devices: Devices
  name: string
  hub: Hub | null
  mirror: Mirror | null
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
  // How much the feed grows before it starts anew, in bytes.
  most: number
  // How long after a device has read past a start what's before may go.
  settled: number
  _restarting: boolean
  // The history followed of each device that keeps IRC, by its swarm key.
  _histories: Map<string, { core: any; ref: Cleared; carriers: RemoteCarrier[] }>
  // Undoes what following each linked device set up, by its swarm key.
  _stops: Map<string, Stops>
  // As a linked device, before its outbox is open: what was done here, to
  // ask of the phone once it is.
  _waiting: Command[]
  _onirc: () => void

  constructor(
    messenger: Messenger,
    dir: string,
    saved: Saved | null,
    opts: {
      name?: string
      bootstrap?: unknown[]
      save?: () => boolean
      most?: number
      settled?: number
    } = {}
  ) {
    super()
    this.messenger = messenger
    this.devices = new Devices(dir, saved, { bootstrap: opts.bootstrap, save: opts.save })
    this.name = opts.name ?? 'device'
    this.hub = null
    this.mirror = null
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
    this.most = opts.most ?? MOST
    this.settled = opts.settled ?? SETTLED
    this._restarting = false
    this._histories = new Map()
    this._stops = new Map()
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
      if (keepsIrc(device)) {
        this.emit('runner', device)
      } else if (this.hub?.feed === null) {
        this._open(this.hub).catch((err) => this.devices.emit('warning', err))
      } else {
        // It starts from the whole state, whatever the feed held before.
        this.hub?.snapshot()
      }
    })
    this.devices.on('renewed', (device: Device) => {
      if (this.hub === null) return
      this.error = null
      this._detach(device.swarm)
      this._attach(device)
      this.devices.sweep()
      this.emit('renewed', device.name)
      this.emit('change')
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
    this._tidy()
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
      const { hub } = this
      this.hub = null
      hub?.close()
      await hub?.flushed().catch(noop)
      this.messenger.paths.off('update', this._onirc)
      this._tidy()
      for (const swarm of [...this._stops.keys()]) this._detach(swarm)
      this.emit('joined')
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
    this.devices.sweep()
    await this._hub()
    this.emit('role', 'alone')
  }

  forget(name: string): void {
    const device = this.devices.saved.devices.find((d) => d.name === name)
    if (device === undefined) return
    this.error = null
    this.devices.forget(device)
    this._detach(device.swarm)
    // Nobody reads the feed any more.
    if (!keepsIrc(device) && !this.devices.read) this._drop()
    else this.devices.sweep()
    // It still has all it was told, such as where to wake this phone.
    if (keepsIrc(device)) this.emit('forgot', device)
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
      if (state === undefined || !order.includes(state)) continue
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

  // Suspends and resumes run one after the other, never two at once. One that
  // fails doesn't stop the next.
  suspend(): Promise<void> {
    return this._next(() => this.devices.suspend())
  }

  resume(): Promise<void> {
    return this._next(() => this.devices.resume())
  }

  _next(turn: () => Promise<void>): Promise<void> {
    const done = this._sleep.then(turn)
    this._sleep = done.catch(noop)
    return done
  }

  async destroy(): Promise<void> {
    for (const swarm of [...this._stops.keys()]) this._detach(swarm)
    this.hub?.close()
    await this.hub?.flushed()
    this.hub = null
    this.messenger.paths.off('update', this._onirc)
    await this.kept.flushed()
    return this.devices.destroy()
  }

  // Have the hub write the feed, for the devices that read it.
  async _open(hub: Hub): Promise<void> {
    const { feed } = this.devices
    await feed.ready()
    // Forgotten again meanwhile.
    if (feed !== this.devices.feed) return
    await hub.open(feed, b4a.toString(feed.key, 'hex'))
    const grown = () => this._grown(hub, feed)
    ;(feed as any).on('append', grown)
    grown()
  }

  // The feed grows with all that's said and heard. Every so often it starts
  // anew with the whole state, and what's before goes. Not
  // while a device that reads it hasn't come that far: Hypercore clears what
  // proves the feed's length with it, so one behind could never catch up. Nor just after
  // it has, as one that loses power then may lose the end of what it read.
  _grown(hub: Hub, feed: any): void {
    if (this._restarting || hub !== this.hub || feed !== this.devices.feed) return
    const { bytes, size, cleared } = this.devices.saved.feedFrom ?? {
      bytes: 0,
      size: 0,
      cleared: 0
    }
    const old = hub.start > cleared
    if (!old && feed.byteLength - bytes < Math.max(this.most, 4 * size)) return
    if (!this._past(hub.start)) return
    this._restarting = true
    const done = old ? this._clear(hub.start) : this._restart(hub, feed)
    done.catch((err) => this.devices.emit('warning', err)).finally(() => (this._restarting = false))
  }

  // Whether every device that reads the feed has been past there a while.
  _past(start: number): boolean {
    const now = Date.now()
    return this._readers().every((d) => {
      // One too old to say.
      if (d.starts === undefined || d.starts < start) return false
      return start === 0 || Math.abs(now - (d.startsAt ?? 0)) >= this.settled
    })
  }

  async _clear(start: number): Promise<void> {
    await this.devices.trimFeed(start)
    await this.devices.sweep()
  }

  async _restart(hub: Hub, feed: any): Promise<void> {
    const { saved } = this.devices
    await hub.flushed()
    const before = feed.byteLength
    await hub.restart()
    if (feed !== this.devices.feed) return
    const size = feed.byteLength - before
    saved.feedFrom = { cleared: 0, ...saved.feedFrom, bytes: feed.byteLength, size }
    this.emit('change')
  }

  // About how many bytes are kept here for linked devices to read, or of theirs,
  // and one whose ekho is too old for that to be cleared.
  held(): { bytes: number; old: string | null } {
    const { saved, feed, hubFeed } = this.devices
    const readers = this._readers()
    let bytes = 0
    if (hubFeed !== null) bytes += hubFeed.byteLength - (saved.hub?.freed ?? 0)
    if (readers.length > 0) bytes += (feed as any).byteLength - (saved.feedFrom?.freed ?? 0)
    for (const { core, ref } of this._histories.values()) {
      bytes += core.byteLength - (ref.freed ?? 0)
    }
    return { bytes, old: readers.find((d) => d.starts === undefined)?.name ?? null }
  }

  _readers(): Device[] {
    return this.devices.saved.devices.filter((d) => !keepsIrc(d))
  }

  // What's been read of the history of devices that keep IRC, gone here and,
  // once told, there: but for what they last said of their carriers, read again
  // at each start.
  async trim(): Promise<void> {
    for (const swarm of [...this._histories.keys()]) {
      await this._trim(swarm).catch((err) => this.devices.emit('warning', err))
    }
    await this.devices.sweep()
  }

  async _trim(swarm: string): Promise<void> {
    const { core, ref, carriers } = this._histories.get(swarm)!
    const read = Math.min(...carriers.map((c) => c.read))
    const from = ref.from ?? 0
    if (read - from < TRIM_LEAST) return
    const left = new Set(carriers.map((c) => c.network))
    const said = { ...ref.said }
    for (let i = read - 1; left.size > 0 && i >= from; i--) {
      const record = await core.get(i, { wait: false }).catch(() => null)
      if (record?.type === 'carrier' && left.delete(record.via)) said[record.via] = i
    }
    ref.said = said
    // The last one read stays: Hypercore checks what's on its way against it.
    if (!(await this.devices.trim(core, ref, read - 1, Object.values(said)))) return
    // The time before's: should this phone lose power, and the end of what it
    // read, it must still find that there.
    if (from > 0) this.kept.read(swarm, b4a.toString(core.key, 'hex'), from)
  }

  // A feed and a history nobody reads, as an ekho before this one wrote for
  // every device, linked or not.
  _tidy(): void {
    if (!this.devices.read && this.devices.feed.length > 0) this.devices.freshFeed()
    if (this.devices.history.length > 0) this.devices.freshHistory()
    this.devices.sweep()
  }

  // The last device that read the feed is gone: the feed goes too, once what
  // was on its way there is written.
  _drop(): void {
    const written = this.hub?.flushed()
    this.hub?.shut()
    this.devices.freshFeed()
    Promise.resolve(written)
      .catch(noop)
      .then(() => this.devices.sweep())
  }

  async _hub(): Promise<void> {
    const hub = new Hub(this.messenger, null, { profiles: this.profiles })
    this.hub = hub
    hub.on('done', (key: string, done: number) => {
      const device = this.devices.saved.devices.find((d) => d.swarm === key)
      if (device === undefined) return
      device.done = done
      this.emit('change')
    })
    hub.on('start', (key: any, at: any) => {
      const device = this.devices.saved.devices.find((d) => d.swarm === key)
      if (device === undefined || !(at >= (device.starts ?? 0))) return
      if (at === device.starts) return
      device.starts = at
      device.startsAt = Date.now()
      this.emit('change')
    })
    hub.on('channel', (name: string, join: boolean) => this.emit('channel', name, join))
    hub.on('place', (...args: unknown[]) => this.emit('place', ...args))
    hub.on('topic', (...args: unknown[]) => this.emit('topic', ...args))
    hub.on('link', (...args: unknown[]) => this.emit('link', ...args))
    this.messenger.paths.on('update', this._onirc)
    this._tellIrc()
    if (this.devices.read) await this._open(hub)
    else await hub.ready()
    await Promise.all(this.devices.saved.devices.map((device) => this._attach(device)))
  }

  // Follow a linked device: the IRC of one that keeps it, or what any other
  // wants done here. Never what one that keeps IRC wants: it may be someone
  // else's, and could write to anyone as you. Each on its own: one whose
  // cores won't open, or that's off, costs only that device.
  async _attach(device: Device): Promise<void> {
    // Linked while the ones saved were being followed.
    if (this._stops.has(device.swarm)) return
    const stops: Stops = []
    this._stops.set(device.swarm, stops)
    const unreadable = (err: Error) => this._unreadable(device, stops, err)
    if (device.forked === true) return unreadable(new Error(FORKED))
    try {
      if (!keepsIrc(device)) return await this._follow(device, stops, unreadable)
      const remote = this._remote(device, stops, unreadable)
      // What it started afresh from can only be read once it's there, which
      // nothing waits for.
      if (device.past === undefined || device.past.length === 0) await remote
      else remote.catch(unreadable)
    } catch (err) {
      unreadable(err as Error)
    }
  }

  // Forgotten, linked again or started afresh: nothing more is read, done or
  // sent.
  _detach(swarm: string): void {
    for (const stop of this._stops.get(swarm) ?? []) stop()
    this._stops.delete(swarm)
    this._pushed.delete(swarm)
  }

  // A linked device's cores can't be read: its history forked (it no longer
  // matches what this one already has, as when it lost the end of its data
  // and wrote again), or one failed to open. It's followed no more, so nothing
  // here takes it as holding IRC on the strength of what it last said. A fork
  // is remembered, since a forked core opens again as if fine.
  _unreadable(device: Device, stops: Stops, err: Error): void {
    // Only the first reason, and none for what it was followed by before.
    if (this._stops.get(device.swarm) !== stops) return
    if (err.message === FORKED) device.forked = true
    this._detach(device.swarm)
    const { name } = device
    this.error =
      err.message !== FORKED
        ? "couldn't read " + name + ': ' + err.message
        : keepsIrc(device)
          ? name +
            "'s history broke, a power cut perhaps: it starts new history by itself. If this stays, forget it and link it again"
          : name + ' lost some of its data: forget it and link it again'
    this.emit('unreadable', device.name, err)
    this.emit('change')
  }

  // The IRC a linked device keeps, as a path of this one: its history read
  // from where it was left, after what's left of any it started afresh from.
  async _remote(device: Device, stops: Stops, onerror: (err: Error) => void): Promise<void> {
    const gone = () => this._stops.get(device.swarm) !== stops
    while (device.past !== undefined && device.past.length > 0) {
      const [past] = device.past
      await this._finish(device, past, stops)
      if (gone()) return
      device.past = device.past.filter((p) => p !== past)
      this.devices.leaveTheirs([past.key])
      this.devices.sweep()
      this.emit('change')
    }

    const ref = device.history!
    const history = await this._history(device, ref, stops, () => onerror(new Error(FORKED)))
    if (gone()) return
    const asks = await this.devices.asksOf(device)
    if (gone()) return
    const options = {
      // It knows the phone by the key of the core it was given: that's who
      // its answers to the asks are for.
      self: b4a.toString(this.devices.keep.key, 'hex'),
      caps: this.messenger.ircCarrier.caps,
      start: ref.read
    }
    const remote = new RemoteCarrier(
      remoteName(device),
      'irc',
      sinceSaid(history, ref, 'irc') as never,
      asks,
      {
        ...options,
        // Replicating with it now: what it last said of its IRC is current.
        reachable: () => history.peers.length > 0
      }
    )
    const reach = () => remote.emit('update')
    history.on('peer-add', reach)
    history.on('peer-remove', reach)
    remote.on('read', (read: number) => {
      ref.read = read
      this.emit('change')
    })
    this.messenger.paths.add(remote)
    // Its push carrier, read for how waking this phone goes; not a path.
    const push = new RemoteCarrier(
      'push via ' + device.name,
      'push',
      sinceSaid(history, ref, 'push') as never,
      asks,
      options
    )
    push.on('update', () => this.emit('change'))
    this.pushes.set(device.name, push)
    this._histories.set(device.swarm, { core: history, ref, carriers: [remote, push] })
    stops.unshift(() => {
      this._histories.delete(device.swarm)
      remote.close()
      push.close()
      this.messenger.paths.remove(remote.name)
      this.pushes.delete(device.name)
    })
    // Not waited for: what's missing comes once the device can be reached,
    // which may be never.
    remote.update().catch(onerror)
    push.update().catch(onerror)
  }

  // Read what's left of a history the device started afresh from. It's a path
  // meanwhile, for its lines, but no way out. Resolves once read, or given up
  // on: nothing comes though the device is there, or it forked too.
  async _finish(device: Device, past: Past, stops: Stops): Promise<void> {
    let done = () => {}
    const over = new Promise<void>((resolve) => (done = resolve))
    const history = await this._history(device, past, stops, done)
    const asks = await this.devices.asksOf(device)
    if (this._stops.get(device.swarm) !== stops) return
    const remote = new RemoteCarrier(
      remoteName(device),
      'irc',
      sinceSaid(history, past, 'irc') as never,
      asks,
      {
        self: b4a.toString(this.devices.keep.key, 'hex'),
        caps: this.messenger.ircCarrier.caps,
        start: past.read,
        reachable: () => false
      }
    )
    let stuck: ReturnType<typeof setTimeout> | null = null
    const wait = () => {
      if (stuck !== null) clearTimeout(stuck)
      stuck = history.peers.length > 0 ? setTimeout(done, STUCK) : null
    }
    history.on('peer-add', wait)
    history.on('peer-remove', wait)
    remote.on('read', (read: number) => {
      past.read = read
      this.emit('change')
      if (read >= past.length) return done()
      wait()
    })
    const stop = () => {
      if (stuck !== null) clearTimeout(stuck)
      history.off('peer-add', wait)
      history.off('peer-remove', wait)
      remote.close()
      this.messenger.paths.remove(remote.name)
      done()
    }
    this.messenger.paths.add(remote)
    stops.unshift(stop)
    wait()
    remote.update().catch(done)
    await over
    stop()
  }

  // A device's history core, let go of with the device. Hypercore closes a
  // forked core's sessions: nothing more comes from it.
  async _history(device: Device, ref: Remote, stops: Stops, onconflict: () => void): Promise<any> {
    const history: any = await this.devices.remoteLog<Record>(ref, { onconflict })
    this._letGo(device, stops, history)
    return history
  }

  // Whether this phone's own IRC is up, for the devices that keep it: they
  // connect only while it isn't.
  _tellIrc(): void {
    if (this.hub !== null && this.runsIrc()) this.kept.irc(this.messenger.ircCarrier.live())
  }

  // Close a core with what follows its device: at once if that's over by the
  // time it opened.
  _letGo(device: Device, stops: Stops, core: any): void {
    const close = () => core.close().catch(noop)
    if (this._stops.get(device.swarm) === stops) stops.push(close)
    else close()
  }

  // What a linked device wants done here.
  async _follow(device: Device, stops: Stops, onerror: (err: Error) => void): Promise<void> {
    const onconflict = () => onerror(new Error(FORKED))
    const outbox: any = await this.devices.outboxOf(device, { onconflict })
    this._letGo(device, stops, outbox)
    if (this._stops.get(device.swarm) !== stops) return
    stops.unshift(this.hub!.follow(outbox, device.swarm, device.done, onerror))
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
      applied: link.applied,
      start: link.start,
      drops: link.drops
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
    mirror.on('around', (around: any) => {
      link.drops = around.drops === true
      this.emit('around', around)
    })
    mirror.on('where', (spots: unknown) => this.emit('where', spots))
    mirror.on('release', (event: unknown) => this.emit('release', event))
    mirror.on('whois', (nick: string, info: unknown) => this.emit('whois', nick, info))
    mirror.on('profile', (key: string | null, profile: Profile) =>
      this.profiles?.mirror(key, profile)
    )
    mirror.on('applied', (applied: number) => {
      link.applied = applied
      this.emit('change')
    })
    mirror.on('start', (at: any) => {
      link.start = at
      this.messenger.relay!({ type: 'start', at })
      this.devices
        .trim(this.devices.hubFeed, link, at)
        .then(() => this.devices.sweep())
        .catch((err) => this.devices.emit('warning', err))
    })
    // Said on every start: a phone on an older ekho passed it over.
    if (link.start !== undefined || catchUp) {
      link.start ??= 0
      this.messenger.relay!({ type: 'start', at: link.start })
    }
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

// A history as a carrier here reads it: before what's gone, only where the
// carrier last spoke of itself, which is all it looks for there.
function sinceSaid(core: any, ref: Cleared, network: string): object {
  return {
    get length() {
      return core.length
    },
    on: (event: string, listener: () => void) => core.on(event, listener),
    off: (event: string, listener: () => void) => core.off(event, listener),
    get(index: number) {
      if (index >= (ref.from ?? 0)) return core.get(index)
      const at = ref.said?.[network]
      return at === undefined ? Promise.resolve(null) : core.get(at)
    }
  }
}

function noop() {}
