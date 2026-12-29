import EventEmitter from 'bare-events'
import { CHARACTERISTIC, SERVICE } from 'anypath/bitchat'
import type { Timers } from './link.ts'

type Bluetooth = typeof import('bare-bluetooth')

// Android gives an app 5 scan starts in 30 seconds, for all of its Bluetooth:
// the radio's and ble-swarm's each take one every 15. It drops one past that
// without a word, so this starts over too, only seldom.
const AGAIN = 40_000
// Never two starts closer than this, whatever made it stop.
const APART = 30_000
// An advert that was refused is tried again.
const ADVERTISE = 2 * 60_000
// Off screen: a look now and then, as it's found by others all the while.
const LOOK = 15_000
const REST = 2 * 60_000

// Phones we connect to ourselves. As many again may connect to us.
const MOST = 3
const DIALING = 15_000
const SENDING = 5000
// A phone that couldn't be connected to is left alone for a while, longer
// each time.
const LEAVE = 30_000
const LEAVE_MOST = 10 * 60_000
// One that was lost may be back in a moment.
const BACK = 5000
const MOST_LEFT = 200
// One that takes nothing sent to it, too.
const DEAF = 2
const DEAF_FOR = 60_000

const MTU = 517
// What everyone who connected to us takes, near enough all of them asking for
// the most Android gives; nothing says what each settled on.
const MAX = 509

interface Dial {
  id: string
  found: any
  peripheral: any
  link: Dialed | null
  timer: unknown
}

// Connections to phones with Bitchat, both ways round, for anypath's
// BitchatCarrier: phones we find and connect to, and those that find us.
// ekho's own connections to contacts' phones are apart (ble-swarm).
//
// Events: link (a BitchatLink, to be added to the carrier; it says itself
// when it closes), update, warning (error).
export default class BitchatLinks extends EventEmitter {
  // `off`, `starting`, `on`, `waiting` while the phone's Bluetooth is
  // switched off, or `unsupported`.
  state: string
  // Whether others can find us: some phones can't be found by two things at
  // once, and then only those we find are talked to.
  found: boolean
  // Being found was refused, and it's tried again.
  refused: boolean

  _bluetooth: Bluetooth
  _timers: Timers
  _now: () => number
  _central: any
  _server: any
  _characteristic: any
  _dials: Map<string, Dial>
  _shared: Shared | null
  _left: Map<string, { until: number; times: number }>
  _scanning: boolean
  // When it last started, for the pace.
  _scanned: number
  // The phone's Bluetooth went off since these were made.
  _worn: boolean
  _advert: unknown
  _renewing: unknown
  _away: boolean
  _timer: unknown

  constructor(bluetooth: Bluetooth, opts: { timers?: Timers; now?: () => number } = {}) {
    super()
    this.state = 'off'
    this.found = false
    this.refused = false
    this._bluetooth = bluetooth
    this._timers = opts.timers ?? {
      setTimeout: (fn, ms) => setTimeout(fn, ms),
      clearTimeout: (timer) => clearTimeout(timer as ReturnType<typeof setTimeout>)
    }
    this._now = opts.now ?? Date.now
    this._central = null
    this._server = null
    this._characteristic = null
    this._dials = new Map()
    this._shared = null
    this._left = new Map()
    this._scanning = false
    this._scanned = -Infinity
    this._worn = false
    this._advert = null
    this._renewing = null
    this._away = false
    this._timer = null
  }

  // How many phones it's connected to, either way round.
  get count(): number {
    const dialed = [...this._dials.values()].filter((d) => d.link !== null).length
    return dialed + (this._shared?.phones.size ?? 0)
  }

  // No room to connect to another ourselves.
  get full(): boolean {
    return this._dials.size >= MOST
  }

  // Throws if this device's Bluetooth can't be had: nothing is left started.
  start(): void {
    if (this.state !== 'off') return
    this.state = 'starting'
    try {
      this._listen()
      this._look()
    } catch (err) {
      this.stop()
      throw err
    }
  }

  stop(): void {
    if (this.state === 'off') return
    this.state = 'off'
    this._down()
    this._timers.clearTimeout(this._renewing)
    this._destroy()
    this.emit('update')
  }

  away(on: boolean): void {
    if (this._away === on) return
    this._away = on
    this._rest()
    this._scan()
  }

  // Close one of ours that leads nowhere new, so another can be tried.
  drop(link: EventEmitter): void {
    for (const dial of this._dials.values()) if (dial.link === link) this._hangUp(dial, LEAVE_MOST)
  }

  _destroy(): void {
    for (const end of [this._central, this._server]) {
      try {
        end?.destroy()
      } catch (err) {
        this.emit('warning', err)
      }
    }
    this._central = null
    this._server = null
    this._worn = false
  }

