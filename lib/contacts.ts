import type {
  AddedState,
  Kept,
  Contact,
  ContactLog,
  DirectState,
  Far,
  Login,
  MachineAddress,
  Notify,
  OnlyRelay,
  ReadsState,
  PlaceKey,
  Proof,
  Via
} from './types.ts'
import { MOST_RELAYS } from 'anypath/ways'
import { isPublicKey } from './public-key.ts'
import { relay } from './setup.ts'

// People, not addresses. An entry holds every Meshtastic node ID
// ('!e2f4a910'), IRC nick, Nostr key and phone Bluetooth key (hex) known to belong to one person, whether or not
// they run ekho, plus an optional alias the user gave them. Everyone with a
// conversation has one; only those the user saved are their contacts. Links
// are the user's own: local and unsigned.
export default class Contacts {
  _byId: Map<string, Contact>
  _byNode: Map<string, Contact>
  _byNick: Map<string, Contact>
  _byNostr: Map<string, Contact>
  _byBle: Map<string, Contact>
  _byLog: Map<string, Contact>
  _byMachine: Map<string, Contact>
  _byGeo: Map<string, Contact>
  _byBitchat: Map<string, Contact>
  _byFar: Map<string, Contact>

  constructor(entries: ContactEntry[] = []) {
    this._byId = new Map()
    this._byNode = new Map()
    this._byNick = new Map()
    this._byNostr = new Map()
    this._byBle = new Map()
    this._byLog = new Map()
    this._byMachine = new Map()
    this._byGeo = new Map()
    this._byBitchat = new Map()
    this._byFar = new Map()

    for (const entry of entries) this.add(entry)
  }

  add(entry: ContactEntry): Contact {
    const nodes = entry.nodes ?? (entry.node ? [entry.node] : [])
    const nicks = entry.nicks ?? (entry.nick ? [entry.nick] : [])
    const nostr = Array.isArray(entry.nostr) ? entry.nostr : entry.nostr ? [entry.nostr] : []
    const ble = entry.ble ?? []
    const geo = entry.geo ?? []
    const bitchat = entry.bitchat ?? []
    const far = Array.isArray(entry.far) ? entry.far.filter(isFar) : []
    const channel = entry.channel ?? false
    const farKey = far[0]?.key ?? undefined
    const conversations = entry.conversations ?? []
    const machine = isMachine(entry.machine) ? entry.machine : null
    const fleet = isFleet(entry.fleet) ? entry.fleet : null
    // A machine has one name, and it's yours to change: one saved as an alias
    // before that, or by an older linked device, is that name.
    const alias = entry.alias ?? null
    const renamed = machine === null ? null : alias

    const contact: Contact = {
      id:
        entry.id ??
        this._free(
          fleet !== null
            ? 'fleet:' + fleet
            : machine === null
              ? (nodes[0] ??
                (bitchat.length > 0 && nicks.length + nostr.length + ble.length + geo.length === 0
                  ? 'mesh:' + bitchat[0]
                  : idOf(nicks[0], nostr[0] ?? farKey, ble[0], geo[0], channel)))
              : 'machine:' + machine.key
        ),
      name:
        renamed ??
        entry.name ??
        nodes[0] ??
        nicks[0] ??
        geo[0]?.name ??
        npubish(nostr[0] ?? ble[0] ?? bitchat[0] ?? farKey ?? machine?.key ?? fleet),
      alias: renamed === null ? alias : null,
      nodes,
      nicks,
      nostr,
      geo,
      bitchat,
      far,
      ble,
      conversations,
      channel,
      places: entry.places ?? [],
      placeNames: entry.placeNames ?? {},
      saved: entry.saved ?? false,
      savedAt: typeof entry.savedAt === 'number' ? entry.savedAt : null,
      room: entry.room ?? null,
      verified: entry.verified ?? null,
      proofs: entry.proofs ?? [],
      logins: entry.logins ?? [],
      seqs: entry.seqs ?? {},
      told: entry.told ?? 0,
      direct: isDirect(entry.direct) ? entry.direct : null,
      onlyRelay: isOnlyRelay(entry.onlyRelay) ? entry.onlyRelay : null,
      added: Array.isArray(entry.added) ? entry.added.filter(isAdded) : [],
      open: Array.isArray(entry.open) ? entry.open.filter(isText) : [],
      shown: entry.shown !== false,
      reads: isReads(entry.reads) ? entry.reads : null,
      machine,
      pictures: isUrl(entry.pictures) ? entry.pictures : null,
      fleet,
      notify: isNotify(entry.notify) ? entry.notify : null,
      kept: entry.kept === 'month' || entry.kept === 'all' ? entry.kept : null,
      answered: entry.answered === true
    }

    this._byId.set(contact.id, contact)
    this._index(contact)

    return contact
  }

