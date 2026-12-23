import b4a from 'b4a'
import { each, field, number } from './raw.ts'

// Why Android says ekho's process ended (packages/bare-foreground-service-
// android, lastExit), as lines for the log: with a crash in native code
// nothing here had a chance to write one.

export interface Exit {
  reason: string
  status: number
  description: string
  at: number
  // An uncaught Java exception's.
  stack?: string
}

// The most lines of a stack: past that it's the system's own.
const DEEP = 40

// `trace`: what Android wrote of it, a tombstone for a native crash, text for
// a freeze.
export function lastExit(exit: Exit, trace: Uint8Array | null): string {
  const { reason, status, description, at, stack } = exit
  const said = description === '' ? '' : ', ' + description
  const lines = [`ended by itself at ${new Date(at).toISOString()}: ${reason} (${status}${said})`]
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
    lines.push(`  ${words(frame, 6)} ${words(frame, 4)}+${number(frame, 5) ?? 0}`)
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
