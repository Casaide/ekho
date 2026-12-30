import { proven } from './agreements.ts'
import { machineRelays, onlyRelay } from './contacts.ts'
import { relay } from './setup.ts'
import type Messenger from './messenger.ts'
import type { Contact, OnlyRelay } from './types.ts'

// Agreeing to keep to one relay, sent as data for the app (anypath's
// `Outgoing.data`), never as a chat line.
export const TYPE = 'ekho/relay'

const MAX = 1024
// How names end on networks of one's own.
const HOME = ['.ts.net', '.local', '.lan', '.home', '.home.arpa', '.internal']
// In place of when we last said it: to say again, dated now.
const ANEW = -1
// The longest relay someone can ask for: it's shown to say yes to.
const MAX_URL = 100
// How far ahead of our clock an `at` may be (it's a time).
const AHEAD = 24 * 60 * 60_000
// How long until something not answered is said again, and until one no
// relay took is.
const AGAIN = 24 * 60 * 60_000
const RETRY = 60_000
// A message still unanswered by the relay after this may be on a connection
// that dropped with no word.
const UNANSWERED = 20_000
// How often to check the relays kept to are still there.
const CHECK = 5 * 60_000
// What was written this soon after may have crossed what it's compared with,
// and two clocks are never the same.
const CROSSED = 2 * 60_000
// How far apart two phones' clocks may be before a message counts as had:
// what's doubted only goes again, and is known by its id.
const SKEW = 60 * 60_000

// What one side says. `here`: this was sent through that relay and no other,
// so having it proves the way there works for both. `up`: the relay last
// agreed on looks connected, so what's left there is being read. `at` rises
// with each change, and `seen` is the other side's last one taken.
export interface Said {
  on: boolean
  url: string | null
  here: boolean
  up: boolean
  at: number
  seen: number
}

export function say(said: Said): string {
  return JSON.stringify({ v: 1, ...said })
}

// As received, at `now`: null unless every field is what it should be and it
// isn't from the future.
export function hear(body: string, now: number): Said | null {
  if (body.length > MAX) return null
  let s: any
  try {
    s = JSON.parse(body)
  } catch {
    return null
  }
  if (typeof s !== 'object' || s === null || s.v !== 1) return null
  if (typeof s.on !== 'boolean' || typeof s.here !== 'boolean') return null
  if (!isTime(s.at) || !isTime(s.seen) || s.at > now + AHEAD) return null
  if (s.on ? !isRelay(s.url) : s.url !== null) return null
  return { on: s.on, url: s.url, here: s.here, up: s.up === true, at: s.at, seen: s.seen }
}

function isRelay(url: unknown): boolean {
  if (typeof url !== 'string' || url.length > MAX_URL) return false
  // Nothing before the host that could pass for one.
  return relay(url) === url && !url.includes('@')
}

// One said to a key of theirs, and not taken yet: `at` and `seen` as it said.
interface Saying {
  contact: string
  key: string
  at: number
  seen: number
  since: number
}

// How things stand with someone. `asked`: we want to and they haven't said.
// `asks`: they want to and we haven't said, or want another relay. `trying`:
// agreed, and not known to work for both yet. `only`: nothing goes elsewhere.
export type Standing = 'off' | 'asked' | 'asks' | 'trying' | 'only'

export function standing(contact: Contact): Standing {
  const state = contact.onlyRelay
  if (state === null) return 'off'
  if (onlyRelay(contact) !== null) return 'only'
  if (agreed(state)) return 'trying'
  if (state.theirs?.on === true && state.theirs.at > state.no) return 'asks'
  return state.on ? 'asked' : 'off'
}

export interface OnlyRelaysOptions {
  // The relays this device uses for everyone.
  relays: () => string[]
  // Off on a device linked to a phone: the phone agrees and sends.
  off?: boolean
}

