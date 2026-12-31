import type { Battery } from './battery.ts'
import type { Spot } from './where.ts'
import type { Hidden } from './spam.ts'
import type { Tell } from './automated.ts'
import type { NodeUser } from './radio-link.ts'
import type { ChannelKey } from './channel-link.ts'
import type { RadioChange, RadioSettings } from './radio-settings.ts'
import type EventEmitter from 'bare-events'
import type { Alert } from 'anypath'
import type { Remote } from './devices.ts'

// The slice of a bare-meshtastic Client that ekho uses.
export interface Radio extends EventEmitter {
  // Our own node ID, like '!e2f4a910'.
  readonly id: string
  // The radio's node list, once synced: nodes it has heard of.
  readonly nodes?: Map<number, { user: unknown }>
  // What it knows of each radio, by id; and handing it one from a link, by
  // the key it was given for each (lib/sync.ts).
  readonly users?: Map<string, NodeUser>
  readonly given?: Map<string, string | null>
  // Those it said it couldn't lock a message to (lib/radio-lock.ts). It emits
  // `keys` when what it can lock to changed.
  readonly refused?: Set<string>
  give?(user: NodeUser): void
  // Its channels with their keys, by slot, and changing them
  // (lib/channel-writer.ts). It emits `channels` once they did.
  readonly channels?: RadioState['channels']
  addChannel?(channel: ChannelKey): Promise<number>
  dropChannel?(index: number): Promise<void>
  // How it's set up, null until it says; and changing that, true when the
  // radio restarts for it (lib/radio-settings.ts). It emits `settings` once
  // any of it did without.
  readonly settings?: RadioSettings | null
  // How exactly each channel is told where it is, by index.
  readonly precisions?: Map<number, number>
  change?(change: RadioChange): Promise<boolean>
  // Whether it surely heard to keep the last change; telling it again if not;
  // and asking it anything, to know it's still there.
  readonly kept?: boolean
  finish?(): Promise<void>
  asks?(): Promise<void>
  destroy?(): void
  send(
    text: string,
    opts?: {
      to?: number
      id?: number
      wantAck?: boolean
      channel?: number
      // The message it answers, by its packet's id.
      reply?: { id: number; emoji?: boolean }
    }
  ): boolean
}

// What a synced bare-meshtastic Client also knows: the radio's node list,
// its channels and its LoRa settings. Read by the app once connected.
export interface RadioState {
  nodes: Map<
    number,
    { num: number; user: { longName: string | null; shortName: string | null } | null }
  >
  channels: Map<
    number,
    { index: number; name: string | null; role: number; psk: Uint8Array | null }
  >
  config: { region: string; preset: string } | null
  nodeNum: number
  // Its battery, null until it says (lib/sync.ts).
  battery: Battery | null
  // Where each radio in its list said it was (lib/sync.ts).
  spots: Map<string, Spot>
}

export interface RadioMessage {
  from: string
  // Their full name (lib/radio-names.ts), with their short one beside it, or
  // their node's id while neither is known.
  name: string
  short?: string
  text: string
  snr: number
  rssi: number
  hops: number
  direct: boolean
  // The radio's channel it came on, by index (lib/sync.ts).
  channel?: number
  // Its own id, and the message it answers: as a reply, or as a reaction,
  // its text the emoji.
  id?: number
  reply?: number | null
  emoji?: boolean
  // Whether it came locked to our radio alone, and the key of the one that
  // sent it.
  locked?: boolean
  key?: string | null
}

export interface RadioAck {
  id: number
  delivered: boolean
  reason: string
}

export interface IrcMessage {
  from: string
  to: string
  text: string
  direct: boolean
  // The account the server says sent it: its word, not a check.
  account?: string
}

