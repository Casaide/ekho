import EventEmitter from 'bare-events'
import { joined } from './only-relay.ts'
import { joinedReads } from './reads.ts'
import { radioLock, type Unlocked } from './radio-lock.ts'
import type Towns from './towns.ts'
import Contacts, {
  displayName,
  hasPrivateWay,
  isAsked,
  knownFrom,
  migrate,
  inboxOf,
  machineRelays,
  nostrKeys,
  onlyFar,
  onlyRelay,
  openKeys,
  waysTo,
  onlyInPlaces,
  isPassing,
  onlyNear,
  isPerson,
  type Address,
  type ContactEntry,
  type Named
} from './contacts.ts'
import Heard from './heard.ts'
import type { Through } from './hops.ts'
import AnyPath from 'anypath'
import IrcCarrier from 'anypath/irc'
import { prefix, read as readReply, unquoted, words } from 'anypath/replies'
import { withoutSource } from 'anypath/source'
import type { Quoted } from 'anypath/replies'
import { read as readMentions, write as writeMention } from 'anypath/mentions'
import type { Mentioned } from 'anypath/mentions'
import LoraCarrier from 'anypath/lora'
import { meshId } from 'anypath/bitchat'
import { size } from './sizes.ts'
import { clean } from './files.ts'
import { lasts, readVoice, soundLength } from './voice.ts'
import { bare, bridgedAs, unmarked } from './nicks.ts'
import type { Node } from './presence.ts'
import type { RadioName } from './radio-names.ts'
import { radioName } from './radio-names.ts'
import { isEmoji, isReaction } from './reactions.ts'
import { holdsKey } from './channel-link.ts'
import type { Busy } from './busy.ts'
import { goes } from './trimmer.ts'
import type { Alert, Carrier, Incoming, Outgoing, Peer, Sent } from 'anypath'
import { ircLower } from './irc.ts'
import type Irc from './irc.ts'
import type {
  LogKeys,
  Command,
  Contact,
  Far,
  IrcMessage,
  Login,
  MachineAddress,
  LinkKind,
  Message,
  Kept,
  Notify,
  PlaceKey,
  Proof,
  Quote,
  Radio,
  RadioChannel,
  RadioMessage,
  Reaction,
  SentFile,
  SenderProof,
  Via
} from './types.ts'
import { doubted, vouched, proves, trust, type Trust } from './trust.ts'
import { isPacketText } from './packet-text.ts'
import Shield, { foldable, skeleton, type Hidden, type Standing } from './spam.ts'
import Tells from './automated.ts'
import b4a from 'b4a'
import crypto from 'hypercore-crypto'
import { parts } from './links.ts'
import { read } from './older.ts'
import { add, follows, full, start, type Block } from './pasted.ts'
import { MESH, isRadioRoom, roomId, roomName } from './radio-rooms.ts'
import { CONNECT, answer, answered, invite, invited, newCode, type Invitation } from './connect.ts'
import { TYPE as ADDED } from './added.ts'
import MachinePictures, { TYPE as PICTURE, pictureName, readPart } from './machine-pictures.ts'
import { TYPE as KEYS, announce, read as readKeys, type Own } from './keys.ts'

const HOUR = 60 * 60_000
// New people from private channels who can write as people you know, an hour.
const MATES = 8
// A yes to connecting a relay didn't take waits this long, doubling; the same
// one goes again only after this long.
const ANSWER_RETRY = 60_000
const ANSWER_AGAIN = 5 * 60_000

export interface MessengerOptions {
  contacts?: Contacts
  heard?: Heard
  now?: () => number
  // Our own radio's node ID, once one is connected.
  node?: string | null
  channelName?: string
  // Whether messages on the radio's channels show, each in its own
  // conversation. Off by default: only direct messages arrive.
  mesh?: boolean
  // The ones kept hidden all the same, by their conversation's id.
  hiddenRooms?: string[]
  // The IRC channel a bridge mirrors the radio's primary channel to, if
  // any: then it and the mesh channel are one conversation.
  ircChannel?: string | null
  // The IRC server's host: an account it names is that server's.
  ircServer?: string | null
  // Every other IRC channel joined.
  ircChannels?: string[]
  // Conversations as replicated logs (anypath's LogCarrier), carried over
  // Bluetooth between phones close by, and on by any device that has them.
  logs?: Logs
  // Nostr direct messages, through anypath's NostrCarrier with its relays.
  nostr?: Nostr
  // ntfy topics, through anypath's NtfyCarrier, and the topics followed.
  ntfy?: Carrier & { follow(url: string): void; unfollow(url: string): void }
  // Bitchat location channels, through anypath's GeoCarrier, and the
  // places (geohash cells) followed.
  geo?: Geo
  places?: string[]
  // What to call a place when the user hasn't named it: its town.
  towns?: Towns
  topics?: string[]
  // Pictures from machines, kept as their parts come.
  pictures?: MachinePictures
  // What toJSON() returned last run: contacts and threads.
  state?: SavedState | null
  // Whether this is a linked device: what it was sending may have gone since,
  // which its phone will say.
  linked?: boolean
  // Messages kept per thread when saving.
  keep?: number
  // Hidden lines kept per public chat, never saved.
  hiddenKept?: number
  // Runs what takes a while once what was just written shows. At once by
  // default.
  later?: (fn: () => void) => void
}

// Conversations as replicated logs: anypath's LogCarrier, as Messenger uses it.
export type Logs = Carrier & {
  follow(id: string, follow: { logs: LogKeys[]; devices: string[] }): void
  unfollow(id: string, opts?: { purge?: boolean }): Promise<void>
  trim(id: string, before: number): Promise<void>
}

export interface SavedState {
  contacts: Contact[]
  threads: Record<string, Message[]>
  // The last message read in each conversation; missing in older state.
  read?: Record<string, number>
  // When each node was last heard on LoRa; missing in older state.
  heard?: Record<string, number>
  // Senders muted in public chats, and senders in places always shown: by
  // `senderKey`, with the name they went by. Missing in older state.
  muted?: Sender[]
  always?: Sender[]
  // Your own keys as last told to the people you met; missing in older state.
  mine?: Mine
  // Channels, places and topics left, by id: their messages go a while
  // after. Missing in older state.
  parted?: Record<string, Parted>
  // Which chats these are, by an id made with the first of them; missing in
  // older state. A phone that couldn't read its chats has others.
  chats?: string
  // Chats whose oldest messages aren't here, or aren't in this: a linked device
  // keeps those it has. Missing in older state.
  cut?: string[]
  // Until when each chat's messages were removed, by when they were written: a
  // linked device removes its own. Missing in older state.
  trimmed?: Record<string, number>
  // Of those chats, what's from before then and still here, by number.
  still?: Record<string, number[]>
  // Lately removed messages by name, and when: copies of them stay gone.
  gone?: Record<string, number>
  // The radio's first channel, whose chat goes by its place, when it's a
  // private one. Missing in older state.
  first?: First | null
  // What the first channel's chat was last called, and where it went.
  moved?: { called: string; id: string } | null
}

interface First {
  name: string
  print?: string
}

// How a linked device takes a whole state (`adopt`).
export interface Adopting {
  // Sent here and not read by the phone yet, by their numbers here. Missing
  // from a phone that doesn't say how far it read.
  unread?: Set<number>
  // The first state since it was linked: nothing in it is news.
  first?: boolean
}

// A chat you left: when, what it was called, and what you had chosen for it.
export interface Parted {
  at: number
  name: string
  alias: string | null
  notify: Contact['notify']
}

export interface Sender {
  key: string
  name: string
}

// Your keys as last announced (lib/keys.ts): `seq` rises with each change.
export interface Mine {
  seq: number
  nostr: string | null
  ble: string | null
  irc: { server: string; account: string; nick: string } | null
}

export interface Status {
  radio: boolean
  irc: boolean
  heard: number
  route: Via
  // The paths that can send now, in the order they're tried: a linked
  // device names the path a message will take before the phone answers.
  live?: Via[]
  // The ways still connecting there, for a linked device to keep showing
  // what it did (lib/steady.ts): never for how a message goes.
  coming?: string[]
}

// The order paths are tried in.
export const PREFER = ['log', 'bitchat', 'lora', 'nostr', 'ntfy-private', 'irc', 'ntfy', 'geo']

// How far back the words a reply or an emoji quotes are looked for, where they
// are all it says: older ones that begin alike are likelier another message,
// and an emoji's own line isn't shown once it's on one.
const DAY = 24 * 60 * 60_000
const REPLY_BACK = 7 * DAY
const REACTION_BACK = DAY

// Ways that seal and sign each message before it goes, in JavaScript: slow
// enough on a phone to be felt.
const SLOW = ['nostr', 'ntfy-private']

// How long the messages of a channel, place or topic you left are kept, to have
// them back by joining again.
export const PARTED = 7 * DAY

// How much of a message a reply keeps, to show above it.
const QUOTED = 120
// Reactions shown on one message, and from any one person.
const REACTIONS = 40
const EACH = 3

// How long after its sender wrote it a message comes in to be late: put
// where it was written and marked so. Wide enough that a phone whose clock
// runs a little slow isn't late every time.
const LATE = 5 * 60 * 1000

// How long a removed message is known by its name, in case a copy comes.
const GONE = 14 * 24 * 60 * 60 * 1000
// How far up a late message goes, at most: among the lines a chat shows
// and keeps, never buried where nobody scrolls.
const LATE_BACK = 20

// A message of ours over Nostr, sent again over our log once it reaches
// them: the data's type, and how far back one still goes (a relay keeps
// wraps about this long), in the last so many lines.
export const AGAIN = 'ekho/again'
// Their answer: they have it. Only that says delivered, as an ekho from
// before keeps the copy in the log and never reads it.
export const AGAIN_GOT = 'ekho/again/got'
const AGAIN_BACK = 2 * 24 * 60 * 60 * 1000
const AGAIN_LINES = 50
// How many copies of one go in the log at most: an ekho that never answers
// would get another every run, in a log that never shrinks.
const AGAIN_TRIES = 3
// A line from before rumor ids is the original when its words match and it
// came this close to when the copy says it was written.
// New people who may write from Bitchat's mesh, in how long.
const NEW_NEAR = { most: 20, within: 60 * 60_000 }
const AGAIN_NEAR = 10 * 60 * 1000

// How far apart the same message over both paths can arrive and still be
// taken as one.
const TWIN_WINDOW = 2 * 60 * 1000

// Text compared as words, whatever the spacing.
function same(text: string): string {
  return text.trim().replace(/\s+/g, ' ')
}

// Whether what a bridge's radio said is a line from IRC, with who said it
// before it or not, or a part of one too long for a packet. A paste is repeated
// a line at a time.
function repeats(text: string, nick: string, line: string): 'whole' | 'part' | null {
  const [heard, whole] = [same(text), same(line)]
  const starts = [nick + ': ', '<' + nick + '> ', '[' + nick + '] ', '(' + nick + ') ']
  const named = starts.find((start) => heard.toLowerCase().startsWith(start.toLowerCase()))
  const words = named === undefined ? heard : heard.slice(named.length)
  const each = [whole, ...line.split('\n').map(same)]
  if (each.includes(heard) || each.includes(words)) return 'whole'
  return words.length >= PART && whole.includes(words) ? 'part' : null
}

// How much of a line is surely a part of it, and the most packets each line is
// kept with.
const PART = 20
const REPEATS = 4

// What the motaba bridge's radios, which repeat IRC lines onto the mesh, have
// for a short name, or for their only one.
const BRIDGE = 'irc'

// Where a line asking to connect has got to (Messenger.askStands).
export type AskStands = 'yes' | 'waiting' | 'open'

// The core of ekho: one thread per person, LoRa first, IRC when no LoRa node
// has been heard. The radio is a bare-meshtastic Client and the IRC side an
// Irc; either is attached when it connects.
//
// States: sending -> delivered | failed for LoRa direct messages. LoRa
// channel messages and IRC messages go to sent, as neither has receipts.
//
// Events: message (msg, contact), update (msg), contacts, status, data (incoming, contact)
// for data from a saved contact, left (contact) when you no longer keep to one
// relay with them, and what's there may go unread, came (incoming, contact) for anything over
// Nostr from someone known, before it's taken, took (contact, name) for each message a
// person sent over it, however often it comes, dropped (id) when the messages of a
// chat you left went, parted (id) when a channel, place
// or topic with messages is left.
export default class Messenger extends EventEmitter {
  contacts: Contacts
  heard: Heard
  now: () => number
  node: string | null
  radio: Radio | null
  irc: Irc | null
  chats: string
  // Those whose oldest messages were let go of.
  _cut: Set<string>
  // Until when each chat's were removed.
  _trimmed: Map<string, number>
  // Lately removed messages by their senders' names for them, and when.
  _gone: Map<string, number>
  // Whether a message is still needed by something else, as by a file on its way
  // (lib/attachments.ts).
  needs: (msg: Message) => boolean
  // On a linked device: people joined on the phone, and places linked into a
  // channel there, by their old id, until all their messages come.
  _became: Map<string, string>
  // The mesh channel, while the radio's channels show.
  channel: Contact | null
  keep: number
  // On a linked device, the radio and IRC are another device's: sends go to
  // it through relay, and remote is its status, as its feed last said.
  relay: ((command: Command) => void) | null
  remote: Status | null
  // Someone's name and the private channel you share, by their Nostr key; null
  // for anyone in none with you. The app sets it once rooms start.
  roommate: (key: string) => { name: string; room: string } | null
  // Whether someone in one sees your name there, so their ekho lets you in; null
  // when that isn't known.
  seen: (key: string) => boolean | null
  // Saved lines changed since: found at start to be our own bridged echoes, or
  // a file that arrived. A feed that starts after says them all again.
  rechecked: number

  _threads: Map<string, Message[]>
  _parted: Map<string, Parted>
  _read: Map<string, number>
  _got: number
  _radioChannels: Map<string, number>
  // What the radio last said its channels are.
  _channels: RadioChannel[]
  _first: First | null
  _moved: { called: string; id: string } | null
  // Whether they show, but for those hidden on their own; and the
  // conversation each has, by its index.
  mesh: boolean
  hiddenRooms: Set<string>
  _rooms: Map<number, string>
  // Our reactions waiting for their ack, by packet.
  _reacting: Map<number, { msg: Message; reaction: Reaction }>
  // Linked: whether the phone knows replies and reactions (lib/mirror.ts).
  answers: boolean
  // And whether it takes `drop`.
  drops: boolean
  // And `cancel`.
  cancels: boolean
  // The IRC channel paired with the mesh channel, and the mesh channel's name.
  _meshIrc: string | null
  _channelName: string
  // The IRC server's host, for the accounts it names.
  ircServer: string | null
  // The carriers, LoRa preferred: which one a message takes is theirs to
  // say. The radio and IRC are handed to them as they connect.
  paths: AnyPath
  lora: LoraCarrier
  ircCarrier: IrcCarrier
  logs: Logs | null
  nostr: Nostr | null
  // Private messages with machines, once lib/machines.ts has started.
  machines: Carrier | null
  // Pictures from machines over Nostr, in parts until whole.
  pictures: MachinePictures
  ntfy: Ntfy | null
  geo: Geo | null
  // Bitchat's Bluetooth mesh, once lib/near.ts has started.
  bitchat: Bitchat | null
  // Town names for places, when the app has its list.
  towns: Towns | null
  // Places seen copied onto a channel by a bridge, and not linked yet: the
  // channel's id for each cell.
  _bridges: Map<string, string>
  // On a linked device: saved contacts whose phone the phone holding the
  // paths has linked over Bluetooth now, by contact id.
  near: Set<string>
  // On a linked device: whether the phone's radio locks messages to each
  // person's, by id, or why not, as it last said.
  locks: Record<string, 'locked' | Unlocked>
  // Saved contacts connected directly over the internet and not close by
  // too, by id: their log reaches them, first, as close by.
  across: Set<string>
  // On a linked device, who's near its phone on Bitchat's mesh, by id.
  meshed: Set<string>
  // When each new person there first wrote, of late.
  _newNear: number[]
  // The Nostr keys said by people on Bitchat's mesh who aren't contacts yet, by
  // their key there.
  _routes: Map<string, Route>
  // Telling someone there ours: what's on its way, and when each was last
  // tried.
  _sharing: Map<number, { by: string; key: string }>
  _shared: Map<string, number>
  // The ways still connecting, as the app says.
  coming: () => string[]
  // Your keys as last announced, and the secrets that sign them this run.
  _mine: Mine
  _own: Own | null
  // Your announcement for the current `seq`, signed once, and the sends of
  // it still under way, by carrier and id.
  _body: string | null
  _telling: Map<string, { contact: string; via: string; seq: number }>
  // Places the user chose to keep apart from their bridged channel.
  _apart: Set<string>
  // What's hidden in public chats (lib/spam.ts), and the lines hidden, by
  // chat. Muted senders and those always shown, by `senderKey`.
  shield: Shield
  // What gives a line away as automated (lib/automated.ts).
  tells: Tells
  hiddenKept: number
  _hidden: Map<string, Message[]>
  _muted: Map<string, string>
  // Radios by id, as last told (`nameRadios`).
  _radioNames: Map<string, RadioName>
  _always: Map<string, string>
  // When each new person from a private channel wrote, this last hour.
  _mates: number[]
  // Nostr keys let in, as relays were last asked about, with whether they're saved;
  // and those turned away.
  _let: Map<string, boolean>
  _turned: Set<string>
  // When relays were last asked for what those in a private channel sent.
  _asked: number
  // Those asked whether they had added you, this run.
  _whether: Set<string>
  // Each message's words as a reply quotes them, while its text stays: of
  // each line, over IRC, where each was a message to whoever answers.
  _quotables: WeakMap<Message, { text: string; words: string[] }>
  // The last IRC message of each chat, which its next line may go on from.
  _blocks: Map<string, Block>
  // Your last yes to each key that asked to connect: when to try it again,
  // how long the wait is after, and what it's sent as once it's on its way.
  _answers: Map<
    string,
    { code: string; body: string; since: number; at: number; wait: number; sent: string | null }
  >

  // Messages in their thread but not handed to their carrier yet, oldest
  // first, and what runs that once they show.
  _unsent: { contact: Contact; msg: Message }[]
  _later: (fn: () => void) => void
  // Messages awaiting their carrier's word, by carrier and its id for them.
  _pending: Map<string, Message>
  // Private messages waiting for a private way to whoever they're for, each
  // with when to try it next.
  _waiting: Map<Message, number>
  // Of those, the ones gone to our radio and not answered for, by when: it has
  // little room, so they go to it one at a time.
  _aired: Map<Message, number>
  // When a relay first said it was too busy for one.
  _refused: WeakMap<Message, number>
  // The relays that got a copy of one still waiting.
  _copiedTo: WeakMap<Message, string[]>
  // The relays what you send someone over Nostr may go to, or null for every
  // one (lib/only-relay.ts).
  relaysTo: (contact: Contact | null) => string[] | null
  // Those that get a copy besides, which says nothing of it reaching them.
  relaysToo: (contact: Contact | null) => string[]
  // Has all this kept on the disk for good, before what waited goes.
  saving: () => void
  // Copies over the log of messages sent over Nostr, by the log's id, and
  // the messages they copy: this run's, so after a restart each goes again
  // once and the other side keeps one.
  _again: Map<string, Message>
  _sentAgain: Set<Message>
  _againSoon: boolean
  // The conversations followed, and what with.
  _followed: Map<string, string>
  // Mirroring another device, whose contacts these are now.
  mirrored: boolean
  // The names others know us by, as the app has them: our nick though IRC is
  // down or another device holds it, and our radio's.
  names: () => (string | null)[]
  // Who a node is, as the app has them, to name them where nodes say nothing.
  who: (node: string) => Mentioned
  // On a linked device, the phone's Nostr key, once it said.
  phone: string | null
  _unradio: (() => void) | null
  _unirc: (() => void) | null

  constructor(opts: MessengerOptions = {}) {
    super()

    this.contacts = opts.contacts ?? new Contacts()
    this.heard = opts.heard ?? new Heard()
    this.now = opts.now ?? Date.now
    this.node = opts.node ?? null
    this.radio = null
    this.irc = null
    this.keep = opts.keep ?? 500
    this.relay = null
    this.remote = null
    this.roommate = () => null
    this.seen = () => null
    this.rechecked = 0

    this._unsent = []
    this._later = opts.later ?? ((fn) => fn())
    this._threads = new Map()
    this._parted = new Map()
    this._read = new Map()
    this._got = 0
    this._radioChannels = new Map()
    this._channels = []
    this._first = null
    this._moved = null
    this.mesh = false
    this.hiddenRooms = new Set(opts.hiddenRooms ?? [])
    this._rooms = new Map()
    this._reacting = new Map()
    this.answers = false
    this.drops = true
    this.cancels = true
    this.lora = new LoraCarrier(this.heard)
    this.ircCarrier = new IrcCarrier({ now: this.now })
    this.logs = null
    this.nostr = opts.nostr ?? null
    this.machines = null
    this.pictures = opts.pictures ?? new MachinePictures({ now: () => this.now() })
    this.ntfy = opts.ntfy ?? null
    this.geo = opts.geo ?? null
    this.bitchat = null
    this.towns = opts.towns ?? null
    this._bridges = new Map()
    this.names = () => []
    this.who = (node) => ({ node })
    this._quotables = new WeakMap()
    this._blocks = new Map()
    this.coming = () => []
    this.near = new Set()
    this.locks = {}
    this.across = new Set()
    this.meshed = new Set()
    this._newNear = []
    this._routes = new Map()
    this._sharing = new Map()
    this._shared = new Map()
    this._mine = { seq: 0, nostr: null, ble: null, irc: null }
    this._own = null
    this._body = null
    this._telling = new Map()
    this._apart = new Set()
    this.shield = new Shield({ now: () => this.now() })
    this.tells = new Tells()
    this.hiddenKept = opts.hiddenKept ?? 200
    this._hidden = new Map()
    this._muted = new Map()
    this._radioNames = new Map()
    this._always = new Map()
    this._mates = []
    this._let = new Map()
    this._turned = new Set()
    this._asked = -Infinity
    this._whether = new Set()
    this._answers = new Map()
    // Bluetooth first for whoever is close by: no airtime, no internet, and
    // delivered. Nostr before IRC: private, where both reach someone.
    this.paths = new AnyPath(
      [
        this.lora,
        ...(this.nostr === null ? [] : [this.nostr]),
        this.ircCarrier,
        ...(this.ntfy === null ? [] : [this.ntfy]),
        ...(this.geo === null ? [] : [this.geo])
      ],
      {
        prefer: PREFER,
        now: this.now,
        // A node, nick or key belongs to the contact that has it.
        identify: (carrier, address) => {
          const contact =
            carrier === 'lora'
              ? this.contacts.byNode(address)
              : carrier === 'nostr'
                ? this._onNostr(address)
                : carrier === 'log'
                  ? (this.contacts.byLog(address) ?? this.contacts.byBle(address))
                  : carrier === 'ntfy-private'
                    ? this.contacts.byMachine(address)
                    : carrier === 'bitchat'
                      ? this.contacts.byBitchat(address)
                      : this.contacts.byNick(address)
          return contact?.id ?? null
        }
      }
    )
    this.paths.on('sent', (sent) => {
      this._onsent(sent as Sent)
      this._ontold(sent as Sent)
    })
    // A path came up: anyone still to hear of your keys may be reachable.
    this.paths.on('update', () => {
      this.sendWaiting()
      this._sendAnswers()
      this._announce()
      // What can send changed: linked devices hear it with the status.
      this.emit('status')
    })
    // IRC lines come through anypath: from our own connection, or from a
    // linked device's history (dated when said), once each.
    this.paths.on('message', (msg) => {
      const m = msg as Incoming
      if (m.via === 'irc') this._onirc(m as IrcMessage, m.at)
      else if (m.via === 'log' && m.data !== undefined) this._ondata(m)
      else if (m.via === 'log') this._onlog(m)
    })
    if (this.nostr !== null) this._hookNostr(this.nostr)
    if (this.ntfy !== null) this.ntfy.on('message', (m: any) => this._onntfy(m))
    if (this.geo !== null) this.geo.on('message', (m: any) => this._ongeo(m))

    this._pending = new Map()
    this._waiting = new Map()
    this._aired = new Map()
    this._refused = new WeakMap()
    this._copiedTo = new WeakMap()
    this.relaysToo = () => []
    this.saving = () => {}
    // Your keys, told them where they may never look: told again.
    this.on('left', (contact: any) => {
      contact.told = 0
      this._announce()
    })
    this.relaysTo = (contact) => {
      const url = contact === null ? null : onlyRelay(contact)
      return url === null ? null : [url]
    }
    this._again = new Map()
    this._sentAgain = new Set()
    this._againSoon = false
    this._followed = new Map()
    this.mirrored = false
    this.phone = null
    this._unradio = null
    this._unirc = null

    this.chats = opts.state?.chats ?? b4a.toString(crypto.randomBytes(16), 'hex')
    this._cut = new Set()
    this._trimmed = new Map()
    this._gone = new Map()
    this.needs = () => false
    this._became = new Map()
    if (opts.state) this._restore(opts.state, opts.linked === true)
    this._let = this._letKeys()
    this.on('contacts', () => this._askAgain())
    if (opts.logs) this.setLogs(opts.logs)

    // The mesh channel goes by its IRC channel's name when it has one.
    this._meshIrc = opts.ircChannel ?? null
    this.ircServer = opts.ircServer?.toLowerCase() || null
    this._channelName = opts.channelName ?? 'mesh'
    const mesh = opts.mesh ?? false
    const meshId = mesh ? (this._meshIrc ?? MESH) : null
    // Until the radio says its channels, those it had.
    const rooms = this.contacts
      .all()
      .filter((c) => mesh && isRadioRoom(c) && !this.hiddenRooms.has(c.id))
      .map((c) => c.id)

    // A channel saved under an older name, or since left, is dropped.
    const topics = opts.topics ?? []
    const places = opts.places ?? []
    const kept = new Set([
      ...rooms,
      ...(meshId === null ? [] : [meshId]),
      ...(opts.ircChannels ?? []),
      ...topics,
      ...places.map((cell) => PLACE + cell)
    ])
    for (const c of this.contacts.all()) {
      if (c.channel && !kept.has(c.id)) this.contacts.remove(c)
    }
    for (const name of opts.ircChannels ?? []) if (name !== meshId) this.addChannel(name)
    for (const url of topics) this.followTopic(url)
    for (const cell of places) this.followPlace(cell)
    // Best effort over saved lines: an odd old one must cost only the
    // recheck, never the saved messages (ekho starts this part as a whole).
    try {
      this._recheck()
    } catch {}
    // Said before ekho knew them for what they are.
    try {
      this.rechecked += this._sweep('packet', (m) => isPacketText(m.text))
    } catch {}

    this.channel = null
    if (mesh) this.setMesh(true)
  }

  // Show the radio's channels, each in its own conversation, or hide them:
  // then only direct messages arrive by radio. An IRC channel paired with
  // one stays joined, as an IRC channel like any other.
  setMesh(on: boolean): void {
    if (on === this.mesh) return
    this.mesh = on
    this._openMesh()
    if (!on) {
      for (const c of this.contacts.all()) if (isRadioRoom(c)) this.contacts.remove(c)
    }
    // Only an unnamed public primary pairs with an IRC mesh channel, so the
    // pairing is worked out again from what the radio said.
    this._pair()
    this.emit('contacts')
  }

  // One of the radio's channels shown or hidden on its own, by its
  // conversation's id. What it said so far is kept.
  showRoom(id: string, on: boolean): void {
    if (on) this.hiddenRooms.delete(id)
    else this.hiddenRooms.add(id)
    this._openMesh()
    this._pair()
    this.emit('contacts')
  }

  // The radio's channels as conversations, shown or not; and any it had,
  // still here for what they said (`channel` null).
  radioRooms(): { id: string; name: string; channel: RadioChannel | null; shown: boolean }[] {
    const on = this._channels
      .filter((c) => c.role !== 0)
      .map((channel) => {
        const id = this._rooms.get(channel.index)!
        return { id, name: roomName(channel), channel, shown: this._shows(channel.index) }
      })
    const gone = this.contacts
      .all()
      .filter((c) => c.id !== MESH && isRadioRoom(c) && !on.some((room) => room.id === c.id))
      .map((c) => ({ id: c.id, name: c.name, channel: null, shown: true }))
    return [...on, ...gone]
  }

  _shows(index: number): boolean {
    return this.mesh && !this.hiddenRooms.has(this._rooms.get(index) ?? '')
  }

  // The mesh channel: the radio's first, or an IRC channel with it.
  _openMesh(): void {
    const id = this._meshIrc ?? MESH
    const on = this.mesh && !this.hiddenRooms.has(id)
    if (on === (this.channel !== null)) return
    if (on) {
      this.channel =
        this.contacts.get(id) ??
        (this._meshIrc === null
          ? this.contacts.add({ id: MESH, name: this._channelName, channel: true })
          : this.contacts.add({ name: this._channelName, nick: this._meshIrc, channel: true }))
      this._rejoined(this.channel)
    } else {
      if (this._meshIrc === null) this.contacts.remove(this.channel!)
      this.channel = null
    }
  }

  // Heard after a silence, a node may change how messages go: said at once,
  // as the screen says who can read them.
  _mark(node: string): void {
    const news = !this.heard.recent(node)
    this.heard.mark(node)
    if (!news) return
    // The radio may reach whoever something waits for.
    this.sendWaiting()
    this.emit('status')
  }

  // Called every few seconds while the app runs: one not heard for a while
  // changes how messages go too, with nothing arriving to say so.
  checkHeard(): void {
    if (this.heard.lapsed()) this.emit('status')
  }

