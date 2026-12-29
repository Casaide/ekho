// What to hide in a public chat: places, IRC channels and radio channels,
// where anyone can write. People you trust are never hidden; a name or
// nick that only claims to be a contact is held to the sender's limit but
// not the flood rules; strangers to both. Being new, or a chat being busy, is
// never enough to be hidden: it takes flooding, copying, or turning up with a
// flood nobody could read.
//
// A radio packet written out as text (lib/packet-text.ts) is hidden from anyone
// but someone you trust: nobody typed it.
//
// Hidden lines are kept, not dropped: the app shows them as a count to tap.

import { isPacketText } from './packet-text.ts'

export type Hidden = 'muted' | 'fast' | 'flood' | 'repeat' | 'packet'

// `trusted`: proven to be a saved contact (or shown always by the user).
// `claimed`: a nick or node of a saved contact, unproven: anyone can type it.
// `stranger`: anyone else.
export type Standing = 'trusted' | 'claimed' | 'stranger'

const MINUTE = 60_000
// Lines a minute one sender gets: more than anyone chatting types.
const EACH = 15
// Over this many lines a minute from strangers a chat is busy, which is fine
// by itself. Only then is the same line, said by this many already, a copy.
const BUSY = 20
const COPIES = 5
// Over this many, nobody can read along: a flood. While it lasts, strangers
// who turned up with it are hidden, and the rest get this many a minute.
const FLOOD = 60
const FLOODED_EACH = 4
// Lines that queued up while we were away (the phone asleep, the radio not
// connected) all arrive at once: this long isn't counted towards any rate.
const CATCH_UP = 20_000
// Not running for this long, by the clock, the phone slept.
const SLEPT = 15_000
// Senders remembered per chat; past that, the one quiet longest goes.
const SENDERS = 1000

interface Sender {
  // When their first line reached us: never the time they wrote on it.
  first: number
  times: number[]
}

interface Chat {
  // Strangers' lines in the last minute, as many as the limits need.
  lines: { at: number; shape: string }[]
  // When the flood on now began; null without one.
  flood: number | null
  senders: Map<string, Sender>
}

export default class Shield {
  now: () => number
  // Senders the user muted, by `senderKey`.
  muted: Set<string>

  _chats: Map<string, Chat>
  _catching: number
  _ticked: number | null

  constructor(opts: { now?: () => number; muted?: Iterable<string> } = {}) {
    this.now = opts.now ?? Date.now
    this.muted = new Set(opts.muted ?? [])
    this._chats = new Map()
    this._catching = -Infinity
    this._ticked = null
  }

  // Why a line from `sender` in `chat` is hidden, or null to show it.
  // `text`: what it says, to tell copies. `old`: said before we were
  // listening (a place's replay, another device's history), so not counted
  // towards any rate. `pasted`: it goes on from their message before, so it's
  // part of what they're showing.
  judge(
    chat: string,
    sender: string,
    standing: Standing,
    opts: { text?: string; old?: boolean; pasted?: boolean } = {}
  ): Hidden | null {
    if (standing === 'trusted') return null
    // Counted towards nothing: a stream of them must hide nobody who's talking.
    // Before mute, so unmuting never brings one back.
    if (opts.pasted !== true && isPacketText(opts.text ?? '')) return 'packet'
    if (this.muted.has(sender)) return 'muted'

    this._slept()
    const now = this.now()
    const old = opts.old === true
    const c = this._chat(chat)
    // Heard from before we were listening: here before any flood now.
    const s = c.senders.get(sender) ?? { first: old ? -Infinity : now, times: [] }
    c.senders.delete(sender)
    c.senders.set(sender, s)
    if (c.senders.size > SENDERS) c.senders.delete(c.senders.keys().next().value!)
    if (old || now < this._catching) return null

    // Only as many times as a limit needs: a flood costs no more per line.
    s.times = s.times.filter((at) => now - at < MINUTE).slice(-EACH)
    s.times.push(now)
    const fast = s.times.length > EACH ? 'fast' : null
    // Past their own limit it's hidden already, and counts towards no flood:
    // one person can't make one that hides everyone else.
    if (standing === 'claimed' || fast !== null) return fast

    const shape = shapeOf(opts.text ?? '')
    c.lines = recent(c.lines, now).slice(-FLOOD)
    const copies = shape === '' ? 0 : c.lines.filter((l) => l.shape === shape).length
    c.lines.push({ at: now, shape })
    if (c.lines.length <= FLOOD) c.flood = null
    else c.flood ??= now
    if (c.flood !== null) {
      if (s.first > c.flood - MINUTE) return 'flood'
      if (s.times.length > FLOODED_EACH) return 'fast'
    }
    if (c.lines.length > BUSY && copies >= COPIES) return 'flood'
    return null
  }

