import EventEmitter from 'bare-events'
import fs from 'bare-fs'
import path from 'bare-path'
import b4a from 'b4a'
import Irc from './irc.ts'
import Turn from './turn.ts'
import Link, { FatalError } from './link.ts'
import Devices from './devices.ts'
import type { Saved } from './devices.ts'
import Keeping from './keeping.ts'
import type { KeepSetup } from './keeping.ts'
import AnyPath from 'anypath'
import IrcCarrier from 'anypath/irc'
import { Recorder } from 'anypath/history'
import type { Ask } from 'anypath/history'
import Wakes from './wakes.ts'
import type { PushSetup, WakesState } from './wakes.ts'
import type { Post } from 'anypath/push'
import Relay from './relay.ts'

// What's kept between runs, in `keeper.json`.
interface State {
  link: Saved | null
  applied: number
  setup: KeepSetup | null
  // Whether the phone's own IRC was up, when last heard.
  phone?: boolean
  // How to wake the phone, and the wake-ups still owed it.
  push?: PushSetup | null
  // What it carries the phone's connections by.
  relay?: string | null
  wakes?: WakesState | null
  // How long its history was last written to: shorter on opening, it lost
  // the end (a power cut before the SD card had it), and writing on would
  // fork it from the copy the phone already has.
  written?: number
}

// Open the socket an IRC client runs over: TLS or TCP in keeper.ts, a fake in
// tests.
export type Dial = (setup: KeepSetup) => { stream: unknown; destroy: () => void }

// ekho as an always-on device (keeper.ts): linked to the phone like any
// other device, it runs IRC with the login the phone sends, and records what
// its paths do into its own history core, which the phone replicates. The
// phone gives it that and no more: not what's said on its other paths, nor
// any way to have the phone do things. Whichever holds the nick hears IRC, so
// this one only connects while the phone's own IRC isn't up, never takes the
// nick from it, and sends what the phone asks while it holds it. No screen, no
// Messenger.
//
// It also wakes the phone when ekho there is closed: each message recorded
// here that should notify the phone goes to it as a push (lib/wakes.ts),
// through the push app the phone registered with, if the phone asked.
//
// And it carries the phone's connections to its contacts where their networks
// can't connect, once the phone gives it what for (lib/relay.ts).
//
// Events: log (text), for a terminal; irc (state), as the IRC link changes;
// renewed, when its own history forked or lost its end and it made new
// cores, told the phone, to be opened by starting again.
export default class AlwaysOn extends EventEmitter {
  dir: string
  name: string
  devices: Devices
  keeping: Keeping | null
  irc: Link<Irc>
  // Whose turn the nick is: this one connects only while the phone's isn't
  // up, after a moment to hear from it (lib/turn.ts).
  turn: Turn
  paths: AnyPath
  carrier: IrcCarrier
  recorder: Recorder | null
  wakes: Wakes | null
  relay: Relay | null
  _relays: boolean
  // The client of the attempt under way or connected, for tests.
  client: Irc | null

  _dial: Dial
  _post: Post
  _state: State
  // Once its history forked or lost its end: new cores wait for the next run.
  renewed: boolean
  // Saving `written` soon, not on every line.
  _writing: ReturnType<typeof setTimeout> | null

  constructor(
    dir: string,
    dial: Dial,
    opts: {
      name?: string
      bootstrap?: unknown[]
      retry?: number[]
      grace?: number
      again?: number
      // How to POST a push: fetch in keeper.ts, a fake in tests. Without
      // one, the phone is never woken.
      post?: Post
      // Whether it may carry the phone's connections.
      relay?: boolean
    } = {}
  ) {
    super()
    this.dir = dir
    this.name = opts.name ?? 'always-on'
    this._dial = dial
    this._post = opts.post ?? (() => Promise.resolve({ status: 503, headers: { get: () => null } }))

    fs.mkdirSync(dir, { recursive: true })
    const file = path.join(dir, 'keeper.json')
    this.renewed = false
    this._writing = null
    this._state = fs.existsSync(file)
      ? JSON.parse(b4a.toString(fs.readFileSync(file)))
      : { link: null, applied: 0, setup: null }

    this.devices = new Devices(path.join(dir, 'p2p'), this._state.link, {
      bootstrap: opts.bootstrap
    })
    this.keeping = null
    this.client = null
    this.carrier = new IrcCarrier()
    this.paths = new AnyPath([this.carrier])
    this.recorder = null
    this.wakes = null
    this.relay = null
    this._relays = opts.relay ?? true
    this.irc = new Link('irc', (detail) => this._open(detail), {
      retry: opts.retry ?? [0, 5_000, 15_000, 60_000]
    })
    // The phone may always hold the nick, so always give it the moment.
    // Waits as lib/turn.ts says: long after a restart, short after a drop.
    this.turn = new Turn(this.irc, {
      elsewhere: () => this.phoneUp(),
      others: () => true,
      grace: opts.grace,
      again: opts.again
    })

    this.devices.on('change', () => this._save())
    this.devices.on('warning', (err: any) => this.emit('log', 'network: ' + err.message))
    this._watch()
    this.irc.on('change', () => {
      this.emit('log', 'irc: ' + this.irc.state + (this.irc.detail ? ' · ' + this.irc.detail : ''))
      this.emit('irc', this.irc.state)
    })
  }

