import EventEmitter from 'bare-events'
import type Heard from './heard.ts'

export type Network = 'irc' | 'meshtastic' | 'meshcore' | 'bitchat' | 'nostr'

export interface Node {
  id: string
  longName: string | null
  shortName: string | null
}

// Someone seen on any transport, as one entry: the radio nodes heard, and the
// IRC nicks present in channels we're in. A bridged mesh user on IRC
// (`name|mt`) is matched to the radio node with that long name.
export interface Person {
  name: string
  nodes: { id: string; heard: number }[]
  nicks: { nick: string; network: Network; channels: string[] }[]
}

export interface Seen {
  self: { node: string | null; nick: string | null }
  nodes: Node[]
  irc: Record<string, string[]>
}

// motaba shows mesh users on IRC with a suffix for their network.
const SUFFIX: Record<string, Network> = {
  mt: 'meshtastic',
  mc: 'meshcore',
  bc: 'bitchat',
  ns: 'nostr'
}

// Who's around, on the radio and on IRC.
//
// Events: change.
export default class Presence extends EventEmitter {
  heard: Heard
  self: { node: string | null; nick: string | null }

  _nodes: Map<string, Node>
  _channels: Map<string, Set<string>>
  // Channels whose list is from before IRC dropped.
  _old: Set<string>

  constructor(heard: Heard) {
    super()

    this.heard = heard
    this.self = { node: null, nick: null }

    this._nodes = new Map()
    this._channels = new Map()
    this._old = new Set()
  }

  // A node the radio knows, with its names.
  node(node: Node): void {
    this._nodes.set(node.id, node)
    this.emit('change')
  }

  nodeName(id: string): string | null {
    const node = this._nodes.get(id)
    return node ? (node.longName ?? node.shortName) : null
  }

  // Everything a node goes by: its name, and its nick through a bridge.
  who(id: string): { node: string; name: string | null; nick: string | null } {
    const nicks = [...this._channels.values()].flatMap((members) => [...members])
    const nick = nicks.find((n) => this.nodeOf(n) === id) ?? null
    return { node: id, name: this.nodeName(id), nick }
  }

  // The short name a radio's owner chose (up to four letters), if known.
  shortName(id: string): string | null {
    return this._nodes.get(id)?.shortName ?? null
  }

  // The radio a bridge's nick is of, by its name: null for any other nick.
  nodeOf(nick: string): string | null {
    const { name, network } = split(nick)
    return network === 'meshtastic' ? this._match(name) : null
  }

  names(channel: string, nicks: string[]): void {
    this._channels.set(channel, new Set(nicks))
    this._old.delete(channel)
    this.emit('change')
  }

  // Every nick in our channels.
  nicks(): string[] {
    return [...this._channels.values()].flatMap((members) => [...members])
  }

  joined(channel: string, nick: string): void {
    const members = this._channels.get(channel) ?? new Set()
    members.add(nick)
    this._channels.set(channel, members)
    this.emit('change')
  }

  parted(channel: string, nick: string): void {
    this._channels.get(channel)?.delete(nick)
    this.emit('change')
  }

  quit(nick: string): void {
    for (const members of this._channels.values()) members.delete(nick)
    this.emit('change')
  }

  renamed(from: string, to: string): void {
    for (const members of this._channels.values()) {
      if (members.delete(from)) members.add(to)
    }
    this.emit('change')
  }

  // Who we are, the nodes known, and who's in each IRC channel: for a
  // linked device.
  toJSON(): Seen {
    const irc: Record<string, string[]> = {}
    for (const [channel, members] of this._channels) irc[channel] = [...members]
    return { self: { ...this.self }, nodes: [...this._nodes.values()], irc }
  }

  // Everything from another device's toJSON, in place of what was known.
  load(value: Seen): void {
    this.self = { ...value.self }
    this._nodes = new Map(value.nodes.map((n) => [n.id, n]))
    this._channels = new Map(Object.entries(value.irc).map(([c, nicks]) => [c, new Set(nicks)]))
    this.emit('change')
  }

  // Who's in our channels as another device's IRC carrier sees them (its
  // peers, read from its history), while it holds the nick for us.
  carried(seen: { address: string; detail: Record<string, unknown> }[]): void {
    const channels = new Map<string, Set<string>>()
    for (const s of seen) {
      for (const channel of (s.detail.channels as string[] | undefined) ?? []) {
        const members = channels.get(channel) ?? new Set()
        members.add(s.address)
        channels.set(channel, members)
      }
    }
    const json = (m: Map<string, Set<string>>) =>
      JSON.stringify([...m].map(([c, n]) => [c, [...n]]))
    this._old.clear()
    if (json(channels) === json(this._channels)) return
    this._channels = channels
    this.emit('change')
  }

