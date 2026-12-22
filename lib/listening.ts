import type { Contact } from './types.ts'
import { displayName } from './contacts.ts'

// What the listener for messages while ekho is closed watches (Android, in
// bare-foreground-service-android): the Nostr key direct messages come to,
// on the relays the person chose, and the secret that opens them, so it can
// say who wrote. Null for off: Nostr off or no relays, a device linked to a
// phone (the phone has the key), or not set up yet.
//
// It shows what ekho would: a saved contact's name and words; for anyone
// else only that someone new wrote; nothing at all for someone muted.

export interface Listen {
  pub: string
  secret: string
  relays: string[]
  // Saved contacts' keys, by name to show.
  names: Record<string, string>
  // Keys muted: nothing from them is told.
  muted: string[]
}

export function listenFor(opts: {
  onboarded: boolean
  linked: boolean
  nostr: boolean
  pub: string | null
  secret: string | null
  relays: string[]
  contacts: Contact[]
  // Muted senders, as Messenger keys them (`nostr:<key>` for Nostr).
  muted: string[]
}): Listen | null {
  if (!opts.onboarded || opts.linked || !opts.nostr || opts.pub === null || opts.secret === null) {
    return null
  }
  // Only WebSocket URLs: the listener speaks nothing else.
  const relays = [...new Set(opts.relays.filter((url) => /^wss?:\/\/[^/]/.test(url)))].sort()
  if (relays.length === 0) return null
  const muted = [
    ...new Set(opts.muted.filter((key) => key.startsWith('nostr:')).map((key) => key.slice(6)))
  ].sort()
  const names: Record<string, string> = {}
  for (const contact of opts.contacts) {
    if (!contact.saved || contact.channel) continue
    for (const key of contact.nostr) {
      if (!muted.includes(key)) names[key] = displayName(contact)
    }
  }
  // Sorted, so the same contacts in another order change nothing.
  const sorted: Record<string, string> = {}
  for (const key of Object.keys(names).sort()) sorted[key] = names[key]
  return { pub: opts.pub, secret: opts.secret, relays, names: sorted, muted }
}
