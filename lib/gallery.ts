import { read } from 'anypath/replies'
import { parseChannels } from './channel-link.ts'
import { links } from './links.ts'
import { parseSettings } from './radio-plan.ts'
import { parsePosition } from './position.ts'
import { parseLink } from './radio-link.ts'
import type { Message } from './types.ts'

// A link someone shared, and the latest message it's in.
export interface SharedLink {
  url: string
  msg: Message
}

// What's in a chat besides its words, the latest first.
export interface Gallery {
  files: Message[]
  links: SharedLink[]
}

// Every file and link in a conversation. A link sent more than once is there
// once; one a reply only quotes isn't, nor one that opens no page.
export function gallery(thread: Message[]): Gallery {
  const files: Message[] = []
  const found = new Map<string, SharedLink>()
  for (const msg of [...thread].reverse()) {
    // Something that happened: nobody shared it.
    if (msg.notice === true) continue
    if (msg.file !== undefined) {
      files.push(msg)
      continue
    }
    for (const url of links(read(msg.text)?.answer ?? msg.text)) {
      if (!found.has(url) && !opensHere(url)) found.set(url, { url, msg })
    }
  }
  return { files, links: [...found.values()] }
}

// A radio's link, a radio channel's, a radio's settings, or a position: ekho shows it itself.
export function opensHere(url: string): boolean {
  return [parseLink, parseChannels, parseSettings, parsePosition].some((read) => read(url) !== null)
}
