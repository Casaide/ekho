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
import { Recorder, RemoteCarrier } from 'anypath/history'
import type { Ask, Record } from 'anypath/history'

// What's kept between runs, in `keeper.json`.
interface State {
  link: Saved | null
  applied: number
  setup: KeepSetup | null
}

// Open the socket an IRC client runs over: TLS or TCP in keeper.ts, a fake in
// tests.
export type Dial = (setup: KeepSetup) => { stream: unknown; destroy: () => void }

// ekho as an always-on device (keeper.ts): linked to the phone like any
// other device, it runs IRC with the login the phone sends, and records what
// its paths do into its own history core, which the phone replicates. No
// device is special: whichever holds the nick hears IRC, so this one only
// connects while the phone's own IRC isn't up, never takes the nick from it,
// and sends what the phone asks while it holds it. No screen, no Messenger.
//
// Events: log (text), for a terminal; irc (state), as the IRC link changes.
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
  // The phone's IRC, from its history core.
  phone: RemoteCarrier | null
  // The client of the attempt under way or connected, for tests.
  client: Irc | null

  _dial: Dial
  _state: State

  constructor(
    dir: string,
    dial: Dial,
    opts: {
      name?: string
      bootstrap?: unknown[]
      retry?: number[]
      grace?: number
      again?: number
    } = {}
  ) {
    super()
    this.dir = dir
    this.name = opts.name ?? 'always-on'
    this._dial = dial

    fs.mkdirSync(dir, { recursive: true })
    const file = path.join(dir, 'keeper.json')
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
    this.phone = null
    this.irc = new Link('irc', (detail) => this._open(detail), {
      retry: opts.retry ?? [0, 5_000, 15_000, 60_000]
    })
    // The phone may always hold the nick, so always give it the moment.
    // Waits as lib/turn.ts says: long after a restart, short after a drop.
    this.turn = new Turn(this.irc, {
      elsewhere: () => this.phone?.live() === true,
      others: () => true,
      grace: opts.grace,
      again: opts.again
    })

    this.devices.on('change', () => this._save())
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
  async ready(code: string | null = null): Promise<void> {
    await this.devices.ready()
    if (!this.linked) {
      if (code === null) throw new Error('not linked yet: give a code from the phone')
      this.emit('log', 'linking…')
      await this.devices.join(code, this.name, { keeps: ['irc'] })
      this.emit('log', 'linked to the phone as ' + this.name)
    }

    const self = b4a.toString(this.devices.swarm.keyPair.publicKey, 'hex')
    await this._history(self)
    const keeping = new Keeping(this.devices.hubFeed!, self, {
      applied: this._state.applied,
      setup: this._state.setup
    })
    this.keeping = keeping
    keeping.on('applied', (applied: number) => {
      this._state.applied = applied
      this._save()
    })
    keeping.on('setup', (setup: KeepSetup) => this._follow(setup))
    this._follow(keeping.setup)
    await keeping.update()
  }

  // Nothing it hears from here on starts IRC again or is written down.
  async destroy(): Promise<void> {
    this.keeping?.removeAllListeners()
    this.keeping = null
    this.phone?.removeAllListeners('update')
    this.turn.want(false)
    this.recorder?.close()
    await this.recorder?.flushed()
    await this.devices.destroy()
  }

  // What this device's IRC does, into its history core; the phone's, from
  // its; and the sends the phone asks, done here.
  async _history(self: string): Promise<void> {
    const hub = this.devices.saved.hub!
    this.recorder = new Recorder(this.paths, this.devices.history)
    if (hub.history === undefined || hub.asks === undefined) return
    const history = await this.devices.remoteLog<Record>(hub.history)
    const asks = await this.devices.remoteLog<Ask>(hub.asks)
    const phone = new RemoteCarrier('irc via phone', 'irc', history, this.devices.asks, {
      self,
      caps: this.carrier.caps,
      start: hub.history.read,
      reachable: () => history.peers.length > 0
    })
    this.phone = phone
    const reach = () => phone.emit('update')
    ;(history as any).on('peer-add', reach)
    ;(history as any).on('peer-remove', reach)
    phone.on('read', (read: number) => {
      hub.history!.read = read
      this._save()
    })
    phone.on('update', () => this.turn.update())
    this.recorder.on('done', (_key: string, done: number) => {
      hub.asks!.done = done
      this._save()
    })
    this.recorder.follow(asks, hub.key, hub.asks.done)
    await phone.update()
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

  _save(): void {
    this._state.link = this.devices.saved
    fs.writeFileSync(path.join(this.dir, 'keeper.json'), JSON.stringify(this._state))
  }
}
