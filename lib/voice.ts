import type { Voice } from './types.ts'

// How many levels a note's shape has: as many as fit beside its button on the
// narrowest phone.
export const LEVELS = 32
// What it's recorded at, in bytes a second: a voice is clear, and forty seconds
// fit in a message on Bitchat, whose apps record the same way.
export const RATE = 2500
// The longest, in ms, and the most bytes one that long takes.
export const LONGEST = 10 * 60_000
export const MOST = 2 * 1024 * 1024
// What a file says about itself besides its sound, in bytes.
const AROUND = 8 * 1024

const SHAPE = new RegExp('^[0-9a-f]{' + LEVELS + '}$')

// How loud a note was from start to end, as a digit (0 to f) a level: `levels`
// are what was heard while it was recorded, each 0 to 1. The loudest fills the
// height, so a quiet voice has a shape too.
export function shapeOf(levels: number[]): string {
  if (levels.length === 0) return '0'.repeat(LEVELS)
  const loudest = Math.max(...levels, 0.02)
  let shape = ''
  for (let n = 0; n < LEVELS; n++) {
    const from = Math.floor((n * levels.length) / LEVELS)
    const to = Math.max(from + 1, Math.floor(((n + 1) * levels.length) / LEVELS))
    const loud = Math.max(...levels.slice(from, to)) / loudest
    // As it's heard: half as loud to the ear is far less than half the level.
    shape += Math.round(Math.sqrt(loud) * 15).toString(16)
  }
  return shape
}

// Each level, 0 to 1; none for a note that came without its shape.
export function levelsOf(shape: string): number[] {
  return [...shape].map((digit) => parseInt(digit, 16) / 15)
}

// What someone says about a note of theirs, or null if it can't be one.
export function readVoice(said: any): Voice | null {
  if (typeof said !== 'object' || said === null) return null
  const { ms, shape } = said
  if (!Number.isSafeInteger(ms) || ms <= 0 || ms > LONGEST * 2) return null
  if (shape !== '' && !(typeof shape === 'string' && SHAPE.test(shape))) return null
  return { ms, shape }
}

// The longest that fits in `bytes`, in ms.
export function longest(bytes: number): number {
  return Math.min(LONGEST, Math.floor(((bytes - AROUND) / RATE) * 1000))
}

// `0:07`, `12:30`.
export function lasts(ms: number): string {
  const seconds = Math.max(0, Math.round(ms / 1000))
  return Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0')
}

// What a note is called where only its file shows, as on an ekho from before
// them, and to Bitchat's apps, which know one by it.
export function noteName(now: number): string {
  const at = new Date(now)
  const two = (...parts: number[]) => parts.map((p) => String(p).padStart(2, '0')).join('')
  const day = at.getFullYear() + two(at.getMonth() + 1, at.getDate())
  return 'voice_' + day + '_' + two(at.getHours(), at.getMinutes(), at.getSeconds()) + '.m4a'
}

// How long an MP4 sound says it lasts, in ms, or null if it isn't one: a note
// from Bitchat says nothing else about itself.
export function soundLength(data: Uint8Array): number | null {
  const moov = boxIn(data, 0, data.byteLength, 'moov')
  const head = moov && boxIn(data, moov.from, moov.to, 'mvhd')
  if (!head) return null
  const long = data[head.from] === 1
  const at = head.from + (long ? 20 : 12)
  if (at + (long ? 12 : 8) > head.to) return null
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength)
  const scale = view.getUint32(at)
  const length = long ? Number(view.getBigUint64(at + 4)) : view.getUint32(at + 4)
  const ms = Math.round((length / scale) * 1000)
  return Number.isSafeInteger(ms) && ms > 0 ? ms : null
}

// Where what's in the first box of a kind starts and ends.
function boxIn(
  data: Uint8Array,
  from: number,
  to: number,
  kind: string
): { from: number; to: number } | null {
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength)
  let at = from
  while (at + 8 <= to) {
    const name = String.fromCharCode(...data.subarray(at + 4, at + 8))
    let size = view.getUint32(at)
    let head = 8
    if (size === 1 && at + 16 <= to) {
      size = Number(view.getBigUint64(at + 8))
      head = 16
    }
    // To the end of the file.
    if (size === 0) size = to - at
    if (size < head || at + size > to) return null
    if (name === kind) return { from: at + head, to: at + size }
    at += size
  }
  return null
}
