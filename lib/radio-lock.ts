import type { Radio } from './types.ts'

// Whether a message to someone's radio goes locked to it alone. Meshtastic
// 2.5 and later gives each radio a key pair, tells the others its public half
// and encrypts direct messages between two such radios. Asked to
// (`pki_encrypted` with the key, lib/answers.ts), a radio sends a message
// that way or not at all, and says so. An older one ignores the asking and
// sends it under the channel's key, so it's asked only of a radio with a key
// of its own.

// Why not:
// - `unknown`: our radio hasn't said, as before it's connected;
// - `ours`: ours has no key, being older than 2.5;
// - `ham` and `their-ham`: one set up for licensed use, which never encrypts;
// - `old`: ours heard who theirs is, with no key, so it's most likely older than 2.5;
// - `key`: ours hasn't heard who theirs is yet, or its key;
// - `refused`: ours has said it can't use the key.
export type Unlocked = 'unknown' | 'ours' | 'ham' | 'their-ham' | 'old' | 'key' | 'refused'

export type RadioLock = { key: string; why: null } | { key: null; why: Unlocked }

export type LockingRadio = Pick<Radio, 'id' | 'users' | 'given' | 'refused'>

export function radioLock(radio: LockingRadio, node: string): RadioLock {
  const own = radio.users?.get(radio.id)
  if (own === undefined) return not('unknown')
  if (own.licensed) return not('ham')
  if (own.key === null) return not('ours')
  const theirs = radio.users!.get(node)
  if (theirs?.licensed === true) return not('their-ham')
  // The last it was given comes before what it said it had.
  const key = radio.given?.get(node) ?? theirs?.key ?? null
  if (key === null) return not(theirs === undefined ? 'key' : 'old')
  if (radio.refused?.has(node) === true) return not('refused')
  return { key, why: null }
}

function not(why: Unlocked): RadioLock {
  return { key: null, why }
}