  // Add a node, a nick or a Nostr key to a contact. Joining two contacts that turn out to
  // be one person is the Messenger's job, as it owns their threads.
  link(contact: Contact, address: Address): Contact {
    const {
      node = null,
      nick = null,
      nostr = null,
      ble = null,
      geo = null,
      bitchat = null
    } = address
    if (node && !contact.nodes.includes(node)) contact.nodes.push(node)
    if (nick && !contact.nicks.some((n) => same(n, nick))) contact.nicks.push(nick)
    if (nostr && !contact.nostr.includes(nostr)) contact.nostr.push(nostr)
    if (ble && !contact.ble.includes(ble)) contact.ble.push(ble)
    if (geo && !contact.geo.some((g) => g.key === geo.key)) contact.geo.push(geo)
    if (bitchat && !contact.bitchat.includes(bitchat)) contact.bitchat.push(bitchat)
    this._index(contact)
    return contact
  }

  // What a phone of theirs with Bitchat and ours told each other: by its key on
  // the mesh, or by the Nostr key alone (`by` null) where that's all we know.
  setFar(contact: Contact, by: string | null, said: Partial<Omit<Far, 'by'>>): void {
    const { key = null } = said
    // Known by the key alone until now.
    const alone = key === null ? undefined : contact.far.find((f) => f.key === key)
    if (by === null && alone !== undefined) by = alone.by
    let far = contact.far.find((f) => f.by === by && (by !== null || f.key === key))
    if (far === undefined) {
      contact.far.push((far = { by, key: null, signed: false, told: null, at: 0 }))
    }
    const was = far.key
    Object.assign(far, said)
    if (alone !== undefined && alone !== far && alone.by === null) {
      far.told ??= alone.told
      contact.far = contact.far.filter((f) => f !== alone)
    }
    if (was !== null && !contact.far.some((f) => f.key === was)) {
      if (this._byFar.get(was) === contact) this._byFar.delete(was)
    }
    this._index(contact)
  }

  // Take a Nostr key off a contact: messages from it start someone new.
  forget(contact: Contact, { nostr }: { nostr: string }): void {
    contact.nostr = contact.nostr.filter((k) => k !== nostr)
    if (this._byNostr.get(nostr) === contact) this._byNostr.delete(nostr)
  }

  // Take a radio or an IRC nick off a contact: it's nobody's again.
  forgetAddress(contact: Contact, address: Named): void {
    if ('node' in address) {
      const { node } = address
      contact.nodes = contact.nodes.filter((n) => n !== node)
      if (this._byNode.get(node) === contact) this._byNode.delete(node)
      return
    }
    const { nick } = address
    contact.nicks = contact.nicks.filter((n) => !same(n, nick))
    if (this._byNick.get(nick.toLowerCase()) === contact) this._byNick.delete(nick.toLowerCase())
  }

  // Take someone's key in a place off a contact: it's nobody's again.
  forgetPlace(contact: Contact, key: string): void {
    contact.geo = contact.geo.filter((g) => g.key !== key)
    if (this._byGeo.get(key) === contact) this._byGeo.delete(key)
  }

  remove(contact: Contact): void {
    this._byId.delete(contact.id)
    for (const node of contact.nodes) {
      if (this._byNode.get(node) === contact) this._byNode.delete(node)
    }
    for (const nick of contact.nicks) {
      if (this._byNick.get(nick.toLowerCase()) === contact) this._byNick.delete(nick.toLowerCase())
    }
    for (const key of contact.nostr) {
      if (this._byNostr.get(key) === contact) this._byNostr.delete(key)
    }
    for (const key of contact.ble) {
      if (this._byBle.get(key) === contact) this._byBle.delete(key)
    }
    for (const { key } of contact.geo) {
      if (this._byGeo.get(key) === contact) this._byGeo.delete(key)
    }
    for (const key of contact.bitchat) {
      if (this._byBitchat.get(key) === contact) this._byBitchat.delete(key)
    }
    for (const { key } of contact.far) {
      if (key !== null && this._byFar.get(key) === contact) this._byFar.delete(key)
    }
    for (const { id } of contact.conversations) {
      if (this._byLog.get(id) === contact) this._byLog.delete(id)
    }
    const key = contact.machine?.key
    if (key !== undefined && this._byMachine.get(key) === contact) this._byMachine.delete(key)
  }

