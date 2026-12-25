import Hyperbee from 'hyperbee'

// Small things kept between sessions, in a Hyperbee by key: link previews,
// translations. Each on a local core of its own: nothing announces it, so
// it's never replicated.
export default class Kept<T> {
  bee: any

  constructor(core: unknown) {
    this.bee = new Hyperbee(core, { keyEncoding: 'utf-8', valueEncoding: 'json' })
  }

  async get(key: string): Promise<T | null> {
    const node = await this.bee.get(key)
    return node === null ? null : node.value
  }

  put(key: string, value: T): Promise<unknown> {
    return this.bee.put(key, value)
  }

  // Only the entries that stay, and nothing kept of the others or of what was
  // written over. Gives those that stayed.
  async prune(stays: (key: string, value: T) => boolean): Promise<[string, T][]> {
    const left: [string, T][] = []
    const gone: string[] = []
    for await (const { key, value } of this.bee.createReadStream()) {
      if (stays(key, value)) left.push([key, value])
      else gone.push(key)
    }
    for (const key of gone) await this.bee.del(key)
    if (this.bee.core.length > 0) {
      await this.bee.clearUnlinked()
      await this.bee.core.compact()
    }
    return left
  }
}
