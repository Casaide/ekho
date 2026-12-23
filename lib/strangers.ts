import type EventEmitter from 'bare-events'

// The slice of a connection this uses: a Noise stream, over a raw one.
interface Connection extends EventEmitter {
  rawStream: EventEmitter
  destroy(): void
}

export interface StrangersOptions {
  // How many at once.
  max?: number
  // How long each has to stop being one, in ms.
  time?: number
  // The most each may send meanwhile, in bytes. Keep it to 64 KB at most.
  bytes?: number
}

// Connections let in before it's known whose they are, as from someone typing
// a linking code, who proves they have it only once connected. The key a
// connection comes with says nothing of who holds it, as anyone can make one.
// So: a few at once, each for a moment, sending little.
export default class Strangers {
  max: number
  time: number
  bytes: number

  // What stops the watch over each.
  _conns: Map<Connection, () => void>

  constructor(opts: StrangersOptions = {}) {
    this.max = opts.max ?? 8
    this.time = opts.time ?? 20_000
    this.bytes = opts.bytes ?? 64 * 1024

    this._conns = new Map()
  }

  // One more, or hung up on with no room.
  add(conn: Connection): void {
    if (this._conns.size >= this.max) return conn.destroy()
    let read = 0
    // Counted as it comes in: a message is only seen once all of it has.
    const ondata = (data: unknown) => {
      read += (data as Uint8Array).byteLength
      if (read > this.bytes) conn.destroy()
    }
    const onclose = () => this.delete(conn)
    const timer = setTimeout(() => conn.destroy(), this.time)
    conn.rawStream.on('data', ondata)
    conn.on('close', onclose)
    this._conns.set(conn, () => {
      clearTimeout(timer)
      conn.rawStream.off('data', ondata)
      conn.off('close', onclose)
    })
  }

  // Known now, or gone.
  delete(conn: Connection): void {
    this._conns.get(conn)?.()
    this._conns.delete(conn)
  }

  // Nobody new is expected any more: all of them hung up on.
  clear(): void {
    for (const conn of [...this._conns.keys()]) conn.destroy()
  }
}