  get(id: string): Contact | null {
    return this._byId.get(id) ?? null
  }

  byNode(node: string): Contact | null {
    return this._byNode.get(node) ?? null
  }

  byNick(nick: string): Contact | null {
    return this._byNick.get(nick.toLowerCase()) ?? null
  }

  byNostr(key: string): Contact | null {
    return this._byNostr.get(key) ?? null
  }

  byBle(key: string): Contact | null {
    return this._byBle.get(key) ?? null
  }

  // Who the user said has that key in a Bitchat place.
  byGeo(key: string): Contact | null {
    return this._byGeo.get(key) ?? null
  }

  // Whoever has that key on Bitchat's Bluetooth mesh.
  byBitchat(key: string): Contact | null {
    return this._byBitchat.get(key) ?? null
  }

  // Whoever reads that Nostr key with Bitchat.
  byFar(key: string): Contact | null {
    return this._byFar.get(key) ?? null
  }

  // Whoever your conversation with that id is.
  byLog(id: string): Contact | null {
    return this._byLog.get(id) ?? null
  }

  // The machine whose messages that key signs.
  byMachine(key: string): Contact | null {
    return this._byMachine.get(key) ?? null
  }

  // The contact someone seen is, by any of their nodes or nicks.
  of(person: Seen): Contact | null {
    for (const node of person.nodes) {
      const contact = this.byNode(node.id)
      if (contact !== null) return contact
    }
    for (const nick of person.nicks) {
      const contact = this.byNick(nick.nick)
      if (contact !== null) return contact
    }
    return null
  }

  all(): Contact[] {
    return [...this._byId.values()]
  }

  toJSON(): Contact[] {
    return this.all()
  }

  // An id nobody has: a key someone stopped using names someone new, not
  // the contact first known by it.
  _free(id: string): string {
    let free = id
    for (let i = 2; this._byId.has(free); i++) free = id + '~' + i
    return free
  }

  _index(contact: Contact): void {
    for (const node of contact.nodes) this._byNode.set(node, contact)
    for (const nick of contact.nicks) this._byNick.set(nick.toLowerCase(), contact)
    for (const key of contact.nostr) this._byNostr.set(key, contact)
    for (const key of contact.ble) this._byBle.set(key, contact)
    for (const { key } of contact.geo) this._byGeo.set(key, contact)
    for (const key of contact.bitchat) this._byBitchat.set(key, contact)
    for (const { key } of contact.far) if (key !== null) this._byFar.set(key, contact)
    for (const { id } of contact.conversations) this._byLog.set(id, contact)
    if (contact.machine !== null) this._byMachine.set(contact.machine.key, contact)
  }
}

// A radio or an IRC nick: what others can see of someone.
export type Named = { node: string } | { nick: string }

export interface Address {
  node?: string | null
  nick?: string | null
  // A Nostr public key, as hex.
  nostr?: string | null
  // A phone's Bluetooth key, as hex.
  ble?: string | null
  geo?: PlaceKey | null
  // A key on Bitchat's Bluetooth mesh, as hex.
  bitchat?: string | null
}

// What `add` takes: a saved contact, or a new one with one node and nick.
export interface ContactEntry extends Omit<Address, 'nostr' | 'ble' | 'geo' | 'bitchat'> {
  id?: string
  name?: string | null
  alias?: string | null
  nodes?: string[]
  nicks?: string[]
  // One key, or a saved contact's list; saved before Nostr, none.
  nostr?: string | string[] | null
  // Saved before Bluetooth, none.
  ble?: string[]
  // Saved before people in places could be opened, none.
  geo?: PlaceKey[]
  // Saved before Bitchat's Bluetooth mesh, none.
  bitchat?: string[]
  far?: Far[]
  conversations?: ContactLog[]
  channel?: boolean
  // Saved before places were linked, none.
  places?: string[]
  placeNames?: Record<string, string>
  saved?: boolean
  savedAt?: number | null
  room?: string | null
  // Saved before proofs, none: see `migrate`.
  verified?: number | null
  proofs?: Proof[]
  logins?: Login[]
  seqs?: Record<string, number>
  told?: number
  direct?: DirectState | null
  onlyRelay?: OnlyRelay | null
  added?: AddedState[]
  open?: string[]
  shown?: boolean
  reads?: ReadsState | null
  machine?: MachineAddress | null
  pictures?: string | null
  fleet?: string | null
  notify?: Notify | null
  kept?: Kept | null
  answered?: boolean
}

