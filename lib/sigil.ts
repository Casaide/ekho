import b4a from 'b4a'
import { sha256 } from '@noble/hashes/sha2.js'
import type { Contact } from './types.ts'

// A picture for anyone or anything without one, drawn from what names it:
// five columns of falling signal on a grid six cells tall. Each column
// lights a head and a tail fading up behind it, or stays dark. The same seed
// draws the same picture on every phone and in every version, so the hash and
// every choice made from it are fixed (test/sigil.ts pins them).

export const COLUMNS = 5
export const ROWS = 6

// A cell's light: 0 dark, then the logo's steps, 100, 60 and 30%.
export const LIGHT = [0, 1, 0.6, 0.3]

// Cells row by row, top left first, each 0 (dark) to 3 (faintest).
export default function sigil(seed: string): number[] {
  const hash = sha256(b4a.from(seed))
  const cells = new Array(COLUMNS * ROWS).fill(0)
  let dark = 0
  for (let column = 0; column < COLUMNS; column++) {
    const [on, at, length] = hash.subarray(column * 3, column * 3 + 3)
    // About one column in five stays dark, never more than two, so every
    // picture has enough lit to tell it apart.
    if (on >= 200 && dark < 2) {
      dark++
      continue
    }
    const head = at % ROWS
    const tail = Math.min(head, 1 + (length % 3))
    for (let k = 0; k <= tail; k++) {
      cells[(head - k) * COLUMNS + column] = Math.min(k + 1, 3)
    }
  }
  return cells
}

// The same picture as five bars, for a calmer look: the lit stretch of each
// column in cells from the top, null where it stays dark.
export function bars(seed: string): ({ top: number; length: number } | null)[] {
  const cells = sigil(seed)
  return Array.from({ length: COLUMNS }, (_, column) => {
    const lit = Array.from({ length: ROWS }, (_, row) => row).filter(
      (row) => cells[row * COLUMNS + column] > 0
    )
    return lit.length === 0 ? null : { top: lit[0], length: lit.length }
  })
}

// How the bars are lit, over tracks as long as they could be.
export const BAR_LIGHT = 0.65
export const TRACK_LIGHT = 0.1

// Which of `count` colours someone's is, the same on every phone: from a part
// of the hash the columns leave alone.
export function toneOf(seed: string, count: number): number {
  return sha256(b4a.from(seed))[31] % count
}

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
