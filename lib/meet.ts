import EventEmitter from 'bare-events'
import b4a from 'b4a'
import crypto from 'hypercore-crypto'
// Loads the web globals @noble/curves needs on Bare (TextEncoder), first.
import 'anypath/nostr'
import { schnorr } from '@noble/curves/secp256k1.js'

// What two people swap on meeting: how to reach each other on each path.
export interface Card {
  name: string
  // Meshtastic node ID, like '!a1b2c3d4'.
  node: string | null
  nick: string | null
  // Nostr public key, hex.
  nostr: string | null
  // That key's signature of this meeting's handshake, hex: proof the card's
  // sender holds it, not only claims it.
  nostrSig?: string | null
  // The phone's Bluetooth key, hex: how it's known when close by.
  ble?: string | null
  // Your log in the conversation you start, for them to follow (anypath's
  // LogCarrier): its key and the key its entries are encrypted with, hex.
  log?: { key: string; encryption: string } | null
  // The IRC account they log in with, and on which server: only set when
  // they have one, so a server naming someone else's under their nick
  // shows as a warning.
  irc?: { server: string; account: string; nick?: string } | null
}

export type MeetState = 'opening' | 'comparing' | 'waiting' | 'met' | 'refused' | 'closed'

// 64 words, short and unlike each other when said aloud: three of them are
// 18 bits, so someone in the middle is caught all but once in 262,144.
export const WORDS = [
  'amber',
  'anchor',
  'apple',
  'arrow',
  'aspen',
  'badge',
  'banjo',
  'basil',
  'beach',
  'birch',
  'bison',
  'bloom',
  'brook',
  'cabin',
  'camel',
  'candle',
  'canoe',
  'cedar',
  'cherry',
  'cliff',
  'clover',
  'comet',
  'coral',
  'crane',
  'delta',
  'dune',
  'eagle',
  'ember',
  'fable',
  'falcon',
  'fern',
  'fjord',
  'flame',
  'forest',
  'frost',
  'garnet',
  'glacier',
  'harbor',
  'hazel',
  'heron',
  'honey',
  'island',
  'jasper',
  'juniper',
  'kayak',
  'lagoon',
  'lemon',
  'lily',
  'lotus',
  'maple',
  'meadow',
  'mesa',
  'moss',
  'nectar',
  'orbit',
  'otter',
  'pebble',
  'pine',
  'plum',
  'quartz',
  'raven',
  'river',
  'saffron',
  'walnut'
]

// The most a message may be: a card is far less.
const MAX = 2048

// Three words from the Noise handshake: both ends have the same hash only if
// nobody sits between them, so matching words say the link is theirs.
export function words(handshakeHash: Uint8Array): string[] {
  const digest = crypto.hash([b4a.from('ekho meet words'), handshakeHash])
  return [0, 1, 2].map((i) => WORDS[digest[i] % WORDS.length])
}

// Meeting someone in person, over a Noise stream between two phones next to
// each other (Bluetooth, or a code typed in). Each sends its card at once;
// both people check the three words match and confirm, and only then does
// each get the other's card to save. Either saying they differ ends it.
//
// Events: words (string[]), card (Card) when theirs arrives, to show their
// name, met (Card) once both confirmed, refused, close.
export default class Meeting extends EventEmitter {
  stream: any
  state: MeetState
  words: string[] | null
  // Theirs, once it arrives: shown, not saved, until both confirm.
  card: Card | null

  // The conversation started for this meeting, by its id, if one was.
  log: string | null
  // The identity key their phone proved on the link, if it did: their card
  // must carry the same.
  ble: string | null
  // Whether their card's Nostr key signed this meeting: only then is it
  // theirs, and not just a key they typed onto their card.
  nostrProven: boolean

  _mine: Card
  _nostr: Uint8Array | null
  _yes: boolean
  _theirYes: boolean

  // `nostr`: the secret key for the card's Nostr key, to sign the meeting.
  constructor(
    stream: any,
    card: Card,
    opts: { log?: string | null; ble?: string | null; nostr?: Uint8Array | null } = {}
  ) {
    super()
    this.stream = stream
    this.log = opts.log ?? null
    this.ble = opts.ble ?? null
    this.nostrProven = false
    this.state = 'opening'
    this.words = null
    this.card = null
    this._mine = card
    this._nostr = opts.nostr ?? null
    this._yes = false
    this._theirYes = false

    stream.on('open', () => this._onopen())
    stream.on('data', (data: Uint8Array) => this._ondata(data))
    stream.on('error', () => {})
    stream.on('close', () => this._onclose())
  }

  // You said the words match.
  get confirmed(): boolean {
    return this._yes
  }

  // The words match: say so, and meet once they say so too.
  confirm(): void {
    if (this.state !== 'comparing') return
    this._yes = true
    this.state = 'waiting'
    this._send({ type: 'yes' })
    this._check()
    this.emit('update')
  }

