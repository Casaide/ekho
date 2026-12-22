import crypto from 'hypercore-crypto'
import { npub, toKey } from './npub.ts'

// Someone known only from IRC or the radio, asked to connect on ekho: a
// line with your Nostr key over the way you already talk, which reads
// sensibly without ekho. It fits in one radio message.
//
// Its code comes back sealed over Nostr (`CONNECT`), signed by the key of
// whoever said yes, with the nick or node they go by on that path: only
// someone the line reached can know the code, and only if they're who was
// asked does the name match, so a line passed on to somebody else is no use.
export const CONNECT = 'ekho/connect'

export interface Invitation {
  key: string
  code: string
}

const LETTERS = '23456789abcdefghjkmnpqrstuvwxyz'
const LINE =
  /^I use ekho to chat privately\. My contact: nostr:(npub1[02-9ac-hj-np-z]{58}) code ([2-9a-hjkmnp-z]{10})$/

export function invite({ key, code }: Invitation): string {
  return 'I use ekho to chat privately. My contact: nostr:' + npub(key) + ' code ' + code
}

// What a line asking to connect carries; null for any other, one naming
// somebody's Nostr key included.
export function invited(text: string): Invitation | null {
  const found = text.trim().match(LINE)
  if (found === null) return null
  const key = toKey(found[1])
  return key === null ? null : { key, code: found[2] }
}

// A yes: the code, and who says it, a nick or a node.
export function answer(code: string, as: string): string {
  return code + ' ' + as
}

export function answered(body: string): { code: string; as: string } {
  const at = body.indexOf(' ')
  return at === -1 ? { code: body, as: '' } : { code: body.slice(0, at), as: body.slice(at + 1) }
}

export function newCode(): string {
  return [...crypto.randomBytes(10)].map((b) => LETTERS[b % LETTERS.length]).join('')
}
