// Loads the web globals nostr-tools needs on Bare, before it's evaluated.
import 'anypath/nostr'
import EventEmitter from 'bare-events'
import b4a from 'b4a'
import * as pure from 'nostr-tools/pure'
import type { Event } from 'nostr-tools/pure'
import type { Socket } from 'anypath/nostr'
import { ircLower } from './irc.ts'
import { erase, ircAddress, isWritten, keyIn, read, write } from './public-profile.ts'
import type { PublicProfile } from './public-profile.ts'

const PROFILE = 0
const DELETE = 5
const MINE = 'public-mine'
const MAX_FRAME = 65536
// How long a relay has to answer before we go on without it, in ms.
const ANSWER = 15_000
// Those wanted within this long are asked for together, in ms.
const TOGETHER = 100
// How many a relay is asked for at once.
const BATCH = 50
// How long until someone's is asked for again.
const AGAIN = 60 * 60 * 1000
// The most kept, of people and of nicks: anyone can make any number of either.
const KEEP = 500
// How often a relay is sent one it doesn't take, a check apart, before it's
// left alone until it's connected to again.
const TRIES = 4
// A relay saying one of these won't take it however often it's asked.
const FINAL = ['invalid:', 'blocked:', 'pow:', 'restricted:']

export interface Shown extends PublicProfile {
  key: string
  // When it was made, in seconds, by its owner's clock.
  at: number
}

export interface PublicJSON {
  // Ours as last published, or taken down; null if it never was.
  event: Event | null
}

interface Relay {
  url: string
  socket: Socket
  // When it was asked for ours, null while it isn't; and whether it answered.
  asked: number | null
  answered: boolean
  // How often it was asked.
  reads: number
  // It took too long or won't say, and isn't waited for.
  late: boolean
  // The one of ours it holds, and one on its way to it.
  has: string | null
  going: string | null
  // How often it was sent that one, and one it won't be sent again.
  tries: number
  refused: string | null
  // Its open questions about others.
  subs: Set<string>
  off: () => void
}

// Public profiles, over the relays our messages use: ours, once the user turns
// it on, and those of people we haven't connected with, asked for as they're
// shown. Nothing of ours is asked for or sent until `publish`.
//
// Someone on IRC is found by the key in their real name, and only when that
// key's profile names their nick on this server back: anyone could write
// somebody else's key there.
//
// The app opens each relay's WebSocket, attaches it, and closes it itself, and
// calls `check` every minute or so.
//
// Events: update, when someone's was found or changed; change, when there's
// something to save.
export default class PublicProfiles extends EventEmitter {
  publicKey: string
  now: () => number
  // The IRC server we're on.
  server: () => string
  // Whose key no relay is to be asked about.
  never: (key: string) => boolean
  event: Event | null

  _secret: Uint8Array
  // Ours to publish, null to take it down, undefined until we're told: what's
  // out there is left as it is.
  _wish: PublicProfile | null | undefined
  _relays: Map<string, Relay>
  // Relays that hung up as ours was on its way, which, and how often.
  _hungUp: Map<string, { id: string; times: number }>
  // Relays that didn't answer last time, not waited for the next.
  _late: Set<string>
  // The newest of each key, null when it says nothing.
  _found: Map<string, { at: number; id: string; profile: Shown | null }>
  // When each was last asked for.
  _asked: Map<string, number>
  _due: Set<string>
  _timer: ReturnType<typeof setTimeout> | null
  _nicks: Map<string, string>
  _subs: number

  constructor(
    secret: Uint8Array,
    opts: {
      saved?: PublicJSON | null
      now?: () => number
      server?: () => string
      never?: (key: string) => boolean
    } = {}
  ) {
    super()

    this.publicKey = pure.getPublicKey(secret)
    this.now = opts.now ?? Date.now
    this.server = opts.server ?? (() => '')
    this.never = opts.never ?? (() => false)
    this.event = opts.saved?.event ?? null

    this._secret = secret
    this._wish = undefined
    this._relays = new Map()
    this._hungUp = new Map()
    this._late = new Set()
    this._found = new Map()
    this._asked = new Map()
    this._due = new Set()
    this._timer = null
    this._nicks = new Map()
    this._subs = 0
  }

  toJSON(): PublicJSON {
    return { event: this.event }
  }

