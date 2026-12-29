import fs from 'bare-fs'
import path from 'bare-path'
import b4a from 'b4a'
import { sha256 } from '@noble/hashes/sha2.js'
import { isDrawn } from './cards/pictures.ts'
import { openKeys } from './contacts.ts'
import { isTopic } from './messenger.ts'
import Profiles, { fleetKey, machineKey, roomKey, topicKey } from './profiles.ts'
import ProfileLinks from './profile-link.ts'
import ProfileNostr from './profile-nostr.ts'
import type Messenger from './messenger.ts'
import type { Profile } from './profiles.ts'
import type { Shown } from './public-profiles.ts'
import type { Member } from './rooms.ts'
import type { Contact } from './types.ts'

// How long a relay has to take a profile before it counts as not sent.
const TIMEOUT = 30_000

export interface ProfilingOptions {
  // Saved profiles, if any. A format this ekho doesn't know throws.
  saved?: any
  // Phones close by, with each link once its identity is proved.
  nearby?: {
    on(event: 'link', fn: (conn: unknown, key: string) => void): unknown
    links(): [unknown, string][]
  } | null
  // The Nostr carrier, if this device has one.
  nostr?: any
  save?: () => void
  now?: () => number
  // Where pictures are written for the screen to show: the image view
  // reads files.
  dir?: string
  // A device linked to a phone: profiles are the phone's, not set here.
  linked?: boolean
}

// Where the picture you give something is kept: a machine you have, or a topic
// you follow. Null for anyone else, whose picture is theirs or the channel's.
export function givenKey(contact: Contact): string | null {
  if (contact.machine !== null) return machineKey(contact.machine.key)
  if (contact.fleet !== null) return fleetKey(contact.fleet)
  return isTopic(contact) ? topicKey(contact.id) : null
}

// Profiles in the app: yours and your contacts', swapped on every proved
// P2P link and sealed over Nostr to saved contacts no link reaches. Started
// apart from everything else: if it throws, the caller leaves profiles off.
export default class Profiling {
  profiles: Profiles
  links: ProfileLinks
  nostr: ProfileNostr | null
  linked: boolean

  _messenger: Messenger
  _dir: string | null
  // The file written for each key's picture, by version.
  _files: Map<string, { v: number; file: string }>
  _picks: number
  _now: () => number

  constructor(messenger: Messenger, opts: ProfilingOptions = {}) {
    const now = opts.now ?? Date.now
    const save = opts.save ?? (() => {})
    const contacts = messenger.contacts

    this._messenger = messenger
    this.linked = opts.linked ?? false
    this._dir = opts.dir ?? null
    this._files = new Map()
    this._picks = 0
    this._now = now
    // Written again as they're shown, so none from an older run is left, nor a
    // code that was shown. The cards and icons drawn for every page stay: drawing
    // them all again was much of what ekho did as it opened.
    if (this._dir !== null) {
      try {
        for (const name of fs.readdirSync(this._dir) as string[]) {
          if (!isDrawn(name)) fs.unlinkSync(path.join(this._dir, name))
        }
      } catch {}
    }
    this.profiles = opts.saved ? Profiles.from(opts.saved, { now }) : new Profiles({ now })
    this.links = new ProfileLinks(this.profiles, {
      allowed: (key) => (contacts.byBle(key) ?? contacts.byNostr(key))?.saved === true
    })
    this.nostr = null
    if (opts.nostr) this.useNostr(opts.nostr)
    if (opts.nearby) this.useNearby(opts.nearby)
    messenger.on('data', (m: any) => {
      if (m.via === 'nostr' && this.nostr !== null) this.nostr.ondata(m.from, m.data).catch(noop)
    })
    messenger.on('connected', (key: string) => {
      if (!this.linked) this.nostr?.ask(key).catch(noop)
    })
    // Someone newly saved, as on meeting: say again what we hold on every
    // link, and send to their Nostr key.
    messenger.on('contacts', () => {
      // Joined, saved or met since: the name their profile gives, if it's
      // changed. Settles at once: a name already right changes nothing.
      for (const contact of messenger.contacts.all()) this._named(contact)
      this.links.announce()
      this._keep()
      this.sync()
    })
    messenger.on('left', (contact: any) => {
      for (const key of contact.nostr) this.profiles.missed(key)
      this.sync()
    })
    this.profiles.on('mine', () => {
      this.sync()
      save()
    })
    this.profiles.on('update', (key) => {
      const { contacts } = this._messenger
      const contact = contacts.byBle(key as string) ?? contacts.byNostr(key as string)
      if (contact !== null) this._named(contact)
      save()
    })
    this.profiles.on('change', save)
    // Profiles held from before, as saved under the name their card gave.
    for (const contact of messenger.contacts.all()) this._named(contact)
  }