  // IRC dropped, and may be right back: who was there is kept until each
  // channel says again, or `settleIrc`.
  dropIrc(): void {
    this._old = new Set(this._channels.keys())
  }

  // Long enough: a channel that hasn't said who's there since is forgotten.
  settleIrc(): void {
    if (this._old.size === 0) return
    for (const channel of this._old) this._channels.delete(channel)
    this._old.clear()
    this.emit('change')
  }

  // IRC went away: nobody is known to be there any more.
  clearIrc(): void {
    this._channels.clear()
    this._old.clear()
    this.emit('change')
  }

  // Everyone in one of our IRC channels, as people() lists them.
  inChannel(channel: string): Person[] {
    const name = channel.toLowerCase()
    return this.people().filter((p) =>
      p.nicks.some((n) => n.channels.some((c) => c.toLowerCase() === name))
    )
  }

  // Everyone, most recently seen first: heard on the radio, or in a channel.
  people(): Person[] {
    const byNode = new Map<string, Person>()
    const people: Person[] = []

    for (const node of this._nodes.values()) {
      if (node.id === this.self.node) continue
      const person: Person = {
        name: node.longName ?? node.shortName ?? node.id,
        nodes: [{ id: node.id, heard: this.heard.since(node.id) }],
        nicks: []
      }
      byNode.set(node.id, person)
      people.push(person)
    }

    const nicks = new Map<string, string[]>()
    for (const [channel, members] of this._channels) {
      for (const nick of members) {
        if (this.self.nick !== null && nick.toLowerCase() === this.self.nick.toLowerCase()) continue
        nicks.set(nick, [...(nicks.get(nick) ?? []), channel])
      }
    }

    for (const [nick, channels] of nicks) {
      const { name, network } = split(nick)
      const entry = { nick, network, channels }
      const node = network === 'meshtastic' ? this._match(name) : null
      // Our own radio, seen through the bridge.
      if (node !== null && node === this.self.node) continue
      const person = node === null ? null : (byNode.get(node) ?? null)
      if (person !== null) person.nicks.push(entry)
      else people.push({ name, nodes: [], nicks: [entry] })
    }

    return people.sort((a, b) => seen(a) - seen(b) || a.name.localeCompare(b.name))
  }

  // The node whose long name motaba turned into this nick: spaces as `_`,
  // possibly cut short to fit the nick length.
  _match(name: string): string | null {
    const wanted = name.toLowerCase()
    for (const node of this._nodes.values()) {
      const long = (node.longName ?? '').replace(/ /g, '_').toLowerCase()
      if (long === '') continue
      if (long === wanted || (wanted.length >= 20 && long.startsWith(wanted))) return node.id
    }
    return null
  }
}

// How someone can be reached, to list only those: on the radio, or as a
// nick of each kind on IRC.
export type Kind = 'all' | 'lora' | Network
export type Order = 'seen' | 'name'

export function reachedBy(person: Person, kind: Kind): boolean {
  if (kind === 'all') return true
  if (kind === 'lora') return person.nodes.length > 0
  return person.nicks.some((n) => n.network === kind)
}

// Most recently seen first, then by name; or by name alone. Listing radio
// people only, it's when the radio last heard them: being on IRC says
// nothing about the radio.
export function sortPeople(people: Person[], order: Order, kind: Kind = 'all'): Person[] {
  const byName = (a: Person, b: Person) => a.name.localeCompare(b.name)
  if (order === 'name') return [...people].sort(byName)
  const when = kind === 'lora' ? heardOnRadio : seen
  return [...people].sort((a, b) => when(a) - when(b) || byName(a, b))
}

export function networkOf(nick: string): Network {
  return split(nick).network
}

function heardOnRadio(person: Person): number {
  let best = Infinity
  for (const node of person.nodes) best = Math.min(best, node.heard)
  return best
}

function split(nick: string): { name: string; network: Network } {
  const bar = nick.lastIndexOf('|')
  const network = bar === -1 ? undefined : SUFFIX[nick.slice(bar + 1).toLowerCase()]
  return network ? { name: nick.slice(0, bar), network } : { name: nick, network: 'irc' }
}

// How long ago a person was last seen: their most recent node, or now if
// they're in a channel.
function seen(person: Person): number {
  let best = person.nicks.length > 0 ? 0 : Infinity
  for (const node of person.nodes) best = Math.min(best, node.heard)
  return best
}
