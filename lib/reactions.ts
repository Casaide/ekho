import { read } from 'anypath/replies'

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

// An answer as it's read in a list or a notification: a reaction in words, and
// a reply without the words it quotes. The Android listener does the same
// (Told.java).
export function withoutQuote(text: string): string {
  const quoted = read(text)
  if (quoted === null) return text
  const { name, words, answer } = quoted
  if (!isEmoji(answer)) return '↩️ ' + name + ': ' + answer
  return 'reacted ' + answer + ' to “' + words.replace(/\.\.\.$/, '…') + '”'
}
