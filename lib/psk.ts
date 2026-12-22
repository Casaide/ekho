import b4a from 'b4a'
import type { RadioChannel } from './types.ts'

// A channel's key, as the radio reports it, and what ekho keeps of it.
//
// Meshtastic channel keys: none or 0 is no encryption; one byte 1 is the
// published default key, and 2 to 10 the default key with its last byte
// changed ("simple" keys), all known to anyone. 16 or 32 bytes are a key of
// the owner's own: private.
export function isPrivate(psk: Uint8Array | null): boolean {
  if (psk === null || psk.byteLength < 16) return false
  // The default key, or a simple one, written out in full.
  return psk.byteLength !== 16 || !b4a.equals(psk.subarray(0, 15), DEFAULT)
}

// All but the last byte of Meshtastic's published key.
const DEFAULT = b4a.from('d4f1bb3a20290759f0bcffabcf4e69', 'hex')

// The channel without its key: the key never leaves the radio's own session.
export function radioChannel(c: {
  index: number
  name: string | null
  role: number
  psk: Uint8Array | null
}): RadioChannel {
  return { index: c.index, name: c.name, role: c.role, private: isPrivate(c.psk) }
}