  // A saved contact goes by the name their profile gives, as the people
  // you meet choose it: only from a key you got in person (or one it
  // vouched for), since a key added by hand could be anyone's. A name you
  // gave them stays. A linked device shows the phone's.
  _named(contact: Contact): void {
    if (this.linked || !contact.saved || contact.alias !== null) return
    const keys = contact.proofs
      .filter((p) => (p.path === 'ble' || p.path === 'nostr') && p.retired === undefined)
      .map((p) => p.key)
    const name = this.profiles.of(keys)?.name ?? ''
    if (name !== '' && name !== contact.name) this._messenger.named(contact, name)
  }

  // A Nostr carrier this device has from now, as when it stops being
  // linked: profiles go sealed over it to saved contacts.
  useNostr(carrier: any): void {
    const contacts = this._messenger.contacts
    this.nostr = new ProfileNostr(this.profiles, (key, data) => sealed(carrier, key, data), {
      allowed: (key) => contacts.byNostr(key)?.saved === true,
      now: this._now
    })
    carrier.on('update', () => this.sync())
  }

  // Phones close by, from now: profiles swapped on each proved link.
  useNearby(nearby: NonNullable<ProfilingOptions['nearby']>): void {
    // Links proved before then too.
    for (const [conn, key] of nearby.links()) this.links.add(conn, key)
    nearby.on('link', (conn, key) => this.links.add(conn, key))
  }

  // Only the keys of saved contacts and topics followed are kept: one removed
  // takes its profile with it.
  _keep(): void {
    const keys = new Set<string>()
    for (const c of this._messenger.contacts.all()) {
      if (!c.saved && !isTopic(c)) continue
      for (const key of [...c.ble, ...c.nostr]) keys.add(key)
      const given = givenKey(c)
      if (given !== null) keys.add(given)
    }
    this.profiles.keep(keys)
  }

  // A person's profile and where it came from: their phone over a P2P
  // link, or their Nostr key.
  from(contact: Contact): { profile: Profile; via: 'phone' | 'nostr' } | null {
    if (!contact.saved) return null
    const profile = this.profiles.of([...contact.ble, ...contact.nostr])
    if (profile === null) return null
    const phone = contact.ble.some((k) => this.profiles.get(k) === profile)
    return { profile, via: phone ? 'phone' : 'nostr' }
  }

  // The file of a person's picture, or the one you gave a machine or topic,
  // written when first wanted, or null. A newer picture replaces the older
  // file once written.
  picture(contact: Contact): string | null {
    const key = givenKey(contact)
    if (key !== null) {
      const set = this.given(contact)
      return set === null ? null : this._file(hashed('given', key), set.v, set.picture)
    }
    const keys = contact.saved ? [...contact.ble, ...contact.nostr] : []
    const newest = this.profiles.of(keys)
    if (newest === null) return null
    const from = keys.find((k) => this.profiles.get(k) === newest)!
    return this._file(from, newest.v, newest.picture)
  }