  // Attach a connected radio. A previous one, after a reconnect, is let go.
  setRadio(radio: Radio): void {
    // One that never said it closed.
    if (this._unradio !== null) this._radioGone()

    this.radio = radio
    // The radio hands over what it kept while we weren't connected.
    this.shield.catchUp()
    this.lora.attach(radio)
    this._unradio = listen(radio, {
      message: (m: RadioMessage) => this._onradio(m),
      position: (p: { from: string }) => this._mark(p.from),
      telemetry: (t: { from: string }) => this._mark(t.from),
      through: (id: string, through: Through) => this.heard.came(id, through),
      keys: () => {
        // It may be able to lock what waited for that.
        this.sendWaiting()
        this.emit('status')
      },
      close: () => {
        this._radioGone()
        this.emit('status')
      }
    })

    this.emit('status')
  }

  // Whether what it was sending went out isn't known now: another try is one tap.
  _radioGone(): void {
    this.radio = null
    this._aired.clear()
    this._unradio!()
    this._unradio = null
    for (const { msg, reaction } of this._reacting.values()) {
      reaction.state = 'failed'
      this.emit('update', msg)
    }
    this._reacting.clear()
    // Still kept: connected again, the radio may say it arrived.
    for (const [key, msg] of this._pending) {
      if (!key.startsWith('lora:') || msg.state !== 'sending') continue
      msg.state = 'failed'
      msg.reason = 'INTERRUPTED'
      this.emit('update', msg)
    }
  }

  // Attach an IRC client. A previous one, after a reconnect, is let go.
  setIrc(irc: Irc): void {
    if (this._unirc !== null) this._unirc()

    this.irc = irc
    this.ircCarrier.attach(irc)
    this._unirc = listen(irc, {
      ready: () => this.emit('status'),
      close: () => {
        this.irc = null
        this._unirc!()
        this._unirc = null
        this.emit('status')
      }
    })

    this.emit('status')
  }

  // A new contact, from someone seen around or entered by hand.
  addContact(entry: ContactEntry): Contact {
    const contact = this.contacts.add(entry)
    contact.name = this._radioNamed(contact) ?? contact.name
    for (const key of contact.nostr) this._unclaim(key, contact)
    this.emit('contacts')
    // Linked: the phone makes them too, under the same id, before anything
    // is sent to them or said about them.
    if (!contact.channel) {
      this._ask({
        type: 'contact',
        id: contact.id,
        name: contact.name,
        nodes: contact.nodes,
        nicks: contact.nicks,
        ...(contact.geo.length === 0 ? {} : { geo: contact.geo }),
        ...(contact.bitchat.length === 0 ? {} : { bitchat: contact.bitchat })
      })
    }
    return contact
  }

  // Whoever wrote a line in a Bitchat place, or near you, as a contact: someone
  // new if the user hasn't said who they are.
  placePerson(msg: Message): Contact {
    if (msg.via === 'bitchat') return this.nearPerson(msg.address!, msg.from!.slice(0, -5))
    const who = this._placeKey(msg)!
    const known = this.contacts.byGeo(who.key)
    if (known === null) return this.addContact({ geo: [who] })
    // Called what they call themselves now, until you say.
    if (this.relay === null && isPassing(known) && known.name !== who.name) {
      known.geo = [who]
      this.named(known, who.name)
    }
    return known
  }

  // Someone on Bitchat's Bluetooth mesh, by their key there: called what they
  // call themselves now, until you say.
  nearPerson(key: string, name: string): Contact {
    const known = this.contacts.byBitchat(key)
    const called = this.nearName(name, key)
    if (known === null) return this.addContact({ bitchat: [key], name: called })
    const goes = this.relay === null && onlyNear(known) && !known.saved
    if (goes && name !== '' && known.name !== called) this.named(known, called)
    return known
  }

  // Whether a line's sender opens as a contact. Not when its place isn't
  // known, saved before ekho kept it; on a linked device that's any line
  // without one, as the phone may be too old to take people from places.
  canOpen(msg: Message): boolean {
    if (msg.via !== 'geo') return true
    return this._placeKey(msg) !== null && (this.relay === null || msg.cell !== undefined)
  }

  // Who wrote a line in a place, its bridged copy on IRC included.
  _placeKey(msg: Message): PlaceKey | null {
    if (msg.place !== undefined) return msg.place
    if (msg.via !== 'geo' || msg.state !== 'received') return null
    const contact = this._of(msg)
    const only = contact.places.length === 1 ? contact.places[0] : null
    const cell = msg.cell ?? (isPlace(contact) ? contact.id.slice(PLACE.length) : only)
    if (cell === null) return null
    // Any length, from anyone: cut, keeping the end of their key.
    const name = msg.from!.slice(0, -5).slice(0, NAME) + msg.from!.slice(-5)
    return { cell, key: msg.address!, name }
  }

  // Everyone who wrote in Bitchat places, newest first, by their last line:
  // in one chat, or in all.
  wrote(contact: Contact | null = null): Writer[] {
    const last = new Map<string, Writer>()
    for (const c of contact === null ? this.contacts.all() : [contact]) {
      if (!c.channel) continue
      for (const msg of this.thread(c)) {
        const who = this._placeKey(msg)
        if (who === null) continue
        const before = last.get(who.key)
        if (before === undefined || before.msg.time <= msg.time) last.set(who.key, { who, msg })
      }
    }
    return [...last.values()].sort((a, b) => b.msg.time - a.msg.time)
  }

  // Someone in a place isn't who the user said after all: their lines there
  // are a stranger's again.
  notThem(contact: Contact, key: string): void {
    const gone = contact.geo.find((g) => g.key === key)!
    this.contacts.forgetPlace(contact, key)
    // Not called what the one taken off is.
    if (contact.name === gone.name && contact.geo.length > 0) contact.name = contact.geo[0].name
    this.emit('contacts')
  }

  // A radio or an IRC nick isn't theirs after all: whoever writes from it
  // next is someone new. What was said so far stays in this chat, as nothing
  // says which of your lines were meant for whom.
  takeOff(contact: Contact, address: Named): void {
    const gone = 'nick' in address ? address.nick : (this.who(address.node).name ?? address.node)
    this.contacts.forgetAddress(contact, address)
    const { nicks, nodes } = contact
    const names = [...nicks, ...nodes.map((node) => this.who(node).name ?? node)]
    const theirs = names.some((name) => [name, bare(name)].includes(contact.name))
    // Not called what the one taken off is. A radio goes by a long name or a
    // short one, and may have had another, so with a nick left it's that.
    // Someone with a private way may have said the name there.
    const called = [gone, bare(gone)].includes(contact.name)
    const radios = 'node' in address && nicks.length > 0
    if (!theirs && (called || radios) && !hasPrivateWay(contact)) contact.name = bare(names[0])
    this.emit('contacts')
  }

  // Someone in a private channel with you, by their Nostr key: their
  // conversation, started if there's none. Null for anyone else. Called what a
  // saved contact is, they show with the channel's name, since a card can say
  // any name.
  addRoommate(key: string): Contact | null {
    const known = this.contacts.byNostr(key)
    if (known !== null && (known.saved || known.room !== null)) return known
    const mate = this.roommate(key)
    if (mate === null) return known
    if (known !== null) {
      known.room = mate.room
      this._mate(known)
      this.emit('contacts')
      return known
    }
    const name = this._alike(mate.name) === null ? mate.name : mate.name + ' (' + mate.room + ')'
    const contact = this.addContact({ name: name || null, nostr: key, room: mate.room })
    this._mate(contact)
    return contact
  }

  // Whether they take what you send, now and once you no longer share a channel.
  _mate(contact: Contact): void {
    for (const key of contact.nostr) this._begin(contact, key)
    const seen = contact.nostr.map((key) => this.seen(key)).filter((s) => s !== null)
    if (seen.length > 0) contact.shown = seen.includes(true)
  }

  // Your name came or went in a private channel, or someone did.
  matesSee(): void {
    if (this.mirrored) return
    const before = JSON.stringify(this._mateStates())
    for (const contact of this.contacts.all()) if (contact.room !== null) this._mate(contact)
    if (JSON.stringify(this._mateStates()) === before) return
    this.emit('contacts')
    this.sendWaiting()
  }

  _mateStates() {
    const mates = this.contacts.all().filter((c) => c.room !== null)
    return mates.map((c) => [c.id, c.shown, c.added.length])
  }

  // Whether someone new from a private channel can still write as one, this
  // hour.
  _takesMate(): boolean {
    this._mates = this._mates.filter((at) => at > this.now() - HOUR)
    return this._mates.length < MATES
  }

  // Someone in a private channel with you, not saved: their conversation
  // deleted, and nothing more from them until they're unmuted or saved.
  muteRoommate(contact: Contact): void {
    const name = displayName(contact)
    this.forget(contact)
    for (const key of contact.nostr) this.muteSender('nostr:' + key, name)
  }

  // People from a private channel you left, or whose key changed: known by
  // another you share now, or strangers again.
  leftRooms(keys: string[]): void {
    let changed = false
    for (const key of keys) {
      const contact = this.contacts.byNostr(key)
      if (contact === null || contact.room === null) continue
      const room = this.roommate(key)?.room ?? null
      if (room === contact.room) continue
      this._mate(contact)
      contact.room = room
      changed = true
    }
    if (changed) this.emit('contacts')
  }

  // Whether a conversation can be deleted: a request, or someone from a
  // private channel you didn't save.
  isForgettable(contact: Contact): boolean {
    return this.isRequest(contact) || (!contact.channel && !contact.saved && contact.room !== null)
  }

  // Record that `contact` is also reachable at a node or a nick, whether or
  // not they run ekho. If another contact already holds that address, they
  // were the same person all along, and the two are joined.
  link(contact: Contact, address: Address, opts: { offered?: true } = {}): Contact {
    const others = [
      address.node ? this.contacts.byNode(address.node) : null,
      address.nick ? this.contacts.byNick(address.nick) : null,
      address.nostr ? this.contacts.byNostr(address.nostr) : null,
      address.nostr ? this.farHolder(address.nostr) : null,
      address.ble ? this.contacts.byBle(address.ble) : null
    ]

    for (const other of others) {
      if (other && other !== contact && !other.channel) this.join(contact, other, opts)
    }

    this.contacts.link(contact, address)
    if (address.nostr) this._unclaim(address.nostr, contact)
    this.emit('contacts')
    if (address.node || address.nick) {
      this._ask({
        type: 'address',
        contact: contact.id,
        node: address.node ?? null,
        nick: address.nick ?? null,
        ...opts
      })
    }

    return contact
  }

  // Add a radio a link or a whois says is theirs, joining whoever our radio
  // only heard it as. False when it's someone else's.
  addRadio(contact: Contact, node: string): boolean {
    if (this.holds(node, contact) !== null) return false
    this.link(contact, { node }, { offered: true })
    return true
  }

  // Who has a radio already, that nobody else's word can take it from:
  // someone you know, or a bridge. Null when it's free, or `contact`'s.
  holds(node: string, contact: Contact | null = null): Contact | null {
    const holder = this.contacts.byNode(node)
    if (holder === null || holder === contact) return null
    return knownFrom(holder) !== null || this.isBridge(holder) ? holder : null
  }

  // Whether someone can be asked to connect on ekho: known by a radio or a
  // nick alone, not met, and this device has a Nostr key. Not a bridge's
  // radio, which speaks for everyone on IRC. A linked device leaves it to
  // the phone.
  canConnect(contact: Contact): boolean {
    return (
      this.relay === null &&
      this._mine.nostr !== null &&
      !contact.channel &&
      contact.verified === null &&
      contact.nostr.length === 0 &&
      (contact.nicks.length > 0 || contact.nodes.length > 0) &&
      !this.isBridge(contact)
    )
  }

  // Whether someone is only a bridge's radio, which speaks for everyone on
  // IRC.
  isBridge(contact: Contact): boolean {
    return (
      contact.nicks.length === 0 &&
      contact.nodes.length > 0 &&
      contact.name.toLowerCase() === BRIDGE
    )
  }

  // Whether you've asked them.
  asked(contact: Contact): boolean {
    return this.canConnect(contact) && this._asks(contact).some((m) => m.state !== 'failed')
  }

  // The last line of theirs that asks you, or null.
  asking(contact: Contact): Message | null {
    if (!this.canConnect(contact)) return null
    return this.thread(contact).findLast((m) => this._invitation(m) !== null) ?? null
  }

  // How a line asking to connect stands, ours or theirs; null for any other,
  // or one that asks nothing of either of you. `open`: there's nothing to
  // wait for, as when they have another key already, or a linked device,
  // which leaves it to the phone.
  askStands(contact: Contact, msg: Message): AskStands | null {
    const ask = contact.channel ? null : invited(msg.text)
    if (ask === null) return null
    if (msg.state === 'received') {
      if (this._invitation(msg) === null) return null
      if (contact.nostr.includes(ask.key)) return 'yes'
      return this.canConnect(contact) ? 'waiting' : 'open'
    }
    // A linked device doesn't have the phone's key.
    if (this.relay === null && ask.key !== this._mine.nostr) return null
    if (contact.nostr.length > 0) return 'yes'
    return contact.verified !== null || msg.answered === true ? 'open' : 'waiting'
  }

  // Who has the key someone asks with already, if it's someone you know.
  askedAs(ask: Message): Contact | null {
    return this._holder(invited(ask.text)!.key)
  }

  // Someone you know who has `key`. Never joined to whoever only says it's
  // theirs without you, as they'd take being met in person with it.
  _holder(key: string): Contact | null {
    const holder = this.contacts.byNostr(key) ?? this.farHolder(key)
    return holder !== null && knownFrom(holder) !== null ? holder : null
  }

  // Ask someone to connect, or with their line asking you, say yes to it.
  // Their key is kept with them, which proves nothing about who they are;
  // yours goes to it, sealed, with the code they sent. Returns who they are
  // now, another contact if that one had the key.
  connect(contact: Contact, ask: Message | null = null): Contact {
    if (ask === null) {
      this.send(contact, invite({ key: this._mine.nostr!, code: newCode() }))
      return contact
    }
    const { key, code } = invited(ask.text)!
    this._answer(key, code, ask.asked ?? '')
    // Saved under whoever you know that has the key already. That's them on the
    // second of two quick taps.
    const holder = this.askedAs(ask)
    if (holder !== null && holder !== contact) {
      this.join(holder, contact)
      this._saveOpen(holder, key)
      return holder
    }
    this._connect(contact, key)
    return contact
  }

  _invitation(msg: Message): Invitation | null {
    if (msg.state !== 'received' || (msg.via !== 'lora' && msg.via !== 'irc')) return null
    const ask = invited(msg.text)
    if (ask === null || ask.key === this._mine.nostr) return null
    // From a nick or a radio taken off them since: someone else asked.
    return goesBy(this.contacts.get(msg.contact)!, msg.address!) ? ask : null
  }

  // Your lines asking them. One shown as failed may still have arrived, with
  // only the radio's answer lost.
  _asks(contact: Contact): Message[] {
    return this.thread(contact).filter((m) => {
      return m.state !== 'received' && invited(m.text)?.key === this._mine.nostr
    })
  }

  _connect(contact: Contact, key: string): void {
    this.link(contact, { nostr: key })
    this._saveOpen(contact, key)
  }

  // Saved, with each other's keys: they take what you send.
  _saveOpen(contact: Contact, key: string): void {
    this._takes(contact, key)
    this.save(contact, true)
  }

  // Add someone's Nostr key, as they gave it to you: what you send waits until
  // they add yours (lib/added.ts). Whoever you know that has it already stays as
  // they are, and is returned instead.
  addKey(contact: Contact, key: string): Contact {
    const holder = this._holder(key) ?? this.contacts.byMachine(key)
    if (holder !== null && holder !== contact) return holder
    // One they never answered to, corrected.
    const [was] = contact.added
    if (contact.nostr.length === 1 && was?.typed && was.theirs === null && was.key !== key) {
      this.contacts.forget(contact, { nostr: was.key })
      contact.added = []
    }
    this.link(contact, { nostr: key })
    this._begin(contact, key)
    const begun = contact.added.find((a) => a.key === key && a.theirs === null)
    if (begun !== undefined) begun.typed = true
    this.save(contact, true)
    return contact
  }

  // Someone far away, by the key they gave you: as `addKey`, for whoever has it
  // already or someone new, called `name` ('' for what's known of them).
  addByKey(key: string, name: string): Contact {
    const { contacts } = this
    // Never whoever near only says it's theirs.
    const holder = contacts.byMachine(key) ?? contacts.byNostr(key) ?? this.farHolder(key)
    if (holder?.saved || holder?.machine) return holder
    if (holder === null) {
      return this.addKey(this.addContact({ name: name || null, nostr: key }), key)
    }
    const contact = holder
    if (name !== '') this.rename(contact, name)
    if (contact.nostr.includes(key)) return this.addKey(contact, key)
    // Known from Bitchat, which may be all they have.
    this.save(contact, true)
    return contact
  }

  // Their ekho takes what you send to that key: nothing is left to ask.
  _takes(contact: Contact, key: string): void {
    contact.added = contact.added.filter((a) => a.key !== key)
    if (!contact.open.includes(key)) contact.open.push(key)
  }

  // The same, found out from them: they wrote from it, or said so.
  opened(contact: Contact, key: string): void {
    const added = contact.added.find((a) => a.key === key)
    if (added === undefined && contact.open.includes(key)) return
    this._takes(contact, key)
    // Someone you never saved is only in a channel with you, or wrote to.
    if (added !== undefined && added.theirs === null) {
      if (contact.saved) this.addedYou(contact)
      else this.sendWaiting()
    }
    this.emit('contacts')
  }

  // They added you too: what waited for that goes.
  addedYou(contact: Contact): void {
    this._push(contact, {
      id: randomId(),
      contact: contact.id,
      from: null,
      text: '🔑 ' + displayName(contact) + ' added you',
      via: 'nostr',
      state: 'received',
      reason: null,
      address: null,
      time: this.now(),
      notice: true
    })
    this.sendWaiting()
  }

  // Your yes, until a relay takes it. The same one asked for again right
  // away, as by a line that came twice, goes once.
  _answer(key: string, code: string, as: string): void {
    const last = this._answers.get(key)
    if (last?.code === code && this.now() - last.since < ANSWER_AGAIN) return
    const body = answer(code, as)
    this._answers.set(key, { code, body, since: this.now(), at: 0, wait: ANSWER_RETRY, sent: null })
    this._sendAnswers()
  }

  _sendAnswers(): void {
    for (const [key, a] of this._answers) {
      if (a.sent !== null || a.at > this.now()) continue
      const peer = { channel: false, addresses: { nostr: [key] } }
      if (this.nostr === null || this.nostr.reaches(peer) !== 'now') continue
      // Waits longer each time a relay won't take it.
      a.at = this.now() + a.wait
      a.wait = Math.min(a.wait * 2, HOUR)
      const out = { text: '', data: { type: CONNECT, body: a.body } }
      const sent = this.paths.send(peer, out, { via: 'nostr' })
      if (sent.state !== 'failed') a.sent = sent.via + ':' + sent.id
    }
  }

  // Someone said yes: whoever you asked with that code, by the nick or node
  // you asked them at. A key someone you know has is only said, never
  // joined without you.
  _onconnect(m: Incoming): void {
    const contact = this._answersAsk(m.from, m.data!.body)
    if (contact === null) return
    const holder = this._holder(m.from)
    if (holder !== null) {
      for (const ask of this._asks(contact)) {
        if (ask.answered === true) continue
        ask.answered = true
        this.emit('update', ask)
      }
      return this._sameAs(contact, holder)
    }
    this._connect(contact, m.from)
    this.emit('connected', m.from)
  }

  // Whom you asked with the code in an answer, or null.
  _answersAsk(from: string, body: string): Contact | null {
    if (this.mirrored || this._muted.has('nostr:' + from)) return null
    const { code, as } = answered(body)
    const contact = this.contacts.all().find((c) => {
      return this.canConnect(c) && this._asks(c).some((a) => invited(a.text)!.code === code)
    })
    return contact !== undefined && goesBy(contact, as) ? contact : null
  }

  // They answered with the key of someone you know: a line saying so, once.
  _sameAs(contact: Contact, holder: Contact): void {
    const text =
      '🔑 answered as ' +
      displayName(holder) +
      ', ' +
      knownFrom(holder) +
      '. same person? join them with "same person as", under edit in their info'
    if (this.thread(contact).some((m) => m.notice === true && m.text === text)) return
    this._push(contact, {
      id: randomId(),
      contact: contact.id,
      from: null,
      text,
      via: 'nostr',
      state: 'received',
      reason: null,
      address: null,
      time: this.now(),
      notice: true
    })
  }

  // Mark two contacts as one person: `other`'s addresses and messages move
  // into `contact`, and `other` goes away.
  join(contact: Contact, other: Contact, opts: { offered?: true } = {}): Contact {
    // Joined already, as by a second tap: going on would remove them.
    if (contact === other) return contact
    // A machine is nobody else: what's for a person would go to its relays.
    if (contact.machine !== null || other.machine !== null) return contact
    if (contact.fleet !== null || other.fleet !== null) return contact
    // What waits for them at a relay goes to the key written to from now.
    this.resend(other)
    const moved = this.thread(other)
    for (const msg of moved) msg.contact = contact.id

    const thread = this.thread(contact)
      .concat(moved)
      .sort((a, b) => a.time - b.time)
    this._threads.set(contact.id, thread)
    this._threads.delete(other.id)
    if (this._cut.delete(other.id)) this._cut.add(contact.id)
    this._trimmedAs(other.id, contact.id)
    this._blocks.delete(other.id)
    this._read.delete(other.id)

    // Known only from a place, with a name only that place gave: the other's.
    if (onlyInPlaces(contact) && !onlyInPlaces(other)) contact.name = other.name
    this.contacts.remove(other)
    for (const geo of other.geo) this.contacts.link(contact, { geo })
    for (const node of other.nodes) this.contacts.link(contact, { node })
    for (const nick of other.nicks) this.contacts.link(contact, { nick })
    for (const nostr of other.nostr) this.contacts.link(contact, { nostr })
    for (const bitchat of other.bitchat) this.contacts.link(contact, { bitchat })
    for (const { by, ...said } of other.far) this.contacts.setFar(contact, by, said)
    for (const ble of other.ble) this.contacts.link(contact, { ble })
    // All moved before anyone hears of it, so none looks dropped.
    for (const conversation of other.conversations) {
      for (const log of conversation.logs) mergeLog(contact, conversation.id, log)
      if (conversation.logs.length === 0) mergeLog(contact, conversation.id, null)
    }
    this.contacts.link(contact, {})
    if (contact.alias === null) contact.alias = other.alias
    contact.direct ??= other.direct
    contact.onlyRelay = joined(contact.onlyRelay, other.onlyRelay)
    contact.reads = joinedReads(contact.reads, other.reads)
    const has = contact.added.map((a) => a.key)
    contact.added = [...contact.added, ...other.added.filter((a) => !has.includes(a.key))]
    contact.open = [...new Set([...contact.open, ...other.open])]
    contact.saved = contact.saved || other.saved
    contact.savedAt = first(contact.savedAt, other.savedAt)
    if (contact.room === null) contact.shown = other.shown
    contact.room ??= other.room
    contact.kept ??= other.kept
    contact.answered ||= other.answered
    // Met in person as either: met, the first time, with every key either had.
    if (other.verified !== null) {
      contact.verified =
        contact.verified === null ? other.verified : Math.min(contact.verified, other.verified)
    }
    for (const proof of other.proofs) {
      if (!contact.proofs.some((p) => p.path === proof.path && p.key === proof.key)) {
        contact.proofs.push(proof)
      }
    }
    for (const login of other.logins) addLogin(contact, login)
    for (const [anchor, seq] of Object.entries(other.seqs)) {
      contact.seqs[anchor] = Math.max(contact.seqs[anchor] ?? 0, seq)
    }
    contact.told = Math.max(contact.told, other.told)

    this.emit('merged', other.id, contact.id)
    this.emit('contacts')
    // Its messages moved, so linked devices need the whole again.
    this.emit('linked')
    this._ask({ type: 'join', contact: contact.id, other: other.id, ...opts })

    return contact
  }

  // Paths this device didn't have at start, as when it stops being linked
  // to another: each joins the others. One it has already is kept; the
  // app follows its topics and places on them.
  addPaths(paths: { nostr?: Nostr | null; ntfy?: Ntfy | null; geo?: Geo | null }): void {
    const { nostr = null, ntfy = null, geo = null } = paths
    if (nostr !== null && this.nostr === null) {
      this.nostr = nostr
      this._hookNostr(nostr)
      this.paths.add(nostr)
    }
    if (ntfy !== null && this.ntfy === null) {
      this.ntfy = ntfy
      ntfy.on('message', (m: any) => this._onntfy(m))
      this.paths.add(ntfy)
    }
    if (geo !== null && this.geo === null) {
      this.geo = geo
      geo.on('message', (m: any) => this._ongeo(m))
      this.paths.add(geo)
    }
    this.emit('status')
  }

  _hookNostr(nostr: Nostr): void {
    nostr.known = (pub, beside = {}) => {
      if (this._letsIn(pub, beside)) return true
      // What an ekho says to another isn't for someone who isn't saved, and one
      // you muted stays out: neither is worth asking for again.
      if (beside.data !== undefined || this._muted.has('nostr:' + pub)) return false
      this._turned.delete(pub)
      this._turned.add(pub)
      if (this._turned.size > TURNED) this._turned.delete(this._turned.values().next().value!)
      return false
    }
    nostr.only = (pub) => this._relaysTo(this._onNostr(pub))
    nostr.too = (pub) => this._relaysToo(this._onNostr(pub))
    // Written to as Bitchat reads, unless we know them by that key otherwise.
    nostr.bitchat = (pub) => {
      return this.contacts.byNostr(pub) === null && this.contacts.byFar(pub) !== null
    }
    nostr.on('arrived', (from: any, ref: any) => this._onarrived(from, ref))
    nostr.on('message', (m: any) => {
      const machine = this.contacts.byMachine(m.from)
      // One you removed is dropped, as over ntfy, and data from one says
      // nothing here.
      if (machine !== null) {
        if (!machine.saved) return
        if (m.data !== undefined) return this._machinePicture(machine, m)
        this._takeNostr(machine, m, besideIn(m))
        this.emit('machine-wrote', machine)
        return
      }
      const contact = this.contacts.byNostr(m.from)
      if (contact !== null) {
        if (m.data === undefined) this.opened(contact, m.from)
        this.emit('came', m, contact)
      }
      if (m.data === undefined) this._onnostr(m)
      else this._ondata(m)
    })
  }

  // Whether what a Nostr key sent is taken: only from people you added, and
  // those you let write otherwise. Everything else is dropped without a word,
  // and not kept as taken, so it comes in once they're added (`_askAgain`).
  _letsIn(pub: string, { data, bitchat }: Beside): boolean {
    // One you removed is dropped later, as over ntfy.
    if (this.contacts.byMachine(pub) !== null) return true
    // Yes to an ask of yours, by its code; or new keys of someone you met.
    if (data?.type === CONNECT) return this._answersAsk(pub, data.body) !== null
    if (data?.type === KEYS) return this._changesKeys(data.body) !== null
    const contact = this._onNostr(pub)
    if (data !== undefined) {
      if (contact === null) return false
      // Someone you wrote to without saving may have added you.
      return contact.saved || (data.type === ADDED && this._answeredThem(contact))
    }
    if (contact !== null) {
      const far = contact.far.find((f) => f.key === pub)
      if (!contact.saved && this._isMuted(pub, far)) return false
      // Someone near only said that key was theirs: not until a letter from it
      // names who wrote it on the mesh.
      const said = !contact.nostr.includes(pub) && far !== undefined && !far.signed
      const theirs = !said || (far.by !== null && meshId(far.by) === bitchat)
      const open = contact.saved || contact.room !== null || this._answeredThem(contact)
      if (theirs && open) return true
    }
    if (this._muted.has('nostr:' + pub)) return false
    // Only so many new ones an hour: someone with a channel's key can sign with
    // any number.
    return this.roommate(pub) !== null && this._takesMate()
  }

  _isMuted(pub: string, far: Far | undefined): boolean {
    return ['nostr:' + pub, 'bitchat:' + far?.by].some((key) => this._muted.has(key))
  }

  // Whether you wrote to someone you didn't save, so they may write back.
  _answeredThem(contact: Contact): boolean {
    return contact.answered || this.thread(contact).some((m) => m.state !== 'received')
  }

  // The Nostr keys whose messages are taken now, with whether they're saved, as
  // only then is what an ekho says to another.
  _letKeys(): Map<string, boolean> {
    const keys = new Map<string, boolean>()
    for (const contact of this.contacts.all()) {
      if (contact.channel) continue
      const { saved } = contact
      // One you removed.
      if (!saved && contact.machine !== null) continue
      if (!saved && contact.room === null && !this._answeredThem(contact)) continue
      for (const key of nostrKeys(contact)) keys.set(key, saved)
    }
    return keys
  }

  // Someone may have written before you added them: relays are asked again for
  // what was dropped.
  _askAgain(): void {
    if (this.nostr === null || this.mirrored) return
    const now = this._letKeys()
    const keys: string[] = []
    for (const [key, saved] of now) {
      const before = this._let.get(key)
      // Someone in a private channel with you gets through before they're here.
      const dropped = before === undefined && (saved || !this._isMate(key) || this._turned.has(key))
      if (dropped || (saved && before === false)) keys.push(key)
    }
    this._let = now
    for (const key of keys) this._turned.delete(key)
    if (keys.length > 0) this.nostr.again(keys)
  }