// Who agreed with us to keep our messages to one relay, so that no other
// sees when we write to each other. Kept with each contact
// (`Contact.onlyRelay`).
//
// Nothing changes until both said yes and each has heard the other through
// that relay: until then messages go to every relay, so none is lost to a
// relay one of us can't reach. From then on what can't go there waits
// (Messenger). Should they turn out not to keep to it any more (a message
// written since came another way), it starts over the same. When it ends,
// what they may not have read there goes to them again by every relay.
//
// Saying yes to a relay that isn't one of ours uses it for that contact
// alone (`alone`), so whoever runs it sees nothing of anyone else.
//
// It goes by what's so now: `settle` works out what each contact should have
// heard from us and says it if they haven't.
export default class OnlyRelays {
  off: boolean
  // Time to check the connections to these: a message had no answer for
  // long, or it's been a while.
  oncheck: (urls: string[]) => void

  _messenger: Messenger
  _relays: () => string[]
  _settling: boolean
  // Said, and not taken by a relay yet, by the send's id.
  _saying: Map<number, Saying>
  // When to try those again it couldn't be said to.
  _tries: Map<string, number>
  _checked: number

  constructor(messenger: Messenger, opts: OnlyRelaysOptions) {
    this.off = opts.off ?? false
    this.oncheck = () => {}

    this._messenger = messenger
    this._relays = opts.relays
    this._settling = false
    this._saying = new Map()
    this._tries = new Map()
    this._checked = messenger.now()

    messenger.relaysTo = (contact) => this.relaysTo(contact)
    messenger.relaysToo = (contact) => this.relaysToo(contact)
    messenger.on('came', (m: any, contact: any) => this._oncame(m, contact))
    messenger.on('data', (m: any, contact: any) => {
      if (m.data.type === TYPE && m.via === 'nostr') this._onsaid(m, contact)
    })
    messenger.paths.on('sent', (sent: any) => {
      if (sent.via !== 'nostr' || sent.state === 'sending') return
      const saying = this._saying.get(sent.id)
      if (saying === undefined) return
      this._saying.delete(sent.id)
      this._answered(saying, sent.state !== 'failed')
      this.settle()
    })
    messenger.on('contacts', () => this.settle())
    // A relay came up.
    messenger.paths.on('update', () => this.settle())
    messenger.on('only-relay', (contact: any, url: any) => this.set(contact, url))
    this.settle()
  }

  // Ours to say: yes to that relay, or null for no, which for someone who
  // asks is not now.
  set(contact: Contact, url: string | null): void {
    if (this.off || (url !== null && (!contact.saved || contact.nostr.length === 0))) return
    const state = (contact.onlyRelay ??= fresh())
    if (url === null) this._end(contact, state)
    else {
      state.on = true
      state.url = url
      state.key ??= contact.nostr[0]
    }
    this._tries.delete(contact.nostr[0])
    this._messenger.emit('contacts')
  }

  // The relay is off this device's list: nobody can be kept to it.
  drop(url: string): void {
    for (const contact of this._messenger.contacts.all()) {
      if (contact.onlyRelay?.url === url) this.set(contact, null)
    }
  }

  // Where what we send someone may go: the one, or null for all of ours. A
  // relay kept to with anyone is hardly read by the rest, so while they
  // aren't known to it goes by the others: it alone taking a message would
  // say nothing of them ever having it.
  relaysTo(contact: Contact | null): string[] | null {
    const only = contact === null ? null : onlyRelay(contact)
    if (only !== null) return [only]
    const ones = this._ones()
    if (this.off || ones.length === 0) return null
    const others = this._relays().filter((r) => !ones.includes(r))
    if (others.length > 0) return others
    const theirs = about(contact?.onlyRelay ?? null)
    return theirs.length > 0 ? [...new Set([...this._relays(), ...theirs])] : null
  }

  // Where a copy goes besides, as it may be all they read: those of ours
  // left out, and the one it's about with them.
  relaysToo(contact: Contact | null): string[] {
    if (this.off || (contact !== null && onlyRelay(contact) !== null)) return []
    const ones = this._ones().filter((r) => this._relays().includes(r))
    return [...new Set([...ones, ...about(contact?.onlyRelay ?? null)])]
  }