// Someone seen, as far as matching them to a contact goes.
export interface Seen {
  nodes: { id: string }[]
  nicks: { nick: string }[]
}

// The name to show: the user's alias, else the name the network gave.
export function displayName(contact: Contact): string {
  if (contact.alias !== null) return contact.alias
  // Everyone close by with Bitchat, and the radio's own public channel, have no
  // name of their own.
  if (contact.id === 'nearby') return 'Everyone close by'
  return contact.id === 'mesh' && contact.name === 'mesh' ? 'In radio range' : contact.name
}

// What else they go by, beside the name shown and `but`, each with where, and
// the private ways to them, which have no name.
export function otherNames(contact: Contact, but: string | null = null): string[] {
  const names = contact.nicks.filter((nick) => nick !== but).map((nick) => nick + ' on irc')
  for (const node of contact.nodes) names.push(node + ' on the radio')
  for (const place of contact.geo) {
    if (place.name !== but) names.push(place.name + ' in bitchat #' + place.cell)
  }
  if (contact.alias !== null && contact.alias !== contact.name && contact.name !== but) {
    if (!contact.nicks.includes(contact.name)) names.unshift(contact.name)
  }
  if (contact.nostr.length > 0) names.push('nostr')
  if (contact.conversations.length > 0) names.push('bluetooth')
  if (farKeys(contact).length > 0) names.push('bitchat')
  else if (contact.bitchat.length > 0) names.push('bitchat, close by')
  return names
}

// How you know them, in words, or null for a stranger. Someone met in person
// is known though you took them off your contacts.
export function knownFrom(contact: Contact): string | null {
  if (contact.saved) return 'in your contacts'
  if (contact.verified !== null) return 'who you met in person'
  return contact.room === null ? null : 'in ' + contact.room + ' with you'
}

// Whether they have a private way to be written to, which a radio goes before
// while ours hears others.
export function hasPrivateWay(contact: Contact): boolean {
  const { nostr, conversations, bitchat } = contact
  return nostr.length + conversations.length + bitchat.length + farKeys(contact).length > 0
}

export function isPerson(contact: Contact): boolean {
  return !contact.channel && contact.machine === null && contact.fleet === null
}

// Whether a radio or a nick can be taken off someone: only while there's
// another way to write to them, as their chat stays theirs.
export function canTakeOff(contact: Contact): boolean {
  if (!isPerson(contact)) return false
  return contact.nodes.length + contact.nicks.length > 1 || hasPrivateWay(contact)
}

// A contact's id from a nick or, for someone known only on Nostr or by
// their phone, a key.
function idOf(
  nick: string | undefined,
  key: string | undefined,
  ble: string | undefined,
  geo: PlaceKey | undefined,
  channel: boolean
): string {
  if (nick === undefined && geo !== undefined) return 'bitchat:' + geo.key
  if (nick === undefined) return key === undefined ? 'ble:' + ble : 'nostr:' + key
  return channel ? nick : 'irc:' + nick.toLowerCase()
}

// A contact as saved before ekho kept proofs. A phone key only ever came
// from meeting in person, so that contact was met, on an unknown date, and
// their phones' keys and their devices' logs prove their messages. Their
// Nostr keys don't: one may have been typed in.
export function migrate(entry: ContactEntry): ContactEntry {
  if (entry.verified !== undefined || entry.ble === undefined || entry.ble.length === 0) {
    return entry
  }
  const proofs: Proof[] = entry.ble.map((key) => ({ path: 'ble', key, how: 'met', since: 0 }))
  for (const { logs } of entry.conversations ?? []) {
    for (const { key } of logs) proofs.push({ path: 'log', key, how: 'met', since: 0 })
  }
  return { ...entry, verified: 0, proofs }
}

export function isNotify(value: unknown): value is Notify {
  return value === 'all' || value === 'names' || value === 'none'
}

// As saved, or from a phone's feed: one that isn't what it should be is as
// if neither ever wanted to.
function isDirect(d: any): d is DirectState {
  const time = (v: unknown) => Number.isSafeInteger(v)
  const key = (v: unknown) => typeof v === 'string' && /^[0-9a-f]{64}$/.test(v)
  if (typeof d !== 'object' || d === null || typeof d.on !== 'boolean') return false
  if (![d.no, d.sent, d.seen, d.said?.at, d.said?.wish].every(time)) return false
  if (typeof d.owed !== 'boolean' || typeof d.said.on !== 'boolean') return false
  if (d.said.by !== null && !key(d.said.by)) return false
  if (![d.has, d.said.key].every((v) => v === null || time(v))) return false
  const t = d.theirs
  if (t === null) return true
  if (typeof t !== 'object' || typeof t.on !== 'boolean') return false
  return time(t.at) && time(t.wish) && key(t.by) && (t.key === null || key(t.key))
}

