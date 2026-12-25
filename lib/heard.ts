// When each node was last heard on LoRa. Any packet counts - a message,
// position or telemetry - not just node info, which a radio only broadcasts
// every few hours.
export default class Heard {
  window: number
  now: () => number

  _last: Map<string, number>
  // Heard inside the window when `lapsed` was last asked.
  _were: string[]

  constructor(opts: { window?: number; now?: () => number } = {}) {
    this.window = opts.window ?? 15 * 60 * 1000
    this.now = opts.now ?? Date.now

    this._last = new Map()
    this._were = []
  }

  mark(node: string, at = this.now()): void {
    this._last.set(node, at)
  }

  // Times saved last run, keeping only those inside the window, so a
  // restart forgets nothing recent and the list doesn't grow forever. A time
  // ahead of the clock (it was set back since) counts as now.
  load(saved: Record<string, number>): void {
    const now = this.now()
    for (const [node, at] of Object.entries(saved)) {
      if (now - at <= this.window) this.mark(node, Math.min(at, now))
    }
  }

  // When each node was last heard, as times.
  toJSON(): Record<string, number> {
    return Object.fromEntries(this._last)
  }

  // Milliseconds since `node` was heard, or `Infinity` if never.
  since(node: string): number {
    const last = this._last.get(node)
    return last === undefined ? Infinity : this.now() - last
  }

  recent(node: string): boolean {
    return this.since(node) <= this.window
  }

  // How many nodes were heard inside the window.
  count(): number {
    let n = 0
    for (const node of this._last.keys()) if (this.recent(node)) n++
    return n
  }

  // Whether one heard inside the window has left it since this was last asked.
  lapsed(): boolean {
    const gone = this._were.some((node) => !this.recent(node))
    this._were = [...this._last.keys()].filter((node) => this.recent(node))
    return gone
  }

  any(): boolean {
    return this.count() > 0
  }
}