  // Every relay kept to with someone, or asked about.
  _ones(): string[] {
    const contacts = this._messenger.contacts.all()
    return [...new Set(contacts.flatMap((c) => about(c.onlyRelay)))]
  }

  // A device of its own again: what the phone agreed to isn't this one's.
  own(): void {
    for (const contact of this._messenger.contacts.all()) contact.onlyRelay = null
    this._saying.clear()
    this._tries.clear()
    this.off = false
  }

  // Every so often: what couldn't be said yet, and messages gone quiet.
  check(): void {
    if (this.off) return
    this.settle()
    this._messenger.sendWaiting()
    const now = this._messenger.now()
    // A relay that says nothing took nothing, as far as we know.
    for (const [id, saying] of [...this._saying]) {
      if (now - saying.since < RETRY) continue
      this._saying.delete(id)
      this._answered(saying, false)
    }
    const all = this._messenger.contacts.all().filter((c) => c.onlyRelay !== null)
    const kept = all.filter((c) => onlyRelay(c) !== null)
    // Over, or in doubt, for a day with no word: whatever they may not have
    // had goes again, rather than wait on them.
    for (const c of all) if (onlyRelay(c) === null) this._messenger.resend(c, now - AGAIN)
    this._messenger.sendWaiting()
    // A connection can drop with no word, and then nothing comes in either.
    // A machine's relays are the only way to it too.
    const due = now - this._checked >= CHECK
    const { contacts } = this._messenger
    const machines = contacts.all().filter((c) => c.saved && machineRelays(c).length > 0)
    const quiet = [...kept, ...machines].filter((c) => due || this._unanswered(c, now))
    if (due) this._checked = now
    const urls = quiet.flatMap((c) => onlyRelay(c) ?? machineRelays(c))
    if (urls.length > 0) this.oncheck([...new Set(urls)])
  }

  _unanswered(contact: Contact, now: number): boolean {
    const lately = this._messenger.thread(contact).slice(-50)
    return lately.some((m) => {
      // With a reason it's waiting to go, not for an answer.
      if (m.kept === undefined || m.state !== 'sending' || m.reason !== null) return false
      // Only lately: an older one went with a connection long gone.
      return now - m.kept > UNANSWERED && now - m.kept < 10 * RETRY
    })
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
    let changed = false
    for (const contact of this._messenger.contacts.all()) {
      const state = contact.onlyRelay
      if (state === null) continue
      const key = contact.nostr[0] ?? null
      // Another key of theirs never agreed to anything: asked anew.
      if (key !== null && state.key !== key) {
        if (state.key !== null) {
          // The old one hears it's over.
          const { said, theirs } = state
          leave(state, state.key, Math.max(this._messenger.now(), said.at + 1), theirs?.at ?? 0)
          this._messenger.resend(contact)
          this._unread(contact, state)
          state.theirs = null
          state.doubt = false
          state.seen = 0
          state.sent = 0
        }
        state.key = key
        changed = true
      }
      // Taken off your contacts: it's over.
      if (state.on && !contact.saved) {
        this._end(contact, state)
        changed = true
      }
      // Their answer isn't taken, so it isn't waited for.
      if (!contact.saved) this._messenger.resend(contact)
      const { on, url, said } = state
      const here = agreed(state) && !state.doubt
      const now = this._messenger.now()
      // Said while the clock was far ahead, and so refused: again, by now.
      const lost = said.at > now + AHEAD && said.at > state.seen + 1
      if (said.at === ANEW || lost || said.on !== on || said.url !== url || said.here !== here) {
        // Above the last they took, whatever the clock did since.
        const at = Math.max(now, (lost ? state.seen : said.at) + 1)
        state.said = { on, url, here, at }
        if (here) state.was = url
        state.sent = 0
        changed = true
      }
      if (this._due(contact, state) && this._say(contact, state)) changed = true
      if (this._leave(contact, state)) changed = true
    }
    return changed
  }

