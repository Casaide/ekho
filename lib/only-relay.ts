import { proven } from './agreements.ts'
import { onlyRelay } from './contacts.ts'
import { relay } from './setup.ts'
import type Messenger from './messenger.ts'
import type { Contact, OnlyRelay } from './types.ts'

// Agreeing to keep to one relay, sent as data for the app (anypath's
// `Outgoing.data`), never as a chat line.
export const TYPE = 'ekho/relay'

const MAX = 1024
// How far ahead of our clock an `at` may be (it's a time).
const AHEAD = 24 * 60 * 60_000
// How long until something not answered is said again, and until one no
// relay took is.
const AGAIN = 24 * 60 * 60_000
const RETRY = 60_000
// A message still unanswered by the relay after this may be on a connection
// that dropped with no word.
const UNANSWERED = 20_000
// When a message was written is told to the second.
const ROUNDED = 2_000

// What one side says. `here`: this was sent through that relay and no other,
// so having it proves the way there works for both. `at` rises with each
// change, and `seen` is the other side's last one taken.
export interface Said {
  on: boolean
  url: string | null
  here: boolean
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
  if (s.on ? typeof s.url !== 'string' || relay(s.url) !== s.url : s.url !== null) return null
  return { on: s.on, url: s.url, here: s.here, at: s.at, seen: s.seen }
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
  // The relays this device uses, and how to add one agreed on.
  relays: () => string[]
  add: (url: string) => void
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
// written since came another way), it starts over the same.
//
// It goes by what's so now: `settle` works out what each contact should have
// heard from us and says it if they haven't.
export default class OnlyRelays {
  off: boolean
  // A message to someone's only relay has had no answer from it for long: its
  // connection may be gone.
  onunanswered: () => void

  _messenger: Messenger
  _relays: () => string[]
  _add: (url: string) => void
  _settling: boolean
  // Said, and not taken by a relay yet: the contact, by the send's id.
  _saying: Map<number, string>
  // When to try those again it couldn't be said to.
  _tries: Map<string, number>

  constructor(messenger: Messenger, opts: OnlyRelaysOptions) {
    this.off = opts.off ?? false
    this.onunanswered = () => {}

    this._messenger = messenger
    this._relays = opts.relays
    this._add = opts.add
    this._settling = false
    this._saying = new Map()
    this._tries = new Map()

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
    if (url !== null && !contact.saved) return
    const state = (contact.onlyRelay ??= fresh())
    state.on = url !== null
    state.url = url
    if (url === null && state.theirs !== null) state.no = state.theirs.at
    this._tries.delete(contact.id)
    if (url !== null && !this._relays().includes(url)) this._add(url)
    this._messenger.emit('contacts')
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
    const { contacts } = this._messenger
    const quiet = contacts.all().some(
      (c) =>
        onlyRelay(c) !== null &&
        // Only lately: an older one went with a connection long gone.
        this._messenger
          .thread(c)
          .slice(-50)
          .some((m) => {
            const since = now - m.time
            return (
              m.via === 'nostr' &&
              m.state === 'sending' &&
              m.reason === null &&
              since > UNANSWERED &&
              since < 10 * RETRY
            )
          })
    )
    if (quiet) this.onunanswered()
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
      // Taken off your contacts, or the relay off your list: it's over.
      if (state.on && (!contact.saved || !this._relays().includes(state.url!))) {
        state.on = false
        state.url = null
        if (state.theirs !== null) state.no = state.theirs.at
        changed = true
      }
      const { on, url, said } = state
      const here = agreed(state) && !state.doubt
      const now = this._messenger.now()
      // Said while the clock was far ahead, and so refused: again, by now.
      const lost = said.at > now + AHEAD && said.at > state.seen + 1
      if (lost || said.on !== on || said.url !== url || said.here !== here) {
        // Above the last they took, whatever the clock did since.
        const at = Math.max(now, (lost ? state.seen : said.at) + 1)
        state.said = { on, url, here, at }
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
    return sent === 0 || (contact.saved && (sent > now || now - sent > AGAIN))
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
    // one, as they may not have it.
    if (here ? !nostr.up(url!) : !nostr.live()) return false
    const body = say({ on, url, here, at, seen: state.theirs?.at ?? 0 })
    const out = { text: '', data: { type: TYPE, body } }
    const peer = this._messenger.peerOf(contact)
    const sent = nostr.send(peer, out, here ? { relays: [url!] } : {})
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

    const state = (contact.onlyRelay ??= fresh())
    const known = state.theirs?.at ?? 0
    const answers = said.seen >= state.said.at
    if (said.at > known || (said.at === known && answers)) {
      const was = state.theirs
      const here = said.here && m.relay === said.url
      const { on, url, at } = said
      state.theirs = { on, url, here, at, signed: m.signed ?? 0 }
      if (answers) state.doubt = false
      // They turned it off: it's over for both.
      if (was?.on === true && !on && state.on) {
        state.on = false
        state.url = null
      }
    }
    // They started over: our last reached them, and theirs is from before.
    // We still want to, and they're asked again.
    if (said.at < known && answers && state.doubt) {
      state.theirs = { on: false, url: null, here: false, at: known, signed: 0 }
      state.doubt = false
    }
    // They hear that we have it, with whatever changes for us.
    if (said.at > known) state.owed = true
    // An answer names the last of ours they took.
    else if (said.at === known && said.seen < state.said.at) {
      // Said again without our last: our answer was lost. Not at once, so two
      // phones never go back and forth.
      if (this._messenger.now() - state.sent > RETRY) state.owed = true
    }
    if (said.seen === state.said.at) state.seen = said.seen
    this._messenger.emit('contacts')
    this._messenger.sendWaiting()
  }

  // Something of theirs came by another relay, written after they knew we
  // both keep to one: they don't any more, as when ekho was restored from
  // before. Every relay again, until they say so once more.
  _oncame(m: any, contact: Contact): void {
    const state = contact.onlyRelay
    if (this.off || state === null || m.data?.type === TYPE) return
    const url = onlyRelay(contact)
    if (url === null || m.relay === undefined || m.relay === url) return
    if (!state.said.here || state.seen !== state.said.at) return
    if ((m.signed ?? 0) <= state.theirs!.signed + ROUNDED) return
    state.doubt = true
    state.theirs!.here = false
    this._messenger.emit('contacts')
    this._messenger.sendWaiting()
  }
}

// Both said yes to the same one.
function agreed(state: OnlyRelay): boolean {
  return state.on && state.theirs?.on === true && state.theirs.url === state.url
}

function fresh(): OnlyRelay {
  return {
    on: false,
    url: null,
    no: 0,
    doubt: false,
    said: { on: false, url: null, here: false, at: 0 },
    sent: 0,
    seen: 0,
    owed: false,
    theirs: null
  }
}

function isTime(value: unknown): boolean {
  return Number.isSafeInteger(value) && (value as number) >= 0
}
