import EventEmitter from 'bare-events'
import type BitchatCarrier from 'anypath/bitchat'
import type { BitchatLink } from 'anypath/bitchat'
import type BitchatLinks from './bitchat-links.ts'
import type { Timers } from './link.ts'

const TICK = 1000
// What was last said, that we're leaving, needs a moment to go out.
const GOODBYE = 500
// How often it looks for two links that lead to the same phone.
const DOUBLES = 30

// Someone near with Bitchat, by the key they're reached at.
export interface Near {
  address: string
  name: string
  // Whether it's connected to us, and not heard through others.
  linked: boolean
}

// Bitchat close by while it's on: the connections, each given to the carrier,
// and the carrier's clock.
//
// Events: update, warning (error).
export default class BitchatNear extends EventEmitter {
  carrier: BitchatCarrier
  links: BitchatLinks
  active: boolean

  _timers: Timers
  _tick: unknown
  _ticks: number
  _leaving: unknown
  _dialed: Set<BitchatLink>

  constructor(carrier: BitchatCarrier, links: BitchatLinks, opts: { timers?: Timers } = {}) {
    super()
    this.carrier = carrier
    this.links = links
    this.active = false
    this._timers = opts.timers ?? {
      setTimeout: (fn, ms) => setTimeout(fn, ms),
      clearTimeout: (timer) => clearTimeout(timer as ReturnType<typeof setTimeout>)
    }
    this._tick = null
    this._ticks = 0
    this._leaving = null
    this._dialed = new Set()

    carrier.on('update', () => this.emit('update'))
    links.on('update', () => this.emit('update'))
    links.on('warning', (err) => this.emit('warning', err))
    links.on('link', (link: any) => this._add(link))
  }

  // `off`, `starting`, `on`, `waiting` for the phone's Bluetooth, or
  // `unsupported`.
  get state(): string {
    return this.active ? this.links.state : 'off'
  }

  // Throws if this device's Bluetooth can't be had.
  start(): void {
    if (this.active) return
    // Off a moment ago and still saying so.
    if (this._leaving !== null) this._left()
    this.links.start()
    this.active = true
    this.carrier.start()
    this._again()
  }

  stop(): void {
    if (!this.active) return
    this.active = false
    this._timers.clearTimeout(this._tick)
    this.carrier.stop()
    this._leaving = this._timers.setTimeout(() => this._left(), GOODBYE)
    this.emit('update')
  }

  away(on: boolean): void {
    this.links.away(on)
  }

  // Who's near now, those connected to us first.
  people(): Near[] {
    if (!this.active) return []
    return this.carrier
      .peers()
      .filter((p) => p.reach === 'now')
      .map((p) => ({ address: p.address, name: p.name ?? '', linked: p.detail?.linked === true }))
      .sort((a, b) => Number(b.linked) - Number(a.linked) || a.name.localeCompare(b.name))
  }

  _left(): void {
    this._timers.clearTimeout(this._leaving)
    this._leaving = null
    this.links.stop()
  }

  _add(link: BitchatLink): void {
    if (link.shared !== true) {
      this._dialed.add(link)
      link.on('close', () => this._dialed.delete(link))
    }
    this.carrier.add(link)
  }

  _again(): void {
    this._tick = this._timers.setTimeout(() => {
      this._again()
      this.carrier.tick()
      if (++this._ticks % DOUBLES === 0) this._double()
    }, TICK)
  }

  // Two of our few connections to one phone, as each can find the other: one
  // goes, only when there's no room left. Who's at the end of one is a hint.
  _double(): void {
    if (!this.links.full) return
    const known = new Set<string>()
    for (const link of this._dialed) {
      const who = this.carrier.whose(link)
      if (who === null) continue
      if (known.has(who)) return this.links.drop(link as never)
      known.add(who)
    }
  }
}