  attach(url: string, socket: Socket): void {
    this.detach(url)
    const relay: Relay = {
      url,
      socket,
      asked: null,
      answered: false,
      reads: 0,
      late: this._late.has(url),
      has: null,
      going: null,
      tries: 0,
      refused: null,
      subs: new Set(),
      off: () => {}
    }
    const ondata = (data: any) => this._ondata(relay, data)
    const hung = this._hungUp.get(url)
    if (hung !== undefined && hung.times >= TRIES) relay.refused = hung.id
    const onclose = () => {
      // Perhaps because of it: never at the cost of the messages it brings.
      if (relay.going !== null) {
        const before = this._hungUp.get(url)
        const times = before?.id === relay.going ? before.times + 1 : 1
        this._hungUp.set(url, { id: relay.going, times })
      }
      this.detach(url)
    }
    socket.on('data', ondata)
    socket.on('close', onclose)
    relay.off = () => {
      socket.off('data', ondata)
      socket.off('close', onclose)
    }
    this._relays.set(url, relay)
    this._settle()
    // This one may have who the others didn't.
    const lately = [...this._asked].filter(([key]) => this._found.get(key) === undefined)
    this._ask(
      [relay],
      lately.map(([key]) => key)
    )
    if (this._due.size > 0) this._soon()
  }

  // Stop using a relay's socket. Closing it is the app's.
  detach(url: string): void {
    const relay = this._relays.get(url)
    if (relay === undefined) return
    relay.off()
    this._relays.delete(url)
  }

  // Take ours down from a relay we're leaving, while it's still attached.
  leave(url: string): void {
    const relay = this._relays.get(url)
    if (relay === undefined || this.event === null || !isWritten(this.event.content)) return
    const { id, content, tags, created_at: at } = this.event
    const empty = this._signed(PROFILE, erase(content), tags, Math.max(this._seconds(), at + 1))
    relay.socket.write(JSON.stringify(['EVENT', this._deleting(id)]))
    relay.socket.write(JSON.stringify(['EVENT', empty]))
    this.detach(url)
    if (this._wish === null) return
    // Whoever reads both relays goes by the newest: ours again, after that one.
    this._made(this._signed(PROFILE, content, tags, empty.created_at + 1))
    this._settle()
  }

  // Ours for anyone to read from now on, or null to take it down.
  publish(profile: PublicProfile | null): void {
    this._wish = profile
    this._settle()
  }

  // Ask again what a relay put off or never answered.
  check(): void {
    for (const relay of this._relays.values()) {
      if (relay.going !== null) {
        if (relay.tries >= TRIES) relay.refused = relay.going
        relay.going = null
      }
      if (relay.answered || relay.asked === null || this.now() - relay.asked < ANSWER) continue
      this._isLate(relay)
      if (relay.reads < TRIES) relay.asked = null
    }
    this._settle()
  }

  // Someone's by their Nostr key, asked for (unless `ask` is false) when it's
  // not known or a while ago; null until it's here, and when they have none.
  of(key: string, { ask = true }: { ask?: boolean } = {}): Shown | null {
    if (key === this.publicKey) return null
    const asked = this._asked.get(key)
    if (ask && (asked === undefined || this.now() - asked >= AGAIN) && !this.never(key)) {
      this._due.add(key)
      this._soon()
    }
    return this._found.get(key)?.profile ?? null
  }

  // Someone's by their nick on the server we're on.
  ofNick(nick: string, opts: { ask?: boolean } = {}): Shown | null {
    const lowered = ircLower(nick)
    const key = this._nicks.get(lowered)
    if (key === undefined) return null
    const found = this.of(key, opts)
    return found?.irc.includes(ircAddress(lowered, this.server())) ? found : null
  }

  // What IRC says a nick's real name is, null when it's not known any more.
  seen(nick: string, real: string | null): void {
    const lowered = ircLower(nick)
    const key = real === null ? null : keyIn(real)
    if ((this._nicks.get(lowered) ?? null) === key) return
    this._nicks.delete(lowered)
    if (key !== null) this._nicks.set(lowered, key)
    trim(this._nicks)
    this.emit('update')
  }

