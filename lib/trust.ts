import type { Contact, Message, Proof } from './types.ts'

// How far a received message is proven to come from the person it names.
// `proven`: by a key you got from them in person. `unproven`: from someone
// you met, over a path that can't tell who sent it (an IRC nick, a radio's
// name, a bridge). Null when there's nothing to say: your own messages, and
// people you've never met, who are unverified anyway.
export type Trust = 'proven' | 'unproven' | null

// The path whose keys prove a message that came over each carrier.
const PATH: Record<string, Proof['path']> = { nostr: 'nostr', ble: 'log' }

export function trust(sender: Contact | null, msg: Message): Trust {
  if (msg.state !== 'received' || sender === null || sender.verified === null) return null
  return proves(sender, msg) ? 'proven' : 'unproven'
}

// A folded message's proof may be its copy's, from the other path.
function proves(sender: Contact, msg: Message): boolean {
  const proof = msg.proof
  if (proof === undefined || proof.kind !== 'key') return false
  const paths = [PATH[msg.via], msg.also === undefined ? undefined : PATH[msg.also]]
  return sender.proofs.some((p) => paths.includes(p.path) && p.key === proof.key)
}

// What a mark means, said once in plain words when it's tapped.
export function explain(trust: Trust, name: string, msg: Message): string {
  if (trust === 'proven') {
    // Folded, it may be the copy from the other path that proved it.
    const via = PATH[msg.via] === undefined ? msg.also! : msg.via
    return 'Proven to be from ' + name + ': ' + PROVED[via] + ', which you got when you met.'
  }
  if (trust === 'unproven') return (UNPROVEN[msg.via] ?? UNPROVEN.irc).replace('NAME', name)
  return ''
}

const PROVED: Record<string, string> = {
  nostr: 'signed by their Nostr key',
  ble: "written in their phone's log"
}

const ANYONE = ', where anyone can use any name, so this may not be NAME.'

const UNPROVEN: Record<string, string> = {
  irc: 'Sent over IRC' + ANYONE,
  lora: 'Sent over the radio' + ANYONE,
  geo: 'Sent in a Bitchat place' + ANYONE,
  ntfy: 'Sent to an ntfy topic' + ANYONE,
  nostr: "Signed by a Nostr key you didn't get from NAME in person, so it may not be theirs.",
  ble: "Written in a log you didn't get from NAME in person, so it may not be theirs."
}
