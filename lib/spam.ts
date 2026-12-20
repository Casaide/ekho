// What to hide in a public chat: places, IRC channels and radio channels,
// where anyone can write. People you trust are never hidden; a name or
// nick that only claims to be a contact is held to the sender's limit but
// not the flood rule; strangers to both.
//
// Hidden lines are kept, not dropped: the app shows them as a count to tap.

export type Hidden = 'muted' | 'fast' | 'flood' | 'repeat'

// `trusted`: proven to be a saved contact (or shown always by the user).
// `claimed`: a nick or node of a saved contact, unproven: anyone can type it.
// `stranger`: anyone else.
export type Standing = 'trusted' | 'claimed' | 'stranger'

const MINUTE = 60_000
// A sender is new to a chat for this long after their first line there,
// and a flood lasts this long after it calms.
const FRESH = 10 * MINUTE
// Lines a minute one sender gets, and in a flood, one seen before it.
const EACH = 5
const FLOODED_EACH = 2
// Lines a minute from strangers, all told, that make a flood.
const FLOOD = 20
// Senders remembered per chat; past that, the one quiet longest goes.
const SENDERS = 1000

interface Sender {
  // When their first line reached us: never the time they wrote on it.
  first: number
  times: number[]
}

interface Chat {
  lines: number[]
  until: number
  senders: Map<string, Sender>
}

export default class Shield {
  now: () => number
  // Senders the user muted, by `senderKey`.
  muted: Set<string>

  _chats: Map<string, Chat>

  constructor(opts: { now?: () => number; muted?: Iterable<string> } = {}) {
    this.now = opts.now ?? Date.now
    this.muted = new Set(opts.muted ?? [])
    this._chats = new Map()
  }

  // Why a line from `sender` in `chat` is hidden, or null to show it.
  // `old`: said before we were listening (a place's replay, another
  // device's history), so not counted towards any rate.
  judge(
    chat: string,
    sender: string,
    standing: Standing,
    opts: { old?: boolean } = {}
  ): Hidden | null {
    if (standing === 'trusted') return null
    if (this.muted.has(sender)) return 'muted'

    const now = this.now()
    const c = this._chat(chat)
    // Heard from before we were listening: not new here.
    const s = c.senders.get(sender) ?? { first: opts.old === true ? now - FRESH : now, times: [] }
    c.senders.delete(sender)
    c.senders.set(sender, s)
    if (c.senders.size > SENDERS) c.senders.delete(c.senders.keys().next().value!)
    // Heard from before: here before any flood now, but counted nowhere.
    if (opts.old === true) return null

    // Only as many times as a limit needs: a flood costs no more per line.
    s.times = s.times.filter((at) => now - at < MINUTE).slice(-EACH)
    s.times.push(now)
    if (standing === 'claimed') return s.times.length > EACH ? 'fast' : null

    c.lines = c.lines.filter((at) => now - at < MINUTE).slice(-FLOOD)
    c.lines.push(now)
    if (c.lines.length > FLOOD) c.until = now + FRESH
    if (now < c.until) {
      if (now - s.first < FRESH) return 'flood'
      return s.times.length > FLOODED_EACH ? 'fast' : null
    }
    return s.times.length > EACH ? 'fast' : null
  }

  // Whether a chat is flooded now.
  flooded(chat: string): boolean {
    return this.now() < (this._chats.get(chat)?.until ?? 0)
  }

  _chat(id: string): Chat {
    let chat = this._chats.get(id)
    if (chat === undefined) {
      chat = { lines: [], until: 0, senders: new Map() }
      this._chats.set(id, chat)
    }
    return chat
  }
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
