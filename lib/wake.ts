import type { Incoming } from 'anypath'

// Who a message should wake, and what the wake-up says: the one rule for
// notifications, used by ekho on screen (lib/notifier.ts) and by an
// always-on device waking a closed ekho (lib/wakes.ts).

// What a phone tells its always-on device about notifying it: the names
// that count as naming it in a channel (its nick, its radio's names), and
// the IRC nicks of its saved contacts, so someone who isn't one writing
// first makes a quiet message request rather than a loud notification.
export interface Rules {
  names: string[]
  saved: string[]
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
}

// Whether `text` names us: any of our names, at least two letters, anywhere
// in it, whatever the case.
export function names(text: string, ours: string[]): boolean {
  const lower = text.toLowerCase()
  return ours.some((name) => name.length > 1 && lower.includes(name.toLowerCase()))
}

// Direct messages always wake, quietly if from someone not saved; channel
// lines only when they name us. Null: no notification.
export function wakes(
  message: Incoming,
  rules: Rules
): { conversation: string; channel: boolean; quiet: boolean } | null {
  const network = message.via
  if (message.direct === true) {
    const from = message.from.toLowerCase()
    const saved = rules.saved.some((nick) => nick.toLowerCase() === from)
    return { conversation: network + ':' + from, channel: false, quiet: !saved }
  }
  if (message.to === undefined || !names(message.text, rules.names)) return null
  return { conversation: network + ':' + message.to.toLowerCase(), channel: true, quiet: false }
}
