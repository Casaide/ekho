// Loads the web globals @noble/curves needs on Bare (TextEncoder), first.
import 'anypath/nostr'
import { schnorr } from '@noble/curves/secp256k1.js'

// Whether a key in hex can be anyone's: about half of all 32 bytes can't, and
// nothing can be sealed to one of those.
export function isPublicKey(key: unknown): key is string {
  if (typeof key !== 'string' || !/^[0-9a-f]{64}$/.test(key)) return false
  try {
    schnorr.utils.lift_x(BigInt('0x' + key))
    return true
  } catch {
    return false
  }
}
