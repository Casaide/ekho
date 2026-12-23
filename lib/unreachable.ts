// The slices of a HyperDHT and its raw streams this uses.
interface RawStream {
  connect(...args: unknown[]): void
  changeRemote(...args: unknown[]): Promise<unknown>
  destroy(err: Error): void
}

interface Dht {
  createRawStream(opts?: unknown): RawStream
}

// Someone who can't be reached costs only the connection to them: a stream that
// can't go where it's sent is destroyed, and the connection made on it ends as
// any other that failed. One that can't move stays where it is.
export default function unreachable(dht: Dht): void {
  const create = dht.createRawStream
  dht.createRawStream = (opts) => {
    const stream = create.call(dht, opts)
    const { connect, changeRemote } = stream
    stream.connect = (...args) => {
      try {
        connect.apply(stream, args)
      } catch (err) {
        stream.destroy(err as Error)
      }
    }
    stream.changeRemote = async (...args) => await changeRemote.apply(stream, args)
    return stream
  }
}