  // Owed an answer, not said yet, or not answered for a day. Someone no
  // longer saved hears it once, as their answer isn't taken.
  _due(contact: Contact, state: OnlyRelay): boolean {
    const { said, sent, seen, owed } = state
    const now = this._messenger.now()
    if (this._later(state.key) || this._isSaying(contact, state.key)) return false
    if (owed) return true
    if (said.at <= seen) return false
    if (sent === 0) return true
    // Not to someone who never asked: their ekho may know nothing of this.
    if (!contact.saved || (!state.on && state.theirs === null)) return false
    return sent > now || now - sent > AGAIN
  }

  _later(key: string | null): boolean {
    return key !== null && (this._tries.get(key) ?? 0) > this._messenger.now()
  }

  _isSaying(contact: Contact, key: string | null): boolean {
    return [...this._saying.values()].some((s) => s.contact === contact.id && s.key === key)
  }

  // A relay took it, or none did. Only then is it said: one on a connection
  // that was gone is said again, after a restart too.
  _answered({ contact: id, key, at, seen }: Saying, taken: boolean): void {
    const state = this._messenger.contacts.get(id)?.onlyRelay ?? null
    if (!taken) this._tries.set(key, this._messenger.now() + RETRY)
    if (state === null) return
    if (key !== state.key) {
      if (taken) state.left = state.left.filter((l) => l.key !== key || l.at !== at)
      return
    }
    if (!taken) {
      state.owed = true
      return
    }
    if (state.said.at === at) state.sent = this._messenger.now()
    // More of theirs since is still to answer.
    if ((state.theirs?.at ?? 0) === seen) state.owed = false
  }

  // Tell their other keys it's over.
  _leave(contact: Contact, state: OnlyRelay): boolean {
    // One written to again hears the rest as it stands.
    if (state.left.some((l) => l.key === state.key)) {
      state.left = state.left.filter((l) => l.key !== state.key)
    }
    let said = false
    for (const { key, at, seen } of [...state.left]) {
      if (this._later(key) || this._isSaying(contact, key)) continue
      const off = { on: false, url: null, here: false, up: false, at, seen }
      if (this._send(contact, key, off, about(state))) said = true
    }
    return said
  }

  _say(contact: Contact, state: OnlyRelay): boolean {
    const { nostr } = this._messenger
    if (nostr === null || state.key === null) return false
    const { on, url, here, at } = state.said
    const up = state.was !== null && nostr.up(state.was)
    const said = { on, url, here, up, at, seen: state.theirs?.at ?? 0 }
    return this._send(contact, state.key, said, about(state))
  }

  // Agreed (`here`): through that relay only, once it's up. Anything else by
  // the others, as only they are known to reach them; and by the ones it's
  // about too, for what it shows when it comes that way.
  _send(contact: Contact, key: string, said: Said, ones: string[]): boolean {
    const { nostr } = this._messenger
    if (nostr === null) return false
    const others = this._relays().filter((r) => !this._ones().includes(r))
    const relays = said.here
      ? [said.url!]
      : others.length > 0
        ? others
        : [...this._relays(), ...ones]
    if (!relays.some((r) => nostr.up(r))) return false

    const peer = { channel: false, addresses: { nostr: [key] } }
    const out = { text: '', data: { type: TYPE, body: say(said) } }
    const since = this._messenger.now()
    const sent = nostr.send(peer, out, { relays, too: ones })
    const saying = { contact: contact.id, key, at: said.at, seen: said.seen, since }
    if (sent.state === 'sending') this._saying.set(sent.id, saying)
    else this._answered(saying, sent.state !== 'failed')
    return true
  }

  // It's over for us. What they said about that relay counts no more:
  // agreeing again starts from nothing.
  _end(contact: Contact, state: OnlyRelay): void {
    const { theirs } = state
    state.on = false
    state.url = null
    if (theirs !== null) {
      state.no = theirs.at
      state.doubt = theirs.on
      theirs.here = false
    }
    this._unread(contact, state)
  }

  // What else ekho told them through that relay may never be read either.
  _unread(contact: Contact, state: OnlyRelay): void {
    if (state.was !== null) this._messenger.emit('left', contact)
  }