export interface Contact {
  id: string
  // The name the network gave: a node's short name or a nick.
  name: string
  // A name the user chose; shown instead of `name` when set.
  alias: string | null
  // Every Meshtastic node ID known to be this person, like '!e2f4a910'.
  nodes: string[]
  // Every IRC nick known to be this person, or the IRC channel for a channel
  // contact.
  nicks: string[]
  // Every Nostr public key (hex) known to be this person.
  nostr: string[]
  // Who they are in each Bitchat place, as the user said: Bitchat gives
  // everyone another key in every place, so each holds only there. Never a
  // way to write to them, nor proof.
  geo: PlaceKey[]
  // Their key (hex) on Bitchat's Bluetooth mesh, one for each phone they use
  // it on: what private messages to them there are locked to.
  bitchat: string[]
  // How to go on writing to those once you're apart, over Nostr, as Bitchat does
  // between favourites. Apart from `nostr`, whose keys are of people with ekho.
  far: Far[]
  // The identity key (hex) of each phone of theirs met in person: what
  // their phone proves it is when it's close by.
  ble: string[]
  // Your conversations as replicated logs, one per time you met in person,
  // oldest first: each one's id here, and the log each of their devices
  // writes in it.
  conversations: ContactLog[]
  channel: boolean
  // For a channel: the places (geohash cells) a bridge copies into it,
  // linked by the user, whose lines show here and not on their own.
  places: string[]
  // The names the user gave those places, by cell.
  placeNames: Record<string, string>
  // In the user's contacts: they chose to save this person. Anyone else
  // here is someone with a conversation, not a contact.
  saved: boolean
  // When they did, or null if that was before ekho kept it.
  savedAt: number | null
  // The private channel you share, by name, if that's how you know them:
  // from their card there, or null.
  room: string | null
  // When you met them in person and both said the words matched, or 0 if
  // that was before ekho kept the date; null if never.
  verified: number | null
  // The keys that prove a message is theirs, each for its own path. Their
  // node IDs, nicks and Nostr keys above say where to reach them; only
  // these say who wrote something.
  proofs: Proof[]
  // The IRC accounts they gave you in person, each on its server. An
  // account is only the server's word, so never proof: someone else's
  // account under their nick is a warning.
  logins: Login[]
  // The last announcement of their keys you took from each of their phones
  // (lib/keys.ts, by phone key), and the last of yours they have: theirs
  // older than this is a replay.
  seqs: Record<string, number>
  told: number
  // Connecting directly over the internet (lib/agreements.ts), or null when
  // neither of you ever wanted to.
  direct: DirectState | null
  // Keeping your Nostr messages to one relay (lib/only-relay.ts), or null
  // when neither of you ever wanted to.
  onlyRelay: OnlyRelay | null
  // Their Nostr keys you added and they haven't yours for, as far as is known,
  // until you both have each other's (lib/added.ts).
  added: AddedState[]
  // Those known to take what you send: they wrote from it, or said they added
  // yours. Kept, as the messages that show it may go.
  open: string[]
  // Someone in a private channel with you: whether they see your name there, and
  // so take what you send.
  shown: boolean
  // Telling each other which messages were read (lib/reads.ts).
  reads: ReadsState | null
  // A server, a script or a home that writes to you over ntfy
  // (lib/machines.ts), or null for anyone else.
  machine: MachineAddress | null
  // The relay a machine's pictures come through, as you picked it, or null for
  // none: it's off until then.
  pictures: string | null
  // A room with things to control (lib/fleets.ts): the key of its Master
  // Control, hex, or null for anyone else.
  fleet: string | null
  // For a channel: what in it notifies you, or null until the user chooses
  // (`Messenger.notifies` says what that means).
  notify: Notify | null
  // For a person: how long this chat is kept, or null for as long as the others
  // (lib/trimmer.ts).
  kept: Kept | null
  // You wrote to them once, though that may be gone from the chat since: never a
  // request.
  answered: boolean
}