// The same, for keeping to one relay.
function isOnlyRelay(o: any): o is OnlyRelay {
  const time = (v: unknown) => Number.isSafeInteger(v)
  const side = (s: any) =>
    typeof s === 'object' &&
    s !== null &&
    typeof s.on === 'boolean' &&
    (s.on ? typeof s.url === 'string' : s.url === null)
  if (!side(o) || !side(o.said)) return false
  if (![o.no, o.sent, o.seen, o.said.at].every(time)) return false
  if (![o.key, o.was].every((v) => v === null || typeof v === 'string')) return false
  if (![o.doubt, o.owed, o.said.here].every((v) => typeof v === 'boolean')) return false
  const left = (l: any) => typeof l?.key === 'string' && time(l.at) && time(l.seen)
  if (!Array.isArray(o.left) || !o.left.every(left)) return false
  if (typeof o.others !== 'object' || o.others === null) return false
  if (!Object.values(o.others).every(time)) return false
  const t = o.theirs
  return t === null || (side(t) && typeof t.here === 'boolean' && time(t.at) && time(t.written))
}

// The one relay your messages to each other go through, once you both said
// yes and each heard the other through it; null for every one.
export function onlyRelay(contact: Contact): string | null {
  const { onlyRelay: state } = contact
  if (state === null || !state.on || state.doubt) return null
  if (contact.nostr.length === 0 || contact.nostr[0] !== state.key) return null
  const { url, said, seen, theirs } = state
  // What they said came through it, and so did what we said.
  const heard = theirs !== null && theirs.on && theirs.here && theirs.url === url
  return heard && said.here && said.url === url && seen === said.at ? url : null
}

// As saved, or from a phone's feed.
function isReads(r: any): r is ReadsState {
  if (typeof r !== 'object' || r === null) return false
  const { theirs, said, last } = r
  const choice = (c: any) => typeof c?.on === 'boolean' && Number.isSafeInteger(c.at)
  if (r.mine !== undefined && !choice(r.mine)) return false
  return (
    (theirs === null || choice(theirs)) &&
    Number.isSafeInteger(said) &&
    (last === null || isText(last))
  )
}

// As saved, or from a phone's feed.
function isAdded(a: any): a is AddedState {
  if (typeof a !== 'object' || a === null) return false
  if (typeof a.key !== 'string' || !/^[0-9a-f]{64}$/.test(a.key)) return false
  return (
    Number.isSafeInteger(a.at) &&
    Number.isSafeInteger(a.sent) &&
    (a.theirs === null || Number.isSafeInteger(a.theirs))
  )
}

// Whether they haven't added yours for that Nostr key, so what's sent there
// wouldn't reach them. In a private channel where they see who you are, they
// take it all the same.
export function isAskedAt({ added, room, shown }: Contact, key: string): boolean {
  if (room !== null && shown) return false
  return added.some((a) => a.key === key && a.theirs === null)
}

// Whether that's so for every one they have: over Nostr, what's for them waits
// until they add you.
export function isAsked(contact: Contact): boolean {
  return contact.nostr.length > 0 && openKeys(contact).length === 0
}

const isUrl = (value: any): value is string => typeof value === 'string' && relay(value) === value

const isText = (value: unknown) => typeof value === 'string'

// As saved, or from a phone's feed: one that isn't an address is dropped.
export function isMachine(m: any): m is MachineAddress {
  if (typeof m !== 'object' || m === null) return false
  if (!isPublicKey(m.key)) return false
  if (m.relays !== undefined) {
    const { relays } = m
    if (!Array.isArray(relays) || relays.length === 0 || relays.length > MOST_RELAYS) return false
    return m.inbox === undefined && relays.every((r) => typeof r === 'string' && relay(r) === r)
  }
  if (!/^https?:\/\/[^/]/.test(m.inbox)) return false
  try {
    new URL(m.inbox)
    return true
  } catch {
    return false
  }
}

