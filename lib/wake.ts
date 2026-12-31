import type { Incoming } from 'anypath'
import type Messenger from './messenger.ts'
import { ircLower } from './irc.ts'
import { isPacketText } from './packet-text.ts'

// Who a message should wake, and what the wake-up says: the one rule for
// notifications, used by ekho on screen (lib/notifier.ts) and by an
// always-on device waking a closed ekho (lib/wakes.ts).

// What a phone tells its always-on device about notifying it: the names
// that count as naming it in a channel (its nick, its radio's names), and
// the IRC nicks of its saved contacts and of anyone else it has a chat with
// (`saved`), so someone new writing first makes a quiet message request
// rather than a loud notification. And the
// IRC channels the user chose more or less for than their name, with the nicks
// they muted; an older ekho sends neither.
export interface Rules {
  names: string[]
  saved: string[]
  channels?: Record<string, 'all' | 'none'>
  muted?: string[]
}

// The most a wake-up carries of a message; a longer one is cut there, with '…'.
export const TEXT = 1000

// Those rules, as things are now.
export function rulesFor(messenger: Messenger, names: string[]): Rules {
  const contacts = messenger.contacts.all()
  const channels: Record<string, 'all' | 'none'> = {}
  for (const contact of contacts) {
    if (!contact.channel) continue
    const notify = messenger.notifies(contact)
    if (notify === 'names') continue
    for (const nick of contact.nicks) channels[nick.toLowerCase()] = notify
  }
  return {
    names,
    saved: contacts.filter((c) => !c.channel && !messenger.wouldAsk(c)).flatMap((c) => c.nicks),
    channels,
    muted: messenger
      .muted()
      .filter((sender) => sender.key.startsWith('irc:'))
      .map((sender) => sender.key.slice(4))
  }
}

// What a closed ekho shows, inside a push message: `id` is the message's own
// (the always-on device's history core and the record's index), so the same
// one twice shows once; `conversation` the address its notification is
// kept under (`irc:#channel`, `irc:nick`); `count` how many have come in
// that conversation since the last wake-up got through.
export interface Wake {
  v: 1
  id: string
  conversation: string
  from: string
  text: string
  channel: boolean
  quiet: boolean
  count: number
  at: number
  // A channel's line with one of our names in it.
  named?: boolean
}

// Whether `text` names us: any of our names, at least two letters, anywhere
// in it, whatever the case, and with spaces as a bridge writes them (`_`).
export function names(text: string, ours: string[]): boolean {
  const line = text.toLowerCase()
  return ours.some((name) => {
    const plain = name.toLowerCase()
    return name.length > 1 && (line.includes(plain) || line.includes(plain.replaceAll(' ', '_')))
  })
}

// Direct messages always wake, quietly if they're a message request; channel
// lines when they name us (`named`), or as the user chose for that channel,
// never a radio packet written out as text, nor from someone muted
// or our own radio's, copied onto IRC by a bridge.
// Null: no notification.
export function wakes(
  message: Incoming,
  rules: Rules
): { conversation: string; channel: boolean; quiet: boolean; named: boolean } | null {
  const network = message.via
  if (message.direct === true) {
    const from = message.from.toLowerCase()
    const saved = rules.saved.some((nick) => nick.toLowerCase() === from)
    return { conversation: network + ':' + from, channel: false, quiet: !saved, named: false }
  }
  if (message.to === undefined) return null
  const to = message.to.toLowerCase()
  const notify = rules.channels?.[to] ?? 'names'
  const named = names(message.text, rules.names)
  if (notify === 'none' || (notify === 'names' && !named)) return null
  if (rules.muted?.includes(ircLower(message.from)) || ours(message.from, rules.names)) return null
  if (isPacketText(message.text)) return null
  return { conversation: network + ':' + to, channel: true, quiet: false, named }
}

// Whether a bridged nick (`name|mt`, spaces as `_`) is our own radio's.
function ours(nick: string, names: string[]): boolean {
  if (!/\|mt$/i.test(nick)) return false
  const name = nick.slice(0, -3).replace(/_/g, ' ').toLowerCase()
  return names.some((n) => n.replace(/_/g, ' ').toLowerCase() === name)
}
