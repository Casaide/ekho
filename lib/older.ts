import type { Command, Message, Via } from './types.ts'
import type { Status } from './messenger.ts'
import type { Entry } from './hub.ts'

// A contact's log was called `ble` when only Bluetooth carried it, with
// `direct` on a message once the internet did too. Chats saved then are read
// here as they are now; and between linked devices it's still called that,
// as the other one may be an older ekho.

type Named = { via: Via | null }

// A message as it was saved, or as it came from a linked device, in place.
// One that says how it went (`link`, null if that isn't known) is a newer
// ekho's; for the rest, one still waiting hasn't gone over anything.
export function read(msg: Message): Message {
  const was = msg as any
  const old = was.via === 'ble' || was.also === 'ble'
  rename(was, 'ble', 'log')
  if (was.link === null) delete was.link
  else if (old && was.link === undefined && went(msg)) {
    msg.link = was.direct === true ? 'direct' : 'bluetooth'
  }
  delete was.direct
  return msg
}

// A message as a linked device is told of it.
export function write(msg: Message): Message {
  if (msg.via !== 'log' && msg.also !== 'log') return msg
  const told: any = { ...msg, link: msg.link ?? null }
  rename(told, 'log', 'ble')
  if (msg.via === 'log' && msg.link === 'direct') told.direct = true
  return told
}

// The same for a whole entry of the feed.
export function readEntry(entry: Entry): Entry {
  return over(entry, read, 'ble', 'log')
}

export function writeEntry(entry: Entry): Entry {
  return over(entry, write, 'log', 'ble')
}

export function readCommand(command: Command): Command {
  return isVia(command, 'ble') ? ({ ...command, via: 'log' } as Command) : command
}

export function writeCommand(command: Command): Command {
  return isVia(command, 'log') ? ({ ...command, via: 'ble' } as never) : command
}

function over(entry: Entry, each: (msg: Message) => Message, from: string, to: string): Entry {
  if (entry.type === 'message' || entry.type === 'update') {
    return { ...entry, msg: each(entry.msg) }
  }
  if (entry.type === 'status') return { ...entry, status: ways(entry.status, from, to) }
  if (entry.type !== 'state') return entry
  const threads: Record<string, Message[]> = {}
  for (const [id, thread] of Object.entries(entry.state.threads)) threads[id] = thread.map(each)
  return {
    ...entry,
    state: { ...entry.state, threads },
    status: ways(entry.status, from, to)
  }
}

function ways(status: Status, from: string, to: string): Status {
  if (!status?.live?.some((via) => via === from)) return status
  return { ...status, live: status.live.map((via) => (via === from ? to : via) as Via) }
}

// Whether a link has carried it: not while it waits, or once it failed.
function went(msg: Message): boolean {
  return msg.state !== 'sending' && msg.state !== 'failed'
}

function isVia(command: Command, via: string): boolean {
  return command?.type === 'send' && (command as Named).via === via
}

function rename(msg: any, from: string, to: string): void {
  if (msg.via === from) msg.via = to
  if (msg.also === from) msg.also = to
  if (msg.proof?.via === from) msg.proof = { ...msg.proof, via: to }
}
