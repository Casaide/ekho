import EventEmitter from 'bare-events'
import Devices, { keepsIrc } from './devices.ts'
import type { Device, Past, Remote, Saved } from './devices.ts'
import recover from './recover.ts'
import Hub from './hub.ts'
import Keep from './keep.ts'
import type { Around, Entry } from './hub.ts'
import Live from './live.ts'
import type { Hello } from './live.ts'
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

// What undoes following one device: while it's in `_stops`, still followed.
type Stops = (() => void)[]

// How long a history a device started afresh from may take to bring the next
// line, with the device there, before it's given up on.
const STUCK = 30_000

// How long a phone told to be live may be connected without saying so.
const SILENT = 15_000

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
// (device), as the hub, when a device that runs IRC itself links; connected (conn,
// key), for each connection to the hub or a device that shows chats; forgot
// (device), as the hub, when one is forgotten; unreadable
// (name, error), recovered (count), once messages the chats had lost are back;
// and renewed (name), as the hub, when a linked device's
// history can't be read, and when it started a new one.
//
// Linked devices are told what the hub shows over a live connection to each
// (lib/live.ts), kept nowhere. Nothing is written that nobody reads: the feed
// only while a device is linked whose ekho is too old for that, and no history
// of this device's own.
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
  // Live connections (lib/live.ts), the last opened last; and as a linked
  // device, the one followed.
  _lives: Set<Live>
  _live: Live | null
  _copying: Promise<void>
  _save: (lasting: boolean) => boolean
  _sleep: Promise<void>
  _pushed: Map<string, string>
  _carried: Map<string, string | null>
  // Undoes what following each linked device set up, by its swarm key.
  _stops: Map<string, Stops>
  // As a linked device, before its outbox is open: what was done here, to
  // ask of the phone once it is.
  _waiting: Command[]
  // The histories of linked devices open here.
  _histories: Set<any>
  _onirc: () => void

  constructor(
    messenger: Messenger,
    dir: string,
    saved: Saved | null,
    // `save`: at once; `lasting`, on the disk for good, even if the battery goes.
    opts: {
      name?: string
      bootstrap?: unknown[]
      save?: (lasting: boolean) => boolean
    } = {}
  ) {
    super()
    this.messenger = messenger
    this._save = opts.save ?? (() => true)
    this.devices = new Devices(dir, saved, {
      bootstrap: opts.bootstrap,
      save: () => this._save(true)
    })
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
    this._lives = new Set()
    this._live = null
    this._copying = Promise.resolve()
    this._sleep = Promise.resolve()
    this._pushed = new Map()
    this._carried = new Map()
    this._stops = new Map()
    this._waiting = []
    this._histories = new Set()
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
      } else if (device.live === true) {
        // Told all of it once it says hello.
      } else if (this.hub?.feed === null) {
        this._open(this.hub).catch((err) => this.devices.emit('warning', err))
      } else {
        // It starts from the whole state, whatever the feed held before.
        this.hub?.snapshot()
      }
    })
    this.devices.on('connection', (conn: any) => this._connected(conn))
    this.devices.on('renewed', (device: Device) => {
      if (this.hub === null) return
      this.error = null
      this._detach(device.swarm)
      this._attach(device)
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
    // Its chats are the phone's: nothing of a feed of its own is missing.
    if (this.linked) this.devices.recovered()
    this._tidy()
    if (this.linked) await this._mirror(true)
    else await this._hub()
    this._recover().catch((err) => this.devices.emit('warning', err))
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
      // Those of the devices linked to this one before.
      const phone = this.devices.saved.hub!.swarm
      for (const live of this._lives) if (live.key !== phone) live.close()
      this.messenger.paths.off('update', this._onirc)
      this.devices.recovered()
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
    this.mirror?.listen(null)
    this.mirror?.close()
    this.mirror = null
    this._live = null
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
    // Nobody reads the feed any more. Told live, it still had its key.
    if (!keepsIrc(device) && !this.devices.read) this._drop()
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

  // As the hub: have every linked device that stays on carry this phone's
  // connections, each by a secret of its own, or none do. Said when it changed. `ever`: whether one
  // may have been given before, in an earlier run, that has to be taken back.
  carry(secret: ((device: string) => string) | null, ever = false): void {
    if (this.hub === null) return
    for (const device of this.devices.saved.devices) {
      if (!keepsIrc(device)) continue
      const said = secret === null ? null : secret(device.swarm)
      const last = this._carried.get(device.swarm)
      if (last === said || (last === undefined && said === null && !ever)) continue
      this._carried.set(device.swarm, said)
      this.kept.relay(device.swarm, said)
    }
  }

  // What each of them carries by.
  carriers(): string[] {
    return this.devices.saved.devices.flatMap((d) => this._carried.get(d.swarm) ?? [])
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
    this.mirror?.listen(null)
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
  }

  // A feed and a history nobody reads, as an ekho before this one wrote for
  // every device, linked or not.
  _tidy(): void {
    if (!this.devices.read && this.devices.feed.length > 0) this.devices.freshFeed()
    if (this.devices.history.length > 0) this.devices.freshHistory()
    this._clear()
  }

  // Once, take back what the chats lost and the feed still has. That feed is
  // deleted only when it's done and saved.
  async _recover(): Promise<void> {
    const feed = this.devices.unread()
    if (feed === null) return
    await feed.ready()
    const back = await recover(feed, this.messenger, () => this.hub !== null)
    // Linked to another meanwhile, or closing.
    if (back === null) return
    this.devices.recovered()
    if (back > 0) this.emit('recovered', back)
    await this.devices.sweep()
  }

  // The last device that read the feed is gone, or told live now: the feed goes
  // too, once what was on its way there is written.
  _drop(): void {
    const written = this.hub?.flushed()
    this.hub?.shut()
    this.devices.freshFeed()
    Promise.resolve(written)
      .catch(noop)
      .then(() => this._clear())
  }

  // Delete what nobody reads: copies of a hub's feed only once what the chats
  // here are missing is out of them, and saved.
  _clear(): void {
    const failed = (err: unknown): void => {
      this.devices.emit('warning', err)
    }
    this._copying = this._copying
      .then(() => this._copied())
      .catch(failed)
      .then(() => this.devices.sweep())
  }

  async _copied(): Promise<void> {
    for (const copy of [...(this.devices.saved.copies ?? [])]) {
      const wanted = () => {
        const { hub, copies } = this.devices.saved
        // Linked to another by now: these are other chats.
        return copies?.includes(copy) === true && (hub === null || hub.key === copy.key)
      }
      if (wanted()) await recover(await this.devices.copy(copy), this.messenger, wanted)
      // Linked again meanwhile, and read once more.
      if (this.devices.saved.copies?.includes(copy) !== true) continue
      if (this._save(true)) this.devices.copied(copy)
    }
  }

  async _hub(): Promise<void> {
    const hub = new Hub(this.messenger, null, {
      profiles: this.profiles,
      numbers: this.devices.saved,
      save: (lasting) => this._save(lasting),
      stored: () => this.devices.stored()
    })
    this.hub = hub
    hub.on('done', (key: string, done: number) => {
      const device = this.devices.saved.devices.find((d) => d.swarm === key)
      if (device === undefined) return
      device.done = done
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
    this._carried.delete(swarm)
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
            "'s history was damaged, so it starts again. if this stays, forget it and link it again"
          : name + ' lost some data. forget it and link it again'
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
    const remote = new RemoteCarrier(remoteName(device), 'irc', history as never, asks, {
      ...options,
      // Replicating with it now: what it last said of its IRC is current.
      reachable: () => history.peers.length > 0
    })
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
      history as never,
      asks,
      options
    )
    push.on('update', () => this.emit('change'))
    this.pushes.set(device.name, push)
    stops.unshift(() => {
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
    const remote = new RemoteCarrier(remoteName(device), 'irc', history as never, asks, {
      self: b4a.toString(this.devices.keep.key, 'hex'),
      caps: this.messenger.ircCarrier.caps,
      start: past.read,
      reachable: () => false
    })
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
    this._histories.add(history)
    history.once('close', () => this._histories.delete(history))
    this._letGo(device, stops, history)
    return history
  }

  // About how many bytes are here for linked devices: what's written for them,
  // or a copy of what one of them wrote.
  held(): number {
    const { hubFeed, feed, read } = this.devices
    let bytes = 0
    if (hubFeed !== null) bytes += hubFeed.byteLength
    if (read) bytes += (feed as any).byteLength
    for (const history of this._histories) bytes += history.byteLength
    return bytes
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

  // A connection to a linked device, or to the hub: a live one on it, if it's
  // to a device that shows chats. One that keeps IRC never gets any.
  _connected(conn: any): void {
    const key = b4a.toString(conn.remotePublicKey, 'hex')
    const { hub, devices } = this.devices.saved
    const device = devices.find((d) => d.swarm === key)
    if (conn.destroyed) return
    if (hub !== null ? hub.swarm !== key : device === undefined || keepsIrc(device)) return

    this.emit('connected', conn, key)
    if (hub !== null) this._withHub(new Live(conn, key), conn)
    // It opens it, once it knows it's linked: on the connection it was linked
    // over that's after this.
    else Live.await(conn, () => this._withDevice(conn, key))
  }

  // As the hub: whether that's a linked device that shows chats.
  shows(key: string): boolean {
    const device = this.devices.saved.devices.find((d) => d.swarm === key)
    return device !== undefined && !keepsIrc(device)
  }

  _withDevice(conn: any, key: string): void {
    const { hub } = this
    const device = this.devices.saved.devices.find((d) => d.swarm === key)
    if (device === undefined || keepsIrc(device)) return
    const live = new Live(conn, key)
    this._lives.add(live)
    live.on('close', () => {
      this._lives.delete(live)
      hub?.bye(live.key, live)
    })
    live.on('hello', (hello: Hello) => {
      // Hub no more, or another device by that key.
      const linked = this.devices.saved.devices.find((d) => d.swarm === key)
      if (linked !== undefined) this.hub?.hello(key, live, hello, linked.done)
    })
    live.on('behind', () => this.hub?.retell(live.key))
    live.on('have', () => {
      const device = this.devices.saved.devices.find((d) => d.swarm === live.key)
      if (device === undefined || device.live === true) return
      device.live = true
      this.emit('change')
      if (!this.devices.read) this._drop()
    })
  }

  _withHub(live: Live, conn: any): void {
    this._lives.add(live)
    const silent = setTimeout(() => {
      if (this.devices.saved.hub?.live !== true) return
      this.error = 'update ekho on your phone, or link this device again'
      this.emit('change')
    }, SILENT)
    live.on('open', () => {
      clearTimeout(silent)
      this._listen(live)
    })
    conn.once('close', () => clearTimeout(silent))
    live.on('close', () => {
      this._lives.delete(live)
      if (this._live === live) this._listen([...this._lives].findLast((l) => l.opened) ?? null)
    })
    live.on('state', (state: Entry) => this.mirror?.hear(live, state))
    live.on('entry', (entry: Entry) => this.mirror?.hear(live, entry))
  }

  // Follow this connection to the hub, the last one opened, and tell it so.
  _listen(live: Live | null): void {
    const { mirror } = this
    // Followed once there's something to follow it.
    if (mirror === null) return
    this._live = live
    mirror.listen(live)
    this._tellOnline()
    if (live === null) return
    mirror
      .flushed()
      .then(() => mirror.start())
      .then((start) => {
        if (this._live !== live) return
        const profiles: { [key: string]: number } = {}
        for (const { key, profile } of this.profiles?.all() ?? []) profiles[key ?? ''] = profile.v
        live.hello({
          outbox: this.devices.outbox.length,
          start,
          key: b4a.toString(this.devices.outbox.key, 'hex'),
          ...this.devices.saved.told,
          profiles
        })
      })
      .catch(noop)
  }

  // Whether the phone is reachable: told over a live connection, or it's the
  // only peer with its feed.
  _tellOnline(): void {
    this.online = this._live !== null || (this.devices.hubFeed?.peers.length ?? 0) > 0
    this.emit('change')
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
    const feed: any = this.devices.hubFeed
    feed?.on('peer-add', () => this._tellOnline())
    feed?.on('peer-remove', () => this._tellOnline())
    const mirror = new Mirror(this.messenger, feed, this.devices.outbox, {
      applied: link.applied,
      synced: link.synced,
      chats: link.chats
    })
    this.mirror = mirror
    for (const command of this._waiting.splice(0)) this.messenger.relay!(command)
    mirror.on('newer', () => {
      this.error = 'update ekho on this device to match your phone'
      this.emit('change')
    })
    mirror.on('older', () => {
      this.error = 'update ekho on your phone, so what you change here reaches it'
      this.emit('change')
    })
    mirror.on('taken', (chats: string | null) => this._taken(link, chats))
    mirror.on('told', (chats: string, since: number) => {
      this.devices.saved.told = { chats, since }
    })
    mirror.on('others', () => {
      this.error =
        'your phone lost its chats. the ones here are kept. to follow it again, link this device again'
      this.emit('change')
    })
    mirror.on('synced', () => {
      link.synced = true
      this.emit('change')
    })
    mirror.on('around', (around: Around) => this.emit('around', around))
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
    this._listen([...this._lives].findLast((l) => l.opened) ?? null)
    await mirror.update()
    // Linked by an older ekho, or before the hub wrote its whole state on
    // linking: ask for it once.
    if (catchUp && !link.synced && !link.live) mirror.sync()
  }

  // A whole state from the hub was applied: it's told once that's saved, as it
  // may delete its feed then.
  _taken(link: NonNullable<Saved['hub']>, chats: string | null): void {
    this.error = null
    link.chats = chats
    const first = link.live !== true
    if (first) this.devices.leaveCopy()
    if (!this._save(first)) return
    this._live?.have()
    if (first) this._clear()
  }
}

// The path a linked device's IRC is, here.
function remoteName(device: Device): string {
  return 'irc via ' + device.name
}

function noop() {}