// What a phone met on Bitchat's mesh and this one told each other.
export interface Far {
  // Their key on the mesh; null for someone who only ever wrote over Nostr.
  by: string | null
  // The Nostr key they read there; null until they make you a favourite, or
  // once they no longer do.
  key: string | null
  // Whether that key signed that it's theirs. Bitchat on Android only says so:
  // enough to write to them, never to take them for someone you know by it.
  signed: boolean
  // The Nostr key of ours they have, or null: without it they'd drop what we
  // send.
  told: string | null
  // When they said theirs: the last is the phone they use now.
  at: number
}

// You added someone by their Nostr key, and they have to add yours.
export interface AddedState {
  // Their key, and when you added it.
  key: string
  at: number
  // When they were last told, or 0.
  sent: number
  // When they added yours, by their clock, to say it back; null while they
  // haven't.
  theirs: number | null
  // You put it in by hand, so it may be mistyped.
  typed?: true
}

// How long a private chat is kept on this phone.
export type Kept = 'month' | 'all'

// What you and a contact said about keeping to one relay.
export interface OnlyRelay {
  // Whether you want to, and which.
  on: boolean
  url: string | null
  // Their key it was agreed with: another is asked anew.
  key: string | null
  // Their last ask that you said no to: a later one asks again.
  no: number
  // It ended, or something of theirs came another way since: until they
  // answer again, every relay is used.
  doubt: boolean
  // The last one agreed on, which either may have left messages at.
  was: string | null
  // What they should have heard from you, and when it last changed. `here`:
  // you both agreed, so it goes through that relay alone.
  said: { on: boolean; url: string | null; here: boolean; at: number }
  // When it was last sent, the last of yours they answered, and whether
  // they're owed an answer.
  sent: number
  seen: number
  owed: boolean
  // Other keys of theirs that may still keep to one with us, each to hear
  // that it's over: dated above what we said, with the last of theirs we had.
  left: { key: string; at: number; seen: number }[]
  // The last each other key of theirs asked, answered once.
  others: Record<string, number>
  // What they last said, whether it came through that relay, and when they
  // wrote it.
  theirs: { on: boolean; url: string | null; here: boolean; at: number; written: number } | null
}

// The key that signs a machine's messages, hex, and where it reads: a topic on
// ntfy, or Nostr relays. One or the other, as its link says.
export type MachineAddress = { key: string } & ({ inbox: string } | { relays: string[] })

// What notifies you in a channel: every message, only those with your name
// in them, or nothing.
export type Notify = 'all' | 'names' | 'none'

// What you and a contact said about connecting directly.
export interface DirectState {
  // Whether you want to.
  on: boolean
  // When they wanted to and you said no: wanting to again asks again.
  no: number
  // What they should have heard from you: which of your keys (its
  // generation), if any, who by, when that last changed, and when the wish
  // itself did.
  said: { on: boolean; key: number | null; by: string | null; at: number; wish: number }
  // When it was last sent, the last of yours they answered, and whether
  // they're owed an answer.
  sent: number
  seen: number
  owed: boolean
  // The key of yours they know, by its generation.
  has: number | null
  // What they last said: who by, and the key they answer to.
  theirs: { on: boolean; at: number; wish: number; by: string; key: string | null } | null
}

// A key that proves a message came from someone, on one path: `nostr` the
// key that signs their Nostr messages, `ble` their phone's identity key,
// `log` the log one of their devices writes in your conversation.
export interface Login {
  // The server's host, lowercase.
  server: string
  account: string
  // The nick they use it with: a line from that nick logged in as someone
  // else isn't their usual login. Their other nicks (a bridge's `name|mt`) log in
  // as whoever runs them.
  nick: string
  since: number
}

export interface Proof {
  path: 'nostr' | 'ble' | 'log' | 'machine'
  key: string
  // `met`: handed over in person, the words matched. `sent`: sent later by
  // them over a path already proven, signed by the new key itself.
  how: 'met' | 'sent'
  since: number
  // When they stopped using it: it proves only what came before.
  retired?: number
  // For a Nostr key, the phone key it came with (met, or announced): one of
  // their installs only ever retires its own.
  anchor?: string
}