  get linked(): boolean {
    return this.devices.saved.hub !== null
  }

  // Start: link with `code` (as parse() gives it) if not linked yet, then
  // keep IRC as the phone says. Rejects if not linked and no code is given,
  // or the phone doesn't answer.
  // A code while linked links again, as after the phone forgot it; the link
  // it has stays until that's done.
  async ready(code: string | null = null): Promise<void> {
    await this.devices.ready()
    if (code !== null || !this.linked) {
      if (code === null) throw new Error('not linked yet: give a code from the phone')
      this.emit('log', 'linking…')
      await this.devices.join(code, this.name, { keeps: ['irc'] })
      // What a phone said over a link before this one is over with it.
      this._state = {
        link: this.devices.saved,
        applied: 0,
        setup: null
      }
      this._saveNow()
      this._watch()
      this.emit('log', 'linked to the phone as ' + this.name)
    }

    if (this.devices.history.length < (this._state.written ?? 0)) {
      return this._renew(
        this.devices.history.length,
        'this device lost the end of its saved messages, a power cut perhaps, so it starts new ones rather than write over what the phone has'
      )
    }
    await this._history()
    // Forked as it started: whatever comes next is for the next run.
    if (this.renewed) return
    const keeping = new Keeping(this.devices.hubFeed!, this.devices.keyPair, {
      applied: this._state.applied,
      setup: this._state.setup,
      push: this._state.push ?? null,
      relay: this._state.relay,
      irc: this._state.phone
    })
    this.keeping = keeping
    if (this.renewed) return
    const { hubFeed } = this.devices
    hubFeed.on('peer-add', () => this.turn.update())
    hubFeed.on('peer-remove', () => this.turn.update())
    keeping.on('irc', (on: any) => {
      this._state.phone = on
      this._save()
      this.turn.update()
    })
    keeping.on('applied', (applied: number) => {
      this._state.applied = applied
      this._save()
    })
    keeping.on('setup', (setup: KeepSetup) => this._follow(setup))
    keeping.on('push', (setup: PushSetup | null) => this._push(setup))
    keeping.on('relay', (secret: string | null) => this._carry(secret))
    this._follow(keeping.setup)
    this._push(keeping.push)
    if (this._state.relay !== undefined) this._carry(keeping.relay)
    await keeping.update()
  }

  // Whether the phone's own IRC is up: it last said so, and can be reached
  // now to have said otherwise.
  phoneUp(): boolean {
    return this.keeping?.irc === true && this.devices.hubFeed.peers.length > 0
  }

  // Nothing it hears from here on starts IRC again or is written down.
  async destroy(): Promise<void> {
    if (this._writing !== null) this._saveNow()
    this._stop()
    await this.relay?.close()
    // A forked core fails what was still being written to it.
    await this.recorder?.flushed().catch(noop)
    await this.devices.destroy()
  }

  // The history this device writes, new with each link.
  _watch(): void {
    const { history } = this.devices
    // It no longer matches the copy the phone has (this device lost the end
    // of it, a power cut say, and wrote on): Hypercore closes it, so nothing
    // more can be recorded. Listened for from the start, as it's found the
    // moment the phone replicates.
    history.on('conflict', () => {
      if (history === this.devices.history) this._forked()
    })
    // How far it wrote, saved within seconds: a power cut that takes more
    // than that from the store is seen on opening, and the rest as a fork.
    history.on('append', () => {
      if (this.renewed || history !== this.devices.history) return
      this._state.written = history.length
      this._save()
    })
  }

  _stop(): void {
    this.keeping?.removeAllListeners()
    this.keeping = null
    this.wakes?.close()
    void this.relay?.close()
    this.turn.want(false)
    this.recorder?.close()
  }

  // Holding IRC with nowhere to record it would keep the phone off IRC and
  // lose every line, so IRC stops, nothing more is taken from the phone, and
  // it starts afresh with new cores.
  _forked(): void {
    this._renew(
      0,
      "this device's saved messages forked from the phone's copy, so it can't record any more"
    )
  }

  // A new core, opened next run, which tells the phone as they connect:
  // nobody needs to do anything. Saved before anything else, so a crash now
  // still starts on it. `readable`: how much of the old one the phone can
  // still read.
  _renew(readable: number, why: string): void {
    if (this.renewed) return
    this.renewed = true
    this._stop()
    // What was being written as it forked fails: nothing to do about it.
    this.recorder?.flushed().catch(noop)
    this.irc.stop()
    // What was owed, read and written is of the old one.
    this._state.wakes = null
    this._state.written = 0
    this.devices.renew(readable)
    this._saveNow()
    this.emit('log', 'history: ' + why + '; new history next run')
    this.emit('renewed')
  }

