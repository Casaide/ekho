import type { Contact, Message, Proof } from './types.ts'

// How far a received message is proven to come from the person it names.
// `proven`: by a key you got from them in person. `unproven`: from someone you
// met, over a path that can't tell who sent it (an IRC nick, a bridge), said
// only in a message's details, as it's nothing against them. Null when
// there's nothing to say: your own messages, and people you've never met.
// `suspect`, the only one with a word beside it: something isn't as before: the
// IRC server that someone else's account sent it, or nobody logged in, not the
// account they gave you, or their radio's key isn't the one it was.
export type Trust = 'proven' | 'unproven' | 'suspect' | null

// The path whose keys prove a message that came over each carrier.
const PATH: Record<string, Proof['path']> = {
  nostr: 'nostr',
  log: 'log',
  'ntfy-private': 'machine'
}

export function trust(sender: Contact | null, msg: Message): Trust {
  if (msg.state !== 'received' || msg.notice === true) return null
  if (sender === null) return null
  if (msg.rekeyed === true) return 'suspect'
  if (sender.verified === null) return null
  if (proves(sender, msg)) return 'proven'
  return misnamed(sender, msg) ? 'suspect' : 'unproven'
}

// Whether the IRC server says it came from another account than the one they
// gave you, or from nobody logged in.
function misnamed(sender: Contact, msg: Message): boolean {
  const given = accounts(sender, msg)
  return given.length > 0 && !given.some((a) => same(a, named(msg)!))
}

// Whether something says a message under their name isn't from them: their
// radio's key isn't the one it was, another login than theirs, or a Nostr key
// that isn't one of theirs.
export function doubted(sender: Contact, msg: Message): boolean {
  if (msg.rekeyed === true) return true
  if (proves(sender, msg)) return false
  if (misnamed(sender, msg)) return true
  return msg.proof?.kind === 'key' && msg.proof.via === 'nostr' && !signed(sender, msg)
}

// Whether it came locked with the key our radio knows theirs by.
function byRadio(msg: Message): boolean {
  return msg.proof?.via === 'lora'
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
      (p.path === path || (p.path === 'machine' && proof.via === 'nostr')) &&
      p.key === proof.key &&
      (p.retired === undefined || msg.time < p.retired)
  )
}

// Whether it came with a key they hold, though they may never have shown it
// in person: it's from whoever you've been writing to by that name.
export function signed(sender: Contact, msg: Message): boolean {
  if (proves(sender, msg)) return true
  if (byRadio(msg)) return msg.rekeyed !== true
  const proof = msg.proof
  if (proof?.kind !== 'key') return false
  return proof.via === 'nostr'
    ? sender.nostr.includes(proof.key) ||
        sender.far.some((f) => f.key === proof.key && (f.signed || f.by === null))
    : proof.via === 'bitchat' && sender.bitchat.includes(proof.key)
}

// What's different about a message, beside its time: the plain fact, and never
// a doubt about who sent it. Null when nothing is.
export function changed(trust: Trust, msg: Message): string | null {
  if (trust !== 'suspect') return null
  return msg.rekeyed === true ? "their radio's key changed" : 'not their usual login'
}

// The rest of it, in plain words when the message is tapped. `sender`,
// for how their key came and what their IRC account says.
export function explain(
  trust: Trust,
  name: string,
  msg: Message,
  sender: Contact | null = null
): string {
  const machine = msg.proof?.via === 'ntfy-private' || (sender?.machine ?? null) !== null
  if (trust === 'proven' && machine) {
    return 'From ' + name + ': signed by its key, which you got when you added it.'
  }
  if (msg.rekeyed === true) {
    return (
      'Locked with another key than the radio of ' +
      name +
      " used before. That's normal after it's reset or replaced."
    )
  }
  if (trust === 'proven') {
    // Folded, it may be the copy from the other path that proved it.
    const key = sender?.proofs.find((p) => p.key === msg.proof!.key)
    const how =
      key?.how === 'sent'
        ? ', which their phone sent you later, signed by the phone you met.'
        : ', which you got when you met.'
    return 'From ' + name + ': ' + PROVED[msg.proof!.via] + how
  }
  const given = sender === null ? [] : accounts(sender, msg)
  if (trust === 'suspect' && msg.unnamed !== undefined) {
    return (
      'Sent without logging in to the server. ' + name + ' usually logs in as ' + given[0] + '.'
    )
  }
  if (trust === 'suspect') {
    return (
      'Sent logged in to the server as ' +
      msg.proof!.key +
      '. ' +
      name +
      ' usually logs in as ' +
      given[0] +
      '.'
    )
  }
  if (trust === 'unproven' && given.length > 0) {
    return (
      'The server says this came from ' +
      name +
      "'s account: logged in as " +
      msg.proof!.key +
      ', the one they gave you when you met.'
    )
  }
  if (trust === 'unproven' && byRadio(msg)) {
    return 'From the radio of ' + name + ': only the radio with its key can have sent it.'
  }
  if (trust === 'unproven') return (UNPROVEN[msg.via] ?? UNPROVEN.irc).replace('NAME', name)
  return ''
}

const PROVED: Record<string, string> = {
  nostr: 'signed by their Nostr key',
  log: "written in their phone's log"
}

const UNPROVEN: Record<string, string> = {
  irc: 'From the nick of NAME.',
  lora: 'From the radio of NAME, as it names itself.',
  geo: 'From the Bitchat user you said is NAME.',
  bitchat: 'From NAME: signed by the key of their Bitchat.',
  ntfy: 'Sent to an ntfy topic, which only goes by the name given.',
  nostr: 'From NAME: signed by a Nostr key of theirs.',
  log: "From NAME: written in their phone's log."
}