// What proved who sent a message, as its carrier said: a key only they
// hold, or the account a server named. Absent when nothing did.
export interface SenderProof {
  kind: 'key' | 'server'
  key: string
  // The path that carried it.
  via: Via
  // For an account, the IRC server that named it.
  server?: string
}

// Someone in a Bitchat place: the place's cell, their key in it (hex), and
// the name they went by, `nick#beef`.
export interface PlaceKey {
  cell: string
  key: string
  name: string
}

export interface ContactLog {
  id: string
  logs: LogKeys[]
}

// A log's key and the key its entries are encrypted with, hex.
export interface LogKeys {
  key: string
  encryption: string
}

// One of the radio's channels, as ekho keeps it: never its key, only
// whether it has its own (private) or a published default one.
export interface RadioChannel {
  index: number
  name: string | null
  // 0 disabled, 1 primary, 2 secondary.
  role: number
  private: boolean
  // Tells two with a key of their own apart, and says nothing of the key.
  print?: string
}

// `log` is a contact's log, over whichever link there is (`LinkKind`);
// `ntfy-private` is a machine's: sealed messages over its ntfy server.
// `bitchat` is Bitchat's Bluetooth mesh, and `geo` its places over the internet.
export type Via = 'log' | 'bitchat' | 'lora' | 'irc' | 'nostr' | 'ntfy-private' | 'ntfy' | 'geo'

// What carries a contact's log: Bluetooth close by, or a direct connection
// over the internet.
export type LinkKind = 'bluetooth' | 'direct'

// `theirs`: whether they have it on, and since when, as they said. `said`: which
// of our own changes they were told, and `last` the newest message told as read.
export interface ReadsState {
  // Yours for this one person, where you chose it apart from everyone's.
  mine?: { on: boolean; at: number }
  theirs: { on: boolean; at: number } | null
  said: number
  last: string | null
}

export type State = 'sending' | 'sent' | 'relayed' | 'delivered' | 'failed' | 'received'

// A file in a private chat, as it was offered: the sender's name for it,
// what it's called and how big it is.
export interface SentFile {
  id: string
  name: string
  size: number
  // Recorded in a chat to be played there, and not a file like any other.
  voice?: Voice
}

// A voice note: how long it is, and how loud from start to end (lib/voice.ts);
// '' when only its length is known.
export interface Voice {
  ms: number
  shape: string
}

