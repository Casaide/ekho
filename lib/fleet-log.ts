// One thing in a room said or did something, as its Master Control passed it
// on: an event, or a command someone ran.
export interface Entry {
  kind: 'event' | 'run'
  name: string
  // What an event carried, in short.
  detail: string
  // Whose doing it was, where that's known.
  who: string | null
  // How a command ended, or null when nobody answered.
  ok: boolean | null
  at: number
}

const MOST_ENTRIES = 200
const MOST_THINGS = 100
const LONGEST = 160

// Everything the things in a room reported lately, oldest first, whether or
// not it's worth a line in the chat. Never saved: a Master Control that keeps
// a record is asked for it again at the next start.
export default class FleetLog {
  // How far into that record this is.
  last: number

  _things: Map<string, Entry[]>

  constructor() {
    this.last = 0
    this._things = new Map()
  }

  of(thing: string): Entry[] {
    return this._things.get(thing) ?? []
  }

  add(thing: string, entry: Entry): void {
    let entries = this._things.get(thing)
    if (entries === undefined) {
      if (this._things.size >= MOST_THINGS) return
      this._things.set(thing, (entries = []))
    }
    entries.push(entry)
    if (entries.length > MOST_ENTRIES) entries.shift()
  }

  clear(): void {
    this.last = 0
    this._things.clear()
  }
}

// What an event carries, in one short line.
export function inShort(payload: unknown): string {
  const said =
    typeof payload === 'object' && payload !== null && !Array.isArray(payload)
      ? Object.entries(payload)
          .map(([name, value]) => name + ' ' + plain(value))
          .join(' · ')
      : plain(payload)
  const line = said
    .slice(0, LONGEST * 4)
    .replace(/\s+/g, ' ')
    .trim()
  return line.length > LONGEST ? line.slice(0, LONGEST - 1) + '…' : line
}

function plain(value: unknown): string {
  if (value === null || value === undefined) return ''
  return typeof value === 'object' ? JSON.stringify(value) : String(value)
}
