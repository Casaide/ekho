import { read } from 'anypath/replies'
import { bare } from './nicks.ts'

// Only emoji, and few: anything else is words. A number is one only as a
// keycap, so a code is never taken for a reaction.
export function isEmoji(text: string): boolean {
  if ([...text].length > 10 || /[\p{L}\s]|\p{N}(?!\uFE0F?\u20E3)/u.test(text)) return false
  return /\p{Extended_Pictographic}|\p{Regional_Indicator}|\u20E3/u.test(text)
}

// Whether a message is only an emoji, on what its text quotes.
export function isReaction(text: string): boolean {
  const quoted = read(text)
  return quoted !== null && isEmoji(quoted.answer)
}

// The emoji of a reaction by radio to a message that isn't here (`↩️ 👍`), or
// null for any other text.
export function loneReaction(text: string): string | null {
  const emoji = /^↩\uFE0F? (\S+)$/.exec(text)?.[1]
  return emoji !== undefined && isEmoji(emoji) ? emoji : null
}

// An answer as it's read in a list or a notification: a reaction in words, and
// a reply without the words it quotes. The Android listener does the same
// (Told.java). `tidy` is what else is done to its words.
export function withoutQuote(text: string, tidy: (text: string) => string): string {
  const quoted = read(text)
  if (quoted === null) {
    const emoji = loneReaction(text)
    return emoji === null ? tidy(text) : 'reacted ' + emoji
  }
  const { name, words, answer } = quoted
  if (!isEmoji(answer)) return '↩️ ' + tidy(bare(name)) + ': ' + tidy(answer)
  return 'reacted ' + answer + ' to “' + tidy(words.replace(/\.\.\.$/, '…')) + '”'
}
