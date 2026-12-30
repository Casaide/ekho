import { question } from 'anypath/choices'
import { withoutSource } from 'anypath/source'
import { read } from 'anypath/replies'
import { withoutTags } from './bridge-tags.ts'
import { links } from './links.ts'
import { pictureOf, saying } from './alerts.ts'
import type { Message } from './types.ts'

// What chats still need of what's kept beside them: the links whose previews
// they show, the pictures alerts name, and the words that may be translated.
export interface Wanted {
  links: Set<string>
  pictures: Set<string>
  words: Set<string>
}

// How many are read before the screen has its turn.
const AT_ONCE = 500

export async function wanted(messages: Iterable<[string, Message]>): Promise<Wanted> {
  const all: Wanted = { links: new Set(), pictures: new Set(), words: new Set() }
  let read = 0
  // As they are now: one moved to another chat meanwhile would be missed.
  for (const [id, msg] of [...messages]) {
    if (++read % AT_ONCE === 0) await new Promise((resolve) => setImmediate(resolve))
    for (const words of said(msg)) {
      all.words.add(words)
      for (const url of links(words)) all.links.add(url)
    }
    if (msg.alert === undefined) continue
    const picture = pictureOf(id, msg.alert)
    if (picture !== null) all.pictures.add(picture)
  }
  return all
}

// Every way a message's words are shown, or were typed.
function said(msg: Message): string[] {
  const { text, choices, source, wrote, alert } = msg
  const alone = source === undefined ? text : withoutSource(text, source)
  const asked = choices === undefined ? alone : question(alone, choices)
  const all = [text, alone, asked, withoutTags(asked), read(text)?.answer, wrote]
  if (alert !== undefined) all.push(saying(alert))
  return all.filter((words) => words !== undefined && words !== null) as string[]
}
