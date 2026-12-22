import { proven } from './agreements.ts'
import { onlyRelay } from './contacts.ts'
import { relay } from './setup.ts'
import { isWaiting } from './messenger.ts'
import type Messenger from './messenger.ts'
import type { Contact, OnlyRelay } from './types.ts'

// Agreeing to keep to one relay, sent as data for the app (anypath's
// `Outgoing.data`), never as a chat line.
export const TYPE = 'ekho/relay'

const MAX = 1024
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
const SKEW = 60_000

// What one side says. `here`: this was sent through that relay and no other,
// so having it proves the way there works for both. `up`: the relay last
// agreed on is connected, so everything left there has been read. `at` rises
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
// alone (`extra`), so whoever runs it sees nothing of anyone else.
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
  // Said, and not taken by a relay yet: the contact, by the send's id.
  _saying: Map<number, string>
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
    messenger.on('came', (m: any, contact: any) => this._oncame(m, contact))
    messenger.on('data', (m: any, contact: any) => {
      if (m.data.type === TYPE && m.via === 'nostr') this._onsaid(m, contact)
    })
    messenger.paths.on('sent', (sent: any) => {
      if (sent.via !== 'nostr' || sent.state === 'sending') return
      const id = this._saying.get(sent.id)
      if (id === undefined) return
      this._saying.delete(sent.id)
      const state = messenger.contacts.get(id)?.onlyRelay ?? null
      if (sent.state === 'failed' && state !== null) this._failed(id, state)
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
    if (url === null) end(state)
    else {
      state.on = true
      state.url = url
      state.key ??= contact.nostr[0]
    }
    this._tries.delete(contact.id)
    this._messenger.emit('contacts')
  }

  // The relay is off this device's list: nobody can be kept to it.
  drop(url: string): void {
    for (const contact of this._messenger.contacts.all()) {
      if (contact.onlyRelay?.url === url) this.set(contact, null)
    }
  }

  // The relays wanted for some contacts only, each with who.
  extra(): Map<string, Contact[]> {
    const extra = new Map<string, Contact[]>()
    if (this.off) return extra
    for (const contact of this._messenger.contacts.all()) {
      const url = contact.onlyRelay?.url ?? null
      if (url === null || this._relays().includes(url)) continue
      extra.set(url, [...(extra.get(url) ?? []), contact])
    }
    return extra
  }

  // Where what we send someone may go: the one, the one besides ours until
  // it's known to work, or null for ours.
  relaysTo(contact: Contact): string[] | null {
    const only = onlyRelay(contact)
    if (only !== null) return [only]
    const url = contact.onlyRelay?.url ?? null
    return this.off || url === null ? null : [...new Set([...this._relays(), url])]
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
    const kept = this._messenger.contacts.all().filter((c) => onlyRelay(c) !== null)
    // A connection can drop with no word, and then nothing comes in either.
    const due = now - this._checked >= CHECK
    const quiet = due ? kept : kept.filter((c) => this._unanswered(c, now))
    if (due) this._checked = now
    if (quiet.length > 0) this.oncheck([...new Set(quiet.map((c) => onlyRelay(c)!))])
  }

  _unanswered(contact: Contact, now: number): boolean {
    const lately = this._messenger.thread(contact).slice(-50)
    return lately.some((m) => {
      if (m.kept === undefined || m.state !== 'sending' || isWaiting(m)) return false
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
        end(state)
        changed = true
      }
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
    }
    return changed
  }

  // Owed an answer, not said yet, or not answered for a day. Someone no
  // longer saved hears it once, as their answer isn't taken.
  _due(contact: Contact, state: OnlyRelay): boolean {
    const { said, sent, seen, owed } = state
    const now = this._messenger.now()
    if ((this._tries.get(contact.id) ?? 0) > now) return false
    if (owed) return true
    if (said.at <= seen) return false
    if (sent === 0) return true
    // Not to someone who never asked: their ekho may know nothing of this.
    if (!contact.saved || (!state.on && state.theirs === null)) return false
    return sent > now || now - sent > AGAIN
  }

  _failed(id: string, state: OnlyRelay): void {
    this._tries.set(id, this._messenger.now() + RETRY)
    state.owed = true
  }

  _say(contact: Contact, state: OnlyRelay): boolean {
    const { nostr } = this._messenger
    if (nostr === null || contact.nostr.length === 0) return false
    const { on, url, here, at } = state.said
    // Agreed: through that relay only, once it's up. Anything else by every
    // one, as they may not have it, or have only it.
    const all = [...this._relays(), url, state.was].filter((r) => r !== null)
    const relays = (here ? [url!] : [...new Set(all)]).filter((r) => nostr.up(r))
    if (relays.length === 0) return false
    const up = state.was !== null && nostr.up(state.was)
    const body = say({ on, url, here, up, at, seen: state.theirs?.at ?? 0 })
    const out = { text: '', data: { type: TYPE, body } }
    const sent = nostr.send(this._messenger.peerOf(contact), out, { relays })
    state.sent = this._messenger.now()
    state.owed = false
    if (sent.state === 'failed') this._failed(contact.id, state)
    else if (sent.state === 'sending') this._saying.set(sent.id, contact.id)
    return true
  }

  // Only from someone saved (the Messenger drops the rest), and for someone
  // we met, by a key that proves it's them.
  _onsaid(m: any, contact: Contact): void {
    const said = hear(m.data.body, this._messenger.now())
    if (said === null || this.off) return
    if (contact.verified !== null && !proven(contact, m, this._messenger.now())) return

    // From a key of theirs we don't write to, it says nothing about this one.
    if (m.from !== contact.nostr[0]) return

    const state = (contact.onlyRelay ??= fresh())
    state.key ??= m.from
    const written = this._written(m)
    const known = state.theirs?.at ?? 0
    const answers = said.seen >= state.said.at
    if (said.at > known || (said.at === known && answers)) {
      const was = state.theirs
      const here = said.here && m.relay === said.url
      const { on, url, at } = said
      // They turned it off: it's over for both.
      const ended = was?.on === true && !on && state.on
      state.theirs = { on, url, here, at, written }
      if (ended) end(state)
      if (answers) state.doubt = false
    }
    // They know of nothing agreed, as when restored from before it: they say
    // so with no date. We still want to, and they're asked again.
    const forgot = said.at === 0 && known > 0
    if (forgot) {
      state.theirs = { on: false, url: null, here: false, at: 0, written }
      state.doubt = false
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

    if (said.up) this._messenger.arrived(contact, written - SKEW)
    // It's over, and they may not go back there for what's left: again, by
    // every relay. Not for what they said before their last.
    const stays = said.on && said.url === state.was && said.up
    if ((forgot || said.at >= known) && !stays && onlyRelay(contact) === null) {
      this._messenger.sendAgain(contact)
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

// It's over for us. What they said about that relay counts no more: agreeing
// again starts from nothing.
function end(state: OnlyRelay): void {
  state.on = false
  state.url = null
  if (state.theirs === null) return
  state.no = state.theirs.at
  state.doubt = state.theirs.on
  state.theirs.here = false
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
    theirs: null
  }
}

// As it goes into a backup: more may have been agreed since, or less. What
// we want is said anew, dated when it's restored, and holds once they answer.
// Where we want nothing they hear that, as they may be keeping to one.
export function restored(state: OnlyRelay | null): OnlyRelay {
  if (state === null || !state.on) return { ...fresh(), was: state?.was ?? null, owed: true }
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
