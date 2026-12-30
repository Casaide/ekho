import EventEmitter from 'bare-events'

// Says when connections are worth checking while the phone is awake: one can
// drop with no word then too, as when it changes network or a router forgets
// it, and nothing would notice. Asleep, no timer runs: lib/slept.ts has that.
//
// Events: due (why).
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
    if (!moved && now - this.last < this.most) return
    this.last = now
    this.emit('due', moved ? 'a change of network' : 'a while')
  }
}