  // They may have said they added you before you wrote to them, which was dropped.
  _askWhether(contact: Contact): void {
    if (this.nostr === null || this.mirrored || !isAsked(contact)) return
    const keys = contact.nostr.filter((key) => !this._whether.has(key))
    for (const key of keys) this._whether.add(key)
    if (keys.length > 0) this.nostr.again(keys)
  }

  _isMate(key: string): boolean {
    return (this.contacts.byNostr(key)?.room ?? null) !== null
  }

  // The same for people in a private channel with you, once it's known that
  // they are: only those turned away, as many as can still come in this hour, and
  // not often, as each time a relay sends all it has. Also run now and then, for
  // those there was no room for.
  matesCame(): void {
    if (this.nostr === null || this.mirrored || this._turned.size === 0) return
    if (Math.abs(this.now() - this._asked) < MATES_AGAIN || !this._takesMate()) return
    const mates = [...this._turned].filter((key) => this.roommate(key) !== null)
    const keys = mates.slice(0, MATES - this._mates.length)
    if (keys.length === 0) return
    for (const key of keys) this._turned.delete(key)
    this._asked = this.now()
    this.nostr.again(keys)
  }

  // Everyone who gets through over Nostr without being saved, for the listener
  // while ekho is closed. `mates`: those in a private channel with you.
  letIn(mates: string[]): string[] {
    const keys = [...this._letKeys()].filter(([, saved]) => !saved).map(([key]) => key)
    return [...new Set([...keys, ...mates])].filter((key) => {
      const contact = this._onNostr(key)
      return !this._isMuted(
        key,
        contact?.far.find((f) => f.key === key)
      )
    })
  }

  // Who has that Nostr key: a machine, someone with ekho, or with Bitchat.
  _onNostr(pub: string): Contact | null {
    const { contacts } = this
    return contacts.byMachine(pub) ?? contacts.byNostr(pub) ?? contacts.byFar(pub)
  }

  // Someone's Bitchat says it has what we sent it over Nostr in an earlier run.
  _onarrived(from: string, ref: string): void {
    const contact = this._onNostr(from)
    if (contact === null) return
    const msg = this.thread(contact).find((m) => m.state !== 'received' && m.rumor === ref)
    if (msg === undefined || msg.state === 'delivered') return
    this._arrived(msg)
  }

  // Conversations as replicated logs, once the app has a store for them:
  // every one met in person is followed, with the keys their devices
  // connect by.
  setLogs(logs: Logs): void {
    this.logs = logs
    this.paths.add(logs)
    this.on('contacts', () => this._follow())
    this._follow()
    // Someone's log reached: what went to them over Nostr goes again.
    logs.on('update', () => this._sendAgainSoon())
  }

  // Private messages with machines, once their feature has started.
  setMachines(carrier: Carrier): void {
    this.machines = carrier
    carrier.on('message', (m: any) => this._onmachine(m))
    this.paths.add(carrier)
    this.emit('status')
  }

  // Bitchat's Bluetooth mesh, once its feature has started
  // (lib/bitchat-near.ts). `secret`: that of our Nostr key, or null while Nostr
  // is off.
  setBitchat(carrier: Bitchat, secret: () => Uint8Array | null = () => null): void {
    this.bitchat = carrier
    carrier.on('message', (m: any) => this._onbitchat(m))
    this.paths.add(carrier)
    // Anyone saved stays known there, however many strangers pass by.
    const keep = () => {
      carrier.keep(this.contacts.all().flatMap((c) => (c.saved && !c.channel ? c.bitchat : [])))
    }
    this.on('contacts', keep)
    keep()
    carrier.on('route', (r: any) => this._onroute(r))
    carrier.on('sent', (sent: any) => this._ontoldFar(sent))
    const share = () => this._share(secret)
    this.on('contacts', share)
    carrier.on('update', share)
    this.emit('status')
  }

  // Someone near made you a favourite in Bitchat, with the Nostr key they read;
  // or no longer. Not a contact yet, it's kept for when they are.
  _onroute({ from, nostr, signed }: Route): void {
    const contact = this.contacts.byBitchat(from)
    if (contact === null) {
      const was = this._routes.get(from)
      this._routes.delete(from)
      if (nostr === null) return
      this._routes.set(from, {
        from,
        nostr,
        signed: signed || (was?.nostr === nostr && was.signed)
      })
      if (this._routes.size > ROUTES) this._routes.delete(this._routes.keys().next().value!)
      return
    }
    const had = contact.far.find((f) => f.by === from)
    if (nostr === null) {
      if (had === undefined || had.key === null) return
      this.contacts.setFar(contact, from, { key: null, signed: false })
      this.emit('contacts')
      return
    }
    // Said both ways at once, the better one stays. Said again, it's the phone
    // they use now.
    if (had?.key === nostr && (had.signed || !signed)) {
      if (this.now() - had.at < 60_000) return
      this.contacts.setFar(contact, from, { key: nostr, at: this.now() })
      this.emit('contacts')
      return
    }
    if (signed) this._unclaim(nostr, contact)
    // Someone else's already: whose it is, is yours to say, but for someone who
    // only ever wrote with that very key, which now says who they are.
    const holder = this._onNostr(nostr)
    if (holder !== null && holder !== contact) {
      if (!signed || !onlyFar(holder)) return
      this.join(contact, holder)
    }
    this.contacts.setFar(contact, from, { key: nostr, signed, at: this.now() })
    this.emit('contacts')
  }

  // Take a key off whoever only said it was theirs: it's somebody else's.
  _unclaim(key: string, contact: Contact | null): void {
    const holder = this.contacts.byFar(key)
    if (holder === null || holder === contact || this.farHolder(key) !== null) return
    for (const { by } of holder.far.filter((f) => f.key === key)) {
      this.contacts.setFar(holder, by, { key: null, signed: false })
    }
  }

  // Whoever writes with that Nostr key from Bitchat, and not only says it's
  // theirs.
  farHolder(key: string): Contact | null {
    const holder = this.contacts.byFar(key)
    const proven = holder?.far.some((f) => f.key === key && (f.signed || f.by === null))
    return proven ? holder : null
  }

  // Tell anyone saved, once they're near, the Nostr key we read: what making
  // them a favourite does in Bitchat. Saving them is what says so, as it tells
  // them the two keys are one person.
  _share(secret: () => Uint8Array | null): void {
    for (const [by, route] of [...this._routes]) {
      if (this.contacts.byBitchat(by) === null) continue
      this._routes.delete(by)
      this._onroute(route)
    }
    const ours = this._mine.nostr
    const own = this.mirrored || ours === null ? null : secret()
    if (own === null) return
    const here = this.bitchat!.peers().filter((p) => p.reach === 'now')
    for (const { address: by } of here) {
      const contact = this.contacts.byBitchat(by)
      if (contact === null || !contact.saved) continue
      if (contact.far.find((f) => f.by === by)?.told === ours) continue
      if (this.now() - (this._shared.get(by) ?? -Infinity) < SHARE_AGAIN) continue
      this._shared.set(by, this.now())
      const sent = this.bitchat!.share(by, own)
      if (sent.state !== 'failed') this._sharing.set(sent.id, { by, key: ours! })
    }
  }

  _ontoldFar(sent: Sent): void {
    const told = this._sharing.get(sent.id)
    if (told === undefined || sent.state === 'sending' || sent.state === 'sent') return
    this._sharing.delete(sent.id)
    const contact = this.contacts.byBitchat(told.by)
    if (sent.state !== 'delivered' || contact === null) return
    this.contacts.setFar(contact, told.by, { told: told.key })
    this.emit('contacts')
  }

  // The chat everyone near you with Bitchat is in, while the user has it on.
  openNear(): Contact {
    const contact =
      this.contacts.get(NEAR) ?? this.contacts.add({ id: NEAR, name: NEAR, channel: true })
    this.emit('contacts')
    this._rejoined(contact)
    return contact
  }

  closeNear(): void {
    const contact = this.contacts.get(NEAR)
    if (contact === null) return
    this._part(contact)
    this.emit('contacts')
  }

  // A machine, from the address it shows: saved, as you chose it, with the key
  // that proves its messages. Added again, it's reached where it now says.
  addMachine({ name, ...address }: MachineAddress & { name: string }): Contact {
    const { key } = address
    let contact = this.contacts.byMachine(key)
    if (contact === null) {
      const since = this.now()
      contact = this.contacts.add({
        name: name || null,
        machine: address,
        saved: true,
        verified: since,
        proofs: [{ path: 'machine', key, how: 'met', since }]
      })
    } else {
      contact.machine = address
      contact.saved = true
    }
    if (this._muted.has('nostr:' + key)) this.unmute('nostr:' + key)
    this.emit('machine', contact)
    this.emit('contacts')
    // Moved from relays to ntfy: what waited for a relay goes that way.
    if (machineRelays(contact).length === 0) {
      for (const msg of this._waitingFor(contact)) this.retry(msg)
    }
    this._ask({ type: 'machine', ...address, name })
    return contact
  }

  // A room to control, by the key of its Master Control: saved, as you chose
  // it. There's no writing to it, only running what it can do (lib/fleets.ts).
  addFleet(key: string, name: string): Contact {
    const contact =
      this.contacts.get('fleet:' + key) ?? this.contacts.add({ name, fleet: key, saved: true })
    contact.saved = true
    contact.name = name
    this.emit('contacts')
    return contact
  }

  // Something that happened there, or that you did: a line in its chat, or
  // one across it where things start afresh.
  happened(
    contact: Contact,
    text: string,
    opts: { change?: boolean; at?: number | null } = {}
  ): void {
    this._push(contact, {
      id: randomId(),
      contact: contact.id,
      from: null,
      text,
      // Straight to it, as with any device of a contact's.
      via: 'log',
      state: 'received',
      reason: null,
      address: null,
      time: opts.at ?? this.now(),
      notice: true,
      ...(opts.change === true ? { change: true as const } : {})
    })
  }

  // A conversation with them as replicated logs, from meeting them in
  // person: its id, and each of their devices' logs as you learn of them.
  // Meeting again starts another; the older ones are kept.
  addLog(contact: Contact, id: string, log: LogKeys | null = null): void {
    mergeLog(contact, id, log)
    this.contacts.link(contact, {})
    this.emit('contacts')
  }

  // Another log of theirs in a conversation you have, said by their phone
  // itself, `by` its key, after a restore (lib/logbook.ts): proof of them if
  // that key is one they gave you in person.
  newLog(contact: Contact, id: string, log: LogKeys, by: string): void {
    if (contact.proofs.some((p) => p.path === 'ble' && p.key === by && p.retired === undefined)) {
      contact.proofs.push({ path: 'log', key: log.key, how: 'sent', since: this.now() })
    }
    this.addLog(contact, id, log)
  }

  // Met in person, the words matched: they're verified, and the keys their
  // card carried prove from now on which messages are theirs.
  met(
    contact: Contact,
    keys: {
      nostr?: string | null
      ble?: string | null
      log?: string | null
      // The IRC account they gave, and on which server: what the server
      // names isn't proof, but someone else's account under their nick is
      // a warning.
      irc?: { server: string; account: string; nick?: string } | null
    }
  ) {
    const since = this.now()
    contact.verified = since
    // Each has the other's card.
    contact.added = []
    for (const key of contact.nostr) this._takes(contact, key)
    for (const path of ['nostr', 'ble', 'log'] as const) {
      const key = keys[path] ?? null
      if (key === null) continue
      // Shown in person: met, even if it came before or was stopped.
      const known = contact.proofs.find((p) => p.path === path && p.key === key)
      const proof: Proof = known ?? { path, key, how: 'met', since }
      proof.how = 'met'
      proof.since = since
      delete proof.retired
      if (path === 'nostr' && keys.ble) proof.anchor = keys.ble
      if (known === undefined) contact.proofs.push(proof)
    }
    // The card they got carries your keys as they are now.
    contact.told = Math.max(contact.told, this._mine.seq)
    const irc = keys.irc ?? null
    if (irc !== null) {
      const { server, account } = irc
      addLogin(contact, { server, account, nick: irc.nick ?? account, since })
    }
    this.emit('contacts')
  }

  // This install's keys, each run and whenever one changes: a change is
  // announced to everyone you met (lib/keys.ts). A linked device leaves it
  // to the phone it mirrors.
  setKeys(own: Own): void {
    if (this.mirrored) return
    const now = {
      nostr: own.nostr?.publicKey ?? null,
      ble: b4a.toString(own.ble.publicKey, 'hex'),
      irc: own.irc
    }
    const was = this._mine
    this._own = own
    // Those near with Bitchat are told the new one when they're next near.
    if (was.nostr !== now.nostr) this._shared.clear()
    // Not when Nostr only failed to start: it's the same one next time.
    for (const contact of now.nostr === null ? [] : this.contacts.all()) {
      for (const far of contact.far) if (far.told !== now.nostr) far.told = null
    }
    if (was.nostr !== now.nostr || was.ble !== now.ble || !sameLogin(was.irc, now.irc)) {
      // Seeded from the time, so a reinstall, starting again, goes above the
      // last; one up from there, so a clock that jumps can't stall it.
      this._mine = { seq: was.seq === 0 ? this.now() : was.seq + 1, ...now }
      this._body = null
      this.emit('contacts')
    }
    this._announce()
  }

  // Your keys as last announced.
  get mine(): Mine {
    return this._mine
  }

  // Tell everyone you met who hasn't heard of your latest keys, over a path
  // that carries data (Nostr, Bluetooth chat); tried again whenever a path
  // comes up. They have them once it's sent, or for Bluetooth delivered.
  _announce(): void {
    if (this._own === null || this.mirrored) return
    const { seq } = this._mine
    const telling = new Set([...this._telling.values()].map((t) => t.contact + ':' + t.via))
    for (const contact of this.contacts.all()) {
      if (contact.verified === null || contact.channel || contact.told >= seq) continue
      // Only over a path that reaches them now, one not already carrying it:
      // one that might, later, could hold it for days.
      const peer = this.peerOf(contact)
      const now = this.paths.options(peer, { data: true }).find((o) => o.reach === 'now')
      if (now === undefined || telling.has(contact.id + ':' + now.carrier)) continue
      this._body ??= announce(seq, this._own)
      const out = { text: '', data: { type: KEYS, body: this._body } }
      const sent = this.paths.send(peer, out, { via: now.carrier })
      if (sent.via === null || sent.state === 'failed') continue
      if (sent.state === 'sending') {
        this._telling.set(sent.via + ':' + sent.id, { contact: contact.id, via: sent.via, seq })
      } else {
        this._told(contact.id, seq)
      }
    }
  }

  _told(id: string, seq: number): void {
    const contact = this.contacts.get(id)
    if (contact === null || contact.told >= seq) return
    contact.told = seq
    this.emit('contacts')
  }

  // Keys they announced. Signed by a phone key you got from them in person,
  // so it doesn't matter which path brought it; taken only when newer than
  // the last. A new Nostr key signed it too; one they no longer list stops
  // proving anything from then on. Said in their conversation.
  _onkeys(from: Contact | null, m: Incoming, via: Via): void {
    const change = m.data!.type === KEYS ? this._changesKeys(m.data!.body) : null
    if (change === null) return
    const { contact, keys: a } = change
    // Over Bluetooth, only in a conversation with them.
    if (via === 'log' && from !== contact) return

    contact.seqs[a.anchor] = a.seq
    // Nostr keys from this phone; one from before keys were tied to a phone
    // is its, when they have only the one.
    const single = contact.proofs.filter((p) => p.path === 'ble').length === 1
    const its = (p: Proof) => p.anchor === a.anchor || (p.anchor === undefined && single)
    const since = this.now()
    const said: string[] = []
    const listed = a.nostr.map((s) => s.key)
    for (const key of listed) {
      // Known already, or stopped once: never taken again.
      if (contact.proofs.some((p) => p.path === 'nostr' && p.key === key)) continue
      const holder = this.contacts.byNostr(key)
      if (holder !== null && holder !== contact) {
        // Someone else you met has it: which is who is yours to say.
        if (holder.verified !== null) {
          said.push('a Nostr key someone else you met uses, so not taken')
          continue
        }
        this.join(contact, holder)
      }
      this.contacts.link(contact, { nostr: key })
      this._unclaim(key, contact)
      // Sent to first from now on.
      contact.nostr = [key, ...contact.nostr.filter((k) => k !== key)]
      contact.proofs.push({ path: 'nostr', key, how: 'sent', since, anchor: a.anchor })
      said.push('a new Nostr key')
    }
    for (const proof of contact.proofs) {
      if (proof.path !== 'nostr' || proof.retired !== undefined || !its(proof)) continue
      if (listed.includes(proof.key)) continue
      proof.retired = since
      this.contacts.forget(contact, { nostr: proof.key })
      said.push('stopped using a Nostr key')
    }
    for (const login of a.irc) {
      const before = contact.logins.length
      addLogin(contact, { ...login, since })
      if (contact.logins.length > before) said.push('their IRC login ' + login.account)
    }
    if (said.length > 0) {
      this._push(contact, {
        id: randomId(),
        contact: contact.id,
        from: null,
        text: '🔑 ' + said.join(', ') + ', signed by the phone you met',
        via,
        state: 'received',
        reason: null,
        address: null,
        time: since,
        notice: true
      })
    }
    this.emit('contacts')
  }

  // The keys announced and whose they are, if they're newer than the last from a
  // phone you met; or null.
  _changesKeys(body: string) {
    if (this.mirrored) return null
    const keys = readKeys(body, this.now())
    if (keys === null) return null
    const contact = this.contacts.byBle(keys.anchor)
    if (contact === null || contact.verified === null) return null
    if (!contact.proofs.some((p) => p.path === 'ble' && p.key === keys.anchor)) return null
    return keys.seq > (contact.seqs[keys.anchor] ?? 0) ? { contact, keys } : null
  }

  // How far a received message is proven to come from who it names.
  trust(msg: Message): Trust {
    return trust(this.sender(msg), msg)
  }

  // Save someone to the user's contacts, or take them out: their
  // conversation stays either way.
  save(contact: Contact, saved: boolean): void {
    if (saved && !contact.saved) contact.savedAt = this.now()
    contact.saved = saved
    this.emit('contacts')
    this._ask({ type: 'save', contact: contact.id, saved })
  }

  // A key they may not have yours for: unless you got it in person, or they wrote
  // to you from it. That a relay took something says nothing.
  _begin(contact: Contact, key: string): void {
    if (this.farHolder(key) !== null || contact.added.some((a) => a.key === key)) return
    if (contact.open.includes(key)) return
    if (contact.proofs.some((p) => p.path === 'nostr' && p.key === key)) return
    const wrote = this.thread(contact).some((m) => {
      return m.via === 'nostr' && m.state === 'received' && !m.notice && m.address === key
    })
    if (wrote) contact.open.push(key)
    else contact.added.push({ key, at: this.now(), sent: 0, theirs: null })
  }

  // Whether something for them waits that their log could take.
  waits(contact: Contact): boolean {
    if (contact.conversations.length === 0) return false
    return this.thread(contact).some(
      (m) => isWaiting(m) || (m.via === 'log' && (m.state === 'sending' || m.state === 'relayed'))
    )
  }

  // Connect to someone directly over the internet, or not: theirs to say
  // too (lib/agreements.ts).
  setDirect(contact: Contact, on: boolean): void {
    if (this.relay !== null) this._ask({ type: 'direct', contact: contact.id, on })
    else this.emit('direct', contact, on)
  }

  // Keep your Nostr messages to each other to one relay, or null for every
  // one: theirs to say too (lib/only-relay.ts).
  setOnlyRelay(contact: Contact, url: string | null): void {
    this.emit('only-relay', contact, url)
  }

  // Take a machine's pictures through that relay and no other, or null for none.
  // It's told (lib/relay-machines.ts), as only it can keep to that.
  setPictures(contact: Contact, url: string | null): void {
    contact.pictures = url
    if (url === null) this.pictures.forget(contact.machine!.key)
    this.emit('machine-pictures', contact)
    this.emit('contacts')
  }

  // A relay of yours is gone: no machine's pictures come through it, even once
  // it's back.
  dropPictures(url: string): void {
    for (const c of this.contacts.all()) if (c.pictures === url) this.setPictures(c, null)
  }

  // The name they go by changed, as their profile says: shown unless the
  // user gave them one (`alias`).
  named(contact: Contact, name: string): void {
    contact.name = name
    this.emit('contacts')
  }

  // The names radios go by, as they're known: whoever showed by their node's id
  // or short name until now has their full one, on what they said before too.
  // Those from under another name keep it: it's what they went by then.
  nameRadios(nodes: Node[]): void {
    const names = new Map<string, RadioName>()
    for (const node of nodes) {
      const called = radioName(node)
      const known = this._radioNames.get(node.id)
      if (called === null || (called.name === known?.name && called.short === known.short)) continue
      this._radioNames.set(node.id, called)
      names.set(node.id, called)
    }
    if (names.size === 0) return

    const better = (node: string | null | undefined, from: string | null): RadioName | null => {
      const called = node ? names.get(node) : undefined
      if (called === undefined || called.name === from) return null
      return from === node || from === called.short ? called : null
    }
    let changed = false
    for (const thread of [...this._threads.values(), ...this._hidden.values()]) {
      for (const msg of thread) {
        const called = msg.via === 'lora' ? better(msg.address, msg.from) : null
        if (called !== null) {
          msg.from = called.name
          if (called.short !== null) msg.short = called.short
          changed = true
        }
        for (const reaction of msg.reactions ?? []) {
          const theirs = better(reaction.address, reaction.from)
          if (theirs === null) continue
          reaction.from = theirs.name
          changed = true
        }
      }
    }
    for (const contact of this.contacts.all()) {
      const name = this._radioNamed(contact)
      if (name === null || name === contact.name) continue
      contact.name = name
      changed = true
    }
    for (const [key, name] of this._muted) {
      const called = key.startsWith('lora:') ? better(key.slice(5), name) : null
      if (called === null) continue
      this._muted.set(key, called.name)
      changed = true
    }
    if (changed) this.emit('contacts')
  }

  // What someone known only by their radio goes by: what it calls them now, so
  // their chat is named as their lines in a channel are. Null for anyone with
  // a name of their own, from their card, their profile or IRC.
  _radioNamed(contact: Contact): string | null {
    const own =
      contact.nostr.length > 0 || contact.ble.length > 0 || contact.conversations.length > 0
    if (contact.channel || own || contact.nicks.includes(contact.name)) return null
    for (const node of contact.nodes) {
      const called = this._radioNames.get(node)
      if (called !== undefined) return called.name
    }
    return null
  }

  // Give a contact a name of the user's choosing, or null to clear it. A
  // machine is renamed for good: what it first called itself is gone.
  rename(contact: Contact, alias: string | null): void {
    if (contact.machine === null) contact.alias = alias
    else if (alias === null) return
    else contact.name = alias
    this.emit('contacts')
    this._ask({ type: 'rename', contact: contact.id, alias })
  }

  // What in a channel notifies you: as the user chose, else every message
  // on an ntfy topic, which is notifications by nature, and elsewhere only
  // those naming you.
  notifies(channel: Contact): Notify {
    return channel.notify ?? (isTopic(channel) ? 'all' : 'names')
  }

  setNotify(channel: Contact, notify: Notify): void {
    channel.notify = notify
    this.emit('contacts')
    this._ask({ type: 'notify', contact: channel.id, notify })
  }

  // Over LoRa, a reply names the message it answers, as Meshtastic's own
  // apps do. IRC has no such thing, so elsewhere it's in the text, the way
  // motaba's own app writes it, as mirco suggested: ↩️, then who said it
  // and the first two words, then the answer: `↩️ "mirco: and the…": 👍`.
  // Beside that goes the name both ends know the message by, where they share
  // one and the path carries it.
  reply(msg: Message, text: string, opts: { wrote?: string; sealed?: true } = {}): Message {
    const contact = this.contacts.get(msg.contact)!
    const packet = this._answerable(contact, msg)
    if (packet !== null) {
      return this.send(contact, text, { ...opts, reply: this._quote(msg, packet), ref: msg.ref })
    }
    // A machine goes by the exact words it's sent, so it gets only those.
    const before = contact.machine === null ? this.replyTo(msg) : ''
    const wrote = opts.wrote === undefined ? {} : { wrote: before + opts.wrote }
    const name = nameOf(msg)
    const answers = name === undefined ? {} : { answers: name }
    return this.send(contact, before + text, { ...opts, ...wrote, ...answers })
  }

  // What goes before a reply's text where the text has to say it. The name
  // is the one others see: the sender's nick in a channel, theirs in a
  // direct conversation, ours for our own messages; never what you call them.
  // What was said privately isn't quoted where others can read it: only
  // who's answered.
  replyTo(msg: Message): string {
    const quoted = this._quote(msg, 0)
    const open = this.sealed(msg) && !this.sealsNow(this._of(msg))
    return open ? answering(quoted) : written(quoted)
  }

  // The message a reply answers, if it's still here: by its packet over LoRa,
  // or the name both ends know it by; else the one lately before it with the
  // name and words its text quotes. Of several that said just the same, the
  // latest; none of several that only begin alike, as the wrong one is worse
  // than none.
  original(msg: Message): Message | null {
    const contact = this._of(msg)
    if (msg.reply !== undefined) {
      const found = this._byPacket(contact, msg.reply.packet)
      return found === msg ? null : found
    }
    const quoted = readReply(msg.text)
    const thread = this.thread(contact)
    if (msg.answers !== undefined) {
      const named = thread.find((m) => m !== msg && nameOf(m) === msg.answers)
      if (named !== undefined) return named
    }
    if (quoted === null) return null
    const before = thread.slice(0, thread.indexOf(msg))
    const forms = quotedAs(quoted.words)
    const said = before.filter((m) => this._quotable(m).some((words) => forms.includes(words)))
    const meant = this._meant(contact, msg, quoted, said, REPLY_BACK)
    return meant.every((m) => m.text === meant[0].text) ? (meant.at(-1) ?? null) : null
  }

  // The answers a machine's question still waits for one of, or null: once you
  // gave one, tapped or written, or it said it's too late.
  choices(msg: Message): string[] | null {
    const contact = this._of(msg)
    if (msg.choices === undefined || contact.machine === null || !contact.saved) return null
    const name = nameOf(msg)
    const thread = this.thread(contact)
    // By its name: a linked device has every message anew once it hears all.
    const at = thread.findIndex((m) => m === msg || (name !== undefined && nameOf(m) === name))
    // The words alone answer the question before them, not an earlier one, and
    // so do they as a reply to what the machine said of it since.
    const after = thread.slice(at + 1)
    const next = after.findIndex((m) => m.choices !== undefined)
    const about = next === -1 ? after : after.slice(0, next)
    const since = (answers: string) => about.some((m) => nameOf(m) === answers)
    const done = (m: Message) => {
      const named = m.answers !== undefined && m.answers === name
      if (m.state === 'received') return named
      if (m.state === 'failed') return false
      if (!named && !(about.includes(m) && (m.answers === undefined || since(m.answers)))) {
        return false
      }
      return msg.choices!.some((choice) => sameWords(choice, m.text))
    }
    return thread.some(done) ? null : msg.choices
  }

  // The question that words typed to a machine answer: the last thing it said,
  // if it waits for just those. What it said since may ask something else.
  _answered(contact: Contact, text: string): string | undefined {
    if (contact.machine === null) return undefined
    const asked = this.thread(contact).findLast((m) => m.state === 'received')
    if (asked?.choices === undefined) return undefined
    const waits = this.choices(asked)?.some((choice) => sameWords(choice, text)) ?? false
    return waits ? nameOf(asked) : undefined
  }

  // Of those that begin as a reply quotes, the ones it may mean, no further
  // back than `back`. In a direct conversation the words are enough, as what
  // each calls the other can differ; in a channel the name has to be right
  // too. None if a line hidden here may be the one.
  _meant(contact: Contact, msg: Message, quoted: Quoted, said: Message[], back: number): Message[] {
    const fits = (all: Message[]) => {
      const lately = all.filter(
        (m) =>
          m.notice !== true &&
          msg.time - m.time <= back &&
          // It names another, not here (yet): not one with a name of its own.
          (msg.answers === undefined || nameOf(m) === undefined)
      )
      const named = lately.filter((m) => this._goesAs(contact, m, msg, quoted.name))
      const sure = contact.channel || quoted.name === 'me' || named.length > 0
      return sure ? named : lately
    }
    const forms = quotedAs(quoted.words)
    const hidden = this.hidden(contact).filter(
      (m) => m.time <= msg.time && this._quotable(m).some((words) => forms.includes(words))
    )
    return fits(hidden).length > 0 ? [] : fits(said)
  }

  // Everywhere but over LoRa an emoji on a message is a message of its own,
  // shown on the one it's on instead, where that's named or can only be one:
  // those, and the lines they are, each with what it's on. One still to be
  // sent again stays a line, to say so. Asked for each time a conversation is
  // drawn, so it goes over it once.
  reactions(contact: Contact): { on: Map<Message, Reaction[]>; lines: Map<Message, Message> } {
    const on = new Map<Message, Reaction[]>()
    const lines = new Map<Message, Message>()
    const thread = this.thread(contact)
    if (!thread.some((m) => isReaction(m.text))) return { on, lines }

    const names = new Map<string, Message>()
    for (const msg of thread) {
      const name = nameOf(msg)
      if (name !== undefined) names.set(name, msg)
    }
    const said = new Map<string, Message[]>()
    for (const msg of thread) {
      const reaction = isReaction(msg.text)
      if (reaction && msg.state !== 'failed' && !isWaiting(msg)) {
        const quoted = readReply(msg.text)!
        let to = msg.answers === undefined ? undefined : names.get(msg.answers)
        if (to === undefined) {
          const before = new Set(quotedAs(quoted.words).flatMap((words) => said.get(words) ?? []))
          const meant = this._meant(contact, msg, quoted, [...before], REACTION_BACK)
          if (meant.length === 1) to = meant[0]
        }
        // One on a line that isn't shown as one would be lost.
        if (to !== undefined && !isReaction(to.text) && this._react(on, contact, to, msg, quoted)) {
          lines.set(msg, to)
        }
      }
      for (const words of this._quotable(msg)) {
        const all = said.get(words)
        if (all === undefined) said.set(words, [msg])
        else all.push(msg)
      }
    }
    return { on, lines }
  }