  // Bluetooth is back. Those made before it went seem to work, but what we send
  // to phones that connect to us is lost: made anew, once their event is over.
  _renew(): void {
    this._timers.clearTimeout(this._renewing)
    this._renewing = this._timers.setTimeout(() => {
      this._destroy()
      try {
        this._listen()
        this._look()
      } catch (err) {
        this._destroy()
        this._set('unsupported')
        this.emit('warning', err)
      }
    }, 0)
  }

  _set(state: string): void {
    this.state = state
    this.emit('update')
  }

  // Everything that was up is gone, the phone's Bluetooth or ours off.
  _down(): void {
    this._rest()
    this._timers.clearTimeout(this._timer)
    this._timers.clearTimeout(this._advert)
    for (const dial of [...this._dials.values()]) this._hangUp(dial)
    this._shared?.closed()
    this._shared = null
    this._characteristic = null
    this.found = false
    this.refused = false
    this._left.clear()
  }

  // Finding them.

  _look(): void {
    const central = new this._bluetooth.Central() as any
    this._central = central
    central.on('stateChange', (state: string) => {
      if (this._central !== central) return
      if (state === 'poweredOn') {
        if (this._worn) return this._renew()
        this._set('on')
        this._scan()
      } else if (state === 'unsupported') {
        this._set('unsupported')
      } else {
        if (this.state === 'on') this._worn = true
        this.state = 'waiting'
        this._down()
        this.emit('update')
      }
    })
    central.on('discover', (found: any) => this._ondiscover(found))
    central.on('connect', (peripheral: any) => this._onconnect(peripheral))
    central.on('disconnect', (peripheral: any) => {
      const dial = peripheral === null ? undefined : this._dials.get(peripheral.id)
      if (dial !== undefined) this._hangUp(dial)
    })
    // One that couldn't be reached or was lost comes as an error, saying whose.
    central.on('error', (err: Error & { id?: string }) => {
      const dial = err.id === undefined ? undefined : this._dials.get(err.id)
      if (dial !== undefined) return this._hangUp(dial)
      this.emit('warning', err)
    })
  }

  _room(): boolean {
    return this._dials.size < MOST && ![...this._dials.values()].some((d) => d.link === null)
  }

  // Looks while there's room for another, all the time on screen and now and
  // then off it.
  _scan(): void {
    if (this.state !== 'on' || this._scanning || this._dials.size >= MOST) return
    this._timers.clearTimeout(this._timer)
    const wait = this._scanned + APART - this._now()
    if (wait > 0) {
      this._timer = this._timers.setTimeout(() => this._scan(), wait)
      return
    }
    this._scanned = this._now()
    const { Central } = this._bluetooth as any
    try {
      this._central.startScan([SERVICE], {
        scanMode: this._away ? Central.SCAN_MODE_LOW_POWER : Central.SCAN_MODE_BALANCED
      })
    } catch (err) {
      // Bluetooth is going off, or Android won't: tried again below.
      this.emit('warning', err)
    }
    this._scanning = true
    this._timer = this._timers.setTimeout(
      () => {
        this._rest()
        if (!this._away) return this._scan()
        this._timer = this._timers.setTimeout(() => this._scan(), REST)
      },
      this._away ? LOOK : AGAIN
    )
  }

  _rest(): void {
    if (!this._scanning) return
    this._scanning = false
    try {
      this._central?.stopScan()
    } catch {
      // Gone with the phone's Bluetooth.
    }
  }

  _ondiscover(found: any): void {
    if (this.state !== 'on' || !this._room() || this._dials.has(found.id)) return
    // Connected already, by them.
    if (this._shared?.phones.has(found.id)) return
    if ((this._left.get(found.id)?.until ?? 0) > this._now()) return

    const dial: Dial = { id: found.id, found, peripheral: null, link: null, timer: null }
    this._dials.set(found.id, dial)
    dial.timer = this._timers.setTimeout(() => this._hangUp(dial), DIALING)
    try {
      this._central.connect(found)
    } catch (err) {
      this.emit('warning', err)
      this._hangUp(dial)
    }
  }

