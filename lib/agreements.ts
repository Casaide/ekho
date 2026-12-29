import b4a from 'b4a'
import crypto from 'hypercore-crypto'
import { proves } from './trust.ts'
import type Messenger from './messenger.ts'
import type { Contact, DirectState, Message } from './types.ts'
import type { KeyPair } from './nearby.ts'

// Agreeing to connect directly over the internet, sent as data for the app
// (anypath's `Outgoing.data`), never as a chat line.
export const TYPE = 'ekho/direct'

const MAX = 1024
// How far ahead of our clock an `at` may be (it's a time).
const AHEAD = 24 * 60 * 60_000
// How long until something not answered is said again, and until one that
// couldn't be sent is tried again: longer each time, up to an hour.
const AGAIN = 24 * 60 * 60_000
const RETRY = 60_000
// And until it's said again to someone heard from, who can't have had it.
const HEARD = 10 * 60_000
const HOUR = 60 * 60_000

// What one side says: whether they want a direct connection, and once both
// do, the key they answer to there. `at` rises with each change, and `wish`
// is the one where they last changed their mind about wanting to; `seen` is
// the other side's last one taken, and `acked` the last of its own it knows
// was taken, so each knows when something got lost. `by`
// is who says it, by the key the other side knows them by, and the
// connection's key signs that, so nobody can hand over someone else's.
export interface Said {
  on: boolean
  at: number
  wish: number
  seen: number
  acked: number
  by: string
  key: string | null
}

export function say(said: Omit<Said, 'key'>, pair: KeyPair | null): string {
  const key = pair === null ? null : b4a.toString(pair.publicKey, 'hex')
  const sig =
    pair === null
      ? null
      : b4a.toString(crypto.sign(signed(said.by, said.at, key!), pair.secretKey), 'hex')
  const { on, at, wish, seen, acked, by } = said
  return JSON.stringify({ v: 1, on, at, wish, seen, acked, by, key, sig })
}

// As received, at `now`: null unless every field is what it should be, the
// key signed it, and it isn't from the future.
export function hear(body: string, now: number): Said | null {
  if (body.length > MAX) return null
  let s: any
  try {
    s = JSON.parse(body)
  } catch {
    return null
  }
  if (typeof s !== 'object' || s === null || s.v !== 1 || typeof s.on !== 'boolean') return null
  if (![s.at, s.wish, s.seen, s.acked].every(isTime)) return null
  if (s.at > now + AHEAD || !isHex(s.by, 64)) return null
  if (s.key !== null) {
    if (!s.on || !isHex(s.key, 64) || !isHex(s.sig, 128)) return null
    const sig = b4a.from(s.sig, 'hex')
    if (!crypto.verify(signed(s.by, s.at, s.key), sig, b4a.from(s.key, 'hex'))) return null
  }
  return { on: s.on, at: s.at, wish: s.wish, seen: s.seen, acked: s.acked, by: s.by, key: s.key }
}

// The key pair this phone answers to on the internet: its own, from the
// install's seed, apart from the key phones close by know and the one linked
// devices use. A new `generation` is a new key, for once someone who had the
// last one shouldn't find it any more. Contacts keep it, so how it's made
// can't change.
export function linkKeyPair(seed: Uint8Array, generation: number): KeyPair {
  return crypto.keyPair(
    crypto.hash([b4a.from('ekho link key pair'), seed, b4a.from(String(generation))])
  )
}

// Someone to connect to: who they are by the key they're known by, the key
// they answer to, and the key of ours they let in.
export interface Person {
  contact: string
  by: string
  key: string
  pair: KeyPair
}

// How things stand with someone. `asked`: we want to and they haven't said.
// `asks`: they want to and we haven't said. `both`: agreed.
export type Standing = 'off' | 'asked' | 'asks' | 'both'

