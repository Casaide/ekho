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
// How long until something not answered is said again.
const AGAIN = 24 * 60 * 60_000

// What one side says: whether they want a direct connection, and once both
// do, the key they answer to there. `at` rises with each change; `seen` is
// the other side's last one taken, so each knows when to say it again. `by`
// is who says it, by the key the other side knows them by, and the
// connection's key signs that, so nobody can hand over someone else's.
export interface Said {
  on: boolean
  at: number
  seen: number
  by: string
  key: string | null
}

export function say(said: Omit<Said, 'key'>, pair: KeyPair | null): string {
  const key = pair === null ? null : b4a.toString(pair.publicKey, 'hex')
  const sig =
    pair === null
      ? null
      : b4a.toString(crypto.sign(signed(said.by, said.at, key!), pair.secretKey), 'hex')
  const { on, at, seen, by } = said
  return JSON.stringify({ v: 1, on, at, seen, by, key, sig })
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
  if (!isTime(s.at) || !isTime(s.seen) || s.at > now + AHEAD || !isHex(s.by, 64)) return null
  if (s.key !== null) {
    if (!s.on || !isHex(s.key, 64) || !isHex(s.sig, 128)) return null
    const sig = b4a.from(s.sig, 'hex')
    if (!crypto.verify(signed(s.by, s.at, s.key), sig, b4a.from(s.key, 'hex'))) return null
  }
  return { on: s.on, at: s.at, seen: s.seen, by: s.by, key: s.key }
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
  // How they know us: the same two on both sides, for settling which of two
  // connections stays.
  as: string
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
  return theirs && direct.theirs!.at > direct.no ? 'asks' : 'off'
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
    this._pairs = new Map()

    messenger.on('data', (m: any, contact: any) => {
      if (m.data.type === TYPE) this._onsaid(m, contact)
    })
    messenger.paths.on('sent', (sent: any) => {
      const id = this._saying.get(sent.via + ':' + sent.id)
      if (id === undefined) return
      this._saying.delete(sent.via + ':' + sent.id)
      const direct = messenger.contacts.get(id)?.direct ?? null
      // Said again once a way to them comes up.
      if (direct !== null && sent.state === 'failed') direct.sent = 0
    })
    messenger.on('contacts', () => this.settle())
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
    if (!on && direct.theirs !== null) direct.no = direct.theirs.at
    this._messenger.emit('contacts')
  }

  // A device of its own again: what the phone agreed to isn't this one's.
  own(): void {
    for (const contact of this._messenger.contacts.all()) contact.direct = null
    this._holders.clear()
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
      const as = this._by(contact)
      if (as === null) continue
      const pair = this._pair(direct.has)
      people.push({ contact: contact.id, by: theirs.by, as, key: theirs.key, pair })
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
      if (direct.said.on !== direct.on || direct.said.key !== key) {
        // Above the last, whatever the clock did since.
        const at = Math.max(this._messenger.now(), direct.said.at + 1)
        direct.said = { on: direct.on, key, at }
        if (key === null) direct.has = null
        direct.sent = 0
        changed = true
      }
      if (this._due(direct) && this._say(contact)) changed = true
    }
    this._holders = new Set(contacts.filter((c) => c.direct!.said.key !== null).map((c) => c.id))
    return changed
  }

  // Not said yet, or not answered for a day.
  _due({ said, sent, seen }: DirectState): boolean {
    return said.at > seen && (sent === 0 || this._messenger.now() - sent > AGAIN)
  }

  // Say it again though they had it: after connecting failed for long, they
  // may have started over.
  again(id: string): void {
    const direct = this._messenger.contacts.get(id)?.direct ?? null
    if (direct === null || this._messenger.now() - direct.sent < AGAIN) return
    direct.seen = 0
    this.settle()
  }

  _say(contact: Contact): boolean {
    const by = this._by(contact)
    if (by === null) return false
    const direct = contact.direct!
    const { on, at, key } = direct.said
    const pair = key === null ? null : this._pair(key)
    const body = say({ on, at, seen: direct.theirs?.at ?? 0, by }, pair)
    // Only a way that reaches them now: one that might later could hold it
    // for days.
    const peer = this._messenger.peerOf(contact)
    const { paths } = this._messenger
    const way = paths.options(peer, { data: true }).find((o) => o.reach === 'now')
    if (way === undefined) return false
    const sent = paths.send(peer, { text: '', data: { type: TYPE, body } }, { via: way.carrier })
    if (sent.state === 'failed') return false
    if (sent.state === 'sending') this._saying.set(sent.via + ':' + sent.id, contact.id)
    direct.sent = this._messenger.now()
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
      direct.theirs = { on: false, at: known, by: said.by, key: null }
      this.settle()
    } else if (said.at > known) {
      const { on, at, by, key } = said
      direct.theirs = { on, at, by, key }
      // They know what we last said only if this says so; either way they
      // hear that we have theirs. The same said twice isn't answered, so
      // two phones never go back and forth.
      if (said.seen < direct.said.at) direct.seen = Math.min(direct.seen, said.seen)
      const before = direct.said.at
      this.settle()
      if (direct.said.at === before) this._say(contact)
    }
    this._messenger.emit('contacts')
  }
}

function agreed(direct: DirectState): boolean {
  return direct.on && direct.theirs?.on === true
}

function proven(contact: Contact, m: any, time: number): boolean {
  if (m.proof === undefined) return false
  return proves(contact, { proof: { ...m.proof, via: m.via }, time } as Message)
}

function fresh(): DirectState {
  return {
    on: false,
    no: 0,
    said: { on: false, key: null, at: 0 },
    sent: 0,
    seen: 0,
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
