import b4a from 'b4a'
import { each, field, number } from './raw.ts'

// Why Android says ekho's process ended (packages/bare-foreground-service-
// android, exits), as lines for the log: with a crash in native code
// nothing here had a chance to write one.

export interface Exit {
  process: string
  reason: string
  status: number
  description: string
  // How much on screen it was, 100 being in front, and the kB it held.
  importance: number
  memory: number
  at: number
  // An uncaught Java exception's.
  stack?: string
}

// The most lines of a stack: past that it's the system's own.
const DEEP = 25

// Whether it's an error, or only worth a line. One beside the main process
// (`app:pick`) is Android's to take back once it's idle.
export function isFault({ process, reason }: Exit): boolean {
  if (reason === 'closed') return false
  return !process.includes(':') || (reason !== 'low memory' && reason !== 'other')
}

// `trace`: what Android wrote of it, a tombstone for a native crash, text for
// a freeze.
export function lastExit(exit: Exit, trace: Uint8Array | null): string {
  const { process, reason, status, description, importance, memory, at, stack } = exit
  const about = [`status ${status}`, `importance ${importance}`, `${Math.round(memory / 1024)} MB`]
  if (description !== '') about.push(description)
  const when = new Date(at).toISOString()
  const lines = [`${process} ended at ${when}: ${reason} (${about.join(', ')})`]
  if (stack !== undefined) lines.push(...first(stack))
  if (trace !== null) {
    lines.push(...(reason === 'native crash' ? tombstone(trace) : mainThread(b4a.toString(trace))))
  }
  return lines.join('\n')
}

// What stopped it, and where its thread was. The fields are Android's own, in
// system/core/debuggerd/proto/tombstone.proto.
function tombstone(data: Uint8Array): string[] {
  const lines: string[] = []
  const signal = field(data, 10)
  if (signal !== null) lines.push(words(signal, 2) + ' ' + words(signal, 4))
  const abort = words(data, 14)
  if (abort !== '') lines.push(abort)
  for (const cause of each(data, 15)) lines.push(words(cause, 1))

  const tid = number(data, 6)
  const entry = each(data, 16).find((thread) => number(thread, 1) === tid)
  const thread = entry === undefined ? null : field(entry, 2)
  if (thread === null) return lines
  lines.push('on ' + words(thread, 2))
  for (const frame of each(thread, 4).slice(0, DEEP)) {
    // A library without its functions' names still has where in it.
    const name = words(frame, 4)
    const at = name === '' ? '' : ` ${name}+${number(frame, 5) ?? 0}`
    lines.push(`  ${words(frame, 6)} 0x${(number(frame, 1) ?? 0).toString(16)}${at}`)
  }
  return lines
}

function words(data: Uint8Array, wanted: number): string {
  const found = field(data, wanted)
  return found === null ? '' : b4a.toString(found)
}

// A freeze's trace has every thread; the one that froze is "main".
function mainThread(text: string): string[] {
  const from = text.indexOf('"main"')
  return from === -1 ? [] : first(text.slice(from).split('\n\n')[0])
}

function first(text: string): string[] {
  return text.trim().split('\n').slice(0, DEEP)
}
