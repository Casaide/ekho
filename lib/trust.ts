import type { Contact, Message, Proof } from './types.ts'

// How far a received message is proven to come from the person it names.
// `proven`: by a key you got from them in person. `unproven`: from someone
// you met, over a path that can't tell who sent it (an IRC nick, a radio's
// name, a bridge). Null when there's nothing to say: your own messages, and
// people you've never met, who are unverified anyway. `suspect`: the IRC
// server says someone else's account sent it, or nobody logged in, not the
// account they gave you.
export type Trust = 'proven' | 'unproven' | 'suspect' | null

// The path whose keys prove a message that came over each carrier.
const PATH: Record<string, Proof['path']> = {
  nostr: 'nostr',
  log: 'log',
  'ntfy-private': 'machine'
}

export function trust(sender: Contact | null, msg: Message): Trust {
  if (msg.state !== 'received' || msg.notice === true) return null
  if (sender === null || sender.verified === null) return null
  if (proves(sender, msg)) return 'proven'
  return misnamed(sender, msg) ? 'suspect' : 'unproven'
}

// Whether the IRC server says it came from another account than the one they
// gave you, or from nobody logged in.
function misnamed(sender: Contact, msg: Message): boolean {
  const given = accounts(sender, msg)
  return given.length > 0 && !given.some((a) => same(a, named(msg)!))
}

// Whether something says a message under their name isn't from them: another
// login than theirs, or a Nostr key that isn't one of theirs.
export function doubted(sender: Contact, msg: Message): boolean {
  if (proves(sender, msg)) return false
  if (misnamed(sender, msg)) return true
  return msg.proof?.kind === 'key' && msg.proof.via === 'nostr' && !signed(sender, msg)
}

// Whether the IRC server says a message came from an account they gave you
// for it, under the nick they gave with it.
export function vouched(sender: Contact, msg: Message): boolean {
  const account = named(msg)
  return account !== null && account !== '' && accounts(sender, msg).some((a) => same(a, account))
}

// The account the server says sent it: '' when it says nobody's logged in,
// null when it says nothing.
function named(msg: Message): string | null {
  if (msg.unnamed !== undefined) return ''
  return msg.proof?.kind === 'server' ? msg.proof.key : null
}

// The IRC accounts they gave you, by the time it arrived, for the server
// that said who sent it (an account, or nobody logged in), with the nick it
// came from. None when no server said. Logins given later don't make older
// lines a warning: they may have chatted before registering.
function accounts(sender: Contact, msg: Message): string[] {
  const server = msg.unnamed ?? (msg.proof?.kind === 'server' ? msg.proof.server : undefined)
  if (server === undefined) return []
  const nick = msg.from ?? msg.address ?? ''
  return sender.logins
    .filter((l) => l.server === server && same(l.nick, nick) && l.since <= msg.time)
    .map((l) => l.account)
}

// IRC accounts don't care about case.
function same(a: string, b: string): boolean {
  return a.toLowerCase() === b.toLowerCase()
}

// Whether a message's proof is one of their keys for the path it came
// over: a folded message's may be its copy's, from the other path.
export function proves(sender: Contact, msg: Message): boolean {
  const proof = msg.proof
  if (proof === undefined || proof.kind !== 'key') return false
  const path = PATH[proof.via]
  return sender.proofs.some(
    (p) =>
      p.path === path && p.key === proof.key && (p.retired === undefined || msg.time < p.retired)
  )
}

// Whether it came with a key they hold, though they may never have shown it
// in person: it's from whoever you've been writing to by that name.
export function signed(sender: Contact, msg: Message): boolean {
  if (proves(sender, msg)) return true
  const proof = msg.proof
  return proof?.kind === 'key' && proof.via === 'nostr' && sender.nostr.includes(proof.key)
}

// What a mark means, said once in plain words when it's tapped. `sender`,
// for how their key came and what their IRC account says.
export function explain(
  trust: Trust,
  name: string,
  msg: Message,
  sender: Contact | null = null
): string {
  if (trust === 'proven' && msg.proof!.via === 'ntfy-private') {
    return 'Proven to be from ' + name + ': signed by its key, which you got when you added it.'
  }
  if (trust === 'proven') {
    // Folded, it may be the copy from the other path that proved it.
    const key = sender?.proofs.find((p) => p.key === msg.proof!.key)
    const how =
      key?.how === 'sent'
        ? ', which their phone sent you later, signed by the phone you met.'
        : ', which you got when you met.'
    return 'Proven to be from ' + name + ': ' + PROVED[msg.proof!.via] + how
  }
  const given = sender === null ? [] : accounts(sender, msg)
  if (trust === 'suspect' && msg.unnamed !== undefined) {
    return (
      "The server says this nick isn't logged in, but " +
      name +
      ' gave you the account ' +
      given[0] +
      ' when you met. It may not be ' +
      name +
      '.'
    )
  }
  if (trust === 'suspect') {
    return (
      'The server says this came from the account ' +
      msg.proof!.key +
      ', not ' +
      given[0] +
      ', the one ' +
      name +
      ' gave you when you met. It may not be ' +
      name +
      '.'
    )
  }
  if (trust === 'unproven' && given.length > 0) {
    return (
      'The server says this came from ' +
      name +
      "'s account: logged in as " +
      msg.proof!.key +
      ", the one they gave you when you met. That's the server's word, not a check."
    )
  }
  if (trust === 'unproven') return (UNPROVEN[msg.via] ?? UNPROVEN.irc).replace('NAME', name)
  return ''
}

const PROVED: Record<string, string> = {
  nostr: 'signed by their Nostr key',
  log: "written in their phone's log"
}

const ANYONE = ', where anyone can use any name, so this may not be NAME.'

const UNPROVEN: Record<string, string> = {
  irc: 'Sent over IRC' + ANYONE,
  lora: 'Sent over the radio' + ANYONE,
  geo: 'You said this Bitchat user is NAME. Nothing they sent proves it.',
  ntfy: 'Sent to an ntfy topic' + ANYONE,
  nostr: "Signed by a Nostr key you didn't get from NAME in person, so it may not be theirs.",
  log: "Written in a log you didn't get from NAME in person, so it may not be theirs."
}