// As saved, or from a phone's feed.
function isFar(f: any): f is Far {
  const key = (v: unknown) => typeof v === 'string' && /^[0-9a-f]{64}$/.test(v)
  if (typeof f !== 'object' || f === null || typeof f.signed !== 'boolean') return false
  if (!Number.isFinite(f.at) || (f.by === null && f.key === null)) return false
  return [f.by, f.key, f.told].every((v) => v === null || key(v))
}

// The key of a room's Master Control, hex: any 32 bytes, as it's on another
// curve than a Nostr key.
export function isFleet(key: unknown): key is string {
  return typeof key === 'string' && /^[0-9a-f]{64}$/.test(key)
}

// Of those, the ones that take what's sent to them.
export function openKeys(contact: Contact): string[] {
  return nostrKeys(contact).filter((key) => !isAskedAt(contact, key))
}

// A key, short enough to read as a name until they're given one.
function npubish(key: string): string {
  return key.slice(0, 8) + '…'
}

function same(a: string, b: string): boolean {
  return a.toLowerCase() === b.toLowerCase()
}

// Someone known from Bitchat places and nowhere else: there's no writing to
// them alone, only in the place.
export function onlyInPlaces(contact: Contact): boolean {
  return !contact.channel && contact.geo.length > 0 && waysTo(contact).length === 0
}

// Someone known from one place and nowhere else, whom you neither saved nor
// named: they go by the name they use there now, which can change.
export function isPassing(contact: Contact): boolean {
  return (
    onlyInPlaces(contact) && contact.geo.length === 1 && !contact.saved && contact.alias === null
  )
}

// Someone met on Bitchat's Bluetooth mesh and known no other way, whom you
// neither saved nor named: they go by what they call themselves there now.
export function onlyNear(contact: Contact): boolean {
  const ways = waysTo(contact)
  return ways.length === 1 && ways[0] === 'bitchat' && !contact.saved && contact.alias === null
}

// Someone who only ever wrote from Bitchat over Nostr, and whom you didn't save.
export function onlyFar(contact: Contact): boolean {
  if (contact.channel || contact.saved || contact.far.length === 0) return false
  const { nodes, nicks, nostr, ble, geo, bitchat } = contact
  return nodes.length + nicks.length + nostr.length + ble.length + geo.length + bitchat.length === 0
}

// Every way there is to a person, whether or not it can be used now.
export function waysTo(contact: Contact): Via[] {
  return [
    ...(contact.nodes.length > 0 ? ['lora' as const] : []),
    ...(contact.nicks.length > 0 ? ['irc' as const] : []),
    ...(nostrKeys(contact).length > 0 ? ['nostr' as const] : []),
    ...(contact.conversations.length > 0 ? ['log' as const] : []),
    ...(contact.bitchat.length > 0 ? ['bitchat' as const] : []),
    ...(inboxOf(contact) !== null ? ['ntfy-private' as const] : [])
  ]
}

// The relays a machine reads, and what's sent to it goes to and nowhere else;
// none for one on ntfy, and for people.
export function machineRelays(contact: Contact | null): string[] {
  const machine = contact?.machine ?? null
  return machine !== null && 'relays' in machine ? machine.relays : []
}

// The relays a machine's pictures may come through: `own`, yours, whether or not
// the machine is on them too, and its own.
export function pictureRelays(contact: Contact, own: string[]): string[] {
  const relays = machineRelays(contact)
  return relays.length === 0 ? [] : [...new Set([...own, ...relays])]
}

// The one they come through, or null while they're off, or it's none of those
// any more.
export function picturesThrough(contact: Contact, own: string[]): string | null {
  const { pictures } = contact
  return pictures !== null && pictureRelays(contact, own).includes(pictures) ? pictures : null
}

// The ntfy topic a machine reads, or null.
export function inboxOf(contact: Contact): string | null {
  const { machine } = contact
  return machine !== null && 'inbox' in machine ? machine.inbox : null
}

// The Nostr keys someone's Bitchat reads, the last they said first, once each of
// you made the other one of yours: you by saving them, which tells them yours.
// Someone who wrote over Nostr has yours, so a request can be answered.
export function farKeys(contact: Contact): string[] {
  return contact.far
    .filter((f) => f.key !== null && f.told !== null && (contact.saved || f.by === null))
    .sort((a, b) => b.at - a.at)
    .map((f) => f.key!)
}

// The keys someone is written to by over Nostr: their ekho's, a machine's own
// where it's on relays, or their Bitchat's.
export function nostrKeys(contact: Contact): string[] {
  const own = machineRelays(contact).length > 0 ? [contact.machine!.key] : []
  return [...new Set([...contact.nostr, ...own, ...farKeys(contact)])]
}