  // The words differ, or the user changed their mind.
  refuse(): void {
    this._send({ type: 'no' })
    this._refused()
  }

  close(): void {
    this.stream.destroy()
  }

  _onopen(): void {
    this.words = words(this.stream.handshakeHash)
    this.state = 'comparing'
    this.emit('words', this.words)
    const signed = nostrMessage(this.stream, true)
    const card =
      this._mine.nostr === null || this._nostr === null
        ? this._mine
        : { ...this._mine, nostrSig: b4a.toString(signNostr(signed, this._nostr), 'hex') }
    this._send({ type: 'card', card })
  }

  _ondata(data: Uint8Array): void {
    if (data.byteLength > MAX) return this.close()
    let msg: any
    try {
      msg = JSON.parse(b4a.toString(data))
    } catch {
      return this.close()
    }
    if (msg?.type === 'card' && this.card === null && isCard(msg.card)) {
      if (this.ble !== null && msg.card.ble !== this.ble) return this.close()
      this.card = msg.card
      // Never our own key: that would be our card sent back to us.
      this.nostrProven =
        msg.card.nostr !== this._mine.nostr &&
        provesNostr(msg.card, nostrMessage(this.stream, false))
      this.emit('card', this.card)
    } else if (msg?.type === 'yes') {
      this._theirYes = true
    } else if (msg?.type === 'no') {
      return this._refused()
    } else {
      return this.close()
    }
    this._check()
  }

  _check(): void {
    if (!this._yes || !this._theirYes || this.card === null || this.state === 'met') return
    this.state = 'met'
    this.emit('met', this.card)
  }

  _refused(): void {
    if (this.state === 'refused' || this.state === 'met') return
    this.state = 'refused'
    this.emit('refused')
    // Ended, not destroyed, so the no reaches them first.
    this.stream.end()
  }

  _onclose(): void {
    if (this.state !== 'met' && this.state !== 'refused') this.state = 'closed'
    this.emit('close')
  }

  _send(msg: object): void {
    if (!this.stream.destroyed) this.stream.write(b4a.from(JSON.stringify(msg)))
  }
}

// What a card's Nostr key signs: this meeting's handshake and which side
// of it signs, under ekho's own name, so the signature means nothing
// anywhere else and can't be sent back as the other side's.
function nostrMessage(
  stream: { handshakeHash: Uint8Array; isInitiator: boolean },
  mine: boolean
): Uint8Array {
  const initiator = mine ? stream.isInitiator : !stream.isInitiator
  return crypto.hash([
    b4a.from('ekho meet nostr'),
    b4a.from([initiator ? 1 : 0]),
    stream.handshakeHash
  ])
}

function signNostr(message: Uint8Array, secret: Uint8Array): Uint8Array {
  return schnorr.sign(message, secret, crypto.randomBytes(32))
}

function provesNostr(card: Card, message: Uint8Array): boolean {
  if (card.nostr === null || typeof card.nostrSig !== 'string') return false
  try {
    return schnorr.verify(b4a.from(card.nostrSig, 'hex'), message, b4a.from(card.nostr, 'hex'))
  } catch {
    return false
  }
}

function isCard(card: any): card is Card {
  return (
    typeof card === 'object' &&
    card !== null &&
    typeof card.name === 'string' &&
    card.name.length > 0 &&
    card.name.length <= 64 &&
    (card.node === null || (typeof card.node === 'string' && /^![0-9a-f]{8}$/.test(card.node))) &&
    (card.nick === null || (typeof card.nick === 'string' && /^[^\s]{1,30}$/.test(card.nick))) &&
    (card.nostr === null ||
      (typeof card.nostr === 'string' && /^[0-9a-f]{64}$/.test(card.nostr))) &&
    (card.ble === undefined || card.ble === null || isKey(card.ble)) &&
    (card.nostrSig === undefined ||
      card.nostrSig === null ||
      (typeof card.nostrSig === 'string' && /^[0-9a-f]{128}$/.test(card.nostrSig))) &&
    (card.log === undefined ||
      card.log === null ||
      (typeof card.log === 'object' && isKey(card.log.key) && isKey(card.log.encryption))) &&
    (card.irc === undefined || card.irc === null || isLogin(card.irc)) &&
    (card.node !== null || card.nick !== null || card.nostr !== null || isKey(card.ble))
  )
}

// Shown as text, so only what a host and a nick can be: no control or
// direction characters.
function isLogin(irc: any): boolean {
  return (
    typeof irc === 'object' &&
    typeof irc.server === 'string' &&
    /^[A-Za-z0-9.-]{1,253}$/.test(irc.server) &&
    isNick(irc.account) &&
    (irc.nick === undefined || isNick(irc.nick))
  )
}

function isNick(value: unknown): boolean {
  return typeof value === 'string' && /^[A-Za-z0-9[\]\\`_^{|}-]{1,30}$/.test(value)
}

function isKey(value: unknown): boolean {
  return typeof value === 'string' && /^[0-9a-f]{64}$/.test(value)
}