  // What this device's IRC does, into its history core, and the sends the
  // phone asks, done here.
  async _history(): Promise<void> {
    const hub = this.devices.saved.hub!
    const wakes = new Wakes(this.devices.history, this._post, {
      core: b4a.toString(this.devices.history.key, 'hex').slice(0, 16),
      state: this._state.wakes ?? null
    })
    this.wakes = wakes
    wakes.on('change', (state: WakesState) => {
      this._state.wakes = state
      this._save()
    })
    // Its state goes into history with the others', where the phone reads
    // how its push is going.
    this.paths.add(wakes as never)
    this.recorder = new Recorder(this.paths, this.devices.history)
    // How to wake the phone, as last saved, before anything is read: what's
    // owed from the last run goes out as soon as it can.
    wakes.set('phone', 'phone', this._state.push ?? null)
    wakes.update()
    if (hub.asks === undefined) return
    const asks = await this.devices.remoteLog<Ask>(hub.asks)
    this.recorder.on('done', (_key: string, done: number) => {
      hub.asks!.done = done
      this._save()
    })
    this.recorder.follow(asks, hub.key, hub.asks.done)
  }

  // How the phone said to wake it, or not to.
  _push(setup: PushSetup | null): void {
    this._state.push = setup
    this._save()
    this.wakes?.set('phone', 'phone', setup)
    this.emit('log', setup === null ? 'push: off' : 'push: waking the phone through its push app')
  }

  // What to carry the phone's connections by, or null for none.
  _carry(secret: string | null): void {
    this._state.relay = secret
    this._save()
    if (!this._relays || (secret === null && this.relay === null)) return
    if (this.relay === null) {
      this.relay = new Relay(this.devices.dht)
      this.relay.on('listening', () => this.emit('log', 'relay: on'))
      this.relay.on('warning', (err: any) => this.emit('log', 'relay: ' + err.message))
      this.relay.on('carrying', (n) => this.emit('log', 'relay: carrying ' + n))
    }
    void this.relay.set(secret)
    if (secret === null) this.emit('log', 'relay: off')
  }

  // What the phone said to connect with: start over with it, or stop.
  _follow(setup: KeepSetup | null): void {
    this._state.setup = setup
    this._save()
    this.irc.stop()
    this.turn.want(setup?.on === true)
    if (setup?.on !== true) this.emit('log', 'irc: off until the phone turns it on')
  }

  _open(detail: (text: string) => void): Promise<Irc> {
    const setup = this.keeping!.setup!
    const socket = this._dial(setup)
    const current = new Irc(socket.stream as never, {
      nick: setup.nick,
      password: setup.password || null,
      channels: setup.channels,
      realname: setup.realname,
      // The nick held is most likely the phone's: never take it over.
      reclaim: () => false
    })
    this.client = current
    this.emit('log', 'irc: connecting to ' + setup.server.host + ' as ' + setup.nick)
    detail('connecting to ' + setup.server.host)
    this.carrier.attach(current)

    return new Promise((resolve, reject) => {
      const give = (err: Error) => {
        current.quit()
        socket.destroy()
        reject(err)
      }
      current.on('error', (err: Error & { code?: string }) => {
        this.emit('log', 'irc: ' + err.message)
        if (current.ready) return
        if (err.code === 'LOGIN_FAILED') return give(new FatalError('wrong nick or password'))
        give(err)
      })
      current.once('close', () => {
        if (!current.ready) reject(new Error('the server closed the connection'))
      })
      current.once('ready', () => {
        this.emit('log', 'irc: on as ' + current.nick)
        current.list()
        resolve(current)
      })
      current.connect()
    })
  }

  // Whole or not at all, and on the card before going on: a power cut
  // mid-write would leave a file that can't be read, and nothing could start.
  // Within seconds, not on every line: each save waits for the SD card.
  _save(): void {
    if (this._writing !== null) return
    this._writing = setTimeout(() => this._saveNow(), 2000)
  }

  _saveNow(): void {
    if (this._writing !== null) clearTimeout(this._writing)
    this._writing = null
    this._state.link = this.devices.saved
    const file = path.join(this.dir, 'keeper.json')
    const fd = fs.openSync(file + '.tmp', 'w')
    fs.writeSync(fd, JSON.stringify(this._state))
    fs.fsyncSync(fd)
    fs.closeSync(fd)
    fs.renameSync(file + '.tmp', file)
    // The rename itself is on the card only once its folder is.
    const dir = fs.openSync(this.dir, 'r')
    fs.fsyncSync(dir)
    fs.closeSync(dir)
  }
}

function noop(): void {}