  // Only from someone saved (the Messenger drops the rest), and for someone
  // we met, by a key that proves it's them.
  _onsaid(m: any, contact: Contact): void {
    const said = hear(m.data.body, this._messenger.now())
    if (said === null || this.off) return
    if (contact.verified !== null && !proven(contact, m, this._messenger.now())) return

    // From a key of theirs we don't write to: no, if it wants to.
    if (m.from !== contact.nostr[0]) {
      const other = contact.onlyRelay
      // Once for each time it asks: it says the same again to hear more.
      if (!said.on || other === null || said.at <= (other.others[m.from] ?? 0)) return
      other.others[m.from] = said.at
      leave(other, m.from, Math.max(this._messenger.now(), said.seen + 1), said.at)
      this.settle()
      return
    }

    const state = (contact.onlyRelay ??= fresh())
    state.key ??= m.from
    const written = this._written(m)
    const known = state.theirs?.at ?? 0
    const answers = said.seen >= state.said.at
    if (said.at > known || (said.at === known && answers)) {
      const was = state.theirs
      const here = said.here && m.relay === said.url
      const { on, url, at } = said
      // They turned it off, and not before we last said yes: over for both.
      const ended = was?.on === true && !on && state.on && answers
      state.theirs = { on, url, here, at, written }
      if (ended) this._end(contact, state)
      if (answers) state.doubt = false
    }
    // They know of nothing agreed, as when restored from before it: they say
    // so with no date. We still want to, and they're asked again.
    const forgot = said.at === 0 && known > 0
    if (forgot) {
      state.theirs = { on: false, url: null, here: false, at: 0, written }
      state.doubt = false
      this._unread(contact, state)
    }
    // They hear that we have it, with whatever changes for us.
    if (said.at > known) state.owed = true
    // Said again without our last, so our answer was lost, or dated before
    // what they said already, as from a clock set back: they hear what we
    // have. Not at once, so two phones never go back and forth.
    else if (said.at < known ? !forgot : said.seen < state.said.at) {
      if (this._messenger.now() - state.sent > RETRY) state.owed = true
    }
    if (said.seen === state.said.at) state.seen = said.seen
    // They had later from us than we know of: said again, above it. With
    // nothing said yet, they hear just that.
    else if (
      state.said.at > 0 &&
      said.seen > state.said.at &&
      said.seen < this._messenger.now() + AHEAD
    ) {
      state.said.at = said.seen + 1
      state.sent = 0
    }

    // It's over, and they may not go back there for what's left: again, by
    // every relay. Not for what they said before their last.
    const stays = said.on && said.url === state.was && said.up
    if ((forgot || said.at >= known) && !stays && onlyRelay(contact) === null) {
      this._messenger.resend(contact)
    }
    this._messenger.emit('contacts')
    this._messenger.sendWaiting()
  }

  _oncame(m: any, contact: Contact): void {
    const state = contact.onlyRelay
    if (this.off || state === null || m.from !== state.key || m.relay === undefined) return
    const written = this._written(m)
    // They were there when they wrote it, and so had all that waited.
    if (m.relay === state.was) this._messenger.arrived(contact, written - SKEW)
    // Something of theirs came by another relay, written after they knew we
    // both keep to one: they don't any more, as when ekho was restored from
    // before. Every relay again, until they say so once more.
    const url = onlyRelay(contact)
    if (url === null || m.relay === url || m.data?.type === TYPE) return
    if (written <= state.theirs!.written + CROSSED) return
    state.doubt = true
    state.theirs!.here = false
    this._messenger.emit('contacts')
    this._messenger.sendWaiting()
  }

  // When they wrote it, never later than now.
  _written(m: any): number {
    const now = this._messenger.now()
    return Math.min(m.written ?? now, now)
  }
}

// Another key of theirs is to hear that it's over: once, the latest.
function leave(state: OnlyRelay, key: string, at: number, seen: number): void {
  state.left = [...state.left.filter((l) => l.key !== key), { key, at, seen }]
}