  // Put on it, once each from any one person; false if there are too many.
  _react(
    on: Map<Message, Reaction[]>,
    contact: Contact,
    to: Message,
    msg: Message,
    quoted: { answer: string }
  ): boolean {
    const mine = msg.state !== 'received'
    const emoji = quoted.answer
    const from = mine ? null : (msg.from ?? displayName(contact))
    const address = mine ? null : (msg.from ?? contact.id)
    const known = on.get(to) ?? []
    const all = [...(to.reactions ?? []), ...known]
    // The radio's own, and the bridge's copy of it on IRC, are one.
    const theirs = all.filter(
      (r) => r.address === address || (from !== null && r.from !== null && bridgedAs(r.from, from))
    )
    if (theirs.some((r) => r.emoji === emoji)) return true
    if (theirs.length >= EACH || all.length >= REACTIONS) return false
    on.set(to, [...known, { emoji, from, address, ...(mine ? { state: msg.state } : {}) }])
    return true
  }

  // A message's words as a reply quotes them, kept while its text stays: they
  // are asked for over a whole conversation, each time it's drawn. Over IRC each
  // line is one of its own to others.
  _quotable(msg: Message): string[] {
    const known = this._quotables.get(msg)
    if (known?.text === msg.text) return known.words
    const [first, ...rest] = msg.via === 'irc' ? msg.text.split('\n') : [msg.text]
    const lines = [said(msg.text), said(first), ...rest.map((line) => line.slice(0, QUOTED))]
    const quoted = [...new Set(lines.map((line) => words(unlinked(line))))]
    this._quotables.set(msg, { text: msg.text, words: quoted })
    return quoted
  }

  // Whether `name`, quoted in `reply`, is who sent this one. `me` is whoever
  // wrote the reply (`_quote`).
  _goesAs(contact: Contact, msg: Message, reply: Message, name: string): boolean {
    const mine = msg.state !== 'received'
    if (name === 'me') {
      return mine === (reply.state !== 'received') && msg.from === reply.from
    }
    const names = mine
      ? [this.irc?.nick, this._mine.irc?.nick, this.geo?.nick, ...this.names()]
      : msg.from === null
        ? [...contact.nicks, contact.name]
        : [msg.from, msg.short]
    return names.some((n) => n && (unmarked(n) === unmarked(name) || bridgedAs(n, name)))
  }

  _of(msg: Message): Contact {
    return this.contacts.get(msg.contact)!
  }

  _quote(msg: Message, packet: number): Quote {
    const contact = this.contacts.get(msg.contact)!
    const name =
      msg.state !== 'received'
        ? (this.irc?.nick ?? 'me')
        : (msg.from ?? contact.nicks[0] ?? contact.name)
    const text = msg.source === undefined ? msg.text : withoutSource(msg.text, msg.source)
    // Over IRC others have a message per line: the first says it to them too.
    const heard = msg.via === 'irc' ? text.split('\n')[0] : text
    return { packet, name, text: said(heard) }
  }

  // An emoji on a message: on the message itself over LoRa, else as a
  // reply.
  react(msg: Message, emoji: string): void {
    const contact = this.contacts.get(msg.contact)!
    const packet = this._answerable(contact, msg)
    if (packet === null || !isEmoji(emoji)) {
      this.reply(msg, emoji)
      // Asked for by a linked device, which shows it on the message already:
      // it has the line instead.
      this.emit('update', msg)
      return
    }
    const reaction: Reaction = { emoji, from: null, address: null, state: 'sending' }
    // The same one again is another try.
    const others = (msg.reactions ?? []).filter((r) => r.address !== null || r.emoji !== emoji)
    msg.reactions = [...others, reaction]
    if (this.relay !== null) {
      this.relay({
        type: 'react',
        ref: msg.ref!,
        emoji,
        ...(this.sealsNow(contact) ? { sealed: true as const } : {})
      })
    } else {
      const answers = { id: packet, reaction: true }
      const sent = this.lora.send(this.peerOf(contact), { text: emoji, answers })
      reaction.state = sent.state
      if (sent.state === 'sending') this._reacting.set(sent.id, { msg, reaction })
    }
    this.emit('update', msg)
  }

  // The packet to answer it by, if it came or went over LoRa and what's
  // written now goes there too; else null.
  _answerable(contact: Contact, msg: Message): number | null {
    if (this.routeFor(contact) !== 'lora') return null
    // Linked, the phone does it, if it's new enough to.
    if (this.relay !== null ? !this.answers || msg.ref === undefined : this.radio === null) {
      return null
    }
    return packetOf(msg)
  }

  // All of it, to save: a chat with one person whole, however long, and the
  // newest `keep` of any other.
  toJSON(): SavedState {
    return this._state((id) => (this._keepsAll(id) ? Infinity : this.keep))
  }

  // The same with the newest `keep` of every chat, for a linked device; and of
  // one kept whole, all after `since`, the newest it has, by its number.
  recent(since = 0): SavedState {
    return this._state((id) => {
      if (since === 0 || !this._keepsAll(id)) return this.keep
      const thread = this._threads.get(id)!
      const at = thread.findIndex((m) => m.ref! > since)
      return at === -1 ? this.keep : Math.max(this.keep, thread.length - at)
    })
  }

  // Nobody else may have what two people wrote. Public chats lose their old
  // lines on purpose, and a machine or someone new who writes on must not fill
  // the disk.
  _keepsAll(id: string): boolean {
    const contact = this.contacts.get(id)
    return contact !== null && isPerson(contact) && !this.isRequest(contact)
  }

  // Messages of a chat kept whole that were dropped from it, in the order they
  // came (lib/recover.ts), back before the rest, or by date where two
  // chats were `joined` in it, as each had its own dropped. Only one that was
  // ever full had any dropped. Says how many it didn't have.
  bringBack(contact: Contact, lines: Message[], joined = false): number {
    const thread = this.thread(contact)
    if (thread.length < this.keep || !isPerson(contact)) return 0
    // Your answers may be among them, without which it looks like a request.
    const answered = lines.some((m) => m.state !== 'received')
    if (!answered && !this._keepsAll(contact.id)) return 0
    // By its sender's name for it too: one that came twice, as after a run that
    // ended before it was saved, has two numbers.
    const here = new Set(thread.flatMap((m) => [m.ref, nameOf(m)]))
    const back: Message[] = []
    // Removed since, by a choice of the user's.
    const since = this._trimmed.get(contact.id) ?? 0
    for (const m of lines) {
      if (cameAt(m) < since) continue
      const name = nameOf(m)
      if (here.has(m.ref) || (name !== undefined && here.has(name))) continue
      here.add(name)
      back.push(m)
    }
    if (back.length === 0) return 0
    for (const m of back) {
      m.contact = contact.id
      delete m.unseen
      delete m.later
      // What it waited for ended with the run it was sent in.
      if (m.state === 'sending') {
        m.state = 'failed'
        m.reason = 'INTERRUPTED'
      }
      for (const r of m.reactions ?? []) if (r.state === 'sending') r.state = 'failed'
    }
    // They go in among what was read, and what was here keeps its order: a late
    // one is dated before those it came after.
    const read = thread.findIndex((m) => m.id === this._read.get(contact.id)) + 1
    const seen = [...back, ...thread.slice(0, read)]
    if (joined) seen.sort((a, b) => a.time - b.time)
    this._threads.set(contact.id, [...seen, ...thread.slice(read)])
    this._blocks.delete(contact.id)
    this._read.set(contact.id, seen.at(-1)!.id)
    this.emit('contacts')
    return back.length
  }

  _state(most: (id: string) => number): SavedState {
    const threads: Record<string, Message[]> = {}
    const cut: string[] = []
    for (const [id, thread] of this._threads) {
      const last = most(id)
      threads[id] = thread.slice(-last)
      if (thread.length > last || this._cut.has(id)) cut.push(id)
    }
    return {
      contacts: this.contacts.all(),
      threads,
      read: Object.fromEntries(this._read),
      muted: senders(this._muted),
      always: senders(this._always),
      heard: this.heard.toJSON(),
      mine: this._mine,
      parted: this.savedParted(),
      chats: this.chats,
      cut,
      trimmed: Object.fromEntries(this._trimmed),
      still: this._still(),
      gone: Object.fromEntries(this._gone),
      first: this._first,
      moved: this._moved
    }
  }

  // Of each chat trimmed, those from before then still here, by number.
  _still(): Record<string, number[]> {
    const still: Record<string, number[]> = {}
    for (const [id, before] of this._trimmed) {
      const contact = this.contacts.get(id)
      if (contact === null) continue
      const refs = this.keptFrom(contact, before).flatMap((m) => m.ref ?? [])
      if (refs.length > 0) still[id] = refs
    }
    return still
  }

  // How far a received line in a public chat is trusted (lib/spam.ts):
  // proven to be a saved contact, or a place sender the user always shows;
  // a saved contact's nick or node, unproven; or a stranger. Direct
  // conversations, our own lines and ntfy topics (no sender) aren't judged.
  standing(contact: Contact, msg: Message): Standing {
    if (!this.judged(contact, msg)) return 'trusted'
    if (this._always.has(senderKey(msg))) return 'trusted'
    const sender = this._senderOf(contact, msg)
    if (sender === null || !sender.saved) return 'stranger'
    if (proves(sender, msg) || vouched(sender, msg)) return 'trusted'
    return 'claimed'
  }

  // Whether a line's links work as they stand, with their previews: ours, a
  // saved contact's, over any path, as saving someone is choosing to trust
  // them, or from a sender the user always shows. Not where something says it
  // isn't them, nor from a bridge's radio, which speaks for everyone. Anyone
  // else's, in a direct chat too, are words until opened up: fetching one
  // tells their site where we are.
  opensLinks(contact: Contact, msg: Message): boolean {
    if (msg.state !== 'received') return true
    if (this._always.has(senderKey(msg))) return true
    const sender = contact.channel ? this._senderOf(contact, msg) : contact
    if (sender === null || !sender.saved || this.isBridge(sender)) return false
    return !doubted(sender, msg)
  }

  // Whether a line is one public chats judge: received in a channel, and
  // not an ntfy topic (no sender) or the bridge's radio, which repeats
  // every IRC line, from everyone, as its own.
  judged(contact: Contact, msg: Message): boolean {
    if (!contact.channel || msg.state !== 'received' || msg.via === 'ntfy') return false
    return !(msg.via === 'lora' && (msg.from ?? '').toLowerCase() === BRIDGE)
  }

  // A stranger whose name looks like a saved contact's: that contact.
  lookalike(contact: Contact, msg: Message): Contact | null {
    if (msg.from === null || this.standing(contact, msg) !== 'stranger') return null
    // Said on the mesh by the bridge for someone on IRC: under the nick you
    // may well know them by, from a radio you can't.
    if (msg.via === 'lora' && msg.short?.toLowerCase() === BRIDGE) return null
    return this._alike(who(msg.from))
  }

  _alike(name: string): Contact | null {
    const looks = skeleton(name)
    if (looks === '') return null
    for (const c of this.contacts.all()) {
      if (!c.saved || c.channel) continue
      const names = [c.alias, c.name, ...c.nicks].filter((n) => n !== null && n !== '')
      if (names.some((n) => skeleton(who(n!)) === looks)) return c
    }
    return null
  }

  // The lines hidden in a public chat, oldest first.
  hidden(contact: Contact): Message[] {
    return this._hidden.get(contact.id) ?? []
  }

  // On a linked device: a chat's hidden lines, as the phone said.
  setHidden(contact: Contact, lines: Message[]): void {
    if (lines.length === 0) this._hidden.delete(contact.id)
    else this._hidden.set(contact.id, lines.slice(-this.hiddenKept))
    this.emit('hidden', contact)
  }

  muted(): Sender[] {
    return senders(this._muted)
  }

  isMuted(msg: Message): boolean {
    return this._muted.has(senderKey(msg))
  }

  // Whether muting its sender hides a line: only in public chats, and never
  // from someone known.
  _mutes(contact: Contact, msg: Message): boolean {
    return this.judged(contact, msg) && this.standing(contact, msg) !== 'trusted'
  }

  // Hide everything from a line's sender in public chats, on the path it
  // came by: their lines already shown are hidden too.
  //
  // Anyone you know who goes by the same nick stays: their lines are proven.
  mute(msg: Message): void {
    const key = senderKey(msg)
    this.muteSender(key, msg.from ?? key)
  }

  // The same, by the sender's key and name: from a linked device, which
  // may not have the line.
  muteSender(key: string, name: string): void {
    this._muted.set(key, name)
    this.shield.muted.add(key)
    this._sweep('muted', (m) => senderKey(m) === key)
    this.emit('contacts')
    // Lines left the threads: linked devices take the whole state again.
    this.emit('linked')
    this._ask({ type: 'mute', key, name: name.slice(0, 200) })
  }

  // Lines already shown in public chats, hidden now: those picked, but never
  // from someone known. How many.
  _sweep(why: Hidden, picked: (msg: Message) => boolean): number {
    let count = 0
    for (const [id, thread] of this._threads) {
      const contact = this.contacts.get(id)
      if (contact === null || !contact.channel) continue
      const gone = (m: Message) => picked(m) && this._mutes(contact, m)
      const out = new Set(thread.filter(gone))
      if (out.size === 0) continue
      const kept: Message[] = []
      let after: number | null = null
      const read = this._read.get(id)
      for (const m of thread) {
        if (!out.has(m)) {
          kept.push(m)
          after = m.id
          continue
        }
        this._hide(contact, m, why, after)
        // Read up to a line now hidden: read up to the one before it.
        if (m.id === read) {
          if (after === null) this._read.delete(id)
          else this._read.set(id, after)
        }
      }
      this._threads.set(id, kept)
      count += out.size
      this.emit('hidden', contact)
    }
    return count
  }

  // Their muted lines go back where they were.
  unmute(key: string): void {
    this._muted.delete(key)
    this.shield.muted.delete(key)
    for (const [id, hidden] of this._hidden) {
      const contact = this.contacts.get(id)
      // A chat since left: nothing to put back.
      if (contact === null) {
        this._hidden.delete(id)
        continue
      }
      const back = hidden.filter((m) => m.hidden === 'muted' && senderKey(m) === key)
      if (back.length === 0) continue
      this._hidden.set(
        id,
        hidden.filter((m) => !back.includes(m))
      )
      let thread = this._threads.get(id)
      if (thread === undefined) {
        thread = []
        this._threads.set(id, thread)
      }
      // After the line each came after, else by time; in order, after any
      // put back there already.
      const restored = new Set<Message>()
      for (const m of back) {
        const after = m.after ?? null
        let at = 0
        if (after !== null) {
          const anchor = thread.findIndex((t) => t.id === after)
          at = anchor !== -1 ? anchor + 1 : thread.findIndex((t) => t.time > m.time)
          if (at === -1) at = thread.length
        }
        while (at < thread.length && restored.has(thread[at])) at++
        delete m.hidden
        delete m.after
        thread.splice(at, 0, m)
        restored.add(m)
      }
      this.emit('hidden', contact)
    }
    this.emit('contacts')
    this.emit('linked')
    this._ask({ type: 'unmute', key })
  }

  alwaysShown(): Sender[] {
    return senders(this._always)
  }

  stopAlways(key: string): void {
    this.alwaysSender(key, null, false)
  }

  isAlways(msg: Message): boolean {
    return this._always.has(senderKey(msg))
  }

  // Always show a line's sender in public chats: for someone you know in a
  // place, where Bitchat gives everyone a new key, so nothing says who they
  // are. Or stop.
  always(msg: Message, on: boolean): void {
    const key = senderKey(msg)
    this.alwaysSender(key, msg.from ?? key, on)
  }

  // The same, by the sender's key and name.
  alwaysSender(key: string, name: string | null, on: boolean): void {
    if (on) this._always.set(key, name ?? key)
    else this._always.delete(key)
    this.emit('contacts')
    this.emit('linked')
    this._ask({ type: 'always', key, name: name?.slice(0, 200) ?? null, on })
  }

  // The radio's channels, as its index for each IRC channel the bridge pairs
  // it with: a channel named "Sofia" is #sofia, and the unnamed primary one
  // (LongFast) is the mesh channel. Channels without a radio one are IRC only,
  // and a radio channel with no IRC one joined has a conversation of its own.
  //
  // A private channel, one with its own key, is never paired: a public IRC
  // channel that happens to share its name would put it in the open. One
  // whose privacy isn't known is taken as private.
  //
  // Until the radio has said, nothing is paired: its primary channel may be
  // private.
  setRadioChannels(channels: RadioChannel[]): void {
    const moved = this._movedFrom(channels)
    const called = this.contacts.get(MESH)?.name
    const first = firstOf(channels)
    if (first !== undefined) this._first = first.private === false ? null : idOf(first)
    this._channels = channels
    this._pair()
    // Its chat goes with it: left behind, what's written there next would go
    // to everyone on the channel now in its place.
    if (moved !== null) {
      const id = this.roomId(moved)!
      if (called !== undefined) this._moved = { called, id }
      this._moveFirst(id)
    }
    this.emit('contacts')
  }

  // Where a private channel that was the radio's first is now, if another took
  // its place there, or null. The first one's chat goes by its place.
  _movedFrom(channels: RadioChannel[]): number | null {
    const was = this._first
    const now = firstOf(channels)
    if (was === null || now === undefined || this._meshIrc !== null) return null
    const same = (c: RadioChannel) => {
      const { name, print } = idOf(c)
      return c.private !== false && name === was.name && print === was.print
    }
    if (same(now)) return null
    return channels.find((c) => c.role !== 0 && same(c))?.index ?? null
  }

  _moveFirst(id: string): void {
    const first = this.contacts.get(MESH)
    const own = this.contacts.get(id)
    if (first !== null && own !== null) {
      own.notify ??= first.notify
      own.alias ??= first.alias
      first.notify = null
      first.alias = null
    }
    if (!this._threads.has(MESH)) return
    this._join(MESH, id)
    this.emit('linked')
  }

  _pair(): void {
    this._radioChannels = new Map()
    this._rooms = new Map()
    for (const c of this._channels) {
      if (c.role === 0) continue
      const id = this._roomOf(c)
      this._rooms.set(c.index, id)
      if (isRadioRoom({ id, channel: true } as Contact)) {
        this._radioChannels.set(id, c.index)
      }
      if (c.private !== false) continue
      const irc = c.name
        ? '#' + c.name.toLowerCase()
        : c.index === 0 && this.mesh && this._meshIrc !== null
          ? this._meshIrc.toLowerCase()
          : null
      if (irc !== null) this._radioChannels.set(irc, c.index)
    }
    this._openRooms()
  }

  // The conversation a radio channel's messages go in: with the IRC channel
  // of its name, if it's public and that's joined; the mesh channel for the
  // radio's first; else its own. A private one never goes in with IRC.
  _roomOf(c: RadioChannel): string {
    const open = c.private === false
    if (open && c.name) {
      const irc = this._joined('#' + c.name)
      if (irc !== null) return irc.id
    }
    if (c.index === 0) {
      if (this._meshIrc === null) return MESH
      if (open && !c.name) return this._meshIrc
    }
    return roomId(c, this._channels)
  }

  _joined(name: string): Contact | null {
    const contact = this.contacts.byNick(name)
    return contact?.channel ? contact : null
  }

  // Each radio channel that shows has its conversation; one hidden, or gone
  // from the radio with nothing said, has none. What a hidden one said is
  // kept for when it's shown again. A linked device has the phone's.
  _openRooms(): void {
    if (this.mirrored || this.relay !== null) return
    const ids = new Set(this._rooms.values())
    for (const c of this._channels) {
      const id = this._rooms.get(c.index)
      if (id === undefined || !this._shows(c.index)) continue
      // The first one's goes by its own name too, once the radio says it.
      if (id === MESH && this.channel !== null) {
        this.channel.name = c.name || (c.private === true ? 'Private channel' : this._channelName)
      }
      if (this.contacts.get(id) === null) {
        this.contacts.add({ id, name: roomName(c), channel: true })
      }
      // Its IRC channel joined since: what it said goes there.
      if (c.private !== false || !c.name) continue
      this._pour(roomId(c, this._channels), id)
      // Or left since: what was heard by radio there comes back here.
      const irc = '#' + c.name.toLowerCase()
      for (const [left, thread] of [...this._threads]) {
        if (left.toLowerCase() !== irc || this.contacts.get(left) !== null) continue
        if (thread.some((msg) => msg.via === 'lora')) this._pour(left, id)
      }
    }
    for (const c of this.contacts.all()) {
      if (c.id === MESH || !isRadioRoom(c)) continue
      const gone = this._channels.length > 0 && !ids.has(c.id) && this.thread(c).length === 0
      if (this.hiddenRooms.has(c.id) || gone) this.contacts.remove(c)
    }
  }

  // Everything said in one conversation, into another.
  _pour(from: string, to: string): void {
    if (from === to) return
    const old = this.contacts.get(from)
    if (old !== null) this.contacts.get(to)!.notify ??= old.notify
    if (!this._threads.has(from)) return
    this._join(from, to)
    if (old !== null) this.contacts.remove(old)
    this.emit('linked')
  }

  // One thread's messages into another's, read as far as the later of the two
  // was.
  _join(from: string, to: string): void {
    const moved = this._threads.get(from) ?? []
    for (const msg of moved) msg.contact = to
    const all = [...(this._threads.get(to) ?? []), ...moved].sort((a, b) => a.time - b.time)
    const marks = [this._read.get(to), this._read.get(from)]
    const read = all.filter((m) => marks.includes(m.id)).at(-1)
    if (moved.length > 0) this._threads.set(to, all)
    if (read !== undefined) this._read.set(to, read.id)
    this._threads.delete(from)
    if (this._cut.delete(from)) this._cut.add(to)
    this._trimmedAs(from, to)
    this._blocks.delete(from)
    this._read.delete(from)
  }

  // Whether the radio has said which channels it has.
  get channelsKnown(): boolean {
    return this._channels.length > 0
  }

  // The radio channel paired with a channel contact, or null: IRC only.
  radioChannel(contact: Contact): number | null {
    return this.radioChannelOf(contact.id)
  }

  // The id of the conversation a radio channel's messages go in, or null for
  // one the radio doesn't use.
  roomId(index: number): string | null {
    return this._rooms.get(index) ?? null
  }

  // Where the first channel's chat went when it was called this, for what was
  // written there meanwhile; null when it isn't here any more.
  movedTo(called: string): Contact | null {
    if (this._moved?.called !== called) return null
    const { id } = this._moved
    return this.radioChannelOf(id) === null ? null : this.contacts.get(id)
  }

  // Whether a radio channel has its own key, so only those with it can read
  // it ('private'), the public default key ('public'), or not known.
  radioChannelKey(index: number): 'private' | 'public' | null {
    const c = this._channels.find((c) => c.index === index)
    if (c === undefined) return null
    return c.private ? 'private' : 'public'
  }

  // The same, by IRC channel name, for channels not joined.
  radioChannelOf(name: string): number | null {
    return this._radioChannels.get(name.toLowerCase()) ?? null
  }

  // A message request: someone not saved, nor known from a private channel you
  // share, who wrote first, not answered yet.
  // It waits apart from chats until the user replies, saves them or deletes
  // it.
  isRequest(contact: Contact): boolean {
    return this.thread(contact).length > 0 && this.wouldAsk(contact)
  }

  // Whether what they write next is a request, though nothing of it is here
  // yet, as when only its wake-up is.
  wouldAsk(contact: Contact): boolean {
    if (contact.channel || contact.saved || contact.room !== null || contact.answered) return false
    return this.thread(contact).every((m) => m.state === 'received')
  }

  requests(): Contact[] {
    return this.contacts.all().filter((c) => this.isRequest(c))
  }

  // Someone and their conversation, gone: a request deleted. If they write
  // again, it's a new request.
  forget(contact: Contact): void {
    // It may write on, to a relay of yours: never as someone new.
    if (machineRelays(contact).length > 0) {
      this.muteSender('nostr:' + contact.machine!.key, displayName(contact))
    }
    const thread = this.thread(contact)
    for (const { id } of contact.conversations) this.logs?.unfollow(id, { purge: true }).catch(noop)
    if (contact.machine !== null) this.pictures.forget(contact.machine.key)
    this.contacts.remove(contact)
    this.emit('forgotten', contact.id)
    this._threads.delete(contact.id)
    this._cut.delete(contact.id)
    this._trimmed.delete(contact.id)
    this._blocks.delete(contact.id)
    this._read.delete(contact.id)
    this.emit('contacts')
    this._ask({ type: 'forget', contact: contact.id, last: lastKnown(thread) })
  }

  // Messages received in a conversation since it was last read.
  unread(contact: Contact): number {
    const thread = this.thread(contact)
    const last = this._read.get(contact.id)
    let count = 0
    let i = thread.length - 1
    const since = []
    for (; i >= 0 && thread[i].id !== last; i--) {
      if (thread[i].state === 'received' && thread[i].notice !== true) since.push(thread[i])
    }
    // An emoji shown on a message is no line to read, as over LoRa.
    const shown = since.some((m) => isReaction(m.text)) ? this.reactions(contact).lines : null
    count += since.filter((m) => shown === null || !shown.has(m)).length
    // Late ones put above where it was read.
    for (; i >= 0; i--) {
      const m = thread[i]
      if (m.later === true || (m.unseen === true && shown?.has(m) !== true)) count++
    }
    return count
  }

  markRead(contact: Contact): void {
    if (this.unread(contact) === 0) return
    // By message rather than time: one arriving in the same millisecond as
    // the read would otherwise count as read.
    const thread = this.thread(contact)
    this._read.set(contact.id, thread.at(-1)!.id)
    for (const m of thread) {
      delete m.unseen
      delete m.later
    }
    this.emit('read', contact)
    // Linked: as far as the phone knows the messages, which is up to the
    // last it numbered.
    const known = lastKnown(thread)
    if (known !== null) this._ask({ type: 'read', contact: contact.id, id: known })
  }

  // Read up to one message by the person here, by its id: all that came by then.
  // What came after it, late ones put above included, stays unread.
  markReadTo(contact: Contact, id: number): void {
    const thread = this.thread(contact)
    const msg = thread.find((m) => m.id === id)
    if (msg === undefined) return
    const upTo = arrivedAt(msg)
    // A late one stands above others that came before it.
    const at = thread.findLastIndex((m) => m.state === 'received' && arrivedAt(m) <= upTo)
    if (!thread.some((m) => m.state === 'received' && arrivedAt(m) > upTo)) {
      return this.markRead(contact)
    }
    const before = this.unread(contact)
    const last = this._read.get(contact.id)
    const was = last === undefined ? -1 : thread.findIndex((m) => m.id === last)
    if (was < at) this._read.set(contact.id, thread[at].id)
    for (const [i, m] of thread.slice(0, at + 1).entries()) {
      if (arrivedAt(m) > upTo) {
        if (i > was && m.state === 'received') m.unseen = true
        continue
      }
      delete m.unseen
      delete m.later
    }
    if (this.unread(contact) === before) return
    this.emit('read', contact)
    const known = lastKnown(thread.slice(0, at + 1))
    if (known !== null) this._ask({ type: 'read', contact: contact.id, id: known })
  }

  // Marked by hand to come back to: its last line received counts as unread,
  // on this device, until the chat is next read.
  markUnread(contact: Contact): void {
    this._lastGot(contact)!.later = true
    this.emit('read', contact)
  }

  // Whether there's a line in it to be unread.
  canUnread(contact: Contact): boolean {
    return this._lastGot(contact) !== null
  }

  _lastGot(contact: Contact): Message | null {
    const thread = this.thread(contact)
    const got = (m: Message) => m.state === 'received' && m.notice !== true
    // An emoji shown on a message is no line to read.
    const last = thread.findLast((m) => got(m) && !isReaction(m.text))
    return last ?? null
  }

  // Read up to a message, by its id, as another linked device said: never
  // back, and nothing for a message not here.
  readTo(contact: Contact, id: number): void {
    const thread = this.thread(contact)
    const at = thread.findIndex((m) => m.id === id)
    if (at === -1) return
    // A late one put above stays unread here: the other device may have
    // read up to there before it came.
    const last = this._read.get(contact.id)
    if (last !== undefined && thread.findIndex((m) => m.id === last) >= at) return
    this._read.set(contact.id, id)
    this.emit('read', contact)
  }

  // The message last read in a conversation, by its id, or null.
  lastRead(contact: Contact): number | null {
    return this._read.get(contact.id) ?? null
  }

