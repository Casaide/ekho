import b4a from 'b4a'
import sodium from 'sodium-universal'

// A value only one device can open: sealed (an anonymous box) to its swarm
// key, an ed25519 key turned into the X25519 one a box needs. For what
// linking hands over, and what goes in a core several devices read but only
// one should: the IRC login for a device that keeps IRC, and where to push to.

// Null if `to` isn't a key a box can be sealed to: a device saved with a
// damaged key gets nothing, and nothing throws.
export function seal(to: string, value: unknown): string | null {
  const pk = b4a.alloc(sodium.crypto_box_PUBLICKEYBYTES)
  try {
    sodium.crypto_sign_ed25519_pk_to_curve25519(pk, b4a.from(to, 'hex'))
  } catch {
    return null
  }
  const message = b4a.from(JSON.stringify(value))
  const box = b4a.alloc(message.byteLength + sodium.crypto_box_SEALBYTES)
  sodium.crypto_box_seal(box, message, pk)
  return b4a.toString(box, 'base64')
}

// The value sealed to this device's key pair, or null if it was sealed to
// another or doesn't open.
export function open<T>(
  keyPair: { publicKey: Uint8Array; secretKey: Uint8Array },
  sealed: string
): T | null {
  const box = b4a.from(sealed, 'base64')
  if (box.byteLength < sodium.crypto_box_SEALBYTES) return null
  const message = b4a.alloc(box.byteLength - sodium.crypto_box_SEALBYTES)
  const pk = curve(keyPair.publicKey)
  const sk = b4a.alloc(sodium.crypto_box_SECRETKEYBYTES)
  sodium.crypto_sign_ed25519_sk_to_curve25519(sk, keyPair.secretKey)
  if (!sodium.crypto_box_seal_open(message, box, pk, sk)) return null
  try {
    return JSON.parse(b4a.toString(message))
  } catch {
    return null
  }
}

function curve(ed: Uint8Array): Uint8Array {
  const pk = b4a.alloc(sodium.crypto_box_PUBLICKEYBYTES)
  sodium.crypto_sign_ed25519_pk_to_curve25519(pk, ed)
  return pk
}
