import EventEmitter from 'bare-events'

// Says when connections are worth checking: at once when this device changes
// network, and now and then. A socket's own timers count only time awake, so on
// a phone that sleeps in short stretches, too short for lib/slept.ts, one that
// dropped with no word could go unnoticed for long.
//
// Events: moved, on another network or back on one; due (why), then too.
export default class Checks extends EventEmitter {
  every: number
  most: number
  last: number
  _network: () => string
  _on: string
  _timer: ReturnType<typeof setInterval> | null

  // `network`: what this device is on now, in any words that change with it.
  // `most`: how long they go unchecked, in milliseconds.
  constructor(network: () => string, opts: { every?: number; most?: number; now?: number } = {}) {
    super()
    this.every = opts.every ?? 5_000
    this.most = opts.most ?? 5 * 60_000
    this.last = opts.now ?? Date.now()
    this._network = network
    this._on = network()
    this._timer = null
  }

  start(): void {
    this._timer = setInterval(() => this.tick(Date.now()), this.every)
  }

  tick(now: number): void {
    const on = this._network()
    const moved = on !== this._on
    this._on = on
    if (!moved && Math.abs(now - this.last) < this.most) return
    this.last = now
    if (moved) this.emit('moved')
    this.emit('due', moved ? 'a change of network' : 'a while')
  }
}
