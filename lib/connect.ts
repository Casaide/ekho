import crypto from 'hypercore-crypto'
import { npub, toKey } from './npub.ts'

// Someone known only from IRC or the radio, asked to connect on ekho: a
// line with your Nostr key over the way you already talk, which reads
// sensibly without ekho. It fits in one radio message.
//
// Its code comes back sealed over Nostr (`CONNECT`), signed by the key of
// whoever said yes: only someone the line reached can know it, so the
// answer is theirs, whichever key it's from.
export const CONNECT = 'ekho/connect'

export interface Invitation {
  key: string
  code: string
}

const LETTERS = '23456789abcdefghjkmnpqrstuvwxyz'
const LINE = /\bnostr:(npub1[02-9ac-hj-np-z]{58}) code ([2-9a-hjkmnp-z]{10})$/

export function invite({ key, code }: Invitation): string {
  return 'I use ekho to chat privately. My contact: nostr:' + npub(key) + ' code ' + code
}

// What a line asking to connect carries; null for any other, one naming
// somebody's Nostr key included.
export function invited(text: string): Invitation | null {
  const found = text.trimEnd().match(LINE)
  if (found === null) return null
  const key = toKey(found[1])
  return key === null ? null : { key, code: found[2] }
}

export function newCode(): string {
  return [...crypto.randomBytes(10)].map((b) => LETTERS[b % LETTERS.length]).join('')
}