export function standing(contact: Contact): Standing {
  const { direct } = contact
  if (direct === null) return 'off'
  const theirs = direct.theirs?.on === true
  if (direct.on) return theirs ? 'both' : 'asked'
  return theirs && direct.theirs!.wish > direct.no ? 'asks' : 'off'
}

export interface AgreementsOptions {
  // How often ours was changed for someone who had it, from last run.
  generation?: number
  off?: boolean
}

// Who agreed with us to connect directly, which shows each the other's
// internet address: so both say yes first, and neither gives out the key
// they answer to before. Kept with each contact (`Contact.direct`), and told
// over whatever private way reaches them (Nostr, a conversation's log).
//
// It goes by what's so now: `settle` works out what each contact should have
// heard from us and says it if they haven't, so a change, a restart, a
// message lost and the other side starting over all go one way.
export default class Agreements {
  generation: number
  // Off on a device linked to a phone: the phone agrees and connects.
  off: boolean

  _messenger: Messenger
  _seed: Uint8Array
  _ble: string
  _settling: boolean
  // Who has our key as it is now, by contact: one of them deleted counts as
  // dropped too.
  _holders: Set<string>
  // Said, and not taken by a relay yet: the contact, by how it went.
  _saying: Map<string, string>
  // Those it couldn't be said to: how often, and when to try again.
  _tries: Map<string, { count: number; at: number }>
  // Made once each: they're asked for on every try to connect.
  _pairs: Map<number, KeyPair>

  constructor(messenger: Messenger, seed: Uint8Array, ble: string, opts: AgreementsOptions = {}) {
    this.generation = opts.generation ?? 0
    this.off = opts.off ?? false

    this._messenger = messenger
    this._seed = seed
    this._ble = ble
    this._settling = false
    this._holders = new Set()
    this._saying = new Map()
    this._tries = new Map()
    this._pairs = new Map()

    messenger.on('data', (m: any, contact: any) => {
      if (m.data.type === TYPE) this._onsaid(m, contact)
    })
    messenger.paths.on('sent', (sent: any) => {
      const id = this._saying.get(sent.via + ':' + sent.id)
      if (id === undefined) return
      this._saying.delete(sent.via + ':' + sent.id)
      const direct = messenger.contacts.get(id)?.direct ?? null
      if (sent.state !== 'failed') this._tries.delete(id)
      else if (direct !== null) this._failed(id, direct)
    })
    messenger.on('contacts', () => this.settle())
    // They write, or said yes to talking here: they may have us in their
    // contacts only now, and what was said before that wasn't taken.
    messenger.on('message', (msg: any, contact: any) => {
      if (msg.state === 'received' && !contact.channel) this._heard(contact)
    })
    messenger.on('connected', (key: any) => {
      const contact = messenger.contacts.byNostr(key)
      if (contact !== null) this._heard(contact, 0)
    })
    // A way to them came up.
    messenger.paths.on('update', () => this.settle())
    messenger.on('direct', (contact: any, on: any) => this.set(contact, on))
    this.settle()
  }

  // Ours to say: yes, or no, which for someone who asks is not now.
  set(contact: Contact, on: boolean): void {
    if (on && !contact.saved) return
    const direct = (contact.direct ??= fresh())
    direct.on = on
    // A new wish doesn't wait for an old one's next try.
    this._tries.delete(contact.id)
    if (!on && direct.theirs !== null) direct.no = direct.theirs.wish
    this._messenger.emit('contacts')
  }

  // A device of its own again: what the phone agreed to isn't this one's.
  own(): void {
    for (const contact of this._messenger.contacts.all()) contact.direct = null
    this._holders.clear()
    this._tries.clear()
    // Those it agreed with before may have the last key still.
    this.generation++
    this.off = false
  }

