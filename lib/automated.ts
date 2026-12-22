// Lines that look automated: canned replies, a phrase said again and
// again, the same line word for word, answers faster than anyone types.
//
// It marks lines, never people: a real person can have an auto-reply on,
// or share a nick with a bot, and their own lines look normal again. Nothing
// is hidden; the line carries why, said in plain words behind a tap.
//
// Only what was said and when it reached us: no model, no network, any
// language.

import b4a from 'b4a'

export type Tell =
  // A phrase of theirs, said `times` times in their last lines.
  | { kind: 'phrase'; words: string; times: number }
  // This whole line, word for word, said before: `minutes` ago.
  | { kind: 'again'; minutes: number }
  // Answered `seconds` after the line before, faster than anyone types, and
  // not for the first time.
  | { kind: 'fast'; seconds: number }

const MINUTE = 60_000
// Their lines looked back over, and for how long.
const LINES = 20
const SPAN = 2 * 60 * MINUTE
// A phrase counts with this many words, said this often.
const WORDS = 3
const PHRASE = 3
// A line said again counts this long or longer, so "hi" and 👍 never do,
// and this long after: sooner is a resend, or a repeat folded as spam.
const AGAIN = 20
const AGAIN_AFTER = 10 * MINUTE
// Characters a second nobody types, on a line at least this long.
const TYPED = 10
const QUICK = 40
// Fast answers apart in time, counted as one burst (a paste is one), and
// how many bursts make it a tell.
const BURST = MINUTE
const BURSTS = 2
// A line this long, in UTF-8 bytes as IRC counts them, may have been split
// by the client sending it, its next part arriving at once.
const SPLIT = 350
// Senders remembered per chat; past that, the one quiet longest goes.
const SENDERS = 500

interface Line {
  time: number
  words: string
  phrases: string[]
  bytes: number
  // Answered too fast to have been typed.
  fast: boolean
}

export default class Tells {
  _chats: Map<string, Map<string, Line[]>>

  constructor() {
    this._chats = new Map()
  }

  // What gives a line away as automated, or null. `ours`: when we last
  // wrote in the chat, or null: an answer is timed from their own line
  // before or ours, whichever came later, never someone else's, as people
  // in a chat type at once. `old`: said
  // before we were listening (another device's history, a place's replay),
  // so it counts as said but its time says nothing about typing. `paced`:
  // its path can hold lines back and let them go together (a radio, a
  // bridge from one), so speed says nothing either.
  note(
    chat: string,
    sender: string,
    text: string,
    time: number,
    opts: { ours?: number | null; old?: boolean; paced?: boolean } = {}
  ): Tell | null {
    const lines = this._lines(chat, sender).filter((l) => time - l.time < SPAN)
    const before = lines.slice(-(LINES - 1))
    const words = plain(text)
    const phrases = sentences(text)
    const last = before.at(-1)
    const since = Math.max(last?.time ?? -Infinity, opts.ours ?? -Infinity)
    const fast =
      opts.old !== true &&
      opts.paced !== true &&
      since !== -Infinity &&
      text.length >= QUICK &&
      (last === undefined || last.bytes < SPLIT) &&
      (time - since) * TYPED < text.length * 1000

    const line = { time, words, phrases, bytes: b4a.byteLength(text), fast }
    const kept = [...before, line]
    this._chats.get(chat)!.set(sender, kept)

    // The phrase said most, if often enough, counting this line's. A line
    // sent again soon after, by hand when it seemed lost, counts once.
    const said = kept.filter(
      (l, i) => !kept.slice(0, i).some((e) => e.words === l.words && l.time - e.time < AGAIN_AFTER)
    )
    let phrase: { words: string; times: number } | null = null
    for (const p of new Set(phrases)) {
      if (p.split(' ').length < WORDS) continue
      const times = said.reduce((n, l) => n + l.phrases.filter((q) => q === p).length, 0)
      if (times >= PHRASE && (phrase === null || times > phrase.times)) phrase = { words: p, times }
    }
    if (phrase !== null) return { kind: 'phrase', ...phrase }

    if (words.length >= AGAIN) {
      const same = [...before]
        .reverse()
        .find((l) => l.words === words && time - l.time >= AGAIN_AFTER)
      if (same !== undefined) {
        return { kind: 'again', minutes: Math.round((time - same.time) / MINUTE) }
      }
    }

    if (fast) {
      let bursts = 0
      // A burst from its first line: steady quick answers are many bursts.
      let start = -Infinity
      for (const l of kept) {
        if (!l.fast || l.time - start < BURST) continue
        bursts++
        start = l.time
      }
      if (bursts >= BURSTS) return { kind: 'fast', seconds: Math.round((time - since) / 1000) }
    }
    return null
  }

  _lines(chat: string, sender: string): Line[] {
    let senders = this._chats.get(chat)
    if (senders === undefined) {
      senders = new Map()
      this._chats.set(chat, senders)
    }
    const lines = senders.get(sender) ?? []
    senders.delete(sender)
    senders.set(sender, lines)
    if (senders.size > SENDERS) senders.delete(senders.keys().next().value!)
    return lines
  }
}

// Why a line looks automated, in plain words.
export function why(tell: Tell): string {
  if (tell.kind === 'phrase') {
    return 'said "' + tell.words + '" ' + tell.times + ' times in their last ' + LINES + ' lines'
  }
  if (tell.kind === 'again') {
    return tell.minutes < 1
      ? 'said this word for word just before'
      : 'said this word for word ' + ago(tell.minutes)
  }
  return 'answered ' + (tell.seconds < 1 ? 'at once' : 'in ' + tell.seconds + ' s') + ', again'
}

function ago(minutes: number): string {
  if (minutes < 60) return minutes + (minutes === 1 ? ' minute ago' : ' minutes ago')
  const hours = Math.round(minutes / 60)
  return hours + (hours === 1 ? ' hour ago' : ' hours ago')
}

// A line as words alone: any case, no punctuation or emoji.
function plain(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
}

// A line's sentences, as words alone.
function sentences(text: string): string[] {
  return text
    .split(/(?<=[.!?…])\s+/)
    .map(plain)
    .filter((s) => s !== '')
}
