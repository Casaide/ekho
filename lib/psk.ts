import type { RadioChannel } from './types.ts'

// A channel's key, as the radio reports it, and what ekho keeps of it.
//
// Meshtastic channel keys: none or 0 is no encryption; one byte 1 is the
// published default key, and 2 to 10 the default key with its last byte
// changed ("simple" keys), all known to anyone. 16 or 32 bytes are a key of
// the owner's own: private.
export function isPrivate(psk: Uint8Array | null): boolean {
  return psk !== null && psk.byteLength >= 16
}

// The channel without its key: the key never leaves the radio's own session.
export function radioChannel(c: {
  index: number
  name: string | null
  role: number
  psk: Uint8Array | null
}): RadioChannel {
  return { index: c.index, name: c.name, role: c.role, private: isPrivate(c.psk) }
}