  // Everyone agreed with whose key we have.
  people(): Person[] {
    const people: Person[] = []
    if (this.off) return people
    for (const contact of this._messenger.contacts.all()) {
      const { direct } = contact
      if (!contact.saved || direct === null || !direct.on) continue
      const { theirs } = direct
      if (theirs === null || !theirs.on || theirs.key === null || direct.has === null) continue
      const pair = this._pair(direct.has)
      people.push({ contact: contact.id, by: theirs.by, key: theirs.key, pair })
    }
    return people
  }

  // The key we answer to now.
  get pair(): KeyPair {
    return this._pair(this.generation)
  }

  _pair(generation: number): KeyPair {
    const pair = this._pairs.get(generation) ?? linkKeyPair(this._seed, generation)
    this._pairs.set(generation, pair)
    return pair
  }

  settle(): void {
    // What it changes is said with 'contacts', which comes back here.
    if (this._settling || this.off) return
    this._settling = true
    try {
      if (this._settle()) this._messenger.emit('contacts')
    } finally {
      this._settling = false
    }
  }

  _settle(): boolean {
    const contacts = this._messenger.contacts.all().filter((c) => c.direct !== null)
    let changed = false
    // Whoever had our key and shouldn't now: everyone else gets a new one.
    const holders = new Set(this._holders)
    for (const contact of contacts) {
      const direct = contact.direct!
      if (!contact.saved) direct.on = false
      if (direct.said.key === this.generation) holders.add(contact.id)
      if (agreed(direct)) holders.delete(contact.id)
    }
    if (holders.size > 0) this.generation++

    for (const contact of contacts) {
      const direct = contact.direct!
      const key = agreed(direct) ? this.generation : null
      const by = this._by(contact)
      const { said } = direct
      const now = this._messenger.now()
      // Said while the clock was far ahead, and so refused: again, by now.
      const lost = said.at > now + AHEAD && said.at > direct.seen + 1
      if (lost || said.on !== direct.on || said.key !== key || (said.at > 0 && said.by !== by)) {
        // Above the last they took, whatever the clock did since.
        const at = Math.max(now, (lost ? direct.seen : said.at) + 1)
        const wish = said.on === direct.on && !lost ? said.wish : at
        direct.said = { on: direct.on, key, by, at, wish }
        if (key === null) direct.has = null
        direct.sent = 0
        changed = true
      }
      if (this._due(contact) && this._say(contact)) changed = true
    }
    this._holders = new Set(contacts.filter((c) => c.direct!.said.key !== null).map((c) => c.id))
    return changed
  }

  // Owed an answer, not said yet, or not answered for a day. Someone no
  // longer saved hears it once, as their answer isn't taken.
  _due(contact: Contact): boolean {
    const { said, sent, seen, owed } = contact.direct!
    const now = this._messenger.now()
    if ((this._tries.get(contact.id)?.at ?? 0) > now) return false
    if (owed) return true
    if (said.at <= seen) return false
    return sent === 0 || (contact.saved && (sent > now || now - sent > AGAIN))
  }

  _failed(id: string, direct: DirectState): void {
    const count = (this._tries.get(id)?.count ?? 0) + 1
    const wait = Math.min(RETRY * 2 ** (count - 1), HOUR)
    this._tries.set(id, { count, at: this._messenger.now() + wait })
    direct.owed = true
  }

  // Say it again though they had it: after connecting failed for long, they
  // may have started over.
  again(id: string): void {
    const direct = this._messenger.contacts.get(id)?.direct ?? null
    if (direct === null || this._messenger.now() - direct.sent < AGAIN) return
    direct.seen = 0
    this.settle()
  }

  _heard(contact: Contact, wait = HEARD): void {
    const { direct } = contact
    if (direct === null || direct.said.at <= direct.seen) return
    if (this._messenger.now() - direct.sent < wait) return
    direct.owed = true
    this.settle()
  }