  // What you gave a machine or topic you have: a picture, or none.
  given(contact: Contact): Profile | null {
    return this.has(contact) ? this.profiles.get(givenKey(contact)!) : null
  }

  // Whether a machine is still in your contacts, or a topic still followed.
  has(contact: Contact): boolean {
    return isTopic(contact) ? this._messenger.contacts.get(contact.id) === contact : contact.saved
  }

  // The file of the picture on someone's card in a private channel.
  member({ key, at, picture }: Member): string | null {
    return this._file('member-' + key, at, picture)
  }

  // The file of the picture in someone's public profile.
  shown({ key, at, picture }: Shown): string | null {
    return this._file('public-' + key, at, picture)
  }

  // The file of the picture set for a room, or null for none.
  room(contact: Contact): string | null {
    const key = roomKey(contact.id)
    const set = this.profiles.get(key)
    return set === null ? null : this._file(hashed('room', key), set.v, set.picture)
  }

  // Who set it (a Nostr key, hex) and when, or null for none.
  roomSetBy(contact: Contact): { by: string; at: number } | null {
    const set = this.profiles.get(roomKey(contact.id))
    return set === null || set.picture === null ? null : { by: set.about, at: set.v }
  }

  // Yours, for your own profile screen.
  mine(): string | null {
    const mine = this.profiles.mine
    return mine === null ? null : this._file('mine', mine.v, mine.picture)
  }

  // A picture picked and not yet saved, to show.
  // `slot`: one file per kind of preview, so the whole picture being cut
  // doesn't replace a square picked earlier.
  preview(picture: Uint8Array, slot = 'picked'): string | null {
    return this._file(slot, ++this._picks, picture)
  }

  _file(key: string, v: number, picture: Uint8Array | null): string | null {
    if (picture === null || this._dir === null) return null
    const known = this._files.get(key)
    if (known !== undefined && known.v === v) return known.file
    const file = path.join(this._dir, key + '-' + v + '.jpg')
    try {
      fs.mkdirSync(this._dir, { recursive: true })
      fs.writeFileSync(file, picture)
      if (known !== undefined) fs.unlinkSync(known.file)
    } catch {
      return null
    }
    this._files.set(key, { v, file })
    return file
  }

  // Ours to every saved contact's Nostr key that hasn't had it.
  sync(): void {
    // Linked, the phone sends yours.
    if (this.linked || this.nostr === null || this.profiles.mine === null) return
    // Someone who has ours already from any of their keys, as over a link
    // close by, doesn't get it again over Nostr.
    const keys = this._messenger.contacts
      .all()
      .filter((c) => c.saved && [...c.ble, ...c.nostr].every((k) => this.profiles.behind(k)))
      .flatMap((c) => openKeys(c).filter((k) => c.nostr.includes(k)))
    this.nostr.sync(keys).catch(noop)
  }

  toJSON() {
    return this.profiles.toJSON()
  }
}

// A file's name from a key that can hold anything, as a room's name or a
// topic's URL does.
function hashed(kind: string, key: string): string {
  return kind + '-' + b4a.toString(sha256(b4a.from(key)), 'hex').slice(0, 32)
}

// Seal data to a key and wait for a relay to take it.
function sealed(
  carrier: any,
  key: string,
  data: { type: string; body: string }
): Promise<boolean | null> {
  const peer = { addresses: { nostr: [key] } }
  if (carrier.reaches(peer) !== 'now') return Promise.resolve(null)
  const sent = carrier.send(peer, { text: '', data })
  if (sent.state !== 'sending') return Promise.resolve(sent.state === 'sent')
  return new Promise((resolve) => {
    const done = (ok: boolean) => {
      clearTimeout(timer)
      carrier.off('sent', onsent)
      resolve(ok)
    }
    const onsent = (s: any) => {
      if (s === sent) done(s.state === 'sent')
    }
    const timer = setTimeout(() => done(false), TIMEOUT)
    carrier.on('sent', onsent)
  })
}

function noop() {}
