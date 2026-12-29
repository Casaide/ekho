import type { Contact } from './types.ts'
import { notificationId } from './notifier.ts'
import { displayName, nostrKeys } from './contacts.ts'

// What the listener for messages while ekho is closed watches (Android, in
// bare-foreground-service-android): the Nostr key direct messages come to,
// on the relays the person chose, and the secret that opens them, so it can
// say who wrote. Null for off: Nostr off or no relays, a device linked to a
// phone (the phone has the key), or not set up yet.
//
// It shows what ekho would: a saved contact's name and words (a mute is for
// public chats, and ekho still brings a saved contact's direct messages);
// only that someone new wrote for anyone else who gets through, as those in a
// private channel with you; nothing from everyone else.

// The newest offers the listener is told of: it reads them with each message.
const OFFERED = 500

export interface Listen {
  pub: string
  secret: string
  relays: string[]
  // Saved contacts' keys, by name to show.
  names: Record<string, string>
  // The same keys, with how ekho itself notifies of that contact.
  chats: Record<string, Chat>
  // Keys that get through without being saved: told as someone new. From any
  // other nothing is told.
  others: string[]
  // Files offered that ekho has already: one is offered again until it's
  // answered, and that's nothing new.
  offered: string[]
}

// A contact's notification, as `Notifier` shows it: the same id, and as their
// conversation (`person`, its key) when the Nostr key is one that proves a
// message is theirs, so what the user chose for it, such as Do Not Disturb,
// holds while ekho is closed too.
export interface Chat {
  id: number
  person: string | null
  picture: string | null
  // What a machine goes by, here and to itself: a reaction to one of these is
  // to something it said, and isn't told (lib/notifier.ts). None for a person,
  // who may have the same name as you.
  called: string[]
  // Whether ekho takes a file they offer with this key (lib/attachments.ts).
  files: boolean
}

export function listenFor(opts: {
  onboarded: boolean
  linked: boolean
  nostr: boolean
  pub: string | null
  secret: string | null
  relays: string[]
  contacts: Contact[]
  // Keys that get through without being saved (`Messenger.letIn`).
  others: string[]
  // Files offered to us, by id, oldest first.
  offered?: string[]
  // The image file for a contact, or null.
  picture?: (contact: Contact) => string | null
}): Listen | null {
  if (!opts.onboarded || opts.linked || !opts.nostr || opts.pub === null || opts.secret === null) {
    return null
  }
  // Only WebSocket URLs: the listener speaks nothing else.
  const relays = [...new Set(opts.relays.filter((url) => /^wss?:\/\/[^/]/.test(url)))].sort()
  if (relays.length === 0) return null
  const names: Record<string, string> = {}
  const chats: Record<string, Chat> = {}
  const others = new Set(opts.others)
  for (const contact of opts.contacts) {
    if (contact.channel || !contact.saved) continue
    // One that somebody near only said is theirs may be someone else's: told as
    // someone new, until a message of theirs opens here and shows it is.
    const said = contact.far.filter((f) => f.by !== null && !f.signed).map((f) => f.key)
    for (const key of nostrKeys(contact)) {
      if (said.includes(key) && !contact.nostr.includes(key)) {
        others.add(key)
        continue
      }
      names[key] = displayName(contact)
      const met = proven(contact, key)
      chats[key] = {
        // Apart, so an unproven message never shows in their conversation.
        id: notificationId(
          met || contact.verified === null ? contact.id : contact.id + ' unproven'
        ),
        person: met ? contact.id : null,
        picture: met ? (opts.picture?.(contact) ?? null) : null,
        called:
          contact.machine?.key === key ? [...new Set([contact.name, displayName(contact)])] : [],
        files: met || contact.verified === null
      }
    }
  }
  // Sorted, so the same contacts in another order change nothing.
  return {
    pub: opts.pub,
    secret: opts.secret,
    relays,
    names: sort(names),
    chats: sort(chats),
    others: [...others].filter((key) => names[key] === undefined).sort(),
    offered: (opts.offered ?? []).slice(-OFFERED)
  }
}

// As lib/trust.ts has it for a message that just came over Nostr.
function proven(contact: Contact, key: string): boolean {
  if (contact.verified === null) return false
  return contact.proofs.some(
    (p) => (p.path === 'nostr' || p.path === 'machine') && p.key === key && p.retired === undefined
  )
}

function sort<T>(map: Record<string, T>): Record<string, T> {
  const sorted: Record<string, T> = {}
  for (const key of Object.keys(map).sort()) sorted[key] = map[key]
  return sorted
}
