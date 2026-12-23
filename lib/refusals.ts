// A relay that's connected and won't serve us, or stopped: its connection is
// ended after a while, so that its link makes another and asks again. Longer
// each time it says no at once; one that did serve us starts over.
const FIRST = 10_000
const MOST = 30 * 60_000

export default class Refusals {
  _socket: (url: string) => { end(): unknown } | undefined
  _first: number
  _up: (url: string) => boolean
  _waits: Map<string, number>
  _timers: Map<string, ReturnType<typeof setTimeout>>

  // `up`: whether a relay serves us, as one may after all, late.
  constructor(
    socket: (url: string) => { end(): unknown } | undefined,
    up: (url: string) => boolean,
    opts: { first?: number } = {}
  ) {
    this._socket = socket
    this._up = up
    this._first = opts.first ?? FIRST
    this._waits = new Map()
    this._timers = new Map()
  }

  // `was`: whether it served us until now. Gives how long it's left alone.
  refused(url: string, was: boolean): number {
    const wait = was ? this._first : (this._waits.get(url) ?? this._first)
    this._waits.set(url, Math.min(wait * 3, MOST))
    const socket = this._socket(url)
    // Another may have taken its place meanwhile.
    clearTimeout(this._timers.get(url))
    this._timers.set(
      url,
      setTimeout(() => {
        this._timers.delete(url)
        if (socket !== undefined && this._socket(url) === socket && !this._up(url)) socket.end()
      }, wait)
    )
    return wait
  }

  close(): void {
    for (const timer of this._timers.values()) clearTimeout(timer)
    this._timers.clear()
  }
}
