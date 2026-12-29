import type { Contact, Message } from './types.ts'
import type { Network, Person } from './presence.ts'
import { networkOf } from './presence.ts'
import { displayName } from './contacts.ts'
import { bare } from './nicks.ts'

// The network someone is on, where that's worth a mark: another than IRC's
// own. From the ending a bridge gives a nick (`lena|mt`), which anyone can
// type, so it says where they seem to be and proves nothing.
export type Marked = Exclude<Network, 'irc'>

// A name as shown beside its network's mark, or whole with none: an ending
// is only left out where the mark takes its place.
export interface Called {
  name: string
  network: Marked | null
}

export const NETWORKS: Record<Marked, string> = {
  meshtastic: 'Meshtastic',
  meshcore: 'MeshCore',
  bitchat: 'Bitchat',
  nostr: 'Nostr'
}

// A contact, by the name shown for them.
export function called(contact: Contact): Called {
  const name = displayName(contact)
  if (contact.channel || contact.machine !== null || contact.fleet !== null) {
    return { name, network: null }
  }
  // Only a nick's ending is a bridge's: an alias or a radio's name is
  // whatever its owner wrote.
  const nick = contact.alias === null && contact.nicks.includes(name)
  const ending = nick ? marked(networkOf(name)) : null
  if (ending !== null) return { name: bare(name), network: ending }
  // Reached in ways of ekho's own, they're not on one network.
  if (contact.nostr.length > 0 || contact.conversations.length > 0) return { name, network: null }
  const places: Network[] =
    contact.geo.length + contact.bitchat.length + contact.far.length > 0 ? ['bitchat'] : []
  return { name, network: only([...of(contact.nodes, contact.nicks), ...places]) }
}

// Someone seen and not known, whose name has no ending already.
export function calledSeen(person: Person): Called {
  const nicks = person.nicks.map((n) => n.nick)
  return { name: person.name, network: only(of(person.nodes, nicks)) }
}

// A received line in a channel, `name` being who it shows as from, and `nick`
// whether that's a nick: the network it was written on. `bridged`: a place is
// copied into the channel, so who the bridge marks as on Nostr is on Bitchat,
// and who it marks as on Bitchat, someone else, keeps their ending.
export function calledIn(
  msg: Message,
  name: string,
  { nick = false, bridged = false } = {}
): Called {
  const from = msg.via === 'irc' ? networkOf(msg.from!) : WRITTEN[msg.via]
  if (bridged && msg.via === 'irc' && from === 'bitchat') return { name, network: null }
  const network = marked(bridged && from === 'nostr' ? 'bitchat' : (from ?? 'irc'))
  return { name: network !== null && nick ? bare(name) : name, network }
}

const WRITTEN: Partial<Record<Message['via'], Network>> = {
  lora: 'meshtastic',
  geo: 'bitchat',
  bitchat: 'bitchat'
}

function of(nodes: unknown[], nicks: string[]): Network[] {
  return [...(nodes.length > 0 ? (['meshtastic'] as const) : []), ...nicks.map(networkOf)]
}

function only(all: Network[]): Marked | null {
  return new Set(all).size === 1 ? marked(all[0]) : null
}

function marked(network: Network): Marked | null {
  return network === 'irc' ? null : network
}