  // The way to a contact: the routing rule, except that LoRa needs a way in.
  // A channel with no radio channel paired exists on IRC only, and a person
  // whose node the radio doesn't know goes by IRC if they have a nick.
  //
  // Here that's the carriers' say: the first that reaches them now, else one
  // that might, else the route, where it fails with a reason. A linked device
  // has no carriers of its own and goes by the route it was told.
  routeFor(contact: Contact): Via {
    // The chat of everyone near goes no other way, whoever is there.
    if (isNear(contact)) return 'bitchat'
    if (this.relay !== null) return this._guess(contact)
    if (isRadioRoom(contact)) return 'lora'
    const options = this.paths.options(this.peerOf(contact))
    const now = options.filter((o) => o.reach === 'now').map((o) => o.carrier)
    // Someone you keep to one relay with: it waits for that, rather than go
    // where others can read it.
    if (onlyRelay(contact) !== null) {
      return (now.find((way) => way !== 'irc') ?? 'nostr') as Via
    }
    // Until they add you too, it waits as well.
    if (now.length === 0 && isAsked(contact)) return 'nostr'
    // With none, it waits, and as for Nostr it can go by any private way.
    const nostr = options.find((o) => o.carrier === 'nostr') ?? options[0]
    const best = now[0] ?? nostr?.carrier
    return best === undefined
      ? wayOr(contact, this.route())
      : (networkOf(this.paths.get(best)!) as Via)
  }

  // The way the phone is asked to take, when this linked device said the
  // message is private: one that is, whatever the phone has learned since.
  // Their log while the phone said they're linked, as it says when it
  // arrived, and waits for them if they've just left; else Nostr where it's
  // up. Null leaves it to the phone.
  _pinned(contact: Contact, via: Via): Via | null {
    if (!SEALED.includes(via) || isNear(contact)) return null
    if (via === 'ntfy-private' || via === 'bitchat') return via
    const live = this.remote?.live ?? []
    if (nostrKeys(contact).length === 0) return 'log'
    const linked = this.near.has(contact.id) || this.across.has(contact.id)
    if (linked && live.includes('log') && contact.conversations.length > 0) return 'log'
    if (live.includes('nostr') || contact.conversations.length === 0) return 'nostr'
    return live.includes('log') ? 'log' : 'nostr'
  }

  // Whether a radio message to someone goes locked to their radio alone now,
  // or why not (lib/radio-lock.ts). Before our radio is connected nothing can
  // go, and the last that did says: one shown as private is sent only so.
  radioLock(contact: Contact): 'locked' | Unlocked {
    if (this.relay !== null) return this.locks[contact.id] ?? 'unknown'
    if (this.radio === null) {
      const last = this.thread(contact).findLast((m) => m.via === 'lora' && m.key !== undefined)
      return last?.key === 'private' ? 'locked' : 'unknown'
    }
    const node = this.lora.best(contact.nodes)
    return node === null ? 'unknown' : (radioLock(this.radio, node).why ?? 'locked')
  }

  // The same for everyone with a radio, for linked devices.
  radioLocks(): Record<string, 'locked' | Unlocked> {
    const people = this.contacts.all().filter((c) => !c.channel && c.nodes.length > 0)
    return Object.fromEntries(people.map((c) => [c.id, this.radioLock(c)]))
  }

  // Whether what's sent to someone now goes by a way only the two of you can
  // read.
  sealsNow(contact: Contact): boolean {
    const via = this.routeFor(contact)
    if (via !== 'lora') return SEALED.includes(via) && !isNear(contact)
    return !contact.channel && this.radioLock(contact) === 'locked'
  }

  // Whether a message between two people went, or was to go, by such a way.
  sealed(msg: Message): boolean {
    if (isNear(this._of(msg))) return false
    if (msg.via !== 'lora') return SEALED.includes(msg.via)
    return msg.key === 'private' && !this._of(msg).channel
  }

  // On a linked device, the way the phone will take, from what it said can
  // send now: the first of those with a way to them. The phone decides;
  // its answer replaces this.
  _guess(contact: Contact): Via {
    if (isRadioRoom(contact)) return 'lora'
    const fallback =
      contact.channel && this.radioChannel(contact) === null ? 'irc' : wayOr(contact, this.route())
    const live = this.remote?.live
    if (live === undefined) return fallback
    const { addresses } = this.peerOf(contact)
    const ways: Via[] = []
    for (const via of live) {
      const to = addresses[via as string] ?? []
      if (to.length === 0) continue
      // The radio for a channel while any radio's heard; for a person,
      // while theirs is.
      const heard = contact.channel ? this.heard.any() : to.some((n) => this.heard.recent(n))
      if (via === 'lora' && !heard) continue
      const linked = this.near.has(contact.id) || this.across.has(contact.id)
      if (via === 'log' && !linked) continue
      if (via === 'bitchat' && !this.meshed.has(contact.id)) continue
      ways.push(via)
    }
    return ways[0] ?? fallback
  }

  // The whole routing rule: any node heard recently, LoRa; otherwise IRC.
  // Bluetooth, ekho's own or Bitchat's, reaches only the phones around, and a
  // machine's way only machines, so none sets the route for everyone else.
  route(): Via {
    if (this.remote !== null) return this.remote.route
    const on = this.paths.carriers.filter(
      (c) =>
        c !== this.logs && c !== this.machines && c !== this.bitchat && this.paths.enabled(c.name)
    )
    const carrier = on.find((c) => c.live()) ?? on.at(-1)
    return (carrier === undefined ? null : networkOf(carrier)) as Via
  }

  // A contact as the carriers address them: their nodes, or the radio
  // channel paired with a channel, and their nicks.
  peerOf(contact: Contact): Peer {
    const index = contact.channel ? this.radioChannel(contact) : null
    return {
      channel: contact.channel,
      addresses: {
        lora: contact.channel ? (index === null ? [] : [String(index)]) : contact.nodes,
        irc: contact.nicks,
        nostr: contact.channel ? [] : openKeys(contact),
        log: contact.conversations.map((c) => c.id).reverse(),
        'ntfy-private': inboxOf(contact) === null ? [] : [contact.machine!.key],
        ntfy: isTopic(contact) ? [contact.id] : [],
        geo: isPlace(contact) ? [contact.id.slice(PLACE.length)] : [],
        bitchat: isNear(contact) ? [NEAR] : this._nearFirst(contact.bitchat)
      }
    }
  }

  // Of someone's phones with Bitchat, the one that's near before the others.
  _nearFirst(keys: string[]): string[] {
    if (keys.length < 2 || this.bitchat === null) return keys
    const near = this.bitchat.peers().filter((p) => p.reach === 'now')
    const here = (key: string) => (near.some((p) => p.address === key) ? 0 : 1)
    return [...keys].sort((a, b) => here(a) - here(b))
  }

  status(): Status {
    if (this.remote !== null) return this.remote
    const live = new Set(
      this.paths.carriers
        .filter((c) => c.live() && this.paths.enabled(c.name))
        .map((c) => networkOf(c))
    )
    const coming = this.coming()
    return {
      radio: this.radio !== null,
      irc: this.ircUp(),
      heard: this.heard.count(),
      route: this.route(),
      live: PREFER.filter((via) => live.has(via)) as Via[],
      ...(coming.length > 0 ? { coming } : {})
    }
  }

  // Whether any way onto IRC is up: our own connection, or a linked
  // device's.
  ircUp(): boolean {
    return this.paths.carriers.some((c) => networkOf(c) === 'irc' && c.live())
  }

  thread(contact: { id: string }): Message[] {
    return this._threads.get(contact.id) ?? []
  }

  // `wrote`: what you typed, when `text` is its translation. `action`: sent
  // as `/me` does, `* nick text`, an IRC action where IRC carries it.
  send(
    contact: Contact,
    text: string,
    opts: {
      via?: Via
      wrote?: string
      action?: boolean
      // What it answers, and that message's number in the feed (`reply`).
      reply?: Quote
      ref?: number
      // The same by the name both ends know it by, which the text says too.
      answers?: string
      // Only by a way nobody else can read: a linked device showed it so.
      sealed?: true
    } = {}
  ): Message {
    const msg: Message = {
      id: randomId(),
      contact: contact.id,
      from: null,
      text: opts.action ? '* ' + (this.irc?.nick ?? 'me') + ' ' + text : text,
      via: opts.via ?? this.routeFor(contact),
      state: 'sending',
      reason: null,
      address: null,
      time: this.now()
    }
    if (opts.wrote !== undefined) msg.wrote = opts.wrote
    if (opts.action) msg.action = text
    if (opts.reply !== undefined) msg.reply = opts.reply
    // Named, so sent again later it can't answer a newer question.
    const answers = opts.answers ?? this._answered(contact, text)
    if (answers !== undefined) msg.answers = answers
    if (opts.sealed && !SEALED.includes(msg.via)) {
      msg.via = 'lora'
      msg.key = 'private'
    }
    const sealed = msg.via === 'lora' && this.sealsNow(contact)
    if (sealed) msg.key = 'private'

    this._push(contact, msg)
    // Written to, they may write back.
    if (!contact.saved && !contact.channel) {
      this._askAgain()
      this._askWhether(contact)
    }

    if (this.relay !== null) {
      this.relay({
        type: 'send',
        local: msg.id,
        contact: contact.id,
        text,
        via: opts.via ?? this._pinned(contact, msg.via),
        ...(opts.action ? { action: true } : {}),
        ...(opts.reply === undefined ? {} : { reply: opts.ref! }),
        ...(answers === undefined ? {} : { answers }),
        ...(opts.wrote === undefined ? {} : { wrote: opts.wrote }),
        ...(sealed ? { sealed: true as const } : {}),
        ...calledOf(contact)
      })
    } else if (SLOW.includes(msg.via)) {
      this._unsent.push({ contact, msg })
      this._later(() => this._sendNext())
    } else {
      // Behind what was written before it, whichever way each goes.
      this.sendNow()
      this._dispatch(contact, msg)
    }

    return msg
  }

  // Whether something written just now hasn't gone out yet.
  get unsent(): boolean {
    return this._unsent.length > 0
  }

  // What was written just now goes out at once: ekho is pausing or closing.
  sendNow(): void {
    while (this.unsent) this._sendNext()
  }

  _sendNext(): void {
    const next = this._unsent.shift()
    if (next === undefined) return
    // They may have been joined into someone else meanwhile.
    this._dispatch(this.contacts.get(next.msg.contact) ?? next.contact, next.msg)
  }

  // By a way only the two of you can read, whichever way messages go now: it
  // waits or fails rather than go by another. For someone with such a way.
  sendPrivately(contact: Contact, text: string): Message {
    const options = this.paths.options(this.peerOf(contact))
    const now = options.filter((o) => o.reach === 'now').map((o) => o.carrier as Via)
    const via =
      now.find((way) => SEALED.includes(way)) ?? (nostrKeys(contact).length > 0 ? 'nostr' : 'log')
    return this.send(contact, text, { via })
  }

  // A bridged IRC channel of its own, such as a regional one. The mesh
  // channel stays `channel`; these are reached over IRC only.
  addChannel(name: string): Contact {
    const contact =
      this.contacts.get(name) ?? this.contacts.add({ name, nick: name, channel: true })
    // A radio channel of its name is one conversation with it.
    this._pair()
    this.emit('contacts')
    this._rejoined(contact)
    return contact
  }

  // An ntfy topic, by its URL: a channel conversation named for the topic.
  followTopic(url: string): Contact {
    const contact =
      this.contacts.get(url) ??
      this.contacts.add({ id: url, name: url.slice(url.lastIndexOf('/') + 1), channel: true })
    this.ntfy?.follow(url)
    this.emit('contacts')
    this._rejoined(contact)
    return contact
  }

  // A place (a geohash cell): Bitchat's public chat there, named for its
  // town (`near Bansko`), else as Bitchat names it (`#sx8dc`).
  // `name`, if given, is what the user calls it (Bitchat's name for the area).
  // A place linked into a channel stays there.
  followPlace(cell: string, name?: string): Contact {
    const id = PLACE + cell
    const linked = this._linkedTo(cell)
    const own = this.contacts.get(id)
    // Named again each time, so one saved under its code gets its town.
    if (own !== null) own.name = this._town(cell)
    const contact =
      linked ?? own ?? this.contacts.add({ id, name: this._town(cell), channel: true })
    if (name !== undefined && linked !== null) linked.placeNames[cell] = name
    else if (name !== undefined) contact.alias = name
    this.geo?.follow(cell)
    this.emit('contacts')
    if (linked === null) this._rejoined(contact)
    return contact
  }

  unfollowPlace(cell: string): void {
    this.geo?.unfollow(cell)
    const contact = this.contacts.get(PLACE + cell)
    if (contact !== null) this._part(contact)
    const channel = this._linkedTo(cell)
    if (channel !== null) {
      channel.places = channel.places.filter((c) => c !== cell)
      delete channel.placeNames[cell]
    }
    this._bridges.delete(cell)
    this.emit('contacts')
  }

  // How busy a place followed is; null on a linked device, which follows none
  // itself.
  busy(cell: string): Busy | null {
    if (this.geo === null) return null
    const busy = this.geo.activity(cell)
    // Others' only: what we just said is the last message too.
    const place = this.contacts.get(PLACE + cell)
    const newest = place === null ? undefined : this.thread(place).at(-1)
    if (newest === undefined || newest.from !== null || newest.state === 'failed') return busy
    return { ...busy, last: Math.max(busy.last ?? 0, newest.time) }
  }

  // The channel a bridge was seen copying a place onto, by its id, while
  // the user hasn't linked them: ekho offers to, and never does it itself.
  bridgedTo(cell: string): string | null {
    return this._bridges.get(cell) ?? null
  }

  // Every place a bridge was seen copying, with its channel's id: for linked
  // devices to offer the same.
  bridges(): Record<string, string> {
    return Object.fromEntries(this._bridges)
  }

  // On a linked device: the phone's, as it last said.
  setBridges(bridges: Record<string, string>): void {
    this._bridges = new Map(Object.entries(bridges).filter(([cell]) => !this._apart.has(cell)))
    this.emit('contacts')
  }

  // A place into a channel a bridge copies it onto: one conversation. Its
  // lines land in the channel, folded with the bridge's copies, and what
  // you write goes once, through the channel; the bridge takes it into the
  // place. Its own conversation so far joins the channel's.
  linkPlace(channel: Contact, cell: string): void {
    if (channel.places.includes(cell)) return
    channel.places.push(cell)
    const place = this.contacts.get(PLACE + cell)
    if (place !== null) {
      if (place.alias !== null) channel.placeNames[cell] = place.alias
      channel.notify ??= place.notify
      this._join(place.id, channel.id)
      this.contacts.remove(place)
    }
    this._bridges.delete(cell)
    this.emit('contacts')
    this.emit('linked')
  }

  // Not a bridge, or not wanted as one chat: not offered again this run.
  keepApart(cell: string): void {
    this._bridges.delete(cell)
    this._apart.add(cell)
    this.emit('contacts')
  }

  // The place on its own again, from here on; what it said stays in the
  // channel.
  unlinkPlace(channel: Contact, cell: string): void {
    if (!channel.places.includes(cell)) return
    channel.places = channel.places.filter((c) => c !== cell)
    const alias = channel.placeNames[cell] ?? null
    delete channel.placeNames[cell]
    this.contacts.add({
      id: PLACE + cell,
      name: this._town(cell),
      alias,
      channel: true,
      notify: channel.notify
    })
    this.emit('contacts')
    this.emit('linked')
  }

  // A place as the user knows it: the name they gave it, else its town,
  // else its code.
  placeName(cell: string): string {
    const own = this.contacts.get(PLACE + cell)?.alias
    return own ?? this._linkedTo(cell)?.placeNames[cell] ?? this._town(cell)
  }

  // The conversation a place's lines go to: its own, or the channel it's
  // linked into; null for one not followed.
  placeChat(cell: string): Contact | null {
    return this.contacts.get(PLACE + cell) ?? this._linkedTo(cell)
  }

  _town(cell: string): string {
    return this.towns?.name(cell) ?? '#' + cell
  }

  _linkedTo(cell: string): Contact | null {
    return this.contacts.all().find((c) => c.places.includes(cell)) ?? null
  }

  unfollowTopic(url: string): void {
    this.ntfy?.unfollow(url)
    const contact = this.contacts.get(url)
    if (contact !== null) this._part(contact)
    this.emit('contacts')
  }

  removeChannel(name: string): void {
    const contact = this.contacts.get(name)
    if (contact === null || contact === this.channel) return
    // Its places go back to being chats of their own.
    for (const cell of [...contact.places]) this.unlinkPlace(contact, cell)
    // One conversation with a radio channel, which isn't left: it all stays, for
    // that one's own (`_openRooms`), or for when this is joined again.
    const heard = this.thread(contact).some((msg) => msg.via === 'lora')
    if (heard) this.contacts.remove(contact)
    else this._part(contact)
    this._pair()
    this.emit('contacts')
  }

  // A channel, place or topic left: what was said there stays a while, out of
  // sight.
  _part(contact: Contact): void {
    this.contacts.remove(contact)
    if (this.thread(contact).length === 0) return
    const { id, name, alias, notify } = contact
    this._parted.set(id, { at: this.now(), name, alias, notify })
    this.emit('parted', id)
  }

  // Joined again in time: everything is as it was.
  _rejoined(contact: Contact): void {
    const was = this._parted.get(contact.id)
    if (was === undefined) return
    this._parted.delete(contact.id)
    contact.alias ??= was.alias
    contact.notify ??= was.notify
    this.emit('contacts')
  }

  // Every chat's messages by its id, those of chats you left too.
  threads(): Map<string, Message[]> {
    return new Map(this._threads)
  }

  // Every message here, with its chat's id: the hidden ones and those of chats
  // you left too, as they may come back.
  *everything(): Generator<[string, Message]> {
    for (const chats of [this._threads, this._hidden]) {
      for (const [id, thread] of chats) for (const msg of thread) yield [id, msg]
    }
  }

  savedParted(): Record<string, Parted> {
    return Object.fromEntries(this._parted)
  }

  // The chats left whose messages are still here, the latest first.
  parted(): (Parted & { id: string; messages: number })[] {
    return [...this._parted]
      .filter(([id]) => this.contacts.get(id) === null)
      .map(([id, was]) => ({ ...was, id, messages: this._threads.get(id)?.length ?? 0 }))
      .sort((a, b) => b.at - a.at)
  }

