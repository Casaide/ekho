import { npub, toKey } from './npub.ts'

// Someone known only from IRC or the radio, asked to connect on ekho: a
// line with your Nostr key over the way you already talk, which anyone can
// read, ekho or not. It fits in one radio message.
export function invite(key: string): string {
  return 'I use ekho to chat privately. My contact: nostr:' + npub(key)
}

// The key a line like that carries, however it's worded, or null.
export function invited(text: string): string | null {
  const found = text.match(/\bnostr:(npub1[02-9ac-hj-np-z]{58})(?![0-9a-z])/)
  return found === null ? null : toKey(found[1])
}
