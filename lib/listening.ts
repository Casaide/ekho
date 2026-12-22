// What the listener for messages while ekho is closed watches (Android, in
// bare-foreground-service-android): the Nostr key direct messages come to,
// on the relays the person chose. Null for off: Nostr off or no relays, a
// device linked to a phone (the phone has the key), or not set up yet.

export interface Listen {
  pub: string
  relays: string[]
}

export function listenFor(opts: {
  onboarded: boolean
  linked: boolean
  nostr: boolean
  pub: string | null
  relays: string[]
}): Listen | null {
  if (!opts.onboarded || opts.linked || !opts.nostr || opts.pub === null) return null
  // Only WebSocket URLs: the listener speaks nothing else.
  const relays = [...new Set(opts.relays.filter((url) => /^wss?:\/\/[^/]/.test(url)))].sort()
  if (relays.length === 0) return null
  return { pub: opts.pub, relays }
}