  // Channels, places and topics from before ekho wrote down when you left:
  // never gone by themselves, as nothing says you did.
  strays(): { id: string; name: string }[] {
    const known = new Set([this._meshIrc, ...this.hiddenRooms, ...this._parted.keys()])
    return [...this._threads]
      .filter(([id, thread]) => thread.length > 0 && !known.has(id))
      .filter(([id]) => this.contacts.get(id) === null)
      .filter(([id]) => id === NEAR || /^(#|geo:|https?:)/.test(id))
      .map(([id]) => ({ id, name: this._nameOf(id) }))
  }

  _nameOf(id: string): string {
    if (id.startsWith(PLACE)) return this._town(id.slice(PLACE.length))
    return id.startsWith('#') ? id : id.slice(id.lastIndexOf('/') + 1)
  }

  // The messages of a chat you left, gone now: only as it was left `at`, if given
  // (null: from before that was written down). Says whether they went.
  dropParted(id: string, at?: number | null): boolean {
    const was = this.contacts.get(id) === null ? this._parted.get(id) : undefined
    if (was === undefined && !this.strays().some((stray) => stray.id === id)) return false
    if (at !== undefined && at !== (was?.at ?? null)) return false
    this._lose(id)
    this.emit('contacts')
    this._ask({ type: 'drop', contact: id, at: was?.at ?? null })
    return true
  }

  _lose(id: string): void {
    this.emit('dropped', id)
    this._parted.delete(id)
    this.emit('forgotten', id)
    this._threads.delete(id)
    this._cut.delete(id)
    this._trimmed.delete(id)
    this._blocks.delete(id)
    this._read.delete(id)
    this._hidden.delete(id)
  }

  // The same for each left long enough ago. A linked device waits for the phone
  // to say so.
  dropOld(): void {
    if (this.mirrored || this.relay !== null) return
    const now = this.now()
    for (const [id, was] of [...this._parted]) {
      if (this.contacts.get(id) !== null) {
        this._parted.delete(id)
        continue
      }
      // A clock put back since: counted from now.
      if (was.at > now) was.at = now
      else if (now - was.at >= PARTED) this.dropParted(id)
    }
  }

  // The messages of a private chat from before then that can go: read, sent,
  // and needed by nothing else.
  trimmable(contact: Contact, before: number): Message[] {
    if (!isPerson(contact)) return []
    const thread = this.thread(contact)
    const all = this.unread(contact) === 0
    const read = thread.findIndex((m) => m.id === this._read.get(contact.id))
    const now = this.now()
    // A yes to it may still come. Deleting it by hand calls it off.
    const waits = before !== Infinity && this.canConnect(contact)
    const asks = waits ? this._asks(contact).filter((m) => m.answered !== true) : []
    // Each came after those before it, whatever a clock that was behind says.
    let since = 0
    return thread.filter((m, i) => {
      const at = cameAt(m)
      if (at <= now) since = Math.max(since, at)
      const old = before === Infinity || Math.max(at, since) < before
      // Through the one relay you keep to, and not known to have reached them:
      // it goes again if that ends.
      const unsure = before !== Infinity && m.kept !== undefined
      return old && !unsure && goes(m, all || i <= read) && !this.needs(m) && !asks.includes(m)
    })
  }

  // Gone from this device for good, and from linked devices: what's from before
  // then, or all that can go (`Infinity`). The other person's are theirs.
  trim(contacts: Contact[], before: number): void {
    let any = false
    for (const contact of contacts) {
      const gone = this.trimmable(contact, before)
      const { id } = contact
      const last = gone.reduce((most, m) => Math.max(most, cameAt(m)), this.now()) + 1
      const mark = before === Infinity ? last : before
      this._trimmed.set(id, Math.max(mark, this._trimmed.get(id) ?? 0))
      // A linked device may have more than this one does.
      if (gone.length === 0 && !this._cut.has(id)) continue
      this._forget(gone)
      this._remove(contact, gone)
      if (this.thread(contact).length === 0) this._cut.delete(id)
      this.emit('trimmed', contact, mark)
      if (gone.length > 0) any = true
    }
    if (!any) return
    this.emit('contacts')
    this.emit('cleared')
  }

  wasTrimmed(contact: Contact): boolean {
    return this._trimmed.has(contact.id)
  }

  // And from the logs with them, as far as it was ever trimmed: again each time,
  // for what they hadn't got yet or a run that ended before. Only once what's
  // read is written down: it can't be read there again.
  trimLogs(contact: Contact): void {
    const before = this._trimmed.get(contact.id)
    if (before === undefined) return
    for (const { id } of contact.conversations) {
      this.logs
        ?.trim(id, before)
        .catch((err: Error) => console.error('older messages, a log:', err.message))
    }
  }

  // Those from before then that are still here: a linked device keeps the same.
  keptFrom(contact: Contact, before: number): Message[] {
    return this.thread(contact).filter((m) => cameAt(m) < before)
  }

  // On a linked device, as its phone did: all from before then but those it
  // still has, by number, and what was written here and not sent.
  trimmed(contact: Contact, before: number, kept: number[]): void {
    this._trimmed.set(contact.id, Math.max(before, this._trimmed.get(contact.id) ?? 0))
    const still = new Set(kept)
    const gone = this.thread(contact).filter((m) => wentThere(m, before, still))
    if (gone.length === 0) return
    this._remove(contact, gone)
    this.emit('contacts')
    this.emit('cleared')
  }

  // Copies of these may still come, by another path or sent again: they're
  // known for a while by their names, and stay gone.
  _forget(gone: Message[]): void {
    const now = this.now()
    for (const [name, at] of this._gone) if (now - at > GONE) this._gone.delete(name)
    for (const m of gone) {
      if (m.state !== 'received' || now - cameAt(m) > GONE) continue
      for (const name of [m.rumor, m.origin]) if (name !== undefined) this._gone.set(name, now)
    }
  }

  _remove(contact: Contact, gone: Message[]): void {
    if (gone.length === 0) return
    const { id } = contact
    const thread = this.thread(contact)
    const all = this.unread(contact) === 0
    const going = new Set(gone)
    const read = all ? thread.length : thread.findIndex((m) => m.id === this._read.get(id)) + 1
    // Read as far as before, by the last one left up to there.
    const mark = thread.slice(0, read).findLast((m) => !going.has(m))
    if (mark === undefined) this._read.delete(id)
    else this._read.set(id, mark.id)
    if (!contact.answered) contact.answered = gone.some((m) => m.state !== 'received')
    this._threads.set(
      id,
      thread.filter((m) => !going.has(m))
    )
    this._blocks.delete(id)
  }

  // Two chats became one: only what was removed from both was from it.
  _trimmedAs(from: string, to: string): void {
    const [one, other] = [this._trimmed.get(from), this._trimmed.get(to)]
    this._trimmed.delete(from)
    if (one === undefined || other === undefined) this._trimmed.delete(to)
    else this._trimmed.set(to, Math.min(one, other))
  }

  // How long one private chat is kept; null as the others.
  setKept(contact: Contact, kept: Kept | null): void {
    contact.kept = kept
    this.emit('contacts')
  }

  // Try a failed message again on LoRa; one sent privately, only a private
  // way, and one in a place there again.
  retry(msg: Message): void {
    const now = this.routeFor(this._of(msg))
    // In their log already: they'd see another there as a second message.
    if (msg.via === 'nostr' && now === 'log' && this._sentAgain.has(msg)) {
      this._wait(msg)
      this.emit('update', msg)
      this.sendWaiting()
      return
    }
    if (!this.sealed(msg)) {
      const contact = this._of(msg)
      msg.via = isPlace(contact) ? 'geo' : isNear(contact) ? 'bitchat' : 'lora'
    } else if (SEALED.includes(now)) {
      msg.via = now
      // Only the radio says what it answers apart from the text.
      if (this.relay === null) this._withQuote(msg, (quoted) => written(quoted))
    }
    // Sent again by hand another way than Nostr, it's a new message to them.
    if (this.relay === null && msg.via !== 'nostr') {
      delete msg.rumor
      delete msg.copies
    }
    if (this.relay !== null) this._relayed(msg, { type: 'retry', ref: msg.ref! }, null)
    else this._dispatch(this.contacts.get(msg.contact)!, msg)
  }

  // Not to be sent after all: it stays in the chat, to send another way or by
  // hand later. One that may have got there already is still said to have, if
  // they say so.
  cancel(msg: Message): void {
    if (!isWaiting(msg)) return
    if (this.relay !== null) {
      if (msg.ref !== undefined) this.relay({ type: 'cancel', ref: msg.ref })
      return
    }
    this._waiting.delete(msg)
    msg.state = 'failed'
    msg.reason = 'CANCELLED'
    this.emit('update', msg)
  }

  // Send one that failed, or waits, over IRC instead. Never done automatically,
  // and never with a private channel's key in it, nor once it went by itself.
  sendViaIrc(msg: Message): void {
    if (holdsKey(msg.text) || (msg.state !== 'failed' && !isWaiting(msg))) {
      // A linked device that asked for it anyway hears how it stands.
      this.emit('update', msg)
      return
    }
    // The words it answers were private too, and aren't ours to show.
    const sealed = this.sealed(msg)
    if (sealed) {
      msg.text = unquoted(msg.text)
      if (msg.wrote !== undefined) msg.wrote = unquoted(msg.wrote)
    }
    msg.via = 'irc'
    // What it answers goes in the text now.
    if (this.relay === null) {
      this._withQuote(msg, (quoted) => {
        const contact = this._of(msg)
        const answered = this._byPacket(contact, quoted.packet)
        // One no longer kept may have been private.
        const secret = !contact.channel && (answered === null || this.sealed(answered))
        return sealed || secret ? answering(quoted) : written(quoted)
      })
    }
    if (this.relay !== null) this._relayed(msg, { type: 'irc', ref: msg.ref! }, 'irc')
    else this._dispatch(this.contacts.get(msg.contact)!, msg)
  }

  // What a message answers over the radio, put in its text for another way.
  _withQuote(msg: Message, prefixOf: (quoted: Quote) => string): void {
    if (msg.reply === undefined) return
    const before = prefixOf(msg.reply)
    msg.text = before + msg.text
    if (msg.wrote !== undefined) msg.wrote = before + msg.wrote
    delete msg.reply
  }

  // `via`: where it's to go if the phone never had it, so has to be told all.
  _relayed(msg: Message, command: Command, via: Via | null): void {
    msg.state = 'sending'
    msg.reason = null
    const contact = this._of(msg)
    const answered =
      msg.reply === undefined || via === 'irc' ? null : this._byPacket(contact, msg.reply.packet)
    const again: Command = {
      type: 'send',
      local: msg.id,
      contact: contact.id,
      text: msg.action ?? msg.text,
      via: via ?? this._pinned(contact, msg.via),
      ...(msg.action === undefined ? {} : { action: true }),
      ...(answered?.ref === undefined ? {} : { reply: answered.ref }),
      ...(msg.answers === undefined ? {} : { answers: msg.answers }),
      ...(msg.wrote === undefined ? {} : { wrote: msg.wrote }),
      ...(this.sealed(msg) ? { sealed: true as const } : {}),
      ...calledOf(contact)
    }
    this.relay!(msg.ref === undefined ? again : command)
    this.emit('update', msg)
  }

  // On a linked device, applying the feed of the one holding the radio and
  // IRC (lib/feed.ts): its whole state, then each message, change, contact
  // list and status as they come.

  adopt(state: SavedState, { unread, first = false }: Adopting = {}): void {
    this.mirrored = true
    // The phone it was linked to before, as after linking the same one again.
    const still = (id: string) => new Set(state.still?.[id])
    const known = !first || (state.chats !== undefined && state.chats === this.chats)
    // An older phone doesn't say: one this long may have been.
    const long = () => Object.keys(state.threads).filter((id) => this._full(state.threads[id]))
    const cut = known ? (state.cut ?? long()) : []
    this.chats = state.chats ?? this.chats
    this._cut = new Set(cut)
    const before = this._threads
    // Ours, by the phone's number for each, or by our own where it never said
    // one. They stay the same objects, so what's on screen does too.
    const ours = new Map<number, Message>()
    const unsent = new Map<number, Message>()
    for (const thread of before.values()) {
      for (const msg of thread) {
        if (msg.ref !== undefined) ours.set(msg.ref, msg)
        else if (msg.state !== 'received') unsent.set(msg.id, msg)
      }
    }
    // What's marked unread by hand is each device's own: kept here, and the
    // phone's not taken.
    const later = [...before].filter(([, thread]) => thread.some((m) => m.later === true))
    // The phone's to offer, not ours.
    this._bridges.clear()
    this._hidden.clear()
    this._read.clear()
    const people = new Map(this.contacts.all().map((c) => [c.id, c]))
    this._replace(state.contacts)
    const into = this._became
    this._became = new Map()
    this._senders(state)

    this._threads = new Map()
    const taken = new Set<Message>()
    const fresh = new Set<Message>()
    for (const [id, thread] of Object.entries(state.threads)) {
      const lines = thread.map((msg) => {
        delete msg.later
        const had = ours.get(msg.ref!) ?? unsent.get(msg.local!)
        if (had === undefined) {
          fresh.add(msg)
          return msg
        }
        taken.add(had)
        return become(had, msg, known && unread !== undefined)
      })
      this._threads.set(id, lines)
    }

    const joined = new Set(into.values())
    for (const [id, thread] of before) {
      let to = id
      while (this.contacts.get(to) === null && into.has(to)) to = into.get(to)!
      const now = this._threads.get(to) ?? []
      // Above the first message both have, what the phone didn't send again.
      if (cut.includes(to)) {
        const met = thread.findIndex((m) => taken.has(m))
        const contact = this.contacts.get(to)
        const mutes = (m: Message) => contact !== null && this._mutes(contact, m)
        const older = thread
          .slice(0, met === -1 ? thread.length : met)
          .filter((m) => m.ref !== undefined && !(this.isMuted(m) && mutes(m)))
          .filter((m) => !wentThere(m, state.trimmed?.[to] ?? 0, still(to)))
        const all = [...older, ...now]
        this._threads.set(to, joined.has(to) ? all.sort(byTime) : all)
      }
      if (unread === undefined) continue
      // What the phone hasn't read yet goes on waiting. What it read and has no
      // message for was never sent.
      let waits = thread.filter(
        (m) =>
          unsent.get(m.id) === m &&
          !taken.has(m) &&
          (unread.has(m.id) || (!first && (m.state === 'sending' || m.state === 'failed')))
      )
      const gone = this.contacts.get(to) === null
      // Deleted there: only for what's still to be asked of the phone, as with
      // someone new here.
      if (gone) waits = people.has(id) ? waits.filter((m) => unread.has(m.id)) : []
      if (waits.length === 0) continue
      for (const msg of waits) {
        if (unread.has(msg.id)) {
          msg.state = 'sending'
          msg.reason = null
          continue
        }
        if (msg.state !== 'sending') continue
        msg.state = 'failed'
        msg.reason = 'INTERRUPTED'
      }
      if (gone) this.contacts.add(people.get(id)!)
      const all = [...(this._threads.get(to) ?? [])]
      for (const msg of waits) {
        msg.contact = to
        all.splice(all.findLastIndex((m) => m.time <= msg.time) + 1, 0, msg)
      }
      this._threads.set(to, all)
    }

    for (const [id, last] of Object.entries(state.read ?? {})) this._read.set(id, last)
    this._parted = readParted(state.parted)
    this._trimmed = new Map(Object.entries(state.trimmed ?? {}))
    this._gone = new Map(Object.entries(state.gone ?? {}))
    this._keepChannel()
    for (const [id] of later) {
      const contact = this.contacts.get(id)
      const last = contact === null ? null : this._lastGot(contact)
      if (last !== null) last.later = true
    }
    this.emit('contacts')
    this.emit('replaced')
    if (unread !== undefined && !first) this._tellMissed(fresh)
  }

  // Told as if they had just come: what arrived while the phone was out of
  // reach, and nobody has read.
  _tellMissed(fresh: Set<Message>): void {
    for (const [id, thread] of [...this._threads]) {
      const contact = this.contacts.get(id)
      if (contact === null) continue
      const read = thread.findLastIndex((m) => m.id === this._read.get(id))
      for (const [i, msg] of thread.entries()) {
        const missed = i > read || msg.unseen === true
        if (missed && fresh.has(msg) && msg.state === 'received') this.emit('message', msg, contact)
      }
    }
  }

  // The mesh channel stays, whatever another device's list says.
  _keepChannel(): void {
    if (this.channel === null) return
    this.channel = this.contacts.get(this.channel.id) ?? this.contacts.add(this.channel)
  }

  // A message, taking the place of our own copy of it if we sent it, or of
  // itself if the feed is applied again from before it (after a restart that
  // came before saving how far it got).
  receive(contact: Contact, msg: Message): void {
    const known = this.contacts.get(contact.id) ?? this.contacts.add(contact)
    const thread = this.thread(known)
    const ours =
      (msg.ref === undefined ? undefined : thread.find((m) => m.ref === msg.ref)) ??
      (msg.local === undefined
        ? undefined
        : thread.find((m) => m.id === msg.local && m.ref === undefined))
    if (ours === undefined) return this._push(known, msg)
    take(ours, msg)
    this.emit('update', ours)
  }

  // Sent here, and refused by the phone.
  refused(local: number): void {
    for (const thread of this._threads.values()) {
      const msg = thread.find((m) => m.id === local && m.ref === undefined)
      if (msg === undefined) continue
      msg.state = 'failed'
      msg.reason = 'REFUSED'
      this.emit('update', msg)
      return
    }
  }

  // A change to a message: its state, mostly.
  change(msg: Message): void {
    for (const thread of this._threads.values()) {
      const found = thread.find((m) => m.ref === msg.ref)
      if (found === undefined) continue
      const before = found.text
      take(found, msg)
      this.emit('update', found)
      // The rest of a paste.
      if (found.state === 'received' && msg.via === 'irc' && msg.text.startsWith(before + '\n')) {
        const line = { ...found, text: msg.text.slice(before.length + 1) }
        this.emit('more', line, found, this._of(found))
      }
      return
    }
  }

  // `parted` and `dropped`: what was left on the phone, and whose messages went,
  // by its word alone. A channel that's only missing may be one it lost.
  setContacts(contacts: Contact[], parted?: Record<string, Parted>, dropped: string[] = []): void {
    this.mirrored = true
    const before = this.contacts.all()
    this._replace(contacts)
    this._keepChannel()
    for (const id of dropped) if (this.contacts.get(id) === null) this._lose(id)
    if (parted !== undefined) {
      const were = this._parted
      this._parted = readParted(parted)
      for (const [id, { at }] of this._parted) {
        // Not one from while this device was off.
        const now = !were.has(id) && this.now() - at < 60_000
        if (now && this._threads.has(id) && this.contacts.get(id) === null) this.emit('parted', id)
      }
    }
    this.emit('contacts')
    if (before.some(({ id }) => this.contacts.get(id) === null)) this.emit('replaced')
  }

  // The phone's contacts for ours. One that's gone while someone else has
  // its address was joined into them there, and a place into its channel.
  _replace(contacts: Contact[]): void {
    const before = this.contacts.all()
    for (const contact of before) this.contacts.remove(contact)
    for (const contact of contacts) this.contacts.add(migrate(contact))
    for (const old of before) {
      if (this.contacts.get(old.id) !== null) continue
      const room = isPlace(old) ? this._linkedTo(old.id.slice(PLACE.length)) : null
      if (room !== null) this._becomes(old.id, room.id)
      if (old.channel) continue
      const now = this.contacts.all().find((c) => !c.channel && shares(c, old))
      if (now === undefined) continue
      this._becomes(old.id, now.id)
      this.emit('merged', old.id, now.id)
    }
  }

  _becomes(id: string, now: string): void {
    this._became.set(id, now)
    // It's there, so stands for itself again.
    this._became.delete(now)
  }

  setRemote(status: Status | null): void {
    this.remote = status
    this.emit('status')
  }

  // Asked of the device holding the paths, when linked to one; done here
  // already either way.
  _ask(command: Command): void {
    if (this.relay !== null) this.relay(command)
  }

  _dispatch(contact: Contact, msg: Message): void {
    this._waiting.delete(msg)
    if (msg.via === 'irc') this._nameNodes(msg)
    // Behind what already waits, so they go in the order they were written.
    if (this._keepsWaiting(contact, msg) && this._waitingFor(contact).length > 0) {
      this._wait(msg)
      this.emit('update', msg)
      this.sendWaiting()
      return
    }
    // What waits for a relay is told first, so they read in order.
    if (msg.via === 'log') this._sendAgainTo(contact)
    this._carry(contact, msg)
  }

  // A mention by node, where it was to go by radio, by nick or name for IRC.
  // What a reply quotes stays, as that's how the message it answers is known.
  _nameNodes(msg: Message): void {
    const named = (text: string) => {
      const answer = readReply(text)?.answer ?? text
      const parts = readMentions(answer).map((part) =>
        part.node === null ? part.text : writeMention(this.who(part.node), 'irc') || part.text
      )
      return text.slice(0, text.length - answer.length) + parts.join('')
    }
    msg.text = named(msg.text)
    if (msg.action !== undefined) msg.action = named(msg.action)
  }

  _carry(contact: Contact, msg: Message): void {
    const fail = (reason: string) => {
      msg.state = 'failed'
      msg.reason = reason
      this._await(contact, msg, false)
      this.emit('update', msg)
    }
    // Said to be private, so never under a channel's key instead.
    const sealed = this.sealed(msg)
    this._noteKey(contact, msg)
    if (sealed && !this.sealed(msg)) {
      msg.key = 'private'
      return fail('NO_LOCK')
    }
    if (msg.via === 'nostr' && isGone(contact)) return fail('NO_WAY')
    // Their ekho would drop it.
    if (msg.via === 'nostr' && isAsked(contact)) return fail('NOT_ADDED')
    const out: Outgoing = { text: msg.text }
    if (msg.action !== undefined) out.action = msg.action
    if (msg.reply !== undefined) out.answers = { id: msg.reply.packet }
    if (msg.answers !== undefined) out.answering = msg.answers
    const carrier = this._carrierFor(msg.via)
    // Never turned on here: the only way to someone can be one of those.
    if (carrier === null) return fail(msg.via.toUpperCase() + '_OFFLINE')
    // Kept out of the log until it's reached: once in it, it can't be taken back.
    const long = b4a.byteLength(msg.text) > carrier.caps.text
    if (msg.via === 'log' && !long && carrier.reaches(this.peerOf(contact)) === 'maybe') {
      return fail('LOG_OFFLINE')
    }
    if (msg.via === 'nostr') {
      // One that waited, or goes again, is the same message to them.
      out.written = msg.dated ??= this._datedAt(contact, msg)
      this._copiedTo.set(msg, this._copiesTo(contact))
    }
    let sent: Sent
    try {
      sent = carrier.send(this.peerOf(contact), out)
    } catch (err) {
      // Said on the message, to try again: its words have left the box, and
      // the ones after it still go.
      return fail((err as Error).message)
    }
    // What the radio says of an earlier try isn't about this one, once it's out.
    if (sent.state !== 'failed') {
      for (const [key, m] of this._pending) {
        if (m === msg && key.startsWith('lora:')) this._pending.delete(key)
      }
    }
    // Its own id, to know a copy sent again another way as this one. One it had
    // from an earlier try stays, as that may have got there.
    const name = sent.ref ?? (msg.via === 'nostr' ? msg.rumor : undefined)
    if (name !== msg.rumor) delete msg.copies
    if (name !== undefined) msg.rumor = name
    else delete msg.rumor
    // In a log it's known once written: said as it's delivered.
    delete msg.origin

    // A carrier with acks gives the message its own id to match them by:
    // on LoRa, the packet ID becomes the message's.
    if (sent.id !== 0) {
      // On LoRa the packet ID; in a log its own, which it keeps
      // across a restart.
      if (sent.via === 'lora' || sent.via === 'log') this._renumber(contact, msg, sent.id)
      this._pending.set(sent.via + ':' + sent.id, msg)
    }
    msg.state = sent.state
    msg.reason = sent.reason
    msg.address = sent.address
    delete msg.link
    linked(msg, sent)
    if (msg.via === 'nostr' && this._oneWay(contact)) msg.kept = this.now()
    else delete msg.kept
    this._await(contact, msg, false)

    this.emit('update', msg)
  }

  // How far you've read is kept by a message's id.
  _renumber(contact: Contact, msg: Message, id: number): void {
    if (this._read.get(contact.id) === msg.id) this._read.set(contact.id, id)
    msg.id = id
  }

  // When it says it was written, told to the second: the first second no
  // other of ours with the same words has, or they'd be taken for one.
  _datedAt(contact: Contact, msg: Message): number {
    const second = (at: number) => Math.floor(at / 1000)
    const taken = new Set(
      this.thread(contact)
        .filter((m) => m !== msg && m.dated !== undefined && m.text === msg.text)
        .map((m) => second(m.dated!))
    )
    let at = msg.time
    while (taken.has(second(at))) at += 1000
    return at
  }

  // Whether one that can't go by any private way waits for one: what two people
  // say in private. A machine on ntfy may take a late one for a new one.
  _keepsWaiting(contact: Contact, msg: Message): boolean {
    if (msg.file !== undefined || contact.channel || !this.sealed(msg)) return false
    return contact.machine === null || machineRelays(contact).length > 0
  }

  // It couldn't go, for now: it waits, and goes by itself (`sendWaiting`), never
  // where others can read it. `took`: the way it was to go by had it first, so
  // it may have arrived all the same. Only over Nostr is it the same message
  // when it's sent again; any other way, that's for you to say.
  _await(contact: Contact, msg: Message, took: boolean): void {
    if (msg.state !== 'failed' || !this._keepsWaiting(contact, msg)) return
    const reason = msg.reason ?? ''
    if (!took && UNSENT.includes(reason)) {
      // Nothing had it, so there's no name they could know it by.
      if (msg.via !== 'nostr') delete msg.rumor
      return this._wait(msg)
    }
    if (msg.via !== 'nostr') return
    // Up, but asking for less: not again at once.
    const busy = /^(rate-limited|error|auth-required):/.test(reason)
    if (!busy && !AWAY.includes(reason)) return
    // One that keeps saying no isn't busy: said, for you to choose.
    if (busy) {
      const since = this._refused.get(msg) ?? this.now()
      this._refused.set(msg, since)
      if (this.now() - since > REFUSED) return
    }
    this._wait(msg, busy ? this.now() + BUSY : 0)
  }

  _wait(msg: Message, at = 0): void {
    // How it went before says nothing of the next time.
    for (const [key, m] of this._pending) if (m === msg) this._pending.delete(key)
    msg.state = 'sending'
    msg.reason = WAITING
    this._waiting.set(msg, at)
    // Their log may be reached already.
    this._sendAgainSoon()
  }

  // Send what waited for a private way to someone, in order, by the first that
  // reaches them now.
  sendWaiting(): void {
    if (this._waiting.size === 0 || this.relay !== null) return
    const going: { contact: Contact; msg: Message; way: Via }[] = []
    for (const id of new Set([...this._waiting.keys()].map((msg) => msg.contact))) {
      const contact = this.contacts.get(id)
      const waiting = contact === null ? [] : this._waitingFor(contact)
      // Deleted meanwhile, alone or with their conversation: dropped here too.
      for (const msg of [...this._waiting.keys()]) {
        if (msg.contact === id && !waiting.includes(msg)) this._waiting.delete(msg)
      }
      // One a relay asked to leave for later has those after it wait too.
      let later = false
      let aired = false
      for (const msg of waiting) {
        const due = this._waiting.get(msg)! <= this.now()
        later ||= !due
        const gone = isGone(contact!)
        let way = gone ? msg.via : this._privateWay(contact!, msg)
        if (way === 'nostr' && later && !gone) continue
        if (way === null) {
          if (!due || !this._uncopied(contact!, msg)) continue
          way = 'nostr'
        }
        if (way === 'lora' && aired) continue
        aired ||= way === 'lora'
        going.push({ contact: contact!, msg, way })
      }
    }
    if (going.length === 0) return

    // Cut off from here on, one may have gone. Over Nostr it goes again under
    // the same name; any other way would make it a second message, so the next
    // run asks instead.
    for (const { contact, msg, way } of going) {
      if (way === 'log') this._sendAgainTo(contact)
      this._waiting.delete(msg)
      this._goBy(msg, way)
      if (way !== 'nostr') {
        msg.state = 'failed'
        msg.reason = 'INTERRUPTED'
      } else if (this.nostr !== null) msg.rumor ??= this._refOf(contact, msg)
    }
    this.saving()
    for (const { contact, msg } of going) {
      // Said to be there meanwhile.
      if (msg.state === 'delivered') continue
      this._carry(contact, msg)
      if (msg.via === 'lora' && msg.state === 'sending' && !isWaiting(msg)) {
        this._aired.set(msg, this.now())
      }
    }
  }

  // The first way only the two of you can read that reaches them now, for one
  // that waits; null for none. One that may have got there already goes only
  // where they'd know it for the same.
  _privateWay(contact: Contact, msg: Message): Via | null {
    const size = b4a.byteLength(msg.text)
    for (const { carrier, reach } of this.paths.options(this.peerOf(contact), { size })) {
      const via = carrier as Via
      if (reach !== 'now') return null
      if (via === 'lora') {
        if (msg.rumor !== undefined || !this.fitsRadio(msg)) continue
        if (this.radioLock(contact) !== 'locked') continue
        return this.airing(contact) ? null : via
      }
      if (!SEALED.includes(via)) continue
      // Their log takes it by its name on Nostr, and it waits until they say
      // they have it (`_sendAgainTo`).
      if (via === 'log' && msg.via === 'nostr' && this.nostr !== null) continue
      if (msg.rumor !== undefined && via !== 'nostr') continue
      return via
    }
    return null
  }

  // Short enough to go by radio when it waits.
  fitsRadio(msg: Message): boolean {
    return b4a.byteLength(msg.text) <= RADIO_MOST
  }

  // Whether one of theirs that waited is with our radio, and the next waits.
  airing(contact: Contact): boolean {
    for (const [msg, at] of this._aired) {
      if (msg.contact === contact.id && this.now() - at < AIRED) return true
    }
    return false
  }

  // One that waits takes another way than it was to go by.
  _goBy(msg: Message, way: Via): void {
    if (way === msg.via) return
    msg.via = way
    if (way === 'lora') msg.key = 'private'
    // Only the radio says what it answers apart from the text.
    else this._withQuote(msg, (quoted) => written(quoted))
  }

  // Whether what's sent over Nostr goes only by relays named for them.
  _oneWay(contact: Contact): boolean {
    return onlyRelay(contact) !== null || machineRelays(contact).length > 0
  }

  // The relays someone is written to by, and those that get a copy: a
  // machine's own and no other, whatever else is agreed with people.
  _relaysTo(contact: Contact | null): string[] | null {
    const own = machineRelays(contact)
    return own.length > 0 ? own : this.relaysTo(contact)
  }

  _relaysToo(contact: Contact | null): string[] {
    return machineRelays(contact).length > 0 ? [] : this.relaysToo(contact)
  }

  // The relays up now that get a copy.
  _copiesTo(contact: Contact): string[] {
    return this._relaysToo(contact).filter((url) => this.nostr!.up(url))
  }

  // One of those hasn't had this message yet.
  _uncopied(contact: Contact, msg: Message): boolean {
    if (this.nostr === null || msg.via !== 'nostr' || this._oneWay(contact)) return false
    if (isAsked(contact)) return false
    const had = this._copiedTo.get(msg) ?? []
    return this._copiesTo(contact).some((url) => !had.includes(url))
  }

  // In the order they were written.
  _waitingFor(contact: Contact): Message[] {
    if (this._waiting.size === 0) return []
    return this.thread(contact).filter((msg) => this._waiting.has(msg))
  }

  // They've read what was sent through the relay the two of you keep to, up
  // to then.
  arrived(contact: Contact, until: number): void {
    for (const msg of this.thread(contact)) {
      if (msg.kept !== undefined && msg.kept <= until && msg.state === 'sent') delete msg.kept
    }
  }

  // They may never go back to that relay for the rest, up to then: sent
  // again, by every other. One they did get they know by its id.
  resend(contact: Contact, until = Infinity): void {
    for (const msg of this.thread(contact)) {
      if (msg.kept === undefined || msg.kept > until || isWaiting(msg)) continue
      if (msg.state !== 'sending' && msg.state !== 'sent') continue
      delete msg.kept
      this._wait(msg)
      this.emit('update', msg)
    }
  }

  // A device of its own again: what the phone was sending, it sends, or
  // nobody will.
  dropWaiting(): void {
    this._waiting.clear()
    for (const thread of this._threads.values()) {
      for (const msg of thread) {
        delete msg.kept
        if (msg.state !== 'sending') continue
        msg.state = 'failed'
        msg.reason = 'INTERRUPTED'
      }
    }
  }

  // An announcement of your keys sent, or not: told, or to try again.
  _ontold(sent: Sent): void {
    const key = sent.via + ':' + sent.id
    const yes = [...this._answers.values()].find((a) => a.sent === key)
    if (yes !== undefined) {
      // Tried again later, once a path says anything.
      if (sent.state === 'failed') yes.sent = null
      return
    }
    const telling = this._telling.get(key)
    if (telling === undefined || sent.state === 'sending') return
    this._telling.delete(key)
    if (sent.state !== 'failed') this._told(telling.contact, telling.seq)
    else this._announce()
  }

  _onsent(sent: Sent): void {
    const again = this._again.get(sent.via + ':' + sent.id)
    if (again !== undefined) {
      // Their answer says delivered (AGAIN_GOT), not the log: an older ekho
      // keeps the copy unread. Not answered, it goes again next run.
      if (sent.state !== 'delivered' && sent.state !== 'failed') return
      this._again.delete(sent.via + ':' + sent.id)
      // Tried again at the next chance.
      if (sent.state === 'failed') {
        this._sentAgain.delete(again)
        if (again.copies !== undefined) again.copies--
      } else {
        // So the count is saved.
        this.emit('update', again)
      }
      return
    }
    if (sent.via === 'lora' && this._reacting.has(sent.id)) {
      const { msg, reaction } = this._reacting.get(sent.id)!
      this._reacting.delete(sent.id)
      reaction.state = sent.state
      this.emit('update', msg)
      return
    }
    const key = sent.via + ':' + sent.id
    const msg = this._pending.get(key)
    if (msg === undefined) return

    // Their Bitchat says once it has it, after the relay does.
    const more = sent.via === 'nostr' && sent.state === 'sent' && this.nostr!.bitchat(msg.address!)
    if (!more) this._pending.delete(key)
    msg.state = sent.state
    msg.reason = sent.reason
    linked(msg, sent)
    if (sent.via === 'log' && sent.ref !== undefined) msg.origin = sent.ref
    const contact = this.contacts.get(msg.contact)
    if (contact !== null) this._await(contact, msg, true)

    this.emit('update', msg)
    // The radio is done with it: the next.
    if (sent.via === 'lora' && this._aired.delete(msg)) this.sendWaiting()
  }

  _onradio(heard: RadioMessage): void {
    this._mark(heard.from)

    // One our radio let go from its list since goes by the name we know.
    const known = this._radioNames.get(heard.from)
    const less = known !== undefined && [heard.from, known.short].includes(heard.name)
    const m = less ? { ...heard, name: known.name, short: known.short ?? undefined } : heard

    // The bridge's own radio repeats IRC lines onto the mesh, from a node
    // named "irc" for short. While we're on IRC we have each line already, with who
    // said it, so the radio's copy is skipped; without IRC it's the only way
    // to see them, and kept.
    const repeated = (m.short ?? m.name).toLowerCase() === BRIDGE
    if (!m.direct && repeated && this.ircUp()) return this._repeated(m)

    const contact = m.direct
      ? (this.contacts.byNode(m.from) ?? this.contacts.add({ name: m.name, node: m.from }))
      : this._roomFor(m.channel ?? 0)
    // A channel that's hidden.
    if (contact === null) return

    if (this._heardToo(contact, m)) return

    const answered = m.reply ? this._byPacket(contact, m.reply) : null
    const emoji = m.reply && m.emoji === true && isEmoji(m.text)
    if (emoji && answered !== null) return this._onreaction(contact, answered, m)

    this._public(contact, {
      id: randomId(),
      contact: contact.id,
      from: m.direct ? null : m.name,
      ...(m.direct || m.short === undefined ? {} : { short: m.short }),
      // On a message from before ekho was here: said, at least.
      text: emoji ? '↩️ ' + m.text : m.text,
      via: 'lora',
      state: 'received',
      reason: null,
      hops: m.hops,
      address: m.from,
      time: this.now(),
      ...(m.id ? { packet: m.id } : {}),
      ...(m.direct ? this._lockOf(contact, m) : {}),
      ...(answered === null ? {} : { reply: this._quote(answered, m.reply!) })
    })
  }

  // An IRC line, ours too, that the bridge's radio said on the mesh: people
  // there react and reply to that packet, so it's kept with the line. Only
  // where it can be just one line.
  _repeated(m: RadioMessage): void {
    const contact = this._roomFor(m.channel ?? 0)
    if (contact === null || !m.id) return
    const since = this.now() - TWIN_WINDOW
    const lines: Message[] = []
    const parts: Message[] = []
    // One hidden here may be the one.
    for (const line of [...this.thread(contact), ...this.hidden(contact)]) {
      if (line.time < since || line.via !== 'irc' || line.state === 'failed') continue
      const how = repeats(m.text, line.from ?? this.irc?.nick ?? '', line.text)
      if (how === 'whole') lines.push(line)
      if (how === 'part') parts.push(line)
    }
    const [line, other] = lines.length > 0 ? lines : parts
    if (line === undefined || other !== undefined || !this.thread(contact).includes(line)) return
    const most = REPEATS * line.text.split('\n').length
    line.repeated = [...(line.repeated ?? []), m.id].slice(-most)
    this.emit('update', line)
  }

  // A channel message whose copy the bridge had on IRC first, as while no radio
  // was heard yet: that line is it, now as our radio has it. Else it would show
  // twice, and be answered in words though a radio could be told which it is.
  _heardToo(contact: Contact, m: RadioMessage): boolean {
    if (m.direct || !m.id || m.emoji || contact.nicks.length === 0) return false
    if (this._muted.has(senderKey({ via: 'lora', address: m.from } as Message))) return false
    const theirs = same(m.text)
    const answered = m.reply ? this._byPacket(contact, m.reply) : null
    // On IRC a reply quotes what it answers: the same answer to something else
    // is another line.
    const said = (text: string) => {
      const quoted = m.reply ? readReply(text) : null
      if (quoted === null) return text
      // Links are quoted as ekho does (`_quotable`) or as they are.
      const forms = quotedAs(quoted.words)
      const fits =
        answered === null ||
        [...this._quotable(answered), words(answered.text)].some((form) => forms.includes(form))
      return fits ? quoted.answer : text
    }
    const copy = recent(
      this.thread(contact),
      this.now(),
      (line) =>
        line.state === 'received' &&
        line.via === 'irc' &&
        /\|mt$/i.test(line.from!) &&
        bridgedAs(m.name, line.from!) &&
        same(said(line.text)) === theirs
    )
    if (copy === undefined) return false
    const { text, name: from, from: address, id: packet, hops, short } = m
    // What it answers isn't here by its packet: its words still say it.
    const reply = answered === null ? {} : { text, reply: this._quote(answered, m.reply!) }
    Object.assign(copy, { via: 'lora', from, address, packet, hops, ...reply })
    if (short !== undefined) copy.short = short
    // What IRC said of who sent it was of the bridge.
    delete copy.proof
    delete copy.unnamed
    this._noteKey(contact, copy)
    const sender = this._senderOf(contact, copy)
    if (sender !== null && sender.nodes.length > 0 && sender.nicks.length > 0) copy.also = 'irc'
    this.emit('update', copy)
    return true
  }

  // How a radio message to us alone came: locked to our radio or not, if ours
  // says, and by whose key. Only the radio with that key can have made it. A
  // radio keeps the first key it hears for another, so a new one means ours
  // forgot it, or theirs was reset, or it's somebody else's.
  _lockOf(contact: Contact, m: RadioMessage): Pick<Message, 'key' | 'proof' | 'rekeyed'> {
    if (m.locked === undefined) return {}
    if (!m.locked) return { key: 'public' }
    if (!m.key) return { key: 'private' }
    const before = this.thread(contact).findLast(
      (msg) => msg.proof?.via === 'lora' && msg.address === m.from
    )
    return {
      key: 'private',
      proof: { kind: 'key', key: m.key, via: 'lora' },
      ...(before !== undefined && before.proof!.key !== m.key ? { rekeyed: true } : {})
    }
  }

  _byPacket(contact: Contact, packet: number): Message | null {
    return latest(
      this.thread(contact),
      -Infinity,
      (m) => packetOf(m) === packet || m.repeated?.includes(packet) === true
    )
  }

  // Someone's emoji on a message: shown on it, once each, a few from any
  // one person. It's no line of its own, so it's never unread.
  _onreaction(contact: Contact, msg: Message, m: RadioMessage): void {
    if (
      contact.channel &&
      this._muted.has(senderKey({ via: 'lora', address: m.from } as Message))
    ) {
      return
    }
    const all = msg.reactions ?? []
    const theirs = all.filter((r) => r.address === m.from)
    if (theirs.some((r) => r.emoji === m.text)) return
    if (theirs.length >= EACH || all.length >= REACTIONS) return
    const reaction = { emoji: m.text, from: m.name, address: m.from }
    msg.reactions = [...all, reaction]
    this.emit('update', msg)
    this.emit('reaction', reaction, msg, contact)
  }

  // The conversation for a radio channel's message, or null while hidden.
  _roomFor(index: number): Contact | null {
    // The radio hasn't said its channels.
    if (this._channels.length === 0) return this.channel
    if (!this._shows(index)) return null
    const id = this._rooms.get(index)
    if (id !== undefined) return this.contacts.get(id)
    // Added on the radio since it connected: its key isn't known, so it's
    // taken as private.
    const added = { index, name: null, role: 2, private: true }
    const own = roomId(added, this._channels)
    if (this.hiddenRooms.has(own)) return null
    return (
      this.contacts.get(own) ?? this.contacts.add({ id: own, name: roomName(added), channel: true })
    )
  }

  // The carrier for a path: our own if it's up, else a linked device's that
  // is, else our own, to fail with a reason.
  _carrierFor(via: Via): Carrier | null {
    const up = this.paths.carriers.find((c) => networkOf(c) === via && c.live())
    return up ?? this.paths.get(via)
  }

  // `at`: when it was said, for a line from a linked device's history.
  _onirc(m: IrcMessage & { proof?: Incoming['proof'] }, at?: number): void {
    // The bridge mirrors Meshtastic channel traffic onto IRC as `Name|mt`.
    // While LoRa is up our radio hears that itself, so the IRC copy is
    // skipped, but only that: plain IRC users, MeshCore and Bitchat users never
    // reach our radio, and a channel the radio doesn't have, or that's hidden,
    // has no other way in.
    const index = this.radioChannelOf(m.to)
    const mirror = /\|mt$/i.test(m.from) && index !== null && this._shows(index)
    if (!m.direct && mirror && this.route() === 'lora') return

    // A channel not joined, as one the server put us in before we left it,
    // is no conversation of ours.
    const contact = m.direct
      ? (this.contacts.byNick(m.from) ?? this.contacts.add({ nick: m.from }))
      : this.contacts.byNick(m.to)
    if (contact === null) return

    const msg: Message = {
      id: randomId(),
      contact: contact.id,
      from: m.direct ? null : m.from,
      text: m.text,
      via: 'irc',
      state: 'received',
      reason: null,
      address: m.direct ? m.from : m.to,
      time: at ?? this.now(),
      ...proofOf(m, 'irc', at === undefined ? this.ircServer : null)
    }
    // Only live: a linked device's history doesn't say whether its server
    // labelled accounts.
    const labels = at === undefined && this.irc !== null && this.irc.accounts
    if (labels && m.proof === undefined && this.ircServer !== null) msg.unnamed = this.ircServer
    if (!m.direct && this._copied(contact, msg)) return
    this._public(contact, msg, at !== undefined)
  }

  // An entry in their log to you: only conversations met in person are
  // followed, so it's always someone you know. Dated when they wrote it.
  _onlog(m: Incoming): void {
    const contact = this.contacts.byLog(m.from)
    if (contact === null) return
    if (m.id !== undefined && this.thread(contact).some((msg) => msg.origin === m.id)) return
    if (m.id !== undefined && this._gone.has(m.id)) return

    this._push(contact, {
      id: randomId(),
      contact: contact.id,
      from: null,
      text: m.text,
      via: 'log',
      state: 'received',
      reason: null,
      address: m.from,
      time: m.at ?? this.now(),
      ...(m.id === undefined ? {} : { origin: m.id }),
      ...answersOf(m.answering),
      ...linkOf(m),
      ...proofOf(m, 'log')
    })
  }

  // Only what changed: a conversation that's new or has new logs or
  // devices is followed, and one no contact has any more stops; its logs
  // are deleted at the next start (`conversations()`). A device mirroring
  // another follows none: those contacts' conversations are the other's.
  _follow(): void {
    if (this.mirrored) return
    const now = new Map<string, string>()
    for (const contact of this.contacts.all()) {
      for (const conversation of contact.conversations) {
        const follow = { logs: conversation.logs, devices: contact.ble }
        const seen = JSON.stringify(follow)
        now.set(conversation.id, seen)
        if (this._followed.get(conversation.id) !== seen) this.logs!.follow(conversation.id, follow)
      }
    }
    for (const id of this._followed.keys()) {
      if (!now.has(id)) this.logs!.unfollow(id).catch(noop)
    }
    this._followed = now
  }

  // The conversations kept, for the carrier to delete the rest.
  conversations(): string[] {
    return this.contacts.all().flatMap((contact) => contact.conversations.map((c) => c.id))
  }

  // Data for the app (anypath's `Outgoing.data`), from a saved contact's
  // key: anyone else's is dropped without making a contact or a request.
  // Keys announced are the Messenger's own (`_onkeys`); the rest is passed
  // on.
  _ondata(m: Incoming): void {
    const contact =
      m.via === 'nostr'
        ? this.contacts.byNostr(m.from)
        : m.via === 'log'
          ? this.contacts.byLog(m.from)
          : null
    if (m.data!.type === KEYS) {
      if (m.via === 'nostr') this._onkeys(contact, m, 'nostr')
      else if (contact !== null) this._onkeys(contact, m, 'log')
      return
    }
    if (m.data!.type === CONNECT) {
      if (m.via === 'nostr') this._onconnect(m)
      return
    }
    if (contact === null || (!contact.saved && m.data!.type !== ADDED)) return
    if (m.data!.type === AGAIN) {
      if (m.via === 'log') this._onagain(contact, m)
      return
    }
    if (m.data!.type === AGAIN_GOT) {
      if (m.via === 'log') this._ongotagain(contact, m)
      return
    }
    this.emit('data', m, contact)
  }

  // Once for everything the logs did this turn: they say so often.
  _sendAgainSoon(): void {
    if (this._againSoon) return
    this._againSoon = true
    queueMicrotask(() => {
      this._againSoon = false
      this._sendAgain()
    })
  }

  // What went to someone over Nostr and no further than a relay, or waits for
  // one, sent again over your log with them now it reaches them: once a run
  // each, and only to a log, never another relay or IRC.
  _sendAgain(): void {
    if (this.logs === null || this.mirrored) return
    for (const contact of this.contacts.all()) this._sendAgainTo(contact)
  }

  _sendAgainTo(contact: Contact): void {
    if (this.logs === null || this.mirrored) return
    if (contact.channel || contact.conversations.length === 0) return
    const peer = this.peerOf(contact)
    if (this.logs.reaches(peer) !== 'now') return
    const since = this.now() - AGAIN_BACK
    const thread = this.thread(contact)
    const last = thread.slice(-AGAIN_LINES)
    const waiting = this._waitingFor(contact).filter((msg) => !last.includes(msg))
    for (const msg of [...waiting, ...last]) {
      if (msg.via !== 'nostr' || msg.file !== undefined || this._sentAgain.has(msg)) continue
      // One that waits went nowhere yet, however long ago. It keeps waiting
      // until they say they have it, as the link may go before the log does.
      if (this._waiting.has(msg)) {
        // Not without a name, which Nostr gives it.
        if (this.nostr !== null) msg.rumor ??= this._refOf(contact, msg)
      } else if (msg.time < since || msg.state !== 'sent') continue
      // But for one that waits for the only relay you two keep to: their ekho
      // answers.
      const kept = this._waiting.has(msg) && onlyRelay(contact) !== null
      if (!kept && (msg.copies ?? 0) >= AGAIN_TRIES) continue
      if (msg.rumor === undefined) continue
      const body = JSON.stringify({
        id: msg.rumor,
        text: msg.text,
        at: msg.time,
        answers: msg.answers
      })
      const sent = this.logs.send(peer, { text: '', data: { type: AGAIN, body } })
      if (sent.state === 'failed') continue
      this._sentAgain.add(msg)
      this._again.set(sent.via + ':' + sent.id, msg)
      msg.copies = (msg.copies ?? 0) + 1
    }
  }

  // The id it will come in with over Nostr, to know a copy by before then.
  // With no key of theirs it can't, as when their Nostr is off: any id does.
  _refOf(contact: Contact, msg: Message): string {
    if (nostrKeys(contact).length === 0) return String(msg.id)
    const written = (msg.dated ??= this._datedAt(contact, msg))
    const action = msg.action === undefined ? {} : { action: msg.action }
    const answers = msg.answers === undefined ? {} : { answering: msg.answers }
    const { channel, addresses } = this.peerOf(contact)
    const open = openKeys(contact)
    const nostr = open.length > 0 ? open : nostrKeys(contact)
    const peer = { channel, addresses: { ...addresses, nostr } }
    return this.nostr!.ref(peer, { text: msg.text, written, ...action, ...answers })
  }

  // A copy over their log of what they sent over Nostr: folded into the
  // original if that came, else theirs now, where they wrote it.
  _onagain(contact: Contact, m: Incoming): void {
    let copy: { id: unknown; text: unknown; at: unknown; answers?: unknown }
    try {
      copy = JSON.parse(m.data!.body)
    } catch {
      return
    }
    if (!isName(copy?.id) || typeof copy.text !== 'string' || copy.text === '') return
    const { id, text } = copy
    if (this._gone.has(id as string)) return this._gotAgain(contact, id)
    const at = Number.isFinite(copy.at) ? (copy.at as number) : m.at
    // Only among theirs: an id is all a copy says. A line from before ids,
    // by its words and when it came, the nearest, and given the id now.
    const thread = this.thread(contact)
    let original = thread.find(
      (o) => o.state === 'received' && o.rumor === id && (o.via === 'nostr' || o.via === 'log')
    )
    if (original === undefined && at !== undefined) {
      let near = AGAIN_NEAR
      for (const o of thread) {
        if (o.state !== 'received' || o.via !== 'nostr' || o.rumor !== undefined) continue
        if (o.text !== text || Math.abs(o.time - at) > near) continue
        near = Math.abs(o.time - at)
        original = o
      }
      if (original !== undefined) original.rumor = id
    }
    this._gotAgain(contact, id)
    if (original !== undefined) {
      if (original.via === 'nostr' && original.also === undefined) {
        original.also = 'log'
        linked(original, m)
        this.emit('update', original)
      }
      return
    }
    this._push(contact, {
      id: randomId(),
      contact: contact.id,
      from: null,
      text,
      via: 'log',
      state: 'received',
      reason: null,
      address: m.from,
      rumor: id,
      ...answersOf(copy.answers),
      // When they wrote it, by their word, as over Nostr: their own line.
      ...when(at, this.now()),
      ...linkOf(m),
      ...proofOf(m, 'log')
    })
  }

  // Told over our log that we have their copy, by its rumor id.
  _gotAgain(contact: Contact, id: string): void {
    const body = JSON.stringify({ id })
    this.logs?.send(this.peerOf(contact), { text: '', data: { type: AGAIN_GOT, body } })
  }

  // They have what we sent again: delivered.
  _ongotagain(contact: Contact, m: Incoming): void {
    let got: { id: unknown }
    try {
      got = JSON.parse(m.data!.body)
    } catch {
      return
    }
    if (typeof got?.id !== 'string') return
    const msg = this.thread(contact).find(
      (o) => o.via === 'nostr' && o.from === null && o.rumor === got.id
    )
    if (msg === undefined || msg.state === 'received' || msg.state === 'delivered') return
    this._arrived(msg)
  }

  // A Nostr direct message, from someone let in (`_letsIn`).
  _onnostr(m: Incoming): void {
    this._bears(m)
    const known = this._onNostr(m.from)
    const saved = known?.saved === true
    const far = known?.far.find((f) => f.key === m.from)
    // They have our key, or they couldn't have written.
    if (m.bitchat !== undefined && far !== undefined && far.told !== this._mine.nostr) {
      this.contacts.setFar(known!, far.by, { key: far.key, told: this._mine.nostr })
      this.emit('contacts')
    }
    let contact = known
    if (!saved && !known?.room && far === undefined && this._takesMate()) {
      contact = this.addRoommate(m.from)
      if (contact?.room) this._mates.push(this.now())
      if (contact !== null) this.opened(contact, m.from)
    }
    if (contact !== null) this._takeNostr(contact, m)
  }

  // Someone near only said that key was theirs, and now it writes: a letter names
  // who wrote it on the mesh, and if it's them each has named the other. If
  // not, it's somebody else's, whose words never show under their name.
  _bears(m: Incoming): void {
    const holder = this.contacts.byFar(m.from)
    if (holder === null || this.farHolder(m.from) !== null) return
    const far = holder.far.find((f) => f.key === m.from && meshId(f.by!) === m.bitchat)
    if (far === undefined) this._unclaim(m.from, null)
    else this.contacts.setFar(holder, far.by, { key: far.key, signed: true })
    this.emit('contacts')
  }

  // A part of a picture from a machine (lib/machine-pictures.ts); once it's
  // whole, a line in its chat like a photo that came close by, kept until
  // it's wanted. Any other data from one says nothing here.
  _machinePicture(machine: Contact, m: Incoming): void {
    if (m.data!.type !== PICTURE) return
    if (machine.pictures === null) {
      this.emit('machine-pictures-off', machine)
      return
    }
    const part = readPart(m.data!.body)
    if (part === null) return
    // One here already, or deleted: a relay may give its parts again.
    const id = pictureName(m.from, part.id)
    // Its file has the same name, by which a line was made again if ekho ended
    // before this one was saved.
    const named = id.slice(0, 32)
    const here = (o: Message) => o.rumor === id || o.file?.id === named
    if (this._gone.has(id) || this.thread(machine).some(here)) return
    const file = this.pictures.take(m.from, part)
    if (file === null) return
    const whole = { ...m, id, text: '', data: undefined, file }
    const said = fileIn(whole, named)
    this._takeNostr(machine, whole, said)
    this.emit('file', machine, said.file, file.data, { from: m.from, saved: true })
    this.emit('machine-wrote', machine)
  }

  _takeNostr(contact: Contact, m: Incoming, more: Partial<Message> = {}): void {
    // Come already: over their log, sent again when this didn't get here, over
    // another relay, or over Bluetooth from their Bitchat.
    if (m.id !== undefined) {
      // Said again too: they may not have heard that it's here.
      const took = () => this._took(contact, m)
      if (this._gone.has(m.id)) return took()
      const copy = this.thread(contact).find(
        (o) => o.state === 'received' && RUMORS.includes(o.via) && o.rumor === m.id
      )
      if (copy !== undefined) {
        if (copy.via === 'log' && copy.also === undefined) {
          copy.also = 'nostr'
          this.emit('update', copy)
        }
        return took()
      }
    }

    this._push(contact, {
      id: randomId(),
      contact: contact.id,
      from: null,
      text: m.text,
      via: 'nostr',
      state: 'received',
      reason: null,
      address: m.from,
      ...(m.id === undefined ? {} : { rumor: m.id }),
      ...answersOf(m.answering),
      ...more,
      ...when(m.written, this.now()),
      ...proofOf(m, 'nostr')
    })
    this._took(contact, m)
  }

  // One a person sent over Nostr is here. Bitchat is told by its own carrier.
  _took(contact: Contact, m: Incoming): void {
    if (m.id === undefined || m.bitchat !== undefined || contact.machine !== null) return
    this.emit('took', contact, m.id)
  }

  // Ours over Nostr that a contact said they have, by those names
  // (lib/arrivals.ts).
  noteArrived(contact: Contact, names: string[]): void {
    const got = new Set(names)
    for (const msg of this.thread(contact)) {
      if (msg.state === 'received' || msg.via !== 'nostr' || !got.has(msg.rumor!)) continue
      if (msg.state !== 'delivered') this._arrived(msg)
    }
  }

  // They have it, whatever a relay says yet, and it needn't go again.
  _arrived(msg: Message): void {
    this._waiting.delete(msg)
    for (const [key, m] of this._pending) if (m === msg) this._pending.delete(key)
    msg.state = 'delivered'
    msg.reason = null
    this.emit('update', msg)
  }

  // From a machine you added, by the key that signed it; anyone else who
  // learned where to write is dropped.
  _onmachine(m: Incoming): void {
    const contact = this.contacts.byMachine(m.from)
    if (contact === null || !contact.saved || m.data !== undefined) return

    this._push(contact, {
      id: randomId(),
      contact: contact.id,
      from: null,
      text: m.text,
      via: 'ntfy-private',
      state: 'received',
      reason: null,
      address: m.from,
      ...(m.id === undefined ? {} : { rumor: m.id }),
      ...answersOf(m.answering),
      ...besideIn(m),
      // When it was sent, if that was while ekho was closed. Never later than
      // now, should the machine's clock be ahead.
      time: Math.min(m.at ?? Infinity, this.now()),
      ...proofOf(m, 'ntfy-private')
    })
  }

  // A message on a topic followed; any other is dropped.
  _onntfy(m: { to: string; text: string; at?: number; alert?: Alert }): void {
    const contact = this.contacts.get(m.to)
    if (contact === null || !isTopic(contact)) return

    this._push(contact, {
      id: randomId(),
      contact: contact.id,
      from: null,
      text: m.text,
      via: 'ntfy',
      state: 'received',
      reason: null,
      address: m.to,
      // When it was sent, if that was while ekho was closed. Never later than
      // now, should the server's clock be ahead.
      time: Math.min(m.at ?? Infinity, this.now()),
      ...(m.alert === undefined ? {} : { alert: m.alert })
    })
  }

  // A message in a place followed, from `nick#beef` as Bitchat shows them:
  // the name they gave (anon if none) and the end of their key for that
  // place, since anyone can give any name. Any other place is dropped.
  // In a place linked into a channel, it lands in the channel.
  _ongeo(m: { from: string; to: string; text: string; name?: string; old?: boolean }): void {
    const own = this.contacts.get(PLACE + m.to)
    const contact = this._linkedTo(m.to) ?? (own !== null && isPlace(own) ? own : null)
    if (contact === null) return

    const msg: Message = {
      id: randomId(),
      contact: contact.id,
      from: (m.name ?? 'anon') + '#' + m.from.slice(-4),
      text: m.text,
      via: 'geo',
      state: 'received',
      reason: null,
      address: m.from,
      cell: m.to,
      time: this.now()
    }
    if (this._copied(contact, msg)) return
    this._public(contact, msg, m.old === true)
  }

  // From Bitchat's Bluetooth mesh: the chat of everyone near, each named with
  // the end of their key as in places, or a private message, from whoever has
  // that key or someone new, waiting with the other requests.
  _onbitchat(m: Incoming): void {
    const name = [...(m.name ?? '')].slice(0, NAME).join('').trim()
    if (m.direct !== true) {
      const chat = this.contacts.get(NEAR)
      if (chat === null) return
      const msg: Message = {
        id: randomId(),
        contact: chat.id,
        from: (name || 'anon') + '#' + m.from.slice(-4),
        text: m.text,
        via: 'bitchat',
        state: 'received',
        reason: null,
        address: m.from,
        ...(m.id === undefined ? {} : { rumor: m.id }),
        ...fileIn(m),
        ...when(m.written, this.now()),
        ...proofOf(m, 'bitchat')
      }
      this._public(chat, msg, m.old === true)
      if (msg.hidden === undefined) this._came(chat, msg, m)
      return
    }

    const known = this.contacts.byBitchat(m.from)
    if (known?.saved !== true && this._muted.has('bitchat:' + m.from)) return
    // Come already over Nostr: their Bitchat tries both when we're only just
    // apart, or near again.
    const copy = (o: Message) => o.state === 'received' && o.via === 'nostr' && o.rumor === m.id
    if (known !== null && m.id !== undefined) {
      if (this._gone.has(m.id) || this.thread(known).some(copy)) return
    }
    if (known === null && !this._letIn()) return
    const contact =
      known ?? this.contacts.add({ bitchat: [m.from], name: this.nearName(name, m.from) })
    if (onlyNear(contact) && !contact.saved && name !== '') {
      contact.name = this.nearName(name, m.from)
    }
    const msg: Message = {
      id: randomId(),
      contact: contact.id,
      from: null,
      text: m.text,
      via: 'bitchat',
      state: 'received',
      reason: null,
      address: m.from,
      ...(m.id === undefined ? {} : { rumor: m.id }),
      ...fileIn(m),
      ...when(m.written, this.now()),
      ...proofOf(m, 'bitchat')
    }
    this._push(contact, msg)
    this._came(contact, msg, m)
  }

  // Whether one more new person's message is taken: a key there costs nothing,
  // so someone could be hundreds of people.
  _letIn(): boolean {
    const since = this.now() - NEW_NEAR.within
    this._newNear = this._newNear.filter((at) => at > since)
    if (this._newNear.length >= NEW_NEAR.most) {
      this.emit('turned-away')
      return false
    }
    this._newNear.push(this.now())
    return true
  }

  // What someone there calls themselves, told apart from a saved contact it
  // looks like.
  nearName(name: string, key: string): string {
    if (name === '') return 'anon#' + key.slice(-4)
    return this._alike(name) === null ? name : name + ' (' + key.slice(-4) + ')'
  }

  // A file that came whole in a message: whoever keeps files takes it.
  _came(contact: Contact, msg: Message, m: Incoming): void {
    if (msg.file === undefined) return
    const known = this.contacts.byBitchat(m.from)
    const saved = known?.saved === true && (m.direct === true || msg.proof !== undefined)
    this.emit('file', contact, msg.file, m.file!.data, { from: m.from, saved })
  }

  // One of ours, whole in a message to someone near or everyone there. Its line
  // is there already (`file`); what becomes of it comes as any message's does.
  sendNear(contact: Contact, file: { name: string; type: string; data: Uint8Array }): Sent {
    return this.bitchat!.send(this.peerOf(contact), { text: '', file })
  }

  // Whether files can go to someone over Bitchat now, or why not: they aren't
  // near, or their app is too old to take one.
  nearTakes(contact: Contact): 'yes' | 'away' | 'old' {
    if (this.bitchat === null || !this.paths.enabled('bitchat')) return 'away'
    if (isNear(contact)) return this.bitchat.live() ? 'yes' : 'away'
    const there = this.bitchat
      .peers()
      .filter((p) => contact.bitchat.includes(p.address) && p.reach === 'now')
    if (there.length === 0) return 'away'
    return there.some((p) => p.detail?.files === true) ? 'yes' : 'old'
  }

  // Whether a line is a bridge's copy, between a place and a channel, of
  // one already here: the same words, just now, from the same name however
  // the bridge writes it (`kuku#cc3e` in the place, `kuku|ns` on IRC), or
  // from our name, copying what we wrote.
  //
  // In a room the user linked, the copy folds into the line it copies,
  // which shows both paths, and is dropped. Elsewhere it stays, ours shown
  // as ours, and the place is noted as bridged onto that channel: only on
  // the bridge's own mark (`|ns`) or our own words coming back, and never
  // for someone with no name, so a chance match offers nothing.
  _copied(contact: Contact, msg: Message): boolean {
    const from = who(msg.from!)
    if (from === 'anon') return false
    // Never one with another login or key: what it says of that would be lost.
    const sender = msg.state === 'received' ? this._senderOf(contact, msg) : null
    if (sender !== null && trust(sender, msg) === 'suspect') return false
    const mine = this._names().includes(from)
    const words = same(msg.text)
    const copy = (m: Message) =>
      (m.via === 'geo') !== (msg.via === 'geo') &&
      m.also === undefined &&
      same(m.text) === words &&
      (m.state === 'received' ? m.from !== null && who(m.from) === from : mine)

    if (contact.places.length > 0) {
      const twin = recent(this.thread(contact), msg.time, copy)
      // A copy of a line hidden here is hidden with it: dropped.
      if (twin === undefined) return recent(this.hidden(contact), msg.time, copy) !== undefined
      twin.also = msg.via
      // The bridge's mark says it copied someone in the place; without it,
      // the key there is the bridge's own, for someone on IRC.
      if (msg.via === 'geo' && twin.state === 'received' && /\|ns$/i.test(twin.from!)) {
        twin.place = this._placeKey(msg)!
      }
      this.emit('update', twin)
      return true
    }

    const place = msg.via === 'geo'
    for (const other of this.contacts.all()) {
      if (!other.channel || other.places.length > 0) continue
      if (place ? other.nicks.length === 0 || isTopic(other) : !isPlace(other)) continue
      const twin = recent(this.thread(other), msg.time, copy)
      if (twin === undefined) continue
      const ours = twin.state !== 'received'
      const irc = place ? twin : msg
      if (!ours && !/\|ns$/i.test(irc.from ?? '')) continue
      const cell = (place ? contact : other).id.slice(PLACE.length)
      if (!this._apart.has(cell)) this._bridge(cell, place ? other : contact)
      if (ours) {
        if (msg.via === 'irc') msg.address = msg.from
        msg.state = 'sent'
        msg.from = null
        msg.bridged = place ? other.id : 'bitchat ' + this.placeName(cell)
      }
      break
    }
    return false
  }

  // Our own words a bridge copied back, saved as someone else's by an ekho
  // that couldn't tell yet: made ours at start when our own line, the same
  // words, went the other way just before. Only ours: someone else's copy
  // is offered as a bridge when it happens, not again at every start.
  _recheck(): void {
    const names = this._names()
    for (const contact of this.contacts.all()) {
      if (!contact.channel || contact.places.length > 0) continue
      for (const msg of this.thread(contact)) {
        if (msg.state !== 'received' || msg.from === null || msg.also !== undefined) continue
        if (msg.via === 'irc' ? !/\|ns$/i.test(msg.from) : msg.via !== 'geo') continue
        if (!names.includes(who(msg.from))) continue
        if (this._ours(contact, msg)) this.rechecked++
      }
    }
  }

  // An echo of ours: marked so, and the bridge offered. An echo comes after
  // what it copies, so only our earlier line counts.
  _ours(contact: Contact, msg: Message): boolean {
    const place = msg.via === 'geo'
    const words = same(msg.text)
    for (const other of this.contacts.all()) {
      if (!other.channel || other.places.length > 0) continue
      if (place ? other.nicks.length === 0 || isTopic(other) : !isPlace(other)) continue
      const twin = recent(
        this.thread(other),
        msg.time,
        (m) =>
          m.state !== 'received' &&
          m.time <= msg.time &&
          (m.via === 'geo') !== place &&
          same(m.text) === words
      )
      if (twin === undefined) continue
      const cell = (place ? contact : other).id.slice(PLACE.length)
      if (!this._apart.has(cell)) this._bridge(cell, place ? other : contact)
      if (msg.via === 'irc') msg.address = msg.from
      msg.state = 'sent'
      msg.from = null
      msg.bridged = place ? other.id : 'bitchat ' + this.placeName(cell)
      return true
    }
    return false
  }

  _bridge(cell: string, channel: Contact): void {
    if (this._bridges.get(cell) === channel.id) return
    this._bridges.set(cell, channel.id)
    this.emit('contacts')
  }

  // The names we go by, as a bridge would show them.
  _names(): string[] {
    return [this.irc?.nick ?? null, this.geo?.nick ?? null]
      .filter((name) => name !== null && name !== '')
      .map((name) => who(name!))
  }

  // Who sent a received message, as a contact, if they're one, so the
  // addresses of someone joined into one person show under one name.
  sender(msg: Message): Contact | null {
    return this._senderOf(this.contacts.get(msg.contact)!, msg)
  }

  // Who sent a received message, as a contact, if they're one: in a channel
  // by their node on LoRa, nick on IRC or key in a place, otherwise the
  // conversation's.
  _senderOf(contact: Contact, msg: Message): Contact | null {
    if (!contact.channel) return contact
    if (msg.via === 'lora') return this.contacts.byNode(msg.address!)
    if (msg.via === 'geo') return this.contacts.byGeo(msg.address!)
    // By their key only once it's known to be the one that signed it: anyone
    // near can say another's.
    if (msg.via === 'bitchat') {
      return msg.proof?.kind === 'key' ? this.contacts.byBitchat(msg.address!) : null
    }
    if (msg.from === null) return null
    const placed = msg.place === undefined ? null : this.contacts.byGeo(msg.place.key)
    return this.contacts.byNick(msg.from) ?? placed
  }

  _restore(state: SavedState, linked: boolean): void {
    this._senders(state)
    for (const contact of state.contacts) this.contacts.add(migrate(contact))
    for (const [id, last] of Object.entries(state.read ?? {})) {
      // v0.5 saved a time here, which matches no message: all count as unread.
      this._read.set(id, last)
    }
    // The radio reconnects in seconds, but a quiet mesh can take minutes to
    // send a packet, and its node list doesn't say when it last heard each.
    this.heard.load(state.heard ?? {})
    if (state.mine !== undefined) this._mine = state.mine
    this._parted = readParted(state.parted)
    this._first = state.first ?? null
    this._moved = state.moved ?? null
    this._trimmed = new Map(Object.entries(state.trimmed ?? {}))
    this._gone = new Map(Object.entries(state.gone ?? {}))

    for (const [id, thread] of Object.entries(state.threads)) {
      for (const msg of thread) {
        read(msg)
        // Its ack can't arrive any more: the radio session it was sent in is
        // gone. Shown as failed, so it can be retried.
        // In your log it goes when a link to them is up: it
        // waits for its answer again.
        if (isWaiting(msg) || (msg.state === 'sending' && !linked && this._goesAgain(id, msg))) {
          // It goes once it can. One sent over Nostr just before ekho stopped is
          // the same message again.
          this._wait(msg)
        } else if (msg.via === 'log' && (msg.state === 'sending' || msg.state === 'relayed')) {
          this._pending.set('log:' + msg.id, msg)
        } else if (linked && msg.ref === undefined && msg.reason === 'INTERRUPTED') {
          // The phone may still read it, and says once it has: sent again before
          // that, it could go twice.
          msg.state = 'sending'
          msg.reason = null
        } else if (msg.state === 'sending' && !linked) {
          msg.state = 'failed'
          msg.reason = 'INTERRUPTED'
        }
        for (const r of msg.reactions ?? []) if (r.state === 'sending') r.state = 'failed'
      }
      this._threads.set(id, thread)
      // Before that was written down, one this long may have been.
      const cut = state.cut?.includes(id) ?? this._full(thread)
      if (cut) this._cut.add(id)
    }
  }

  _full(thread: Message[]): boolean {
    return thread.length >= this.keep
  }

  _goesAgain(id: string, msg: Message): boolean {
    const contact = this.contacts.get(id)
    return msg.via === 'nostr' && contact !== null && this._keepsWaiting(contact, msg)
  }

  // Muted and always shown, as saved.
  _senders(state: SavedState): void {
    this._muted = new Map((state.muted ?? []).map((s) => [s.key, s.name]))
    this._always = new Map((state.always ?? []).map((s) => [s.key, s.name]))
    this.shield.muted = new Set(this._muted.keys())
  }

  // A line received in a public chat, shown or hidden (lib/spam.ts). The
  // same words from a stranger as a line just shown fold into it. `old`:
  // said before we were listening.
  _public(contact: Contact, msg: Message, old = false): void {
    this._tell(contact, msg, old)
    const standing = this.standing(contact, msg)
    // Lines that waited while we were away come at once however they were
    // written, so then how fast they come says nothing.
    const paced = old || !this.shield.catching
    if (standing === 'trusted') return this._push(contact, msg, paced)
    const pasted = paced && this._continues(contact, msg)
    const why = this.shield.judge(contact.id, senderKey(msg), standing, {
      text: msg.text,
      old,
      pasted
    })
    if (why !== null) return this._hide(contact, msg, why)

    // An emoji on a message is one from each person, however alike they read.
    // Nor is a line of a paste a copy of one before it there, as in code: only
    // the same one over and over is.
    const block = pasted ? this._blocks.get(contact.id)! : null
    const again = block !== null && same(block.last) === same(msg.text)
    if (foldable(msg.text) && !isReaction(msg.text)) {
      const words = same(msg.text).toLowerCase()
      // A contact joined across paths saying it over the other one is a
      // twin, folded as one message in _push, not a repeat.
      const sender = this._senderOf(contact, msg)
      const first = latest(
        this.thread(contact),
        msg.time - REPEAT_WINDOW,
        (m) =>
          m.state === 'received' &&
          (m !== block?.msg || again) &&
          m.text.split('\n').some((line) => same(line).toLowerCase() === words) &&
          this.standing(contact, m) !== 'trusted' &&
          (sender === null || m.via === msg.via || this._senderOf(contact, m) !== sender)
      )
      if (first !== null) {
        first.repeats = (first.repeats ?? 0) + 1
        // Each one up to ten, then every tenth: a flood of copies isn't a
        // flood of updates for linked devices to replicate.
        if (first.repeats <= 10 || first.repeats % 10 === 0) this.emit('update', first)
        return this._hide(contact, msg, 'repeat')
      }
    }
    this._push(contact, msg, paced)
  }

  // Whether a line goes on from the chat's last message, both of one paste
  // over IRC (lib/pasted.ts).
  _continues(contact: Contact, msg: Message): boolean {
    const block = this._blocks.get(contact.id)
    // A bridged place's copies are matched line by line (`_copied`).
    if (block === undefined || contact.places.length > 0) return false
    return this.thread(contact).at(-1) === block.msg && follows(block, msg)
  }

  // Put it at the end of that message, unless that's as long as one gets.
  _paste(contact: Contact, line: Message): boolean {
    const more = this._continues(contact, line)
    const block = this._blocks.get(contact.id)
    if (!more || full(block!, line)) {
      this._blocks.set(contact.id, start(line, more))
      return false
    }
    const { msg } = block!
    add(block!, line)
    if (line.automated !== undefined) msg.automated ??= line.automated
    this.emit('update', msg)
    this.emit('more', line, msg, contact)
    return true
  }

  // Whether a line looks automated, marked on it (lib/automated.ts): from
  // anyone not proven to be a saved contact, in a chat or a conversation,
  // never hidden for it. The bridge's radio speaks for everyone, so isn't
  // one sender. An answer is timed from our last line, never someone
  // else's, and only where lines come as sent: a radio, or a bridge's copy
  // from one (`name|mt`), holds them back and lets them go together.
  _tell(contact: Contact, msg: Message, old: boolean): void {
    // Ours, a bridge's copy of ours included, and ntfy's topics (no sender).
    if (msg.state !== 'received' || msg.via === 'ntfy') return
    if (msg.via === 'lora' && (msg.from ?? '').toLowerCase() === BRIDGE) return
    // Asking to connect, again perhaps: ekho wrote that.
    if (invited(msg.text) !== null) return
    // As public chats trust them: proven, or a login you got in person.
    if (this._always.has(senderKey(msg))) return
    const sender = this._senderOf(contact, msg)
    if (sender !== null && sender.saved && (proves(sender, msg) || vouched(sender, msg))) return
    const paced = msg.via === 'lora' || /\|[a-z]{2}$/i.test(msg.from ?? msg.address ?? '')
    const ours = latest(this.thread(contact), msg.time - SPAN, (m) => m.state !== 'received')
    const tell = this.tells.note(contact.id, senderKey(msg), msg.text, msg.time, {
      ours: ours?.time ?? null,
      old,
      paced
    })
    if (tell !== null) msg.automated = tell
  }

  _hide(contact: Contact, msg: Message, why: Hidden, after?: number | null): void {
    msg.hidden = why
    msg.after = after === undefined ? (this.thread(contact).at(-1)?.id ?? null) : after
    let hidden = this._hidden.get(contact.id)
    if (hidden === undefined) {
      hidden = []
      this._hidden.set(contact.id, hidden)
    }
    hidden.push(msg)
    if (hidden.length > this.hiddenKept) hidden.shift()
    if (after === undefined) this.emit('hidden', contact)
  }

  // Whether the radio channel a message is on has its own key, as it is now;
  // for one of ours to a person, whether it goes locked to their radio. One of
  // theirs said so itself.
  _noteKey(contact: Contact, msg: Message): void {
    if (!contact.channel) {
      if (msg.state === 'received') return
      const lock = msg.via === 'lora' ? this.radioLock(contact) : 'unknown'
      if (lock === 'unknown') delete msg.key
      else msg.key = lock === 'locked' ? 'private' : 'public'
      return
    }
    if (msg.via !== 'lora') return
    const index = this.radioChannel(contact)
    const key = index === null ? null : this.radioChannelKey(index)
    if (key === null) delete msg.key
    else msg.key = key
  }

  // A file offered in a private chat (lib/files.ts): its line, once. `m` is
  // what brought it, for one of theirs. What becomes of it isn't said here.
  file(contact: Contact, file: SentFile, m: Incoming | null, over: Via | null = null): void {
    const mine = m === null
    const has = (msg: Message) => msg.file?.id === file.id && (msg.state !== 'received') === mine
    if (this.thread(contact).some(has)) return
    const via = over ?? (m?.via === 'log' || (mine && contact.ble.length > 0) ? 'log' : 'nostr')
    this._push(contact, {
      id: randomId(),
      contact: contact.id,
      from: null,
      text: fileLine(file),
      via,
      state: mine ? 'sent' : 'received',
      reason: null,
      address: null,
      time: this.now(),
      file,
      ...(mine ? {} : linkOf(m)),
      ...(mine ? {} : proofOf(m, via))
    })
  }

  // The newest of a contact's messages read here since a time, at most so many,
  // by the names both ends know them by.
  namesRead(contact: Contact, since: number, most: number): string[] {
    const thread = this.thread(contact)
    const last = this._read.get(contact.id)
    const upto = thread.map((m) => m.id).lastIndexOf(last!)
    const names: string[] = []
    for (let i = upto; i >= 0 && names.length < most; i--) {
      const m = thread[i]
      if (m.state !== 'received' || m.later === true || m.unseen === true) continue
      if ((m.came ?? m.time) < since) continue
      const name = nameOf(m)
      if (name !== undefined) names.unshift(name)
    }
    return names
  }

  // Ours that a contact said they read, by those names.
  noteRead(contact: Contact, names: string[]): void {
    const read = new Set(names)
    for (const msg of this.thread(contact)) {
      if (msg.state === 'received' || msg.read === true || !read.has(nameOf(msg)!)) continue
      msg.read = true
      this.rechecked++
      this.emit('update', msg)
    }
  }

  // A voice note of theirs was played.
  noteHeard(msg: Message): void {
    if (msg.heard === true || msg.state !== 'received') return
    msg.heard = true
    this.rechecked++
    if (msg.ref !== undefined) this._ask({ type: 'heard', ref: msg.ref })
    this.emit('update', msg)
  }

  // They have all of one of ours: kept with its line, so it's still said once
  // the file is long over, and on linked devices.
  fileArrived(contact: Contact, id: string): void {
    const msg = this.thread(contact).find((m) => m.file?.id === id && m.state === 'sent')
    if (msg === undefined) return
    msg.state = 'delivered'
    this.rechecked++
    this.emit('update', msg)
  }

  // Never the same twice, nor less than one before, also from the last run.
  _nextGot(): number {
    if (this._got === 0) {
      for (const thread of this._threads.values()) {
        for (const m of thread) this._got = Math.max(this._got, arrivedAt(m))
      }
    }
    this._got = Math.max(this.now(), this._got + 1)
    return this._got
  }

  // `paced`: received over IRC, and when says how fast it was written.
  _push(contact: Contact, msg: Message, paced = false): void {
    // On a linked device, the phone has said.
    if (msg.state === 'received' && this.relay === null) {
      this._noteKey(contact, msg)
      // Dated by its sender, whose clock may be wrong, or long on its way.
      if (this.now() - msg.time > LATE) msg.came = this.now()
      msg.got = this._nextGot()
      // Asked again by someone you said yes to: your answer never came.
      const ask = this._invitation(msg)
      if (ask !== null) {
        const me = msg.via === 'lora' ? this.node : (this.irc?.nick ?? this._mine.irc?.nick)
        msg.asked = me ?? ''
      }
      if (ask !== null && contact.saved && contact.nostr.includes(ask.key)) {
        this._answer(ask.key, ask.code, msg.asked!)
      }
    }
    let thread = this._threads.get(contact.id)
    if (thread === undefined) {
      thread = []
      this._threads.set(contact.id, thread)
    }

    // The same words from the same person over the other path, just now:
    // one message, marked as having come both ways. Only for people you've
    // joined across both paths, so it's never a guess.
    // Never one with another login or key: what it says of that would be lost.
    const sender = msg.state === 'received' ? this._senderOf(contact, msg) : null
    if (
      sender !== null &&
      msg.notice !== true &&
      msg.file === undefined &&
      sender.nodes.length > 0 &&
      sender.nicks.length > 0 &&
      trust(sender, msg) !== 'suspect'
    ) {
      const words = same(msg.text)
      const twin = thread.findLast(
        (m) =>
          m.state === 'received' &&
          m.notice !== true &&
          m.via !== msg.via &&
          m.also === undefined &&
          Math.abs(msg.time - m.time) <= TWIN_WINDOW &&
          same(m.text) === words &&
          this._senderOf(contact, m) === sender
      )
      if (twin !== undefined) {
        twin.also = msg.via
        if (msg.packet !== undefined) twin.packet = msg.packet
        linked(twin, msg)
        // The same words, proven over the other path: proven.
        if (proves(sender, msg) && !proves(sender, twin)) twin.proof = msg.proof
        if (msg.key !== undefined && twin.key === undefined) twin.key = msg.key
        this.emit('update', twin)
        return
      }
    }

    if (paced && msg.via === 'irc' && this._paste(contact, msg)) return

    // In the order they arrive, even a line from a linked device's history
    // that's older than the last: unread counts from the end, so a missed
    // line put back in time order would count as read. Only one its sender
    // dated, and late, goes where it was written: above where the chat was
    // read, it stays unread until it's read again.
    // Unseen is this device's: from another, it's worked out again here.
    delete msg.unseen
    delete msg.later
    const at = msg.late === true ? placeOf(thread, msg.time) : thread.length
    const read = this._read.get(contact.id)
    if (at < thread.length && read !== undefined) {
      const mark = thread.findIndex((m) => m.id === read)
      if (mark >= at) msg.unseen = true
    }
    // The first thing said to someone: who may write to you loudly changed.
    const opens = msg.state !== 'received' && this.wouldAsk(contact)
    thread.splice(at, 0, msg)
    this.emit('message', msg, contact)
    if (opens) this.emit('contacts')
  }
}

// The most of a name from a place that's kept.
const NAME = 60
// How long after a line the same words from another stranger fold into it.
const REPEAT_WINDOW = 10 * 60_000
// How far back our own last line times an answer (lib/automated.ts).
const SPAN = 2 * 60 * 60_000

// Who sent a line in a public chat, for muting and limits: by the path it
// came over and their address there. A place's key, a nick (any case), or
// a radio node.
export function senderKey(msg: Message): string {
  if (msg.via === 'irc') return 'irc:' + ircLower(msg.from ?? msg.address ?? '')
  return msg.via + ':' + (msg.address ?? msg.from ?? '')
}

// The last message in a thread since `since` that `match` says, read from
// the end and only as far back as `since`.
function latest(thread: Message[], since: number, match: (m: Message) => boolean): Message | null {
  for (let i = thread.length - 1; i >= 0 && thread[i].time >= since; i--) {
    if (match(thread[i])) return thread[i]
  }
  return null
}

function senders(map: Map<string, string>): Sender[] {
  return [...map].map(([key, name]) => ({ key, name }))
}

// Who said a line, the same however a bridge writes their name: without a
// place's `#beef` or a network's `|ns`, spaces for underscores, any case.
function who(name: string): string {
  return name
    .replace(/#[0-9a-f]{4}$/i, '')
    .replace(/\|ns$/i, '')
    .replace(/_/g, ' ')
    .trim()
    .toLowerCase()
}

// The last message in a thread, from the bridge's window around `time`,
// that `match` says is a copy: read from the end, and only as far back as
// the window goes.
function recent(
  thread: Message[],
  time: number,
  match: (m: Message) => boolean
): Message | undefined {
  for (let i = thread.length - 1; i >= 0; i--) {
    const m = thread[i]
    if (Math.abs(time - m.time) <= TWIN_WINDOW && match(m)) return m
    if (time - m.time > TWIN_WINDOW) return undefined
  }
  return undefined
}

// What came with a Nostr message, for whether it's taken at all.
interface Beside {
  data?: { type: string; body: string }
  bitchat?: string
}
export type Nostr = Carrier & {
  known: (pub: string, beside?: Beside) => boolean
  again(keys: string[]): void
  only: (pub: string) => string[] | null
  too: (pub: string) => string[]
  bitchat: (pub: string) => boolean
  up(url: string): boolean
  ref(peer: Peer, out: Outgoing & { written: number }): string
  send(peer: Peer, out: Outgoing, opts?: { relays?: string[]; too?: string[] }): Sent
}
export type Bitchat = Carrier & {
  nick: string
  // Ours there, as others address us.
  address: string
  keep(addresses: string[]): void
  share(address: string, secret: Uint8Array): Sent
}
// The ways whose messages go by an id the other end knows them by.
const RUMORS: Via[] = ['log', 'nostr', 'bitchat']
// What someone near said of the Nostr key they read (anypath's `route`).
interface Route {
  from: string
  nostr: string | null
  signed: boolean
}
// How many keys turned away are remembered, the newest.
const TURNED = 500
// How long before relays are asked again for what people in a private channel
// sent.
const MATES_AGAIN = 10 * 60_000
// How many people near who aren't contacts keep the key they said.
const ROUTES = 200
// How long before someone near is told our key again, when it didn't arrive.
const SHARE_AGAIN = 10 * 60_000
export type Ntfy = Carrier & { follow(url: string): void; unfollow(url: string): void }

export type Geo = Carrier & {
  follow(cell: string): void
  unfollow(cell: string): void
  activity(cell: string): Busy
  nick?: string | null
}

// Someone who wrote in a place, and a line of theirs.
export interface Writer {
  who: PlaceKey
  msg: Message
}

// A place's conversation: a channel known by `geo:` and its cell.
const PLACE = 'geo:'

// The chat of everyone near you with Bitchat, over Bluetooth: its id, and what
// anypath's BitchatCarrier calls it.
export const NEAR = 'nearby'

export function isNear(contact: Contact): boolean {
  return contact.channel && contact.id === NEAR
}

export function isPlace(contact: Contact): boolean {
  return contact.channel && contact.id.startsWith(PLACE)
}

// An ntfy topic's conversation: a channel known by its URL.
export function isTopic(contact: Contact): boolean {
  return contact.channel && /^https?:\/\//.test(contact.id)
}

// The network a carrier is on: its own name, or for a linked device's
// carrier (anypath's RemoteCarrier), the one it stands for.
function networkOf(carrier: Carrier): string {
  return (carrier as Carrier & { network?: string }).network ?? carrier.name
}

// Subscribe to several events; returns a function that unsubscribes them all.
function listen(emitter: EventEmitter, handlers: Record<string, (...args: any[]) => void>) {
  for (const [name, fn] of Object.entries(handlers)) emitter.on(name, fn)
  return () => {
    for (const [name, fn] of Object.entries(handlers)) emitter.off(name, fn)
  }
}

// The packet others name a message by: only one that went over LoRa has one.
function packetOf(msg: Message): number | null {
  // One heard on IRC first came over the radio too (`also`).
  if (msg.state === 'received') return msg.packet || null
  return msg.via === 'lora' ? msg.id || null : null
}

// Ours, made the same as the phone's; `seen`: but read already if it is here.
function become(ours: Message, msg: Message, seen: boolean): Message {
  const { unseen } = ours
  for (const key of Object.keys(ours)) if (!(key in msg)) delete (ours as any)[key]
  Object.assign(ours, msg)
  if (seen && unseen === undefined) delete ours.unseen
  return ours
}

function byTime(a: Message, b: Message): number {
  return a.time - b.time
}

// As another device now has it: what it no longer has is gone here too.
function take(ours: Message, msg: Message): void {
  if (msg.reply === undefined) delete ours.reply
  if (msg.reactions === undefined) delete ours.reactions
  if (msg.link === undefined) delete ours.link
  if (msg.key === undefined) delete ours.key
  if (msg.proof === undefined) delete ours.proof
  if (msg.unnamed === undefined) delete ours.unnamed
  // Sent again another way, it goes by another name.
  if (msg.rumor === undefined) delete ours.rumor
  if (msg.origin === undefined) delete ours.origin
  // Read or not here is this device's own to say.
  const { unseen: _unseen, later: _later, ...rest } = msg
  Object.assign(ours, rest)
}

// Whether two contacts have an address in common.
function shares(a: Contact, b: Contact): boolean {
  const both = (x: string[], y: string[]) => x.some((v) => y.includes(v))
  if (a.machine !== null && a.machine.key === b.machine?.key) return true
  const keys = (c: Contact) => [
    ...c.geo.map((g) => g.key),
    ...c.bitchat,
    ...c.far.filter((f) => f.signed).map((f) => f.key ?? '')
  ]
  return (
    both(keys(a), keys(b)) ||
    both(a.nostr, b.nostr) ||
    both(a.ble, b.ble) ||
    both(a.nodes, b.nodes) ||
    both(a.nicks, b.nicks)
  )
}

// A machine on relays that you took out of your contacts: nothing of yours
// goes to it, as over ntfy.
function isGone(contact: Contact): boolean {
  return !contact.saved && machineRelays(contact).length > 0
}

// Why a private message is still `sending`: no private way reaches them, and it
// goes once one does. Named for the first it waited for, as saved and as linked
// devices know it.
const WAITING = 'RELAY_WAIT'
// Failures of one that no way had taken.
const UNSENT = [
  'NOSTR_OFFLINE',
  'RELAY_OFFLINE',
  'RADIO_OFFLINE',
  'NO_NODE',
  'NO_LOCK',
  'BITCHAT_OFFLINE',
  'NOT_NEAR',
  'BUSY',
  'LOG_OFFLINE',
  'NOT_ADDED'
]
// The most a radio message can be, in bytes, as the message box has it.
const RADIO_MOST = 200
// How long our radio may take to say how one went, at most.
const AIRED = 2 * 60_000
// Failures that say only that it couldn't be reached.
const AWAY = ['NOSTR_OFFLINE', 'RELAY_OFFLINE', 'RELAY_CLOSED']
// How long to leave a relay that asked for less.
const BUSY = 60_000
// How long one may say it's busy, or that it doesn't know us.
const REFUSED = 24 * 60 * 60_000

export function isWaiting(msg: Message): boolean {
  return msg.state === 'sending' && msg.reason === WAITING
}

// The ways only the two people talking can read, whatever radio they have. A
// radio message is one too when it's locked to their radio (`sealed`), and
// what's said to everyone near over Bitchat isn't.
export const SEALED: Via[] = ['nostr', 'log', 'ntfy-private', 'bitchat']

// A reply as text (anypath/replies), for where nothing else says what it
// answers.
function written(quoted: Quote): string {
  return prefix(unlinked(quoted.name), unlinked(quoted.text))
}

// The same with only who it answers, not what they said.
function answering(quoted: Quote): string {
  return prefix(unlinked(quoted.name), null)
}

// How a message starts, to quote: of a reply, the answer, not what it quotes
// itself, or every reply to the same person would read alike.
function said(text: string): string {
  return (readReply(text)?.answer ?? text).slice(0, QUOTED)
}

// How the words a reply quotes may read as ekho quotes them. A bridge that
// writes a radio's reactions this way cuts with three dots where we write `…`,
// and may add them with nothing left out.
function quotedAs(words: string): string[] {
  if (!words.endsWith('...')) return [words]
  const whole = words.slice(0, -3)
  return whole === '' ? [words] : [words, whole + '…', whole]
}

// The name both ends know a message by, where they share one: its id on
// Nostr, or its place in a log. A file's comes from the id it was offered under,
// whichever way that went, as long as a Nostr id so that it's carried like one.
function nameOf(msg: Message): string | undefined {
  if (msg.file !== undefined) {
    return b4a.toString(crypto.hash(b4a.from('ekho/file/' + msg.file.id)), 'hex')
  }
  return msg.rumor ?? msg.origin
}

// Whether it can be a message's name: a log's key and an index, or a Nostr id.
export function isName(value: unknown): value is string {
  return typeof value === 'string' && value !== '' && value.length <= 96
}

// What a message says it answers.
function answersOf(name: unknown): { answers?: string } {
  return isName(name) ? { answers: name } : {}
}

// However they were spaced or capitalised, as a machine reads them.
function sameWords(a: string, b: string): boolean {
  const tidy = (text: string) => text.trim().replace(/\s+/g, ' ').toLowerCase()
  return tidy(a) === tidy(b)
}

// What a machine says beside its text: the answers its question takes, and
// what on it this is from.
function besideIn(m: Incoming): { choices?: string[]; source?: string } {
  return {
    ...(m.choices === undefined ? {} : { choices: m.choices }),
    ...(m.source === undefined ? {} : { source: m.source })
  }
}

// Links as a word: what's quoted goes out as ours, and theirs aren't.
function unlinked(text: string): string {
  return parts(text)
    .map((p) => (p.url === null ? p.text : 'link'))
    .join('')
}

// Same as bare-meshtastic: 32 bits, never zero. Used to match acks, not a
// secret.
function randomId(): number {
  return (Math.random() * 0x100000000) >>> 0 || 1
}

// Whether they're known by that nick or node.
function goesBy(contact: Contact, as: string): boolean {
  const name = as.toLowerCase()
  return contact.nodes.includes(name) || contact.nicks.some((n) => n.toLowerCase() === name)
}

// A conversation with them, added to or new, with that log if given.
function mergeLog(contact: Contact, id: string, log: LogKeys | null): void {
  let conversation = contact.conversations.find((c) => c.id === id)
  if (conversation === undefined) {
    conversation = { id, logs: [] }
    contact.conversations.push(conversation)
  }
  if (log !== null && !conversation.logs.some((l) => l.key === log.key)) conversation.logs.push(log)
}

// A received message's proof, as its carrier gave it, kept with the path it
// came over: a folded message may have come both ways.
// An account is only the server's word, so it's kept with which server.
function proofOf(
  m: { proof?: { kind: 'key' | 'server'; key: string } },
  via: Via,
  server: string | null = null
): { proof?: SenderProof } {
  if (m.proof === undefined) return {}
  const proof: SenderProof = { kind: m.proof.kind, key: m.proof.key, via }
  if (m.proof.kind === 'server' && server !== null) proof.server = server
  return { proof }
}

const VOICE = '🎤 voice note'

// A file, in words.
function fileLine(file: SentFile): string {
  if (file.voice !== undefined) return VOICE + ' · ' + lasts(file.voice.ms)
  return '📎 ' + file.name + (file.size > 0 ? ' · ' + size(file.size) : '')
}

// One that came whole in a message, under an id of its own here.
function fileIn(
  m: Incoming,
  id = b4a.toString(crypto.randomBytes(16), 'hex')
): { text?: string; file?: SentFile } {
  if (m.file === undefined) return {}
  const { name, type, data } = m.file
  const called = clean(name && name !== 'file' ? name : unnamed(type ?? undefined))
  // Every sound there is a voice note: what Bitchat's apps play in the chat.
  const ms = type === 'audio/mp4' ? soundLength(data) : null
  const voice = ms === null ? null : readVoice({ ms, shape: '' })
  const file = {
    id,
    name: called,
    size: data.byteLength,
    ...(voice === null ? {} : { voice })
  }
  return { text: fileLine(file), file }
}

// What to call a file whose sender didn't: enough to be opened as what it is.
function unnamed(type: string | undefined): string {
  const [kind, form] = (type ?? '').split('/')
  const ending = { jpeg: 'jpg', mp4: kind === 'audio' ? 'm4a' : 'mp4', plain: 'txt' }[form] ?? form
  return kind === 'image' ? 'photo.' + ending : kind === 'audio' ? 'voice.' + ending : 'file'
}

// The link a message in a log came or went over, as anypath says.
function linkOf(m: { link?: string }): { link?: LinkKind } {
  return m.link === undefined ? {} : { link: m.link as LinkKind }
}

function linked(msg: Message, m: { link?: string }): void {
  Object.assign(msg, linkOf(m))
}

// A login once, whatever the case of its account.
function addLogin(contact: Contact, login: Login): void {
  const server = login.server.toLowerCase()
  const account = login.account.toLowerCase()
  const known = contact.logins.some(
    (l) => l.server === server && l.account.toLowerCase() === account
  )
  if (!known) contact.logins.push({ ...login, server })
}

// The same IRC login, whatever the case of its account.
function sameLogin(a: Mine['irc'], b: Mine['irc']): boolean {
  if (a === null || b === null) return a === b
  return (
    a.server === b.server &&
    a.nick === b.nick &&
    a.account.toLowerCase() === b.account.toLowerCase()
  )
}

function noop() {}

// When a message was written, or came, if its sender's date is well before that.
function cameAt(msg: Message): number {
  return Math.max(msg.time, msg.came ?? 0)
}

// Where a received message is in the order they were taken in.
export function arrivedAt(msg: Message): number {
  return msg.got ?? cameAt(msg)
}

// On a linked device, whether the phone removed one: one without its number
// never got there, and those it hasn't sent are among what it still has.
function wentThere(msg: Message, before: number, still: Set<number>): boolean {
  return cameAt(msg) < before && msg.ref !== undefined && !still.has(msg.ref)
}

// When a message was said: when its sender wrote it, if they said and it
// came in late, else now.
function when(written: number | undefined, now: number): { time: number; late?: true } {
  if (written === undefined || now - written <= LATE) return { time: now }
  return { time: Math.max(0, written), late: true }
}

// Where a message said at `time` goes: after everything said by then, but
// no further up than the last LATE_BACK lines.
function placeOf(thread: Message[], time: number): number {
  const top = Math.max(0, thread.length - LATE_BACK)
  let at = thread.length
  while (at > top && thread[at - 1].time > time) at--
  return at
}

// The last message both linked devices know, by its id: the last one the
// phone numbered. Null if none is.
export function lastKnown(thread: Message[]): number | null {
  for (let i = thread.length - 1; i >= 0; i--) if (thread[i].ref !== undefined) return thread[i].id
  return null
}

// With no way to someone up, where a message fails and says why: the route,
// if it's a way to them at all, else one that is, an open one first: a
// private one only for someone with no other.
function wayOr(contact: Contact, route: Via): Via {
  const ways = contact.channel ? [] : waysTo(contact)
  return ways.length === 0 || ways.includes(route) ? route : ways[0]
}

// The chats left, as saved. One that doesn't read right counts as left from
// before that was written down (`strays`): never a reason to lose the rest.
function readParted(saved: unknown): Map<string, Parted> {
  if (saved === null || typeof saved !== 'object') return new Map()
  return new Map(
    Object.entries(saved).filter(
      ([, left]) => left && Number.isFinite(left.at) && typeof left.name === 'string'
    )
  )
}

// The earlier of two times, either of them unknown.
function first(a: number | null, b: number | null): number | null {
  return a === null || b === null ? (a ?? b) : Math.min(a, b)
}

function firstOf(channels: RadioChannel[]): RadioChannel | undefined {
  return channels.find((c) => c.index === 0 && c.role !== 0)
}

function idOf({ name, print }: RadioChannel): First {
  return { name: name ?? '', ...(print === undefined ? {} : { print }) }
}

// The first channel's chat goes by its place, and another can be there by the
// time the phone reads this.
function calledOf({ id, name }: Contact): { called?: string } {
  return id === MESH ? { called: name } : {}
}
