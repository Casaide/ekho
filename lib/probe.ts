// The slice of a WebSocket (bare-ws) a probe needs.
export interface Pingable {
  ping(data?: Uint8Array): void
  destroy(err?: Error): void
  on(event: 'pong' | 'close', fn: () => void): unknown
  off(event: 'pong' | 'close', fn: () => void): unknown
}

// Whether a connection still answers: a ping, and its pong within `timeout`;
// null if it isn't open (still connecting, or closing), left alone.
// One that doesn't is destroyed, so whatever keeps it (a Link) connects
// again and asks for what it missed. A connection can drop with no word
// (a phone asleep, a network changed, a router forgetting it), and then
// waits forever for messages that never come.
export function probe(socket: Pingable, timeout = 10_000): Promise<boolean | null> {
  return new Promise((resolve) => {
    let timer: ReturnType<typeof setTimeout> | null = null
    const done = (alive: boolean | null) => {
      if (timer !== null) clearTimeout(timer)
      timer = null
      socket.off('pong', onpong)
      socket.off('close', onclose)
      resolve(alive)
    }
    const onpong = () => done(true)
    const onclose = () => done(false)
    socket.on('pong', onpong)
    socket.on('close', onclose)
    timer = setTimeout(() => {
      // Said once it has closed, so whatever keeps it knows by then.
      try {
        socket.destroy(new Error('no answer to a ping'))
      } catch {
        done(false)
      }
    }, timeout)
    try {
      socket.ping()
    } catch {
      done(null)
    }
  })
}
