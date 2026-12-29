import type { Contact } from './types.ts'

// What the card of anyone or anything is drawn from (lib/cards/).

// What a person's picture is drawn from: the first phone of theirs met in
// person, whose key never changes, else their Nostr key, else their nick (as
// a bridge names their radio, `ana|mt` is `ana`), else their node. Anyone can
// take a nick, but not a key, so someone using a met contact's nick is drawn
// differently. A channel, place or topic by its name.
export function seedOf(contact: Contact): string {
  if (contact.channel) return roomSeed(contact.id)
  const key = contact.ble[0] ?? contact.nostr[0] ?? contact.machine?.key ?? contact.fleet
  if (key !== null) return 'key:' + key
  return nameSeed(contact.nicks[0] ?? contact.nodes[0] ?? contact.name)
}

// Someone known only by a name, nick or node.
export function nameSeed(name: string): string {
  return 'name:' + name.toLowerCase().replace(/\|[a-z]{2}$/, '')
}

// A room by its name, joined or not.
export function roomSeed(name: string): string {
  return 'room:' + name.toLowerCase()
}

// Someone by what they hand over, as a card in person or your own keys:
// drawn the way their contact will be once saved, so the picture doesn't
// change on adding them, and yours is what the people you meet see.
export function keysSeed(keys: {
  ble?: string | null
  nostr?: string | null
  nick?: string | null
  node?: string | null
  name?: string | null
}): string {
  const key = keys.ble ?? keys.nostr ?? null
  if (key !== null) return 'key:' + key
  return nameSeed(keys.nick ?? keys.node ?? keys.name ?? '')
}
