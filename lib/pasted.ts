import b4a from 'b4a'
import { invited } from './connect.ts'
import { MAX_TEXT } from './irc.ts'
import { parseReport } from './signal-report.ts'
import { read as readReply } from 'anypath/replies'
import type { Message } from './types.ts'

// IRC sends every line of a paste as a message of its own. Here they're one
// message again, told by how fast they come: sooner after the line before than
// anyone types and sends one.
const QUICK = 500
// Many clients and servers let a paste's first lines through together, then
// hold the rest to one every couple of seconds. So once two came quickly, or
// where a line is indented, as nobody starts a message, this long will do.
const HELD = 2500
// The most one message takes; what comes after starts the next.
const LINES = 60
const LONGEST = 4000

// The message in a chat that the next line may belong to.
export interface Block {
  msg: Message
  // Its last line, and when that came.
  last: string
  at: number
  lines: number
  // Whether it's known to be a paste.
  pasted: boolean
}

export function start(msg: Message, pasted = false): Block {
  return { msg, last: msg.text, at: msg.time, lines: 1, pasted }
}

// Whether a line goes on from a block: over the same path, from the same
// sender, with the same said of who they are, so one mark is true of it all.
export function follows(block: Block, line: Message): boolean {
  const { msg } = block
  const gap = line.time - block.at
  const wait = block.pasted || /^\s+\S/.test(line.text) ? HELD : QUICK
  return (
    gap >= 0 && gap <= wait && sameSender(msg, line) && plain(msg) && plain(line) && !answers(line)
  )
}

export function full(block: Block, line: Message): boolean {
  return block.lines >= LINES || block.msg.text.length + line.text.length >= LONGEST
}

// A line put at the end of its block. One cut only because IRC takes no longer
// goes on where it was cut.
export function add(block: Block, line: Message): void {
  block.msg.text += (isCut(block.last, line.text) ? '' : '\n') + line.text
  block.last = line.text
  block.at = line.time
  block.lines++
  block.pasted = true
}

// Whether `line` was as long as ekho sends one, with no room for the next
// character.
function isCut(line: string, next: string): boolean {
  const [first = ''] = next
  const size = b4a.byteLength(line)
  return size <= MAX_TEXT && size + b4a.byteLength(first) > MAX_TEXT
}

function sameSender(a: Message, b: Message): boolean {
  return (
    a.state === 'received' &&
    b.state === 'received' &&
    a.via === 'irc' &&
    b.via === 'irc' &&
    // Come another way too: what's said of that is true only of what did.
    a.also === undefined &&
    a.from === b.from &&
    a.address === b.address &&
    a.unnamed === b.unnamed &&
    a.proof?.kind === b.proof?.kind &&
    a.proof?.key === b.proof?.key
  )
}

// Words someone wrote on IRC itself. A bridge's nick (`name|mt`) speaks for a
// radio or a place, whose messages come whole and may come another way too; an
// action, an emoji on a message, a signal report and a line asking to connect
// are each shown their own way.
function plain(msg: Message): boolean {
  const name = msg.from ?? msg.address!
  const quoted = readReply(msg.text)
  return (
    !/\|[a-z]{2}$/i.test(name) &&
    !msg.text.startsWith('* ' + name + ' ') &&
    invited(msg.text) === null &&
    parseReport(msg.text) === null &&
    // An emoji on a message, as text: an answer with no words.
    (quoted === null || /\p{L}/u.test(quoted.answer))
  )
}

// A reply may be several lines, but one never starts in the middle of a paste.
function answers(line: Message): boolean {
  return readReply(line.text) !== null
}