// Someone joined into another contact: one agreement is kept, and the key of
// the other is told it's over.
export function joined(mine: OnlyRelay | null, theirs: OnlyRelay | null): OnlyRelay | null {
  if (mine === null || theirs === null) return mine ?? theirs
  mine.left = [...mine.left, ...theirs.left]
  mine.was ??= theirs.was
  mine.others = { ...theirs.others, ...mine.others }
  if (theirs.key !== null && theirs.key !== mine.key) {
    // Not known what they were last told, as after a restore: 0, which they
    // take however late their last one was.
    const { at } = theirs.said
    leave(mine, theirs.key, at > 0 ? at + 1 : 0, theirs.theirs?.at ?? 0)
  }
  return mine
}

// The relays wanted for some contacts only, each with who, given those used
// for everyone: one kept to with someone, or a machine's.
export function alone(contacts: Contact[], relays: string[]): Map<string, Contact[]> {
  const found = new Map<string, Contact[]>()
  for (const contact of contacts) {
    const url = contact.onlyRelay?.url ?? null
    const machine = contact.saved ? machineRelays(contact) : []
    for (const one of new Set([...(url === null ? [] : [url]), ...machine])) {
      if (!relays.includes(one)) found.set(one, [...(found.get(one) ?? []), contact])
    }
  }
  return found
}

// The relays to connect to: everyone's, and those kept to with someone. None
// before setup is done, as they see our address, and that's where they can be
// turned off.
export function relaysToUse(
  setup: { nostr: boolean; relays: string[] },
  contacts: Contact[],
  onboarded: boolean
): string[] {
  if (!setup.nostr || !onboarded) return []
  return [...setup.relays, ...alone(contacts, setup.relays).keys()]
}

// The one photos and files to someone may lie on, sealed: the relay you two keep
// to, where its address is only of use on a network of one's own. Any other may
// be a public one, which nothing says.
export function ownRelay(contact: Contact | null): string | null {
  const url = contact === null ? null : onlyRelay(contact)
  if (url === null) return null
  try {
    return isHome(new URL(url).hostname) ? url : null
  } catch {
    return null
  }
}

// A name or address the internet has no way to: Tailscale's, or a home's.
export function isHome(host: string): boolean {
  const name = host.toLowerCase().replace(/\.$/, '')
  if (name.startsWith('[')) return /^\[(f[cd][0-9a-f]{2}|fe[89ab][0-9a-f]):/.test(name)
  const ip = /^(\d+)\.(\d+)\.\d+\.\d+$/.exec(name)
  if (ip === null) return !name.includes('.') || HOME.some((end) => name.endsWith(end))
  const [a, b] = [Number(ip[1]), Number(ip[2])]
  if (a === 100) return b >= 64 && b < 128
  return a === 10 || (a === 172 && b >= 16 && b < 32) || (a === 192 && b === 168)
}

// The relays it's about: the one wanted, and the last one kept to.
function about(state: OnlyRelay | null): string[] {
  return [...new Set([state?.url ?? null, state?.was ?? null])].filter((url) => url !== null)
}

// Both said yes to the same one.
function agreed(state: OnlyRelay): boolean {
  return state.on && state.theirs?.on === true && state.theirs.url === state.url
}

function fresh(): OnlyRelay {
  return {
    on: false,
    url: null,
    key: null,
    no: 0,
    doubt: false,
    was: null,
    said: { on: false, url: null, here: false, at: 0 },
    sent: 0,
    seen: 0,
    owed: false,
    left: [],
    others: {},
    theirs: null
  }
}

// As it goes into a backup: more may have been agreed since, or less. What
// we want is said anew, dated when it's restored, and holds once they answer.
// Where we want nothing they hear that, as they may be keeping to one.
export function restored(state: OnlyRelay | null): OnlyRelay {
  if (state === null || !state.on) {
    const { was, left, others } = state ?? fresh()
    return { ...fresh(), was, left, others, owed: true }
  }
  const { said, theirs } = state
  return {
    ...state,
    doubt: true,
    said: { ...said, here: false, at: ANEW },
    sent: 0,
    seen: 0,
    owed: true,
    theirs: theirs === null ? null : { ...theirs, here: false }
  }
}

function isTime(value: unknown): boolean {
  return Number.isSafeInteger(value) && (value as number) >= 0
}