export interface Message {
  // Packet ID on LoRa, used to match the ack. Zero otherwise.
  id: number
  contact: string
  // Sender's name in a channel; null for our own messages and for direct ones.
  from: string | null
  // Received over LoRa in a channel: their radio's short name, where `from` is
  // its full one.
  short?: string
  text: string
  via: Via
  state: State
  reason: string | null
  hops?: number
  // Received over LoRa: its packet's id, by which others name it. Ours have
  // it as `id`.
  packet?: number
  // Said on IRC, and repeated on the mesh by a bridge's radio: the packets it
  // went out as there, by which people on the radio answer it.
  repeated?: number[]
  // On a radio channel, whether it had a key of its own when this was sent
  // or received: it can be changed later, and this stays as readable as it
  // was. By radio to one person, whether it went locked to their radio alone
  // (`private`) or under a channel's key. Left out when not known.
  key?: 'private' | 'public'
  // What it answers, over LoRa, where a reply names the packet: who said
  // it, and how it starts. Elsewhere that's written in the text itself.
  reply?: Quote
  // What it answers, by the name both ends know that message by (its `rumor`
  // or `origin`), where its path carries one: only its sender's word. The text
  // says it too.
  answers?: string
  // Received from a machine: the answers it takes, shown as buttons while it
  // waits for one (`Messenger.choices`). The text lists them too.
  choices?: string[]
  // From a machine: what on it sent this (a program, a job), as it says. The
  // text starts with it too, for lists and notifications.
  source?: string
  // Emoji people put on it over LoRa. Elsewhere they're messages, shown on
  // it all the same (`Messenger.reactions`).
  reactions?: Reaction[]
  // The carrier's own name for a message received, the same however often
  // it arrives (Bluetooth logs: the log and index), so it's kept once. On
  // ours, known once it's delivered.
  origin?: string
  // Ours, sent translated: what was typed.
  wrote?: string
  // Ours, sent as an action (`/me`): what was done. Its text is `* nick does`.
  action?: string
  // Over Nostr, or from a machine over ntfy: the message's own id (its
  // rumor's), the same on both sides, so a copy that came another way is known as this one.
  rumor?: string
  // Ours over Nostr: how many copies of it went into our log with them.
  copies?: number
  // Ours: they said they read it, as both of you share that (lib/reads.ts).
  read?: true
  // Received long after its sender wrote it (a relay held it): placed where
  // it was written, by `time`, not at the end.
  late?: boolean
  // Late, and put above where the chat was last read: still unread until
  // the chat is read again.
  unseen?: boolean
  // Marked unread by hand on this device, to come back to: until the chat is
  // read again.
  later?: boolean
  // In a log (`log`): the link that brought it, or that it went over, as
  // anypath says. Left out while it waits, or when that isn't known.
  link?: LinkKind
  // Sent only through the relay the two of you keep to, and when: until
  // they're known to have been there since, it may still wait there.
  kept?: number
  // Over Nostr: the date it goes with (ms), its own among the same words, so
  // it's the same message however often it's sent.
  dated?: number
  // Received in a Bitchat place: its cell, as a channel can have several.
  cell?: string
  // Received over IRC, from a bridge that said it first: who it was in the
  // place, from the copy folded into this one.
  place?: PlaceKey
  // Received over the other path too, from the same person: the copy that
  // was folded into this one.
  also?: Via
  // Received: what proved who sent it, if anything did (lib/trust.ts).
  proof?: SenderProof
  // Received from their radio locked with another key than the one before.
  rekeyed?: true
  // Ours, written on the other side of a bridge and copied here by it, as
  // our words in a place showing up in the channel it's bridged to: where
  // we wrote it (`bitchat bansko`, `#bansko`).
  bridged?: string
  // Received in a public chat and hidden (lib/spam.ts): why, and the
  // message it came after, where its "hidden" row goes. Kept apart from the
  // thread, never saved.
  hidden?: Hidden
  after?: number | null
  // On a line asking to connect (lib/connect.ts): our nick or node it was
  // sent to, which a yes to it answers as.
  asked?: string
  // On our own such line: answered, but by the key of someone you know, so
  // joined to nobody without you.
  answered?: true
  // Others who said the same words since, folded into this one.
  repeats?: number
  // Received from someone not proven, and looking automated: what gave it
  // away (lib/automated.ts). Marked, never hidden for it.
  automated?: Tell
  // The exact address it came from or went to: a node ID, a nick or a
  // channel. Shown in message info, since one person can have several.
  address: string | null
  time: number
  // Received well after `time`, which is its sender's: when.
  came?: number
  // Received: the order it was taken in, whatever its date: a time, later than
  // every one before it. Missing on those from before ekho kept it.
  got?: number
  // On a linked device: the message's number in the feed of the device that
  // sent or received it, by which retries and updates name it.
  ref?: number
  // The same, as the linked device first numbered its own message: kept, so
  // one still waiting there is known from it.
  local?: number
  // Over IRC, from a server that labels messages with accounts but named
  // none: its host. The server's word that the sender isn't logged in.
  unnamed?: string
  // On an ntfy topic: its title, how urgent it is and the rest, as sent
  // (lib/alerts.ts). Its text has the title and words together.
  alert?: Alert
  // A file (lib/files.ts), which its text names.
  file?: SentFile
  // A voice note received, and played here.
  heard?: true
  // Something that happened in the conversation, not words of theirs: a key
  // they added later. Never unread, never notified.
  notice?: true
  // A notice after which things start afresh, as when a puzzle is reset: a
  // line across the chat.
  change?: true
}