  _onconnect(peripheral: any): void {
    const dial = this._dials.get(peripheral.id)
    if (dial === undefined || dial.peripheral !== null) return
    dial.peripheral = peripheral
    let max = 20
    let characteristic: any = null
    const gone = () => this._hangUp(dial)
    const step = (fn: () => void) => {
      try {
        fn()
      } catch {
        gone()
      }
    }

    peripheral.on('disconnect', gone)
    peripheral.on('error', (err: Error & { code?: string }) => {
      // Smaller pieces, then; and what a link was sending, it hears itself.
      if (err.code === 'MTU_CHANGE_FAILED') return step(() => peripheral.discoverServices())
      if (dial.link === null || err.code === 'DISCONNECT') return gone()
      dial.link.failed(err)
    })
    peripheral.on('mtuChanged', (mtu: number) => {
      const first = max === 20
      max = Math.min(mtu - 3, 512)
      if (first && dial.link === null) step(() => peripheral.discoverServices())
    })
    // Android gives every service there is, whatever was asked for.
    peripheral.on('servicesDiscover', (services: any[]) => {
      const service = services.find((s) => same(s.uuid, SERVICE))
      if (service === undefined) return gone()
      step(() => peripheral.discoverCharacteristics(service))
    })
    peripheral.on('characteristicsDiscover', (_: any, found: any[]) => {
      characteristic = found.find((c) => same(c.uuid, CHARACTERISTIC)) ?? characteristic
      if (characteristic === null) return gone()
      step(() => peripheral.subscribe(characteristic))
    })
    peripheral.on('notifyState', (_: any, on: boolean) => {
      if (!on || dial.link !== null) return
      this._timers.clearTimeout(dial.timer)
      this._left.delete(dial.id)
      dial.link = new Dialed(peripheral, characteristic, max, this._timers)
      dial.link.once('stuck', gone)
      this.emit('link', dial.link)
      if (this._dials.size >= MOST) this._rest()
      this.emit('update')
    })
    peripheral.on('notify', (_: any, data: Uint8Array) => dial.link?.emit('data', data))

    step(() => peripheral.requestMtu(MTU))
  }

  _hangUp(dial: Dial, leave?: number): void {
    if (!this._dials.delete(dial.id)) return
    this._timers.clearTimeout(dial.timer)
    try {
      this._central?.disconnect(dial.peripheral ?? dial.found)
    } catch {
      // Gone already.
    }
    const times = dial.link === null ? (this._left.get(dial.id)?.times ?? 0) + 1 : 0
    const wait = times === 0 ? BACK : Math.min(LEAVE * 2 ** (times - 1), LEAVE_MOST)
    const until = this._now() + (leave ?? wait)
    this._left.delete(dial.id)
    this._left.set(dial.id, { until, times })
    if (this._left.size > MOST_LEFT) this._left.delete(this._left.keys().next().value!)
    dial.link?.closed()
    this._scan()
    this.emit('update')
  }

  // Being found.

  _listen(): void {
    const server = new this._bluetooth.Server() as any
    this._server = server
    const { ATT_SUCCESS } = this._bluetooth.Server as any
    server.on('stateChange', (state: string) => {
      if (this._server !== server || state !== 'poweredOn') return
      const { Characteristic, Service } = this._bluetooth as any
      this._characteristic = new Characteristic(CHARACTERISTIC, {
        read: true,
        write: true,
        writeWithoutResponse: true,
        notify: true
      })
      try {
        server.addService(new Service(SERVICE, [this._characteristic]))
      } catch (err) {
        this.emit('warning', err)
      }
    })
    server.on('serviceAdd', () => this._advertise(server))
    server.on('error', (err: Error & { code?: string }) => {
      if (err.code === 'ADVERTISE_FAILED') this._unfound(server)
      this.emit('warning', err)
    })
    // Asked just before Bluetooth went off, there's nobody to answer any more,
    // and it throws.
    const answer = (request: any, value?: Uint8Array) => {
      try {
        server.respondToRequest(request, ATT_SUCCESS, value)
      } catch (err) {
        this.emit('warning', err)
      }
    }
    server.on('readRequest', (request: any) => {
      answer(request, new Uint8Array(0))
    })
    server.on('writeRequest', (requests: any[]) => {
      for (const request of requests) {
        if (request.responseNeeded !== false) answer(request)
        if (request.data) this._shared?.emit('data', request.data)
      }
    })
    // Anything near may connect to the phone; only these are Bitchat's.
    server.on('subscribe', (phone: string) => this._onsubscribe(phone))
    server.on('unsubscribe', (phone: string) => this._ongone(phone))
    server.on('disconnected', (phone: string) => this._ongone(phone))
    server.on('notifySent', (phone: string, status: number) => this._shared?.sent(phone, status))
  }

  _advertise(server: any): void {
    if (this._server !== server) return
    try {
      server.stopAdvertising()
      // Refused, it says so itself, at once or later.
      this.found = true
      this.refused = false
      server.startAdvertising({ serviceUUIDs: [SERVICE] })
      this.emit('update')
    } catch (err) {
      this._unfound(server)
      this.emit('warning', err)
    }
  }