  _say(contact: Contact): boolean {
    const direct = contact.direct!
    const { on, at, wish, key } = direct.said
    const by = this._by(contact)
    if (by === null) return false
    const pair = key === null ? null : this._pair(key)
    const body = say({ on, at, wish, seen: direct.theirs?.at ?? 0, acked: direct.seen, by }, pair)
    // Only a way that reaches them now: one that might later could hold it
    // for days.
    const peer = this._messenger.peerOf(contact)
    const { paths } = this._messenger
    const ways = paths.options(peer, { data: true }).filter((o) => o.reach === 'now')
    if (ways.length === 0) return false
    // The next way, after one that didn't take it.
    const way = ways[(this._tries.get(contact.id)?.count ?? 0) % ways.length]
    const sent = paths.send(peer, { text: '', data: { type: TYPE, body } }, { via: way.carrier })
    direct.sent = this._messenger.now()
    direct.owed = false
    if (sent.state === 'failed') this._failed(contact.id, direct)
    else if (sent.state === 'sending') this._saying.set(sent.via + ':' + sent.id, contact.id)
    else this._tries.delete(contact.id)
    return true
  }

  // Which key of ours they know us by: the phone's if we met, else Nostr.
  _by(contact: Contact): string | null {
    if (contact.ble.length > 0) return this._ble
    return contact.nostr.length > 0 ? this._messenger.mine.nostr : null
  }

  // Only from someone saved (the Messenger drops the rest), in their own
  // name, and for someone we met, over a key that proves it's them.
  _onsaid(m: any, contact: Contact): void {
    const said = hear(m.data.body, this._messenger.now())
    if (said === null || this.off) return
    if (contact.ble.length > 0) {
      if (!contact.ble.includes(said.by)) return
    } else if (!contact.nostr.includes(said.by)) return
    if (contact.verified !== null && !proven(contact, m, this._messenger.now())) return

    const direct = (contact.direct ??= fresh())
    const known = direct.theirs?.at ?? 0
    // An answer names the last of ours they took: they have that key now.
    if (said.seen === direct.said.at && direct.seen < said.seen) {
      direct.seen = said.seen
      direct.has = direct.said.key
    }
    // They started over: nothing said yet, but they have our last.
    if (said.at === 0 && known > 0 && said.seen > 0 && said.seen === direct.said.at) {
      direct.theirs = { on: false, at: known, wish: known, by: said.by, key: null }
    } else if (said.at > known) {
      const { on, at, wish, by, key } = said
      direct.theirs = { on, at, wish, by, key }
      // They hear that we have it, with whatever changes for us.
      direct.owed = true
    } else if (said.at === known && (said.seen < direct.said.at || said.acked < said.at)) {
      // Said again, without our last or not knowing we have it: our answer
      // was lost. Not at once, so two phones never go back and forth.
      if (this._messenger.now() - direct.sent > RETRY) direct.owed = true
    }
    this._messenger.emit('contacts')
  }
}

function agreed(direct: DirectState): boolean {
  return direct.on && direct.theirs?.on === true
}

// Whether data for the app came over a path that proves it's them.
export function proven(contact: Contact, m: any, time: number): boolean {
  if (m.proof === undefined) return false
  return proves(contact, { proof: { ...m.proof, via: m.via }, time } as Message)
}

function fresh(): DirectState {
  return {
    on: false,
    no: 0,
    said: { on: false, key: null, by: null, at: 0, wish: 0 },
    sent: 0,
    seen: 0,
    owed: false,
    has: null,
    theirs: null
  }
}

function signed(by: string, at: number, key: string): Uint8Array {
  return crypto.hash([
    b4a.from('ekho direct'),
    b4a.from(by, 'hex'),
    b4a.from(key, 'hex'),
    b4a.from(String(at))
  ])
}

function isTime(value: unknown): boolean {
  return Number.isSafeInteger(value) && (value as number) >= 0
}

function isHex(value: unknown, length: number): boolean {
  return typeof value === 'string' && value.length === length && /^[0-9a-f]+$/.test(value)
}