  renamed(from: string, to: string): void {
    const key = this._nicks.get(ircLower(from))
    this._nicks.delete(ircLower(from))
    this._nicks.delete(ircLower(to))
    if (key !== undefined) this._nicks.set(ircLower(to), key)
  }

  // Only the nicks still around: whoever has another next may be somebody else.
  // `here` gives them, asked only when there's any to forget.
  around(here: () => Iterable<string>): void {
    if (this._nicks.size === 0) return
    const lowered = new Set([...here()].map(ircLower))
    for (const nick of [...this._nicks.keys()]) if (!lowered.has(nick)) this._nicks.delete(nick)
  }

  // Off IRC: who holds which nick isn't known.
  forgetNicks(): void {
    this._nicks.clear()
  }

  // Ours made to match what's wished for, and given to each relay that lacks
  // it. What the relays hold is read first, so another app's isn't lost.
  _settle(): void {
    if (this._wish === undefined || (this._wish === null && this.event === null)) return
    const relays = [...this._relays.values()]
    for (const relay of relays) {
      if (relay.asked !== null) continue
      relay.asked = this.now()
      relay.reads++
      relay.socket.write(
        JSON.stringify(['REQ', MINE, { kinds: [PROFILE], authors: [this.publicKey], limit: 1 }])
      )
    }
    const answered = relays.filter((relay) => relay.answered)
    if (answered.length === 0) return
    if (relays.some((relay) => !relay.answered && !relay.late)) return

    this._sign()
    if (this.event === null) return
    const frame = JSON.stringify(['EVENT', this.event])
    for (const relay of answered) {
      const { id } = this.event
      if ([relay.has, relay.going, relay.refused].includes(id)) continue
      relay.going = id
      relay.tries++
      relay.socket.write(frame)
    }
  }

  // A new one, if the last doesn't say what's wished for.
  _sign(): void {
    const before = this.event
    if (this._wish === undefined) return
    if (this._wish === null && (before === null || !isWritten(before.content))) return
    const content =
      this._wish === null
        ? erase(before!.content)
        : write(this._wish, before === null ? '' : before.content)
    if (before !== null && sameFields(before.content, content)) return
    const at = Math.max(this._seconds(), (before?.created_at ?? 0) + 1)
    this._made(this._signed(PROFILE, content, before?.tags ?? [], at))
    if (this._wish !== null || before === null) return
    // Taken down: relays are asked to delete it too, not only replace it.
    const gone = JSON.stringify(['EVENT', this._deleting(before.id)])
    for (const relay of this._relays.values()) relay.socket.write(gone)
  }

  _made(event: Event): void {
    this.event = event
    for (const relay of this._relays.values()) relay.tries = 0
    this.emit('change')
  }

  _isLate(relay: Relay): void {
    relay.late = true
    this._late.add(relay.url)
  }

  _deleting(id: string): Event {
    const tags = [
      ['e', id],
      ['k', String(PROFILE)]
    ]
    return this._signed(DELETE, '', tags, this._seconds())
  }

  _signed(kind: number, content: string, tags: string[][], at: number): Event {
    return pure.finalizeEvent({ kind, created_at: at, tags, content }, this._secret)
  }

  _seconds(): number {
    return Math.floor(this.now() / 1000)
  }

  _soon(): void {
    if (this._timer !== null || this._relays.size === 0) return
    this._timer = setTimeout(() => {
      this._timer = null
      const keys = [...this._due]
      this._due.clear()
      for (const key of keys) {
        this._asked.delete(key)
        this._asked.set(key, this.now())
      }
      trim(this._asked)
      this._ask([...this._relays.values()], keys)
    }, TOGETHER)
    // Nobody waits for it as ekho closes.
    ;(this._timer as any).unref()
  }

  _ask(relays: Relay[], wanted: string[]): void {
    const keys = wanted.filter((key) => !this.never(key))
    for (let i = 0; i < keys.length; i += BATCH) {
      const id = 'public-' + ++this._subs
      const filter = { kinds: [PROFILE], authors: keys.slice(i, i + BATCH) }
      for (const relay of relays) {
        relay.subs.add(id)
        relay.socket.write(JSON.stringify(['REQ', id, filter]))
      }
    }
  }

