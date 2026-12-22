// How busy a place is, counted by anypath's GeoCarrier: others there in the
// last 5 minutes, their messages in the last hour, and the last one's time.
export interface Busy {
  here: number
  messages: number
  last: number | null
}

// How long after a message a place still counts as talking.
const LIVELY = 10 * 60_000

export function lively(busy: Busy, now: number): boolean {
  return busy.last !== null && now - busy.last < LIVELY
}

// Said short, under a place's name: `5 people here · last message 3m ago`.
// Nobody counted is left out rather than called nobody: places smaller than
// a city never hear who's only reading, and bigger ones not at once.
export function busyLine(busy: Busy, now: number): string {
  const parts: string[] = []
  if (busy.here > 0) parts.push(busy.here + (busy.here === 1 ? ' person' : ' people') + ' here')
  if (busy.last !== null) parts.push('last message ' + since(now - busy.last))
  return parts.join(' · ')
}

function since(ms: number): string {
  const minutes = Math.floor(ms / 60_000)
  if (minutes < 1) return 'just now'
  if (minutes < 60) return minutes + 'm ago'
  if (minutes < 24 * 60) return Math.floor(minutes / 60) + 'h ago'
  return Math.floor(minutes / (24 * 60)) + 'd ago'
}