  // Something else may have the phone's last place for an advert now.
  _unfound(server: any): void {
    if (this._server !== server) return
    this.found = false
    this.refused = true
    this._timers.clearTimeout(this._advert)
    this._advert = this._timers.setTimeout(() => this._advertise(server), ADVERTISE)
    this.emit('update')
  }

  _onsubscribe(phone: string): void {
    if (this._characteristic === null) return
    if (this._shared !== null) {
      this._shared.phones.set(phone, { waits: null, missed: 0, until: 0 })
      this._shared.emit('joined')
    } else {
      this._shared = new Shared(this._server, this._characteristic, this._timers, this._now)
      this._shared.phones.set(phone, { waits: null, missed: 0, until: 0 })
      this.emit('link', this._shared)
    }
    this.emit('update')
  }

  _ongone(phone: string): void {
    const shared = this._shared
    if (shared === null || !shared.gone(phone)) return
    if (shared.phones.size === 0) {
      this._shared = null
      shared.closed()
    }
    this.emit('update')
  }
}

// A phone we connected to.
class Dialed extends EventEmitter {
  max: number
  _peripheral: any
  _characteristic: any
  _timers: Timers
  _failed: ((err: Error) => void) | null

  constructor(peripheral: any, characteristic: any, max: number, timers: Timers) {
    super()
    this.max = max
    this._peripheral = peripheral
    this._characteristic = characteristic
    this._timers = timers
    this._failed = null
  }

  // Done once the other phone says it has it; one at a time, as it's asked.
  send(bytes: Uint8Array): Promise<void> {
    return new Promise((resolve, reject) => {
      const end = (err: Error | null) => {
        this._failed = null
        this._timers.clearTimeout(timer)
        this._peripheral.off('write', written)
        if (err === null) resolve()
        else reject(err)
      }
      const written = () => end(null)
      const timer = this._timers.setTimeout(() => {
        end(new Error('no answer'))
        // Nothing more can be sent on it either.
        this.emit('stuck')
      }, SENDING)
      this._failed = end
      this._peripheral.on('write', written)
      try {
        this._peripheral.write(this._characteristic, bytes, true)
      } catch (err) {
        end(err as Error)
      }
    })
  }

  failed(err: Error): void {
    this._failed?.(err)
  }

  closed(): void {
    this._failed?.(new Error('closed'))
    this.emit('close')
  }
}

interface Phone {
  // Told when the one on its way to it has gone.
  waits: ((went: boolean) => void) | null
  missed: number
  until: number
}

// Every phone that connected to us, as one link: Android doesn't say which of
// them wrote something.
class Shared extends EventEmitter {
  readonly shared = true
  readonly max = MAX
  phones: Map<string, Phone>
  _server: any
  _characteristic: any
  _timers: Timers
  _now: () => number

  constructor(server: any, characteristic: any, timers: Timers, now: () => number) {
    super()
    this.phones = new Map()
    this._server = server
    this._characteristic = characteristic
    this._timers = timers
    this._now = now
  }

  // Done once it has gone to each. One that takes nothing is passed over for a
  // while, so it can't hold up the others.
  async send(bytes: Uint8Array): Promise<void> {
    const now = this._now()
    const to = [...this.phones].filter(([, phone]) => phone.until <= now)
    const went = await Promise.all(to.map(([id, phone]) => this._send(id, phone, bytes)))
    if (!went.includes(true)) throw new Error('nobody took it')
  }

  _send(id: string, phone: Phone, bytes: Uint8Array): Promise<boolean> {
    return new Promise((resolve) => {
      const end = (went: boolean) => {
        this._timers.clearTimeout(timer)
        phone.waits = null
        phone.missed = went ? 0 : phone.missed + 1
        if (phone.missed >= DEAF) phone.until = this._now() + DEAF_FOR
        resolve(went)
      }
      const timer = this._timers.setTimeout(() => end(false), SENDING)
      phone.waits = end
      try {
        if (!this._server.notifyCharacteristicChanged(id, this._characteristic, false, bytes)) {
          end(false)
        }
      } catch {
        end(false)
      }
    })
  }

  sent(id: string, status: number): void {
    this.phones.get(id)?.waits?.(status === 0)
  }

  gone(id: string): boolean {
    const phone = this.phones.get(id)
    if (phone === undefined) return false
    this.phones.delete(id)
    phone.waits?.(false)
    return true
  }

  closed(): void {
    for (const id of [...this.phones.keys()]) this.gone(id)
    this.emit('close')
  }
}

function same(a: string, b: string): boolean {
  return a.toLowerCase() === b.toLowerCase()
}