  _ondata(relay: Relay, data: any): void {
    if (data.length > MAX_FRAME) return
    const frame = typeof data === 'string' ? data : b4a.toString(data)
    // The socket is shared with your messages: most of it isn't for us.
    if (!frame.includes('"public-') && !(relay.going !== null && frame.includes(relay.going))) {
      return
    }
    let msg: any
    try {
      msg = JSON.parse(frame)
    } catch {
      return
    }
    if (!Array.isArray(msg)) return
    const [type, id] = msg
    if (type === 'OK') {
      const reason = typeof msg[3] === 'string' ? msg[3] : ''
      return this._onok(relay, id, msg[2] === true, reason)
    }
    if (id === MINE) return this._onmine(relay, type, msg[2])
    if (!relay.subs.has(id)) return
    if (type === 'EVENT') return this._onprofile(msg[2])
    if (type === 'EOSE') relay.socket.write(JSON.stringify(['CLOSE', id]))
    if (type === 'EOSE' || type === 'CLOSED') relay.subs.delete(id)
  }

  _onok(relay: Relay, id: string, took: boolean, reason: string): void {
    if (relay.going !== id) return
    if (took || reason.startsWith('duplicate:')) {
      relay.going = null
      relay.has = id
    } else if (FINAL.some((why) => reason.startsWith(why))) {
      relay.going = null
      relay.refused = id
    } else if (reason.startsWith('replaced:')) {
      // It has a newer one, which we haven't seen.
      relay.going = null
      if (relay.tries >= TRIES) {
        relay.refused = id
        return
      }
      relay.asked = null
      relay.answered = false
    }
    // Anything else, as wanting us signed in: again at the next check.
  }

  _onmine(relay: Relay, type: string, event: any): void {
    if (type === 'EVENT') {
      if (!isProfile(event) || event.pubkey !== this.publicKey) return
      if (event.id === this.event?.id) relay.has = event.id
      if (!newer(event, this.event) || !verified(event)) return
      this.event = plain(event)
      relay.has = event.id
      this.emit('change')
      return
    }
    if (type === 'CLOSED') {
      // It won't say: no reason to keep ours from the others.
      if (relay.answered) return
      this._isLate(relay)
      this._settle()
      return
    }
    if (type !== 'EOSE') return
    relay.socket.write(JSON.stringify(['CLOSE', MINE]))
    relay.answered = true
    this._late.delete(relay.url)
    this._settle()
  }

  _onprofile(event: any): void {
    if (!isProfile(event) || !this._asked.has(event.pubkey)) return
    const { pubkey: key, created_at: at, id } = event
    const known = this._found.get(key)
    if (known !== undefined && !newer(event, { created_at: known.at, id: known.id })) return
    if (!verified(event)) return
    const said = read(event.content)
    this._found.delete(key)
    this._found.set(key, { at, id, profile: said === null ? null : { ...said, key, at } })
    trim(this._found)
    this.emit('update')
  }
}

// By date, then the lower id, as relays decide it.
function newer(a: { created_at: number; id: string }, b: typeof a | null): boolean {
  if (b === null) return true
  return a.created_at === b.created_at ? a.id < b.id : a.created_at > b.created_at
}

// One of the wrong shape throws rather than being false.
function verified(event: Event): boolean {
  try {
    return pure.verifyEvent(event)
  } catch {
    return false
  }
}

function isProfile(event: any): event is Event {
  return (
    typeof event === 'object' &&
    event !== null &&
    event.kind === PROFILE &&
    typeof event.id === 'string' &&
    typeof event.pubkey === 'string' &&
    typeof event.content === 'string' &&
    Number.isSafeInteger(event.created_at)
  )
}

// Without what a relay may have put beside it.
function plain({ id, pubkey, created_at, kind, tags, content, sig }: Event): Event {
  return { id, pubkey, created_at, kind, tags, content, sig }
}

function sameFields(a: string, b: string): boolean {
  const sorted = (content: string) => JSON.stringify(Object.entries(parse(content)).sort())
  return a === b || sorted(a) === sorted(b)
}

function parse(content: string): object {
  try {
    return JSON.parse(content) ?? {}
  } catch {
    return {}
  }
}

// The oldest go first.
function trim(map: Map<string, unknown>): void {
  for (const key of map.keys()) {
    if (map.size <= KEEP) return
    map.delete(key)
  }
}