  // Whether a chat is flooded now: over within a minute of calming.
  flooded(chat: string): boolean {
    return recent(this._chats.get(chat)?.lines ?? [], this.now()).length > FLOOD
  }

  // Lines that waited while we were away are about to arrive together:
  // for a moment, how fast they come says nothing about who sent them.
  catchUp(): void {
    this._catching = this.now() + CATCH_UP
  }

  // Whether that's still so.
  get catching(): boolean {
    this._slept()
    return this.now() < this._catching
  }

  // Called every few seconds while the app runs, so a gap says the phone
  // slept, whether or not Android said so. A line can wake it before the
  // next tick, so each line looks too.
  tick(): void {
    this._slept()
    this._ticked = this.now()
  }

  _slept(): void {
    if (this._ticked === null || this.now() - this._ticked <= SLEPT) return
    this._ticked = this.now()
    this.catchUp()
  }

  _chat(id: string): Chat {
    let chat = this._chats.get(id)
    if (chat === undefined) {
      chat = { lines: [], flood: null, senders: new Map() }
      this._chats.set(id, chat)
    }
    return chat
  }
}

function recent<T extends { at: number }>(lines: T[], now: number): T[] {
  return lines.filter((l) => now - l.at < MINUTE)
}

// What a line says less what a spammer changes between copies: case,
// numbers and signs. Empty for one too short to tell (`hi`, 👍, `73`).
function shapeOf(text: string): string {
  const letters = text.toLowerCase().replace(/[^\p{L}]/gu, '')
  return letters.length < 4 ? '' : letters.slice(0, 100)
}

// Whether a line is long enough that the same words from someone else
// aren't chance: 20 characters or more, or a link. "hi" and 👍 never fold.
export function foldable(text: string): boolean {
  return text.trim().length >= 20 || /https?:\/\//i.test(text)
}

// A name as it looks: case, accents, and letters that look alike in other
// alphabets or as digits all the same, so `Ivаn` (a Cyrillic а) and `lvan`
// look like `ivan`.
export function skeleton(name: string): string {
  let found = SKELETONS.get(name)
  if (found === undefined) {
    if (SKELETONS.size >= 10_000) SKELETONS.clear()
    found = shape(name)
    SKELETONS.set(name, found)
  }
  return found
}

// Names seen, as they look: drawn again and again, worked out once.
const SKELETONS = new Map<string, string>()

function shape(name: string): string {
  return name
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, '')
    .split('')
    .map((c) => LOOKALIKE[c] ?? c)
    .join('')
}

const LOOKALIKE: Record<string, string> = {
  // Cyrillic
  а: 'a',
  в: 'b',
  с: 'c',
  е: 'e',
  н: 'h',
  і: 'l',
  ј: 'j',
  к: 'k',
  м: 'm',
  о: 'o',
  р: 'p',
  т: 't',
  у: 'y',
  х: 'x',
  ѕ: 's',
  // Greek
  α: 'a',
  β: 'b',
  ε: 'e',
  ι: 'l',
  κ: 'k',
  ν: 'v',
  ο: 'o',
  ρ: 'p',
  τ: 't',
  υ: 'u',
  χ: 'x',
  // Digits and Latin look-alikes
  '0': 'o',
  '1': 'l',
  '3': 'e',
  '5': 's',
  i: 'l'
}
