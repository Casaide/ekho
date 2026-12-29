// Loads the web globals nostr-tools needs on Bare, before it's evaluated.
import 'anypath/nostr'
import * as nip19 from 'nostr-tools/nip19'

// A Nostr public key as people share it (npub1…, or a nostr: link) or as hex, to the hex
// ekho keeps. Null when it's neither.
export function toKey(typed: string): string | null {
  const value = typed.trim().replace(/^nostr:/i, '')
  if (/^[0-9a-f]{64}$/i.test(value)) return value.toLowerCase()
  if (!value.startsWith('npub1')) return null
  try {
    const decoded = nip19.decode(value)
    return decoded.type === 'npub' ? decoded.data : null
  } catch {
    return null
  }
}

// A key as people share it.
export function npub(key: string): string {
  return nip19.npubEncode(key)
}

// Short enough for a row: the start and the end.
export function shortNpub(key: string): string {
  const full = npub(key)
  return full.slice(0, 12) + '…' + full.slice(-6)
}