export interface Quote {
  packet: number
  name: string
  text: string
}

export interface Reaction {
  emoji: string
  // Who, by name and node; ours have neither.
  from: string | null
  address: string | null
  // Ours: whether it went out.
  state?: State
}

// What a linked device asks of the one holding the radio and IRC.
export type Command =
  | {
      type: 'send'
      local: number
      contact: string
      text: string
      via: Via | null
      // Sent as `/me`.
      action?: boolean
      // What was typed, when `text` is its translation.
      wrote?: string
      // The message it answers, which `text` then doesn't say.
      reply?: number
      // The same by the name both ends know it by, which `text` says too.
      answers?: string
      // Shown as private when it was sent: by a private way, or not at all.
      sealed?: true
      // What the radio's first channel was called when it was written there.
      called?: string
    }
  // An emoji on a message.
  | { type: 'react'; ref: number; emoji: string; sealed?: true }
  | { type: 'retry'; ref: number }
  | { type: 'irc'; ref: number }
  // One that waits isn't to be sent after all.
  | { type: 'cancel'; ref: number }
  // A voice note played there.
  | { type: 'heard'; ref: number }
  // The whole state again, for a device that may have missed some of it.
  | { type: 'state' }
  // Join or leave an IRC channel.
  | { type: 'channel'; name: string; join: boolean }
  // Who a nick is, asked of the phone's IRC; answered in its feed.
  | { type: 'whois'; nick: string }
  // The server's channels, asked of the phone's IRC; they come with what's
  // around it. An older phone passes it over.
  | { type: 'channels' }
  // A contact saved or taken out, renamed, or forgotten with their
  // conversation (a request deleted).
  | { type: 'save'; contact: string; saved: boolean }
  | { type: 'rename'; contact: string; alias: string | null }
  // Connect to someone directly over the internet, or not.
  | { type: 'direct'; contact: string; on: boolean }
  // What in a channel notifies you.
  | { type: 'notify'; contact: string; notify: Notify }
  // Forgotten only while still a request, with nothing newer than `last`,
  // the message last seen: a request deleted, never someone saved since.
  | { type: 'forget'; contact: string; last: number | null }
  // The messages of a chat left, gone now rather than in a week: only as it was
  // left then, `at`, null for one from before that was written down.
  | { type: 'drop'; contact: string; at: number | null }
  // Someone new, made on the linked device: the phone makes them too, under
  // the same id. Another node or nick for someone; two people joined as one.
  // `geo`: who they are in Bitchat places; `bitchat`: near you, over Bluetooth.
  | {
      type: 'contact'
      id: string
      name: string | null
      nodes: string[]
      nicks: string[]
      geo?: PlaceKey[]
      bitchat?: string[]
    }
  // A machine added there, from the address it shows.
  | ({ type: 'machine'; name: string } & MachineAddress)
  // `offered`: a radio from a link or a whois, never to take from someone the
  // phone knows, whatever the linked device had seen by then.
  | {
      type: 'address'
      contact: string
      node: string | null
      nick: string | null
      offered?: true
    }
  | { type: 'join'; contact: string; other: string; offered?: true }
  // Read up to a message, by its id.
  | { type: 'read'; contact: string; id: number }
  // A sender in public chats hidden or shown again, or always shown or not,
  // by their key on their path.
  | { type: 'mute'; key: string; name: string }
  | { type: 'unmute'; key: string }
  | { type: 'always'; key: string; name: string | null; on: boolean }
  // A place or ntfy topic followed or not, and a place read in the channel
  // a bridge copies it onto, or apart again.
  | { type: 'place'; cell: string; follow: boolean; name: string | null }
  | { type: 'topic'; url: string; follow: boolean }
  | { type: 'link'; channel: string; cell: string; link: boolean }
