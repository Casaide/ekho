import { withoutSource } from 'anypath/source'
import type { Message } from './types.ts'

// A message's words, or `text` for them (a translation), without what on a
// machine it's from, where that's shown over them.
export function wordsOf(msg: Message, text: string = msg.text): string {
  return msg.source === undefined ? text : withoutSource(text, msg.source)
}
