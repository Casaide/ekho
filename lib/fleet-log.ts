import b4a from 'b4a'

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

// Of each kind, so a chatty thing doesn't push out what was run on it.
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
    const entries = this.of(thing)
    entries.push(entry)
    const same = entries.filter((one) => one.kind === entry.kind)
    if (same.length > MOST_ENTRIES) entries.splice(entries.indexOf(same[0]), 1)
    // The one that has said nothing for longest makes room.
    this._things.delete(thing)
    this._things.set(thing, entries)
    if (this._things.size > MOST_THINGS) this._things.delete(this._things.keys().next().value!)
  }

  clear(): void {
    this.last = 0
    this._things.clear()
  }
}

// What an event carries, in one short line, or nothing where it can't be
// written: nested too deep, it must not cost the event itself.
export function inShort(payload: unknown): string {
  let said
  try {
    said = written(payload)
  } catch {
    return ''
  }
  const start = said.slice(0, LONGEST * 4)
  const line = start.replace(/\s+/g, ' ').trim()
  const cut = line.length > LONGEST ? line.slice(0, LONGEST - 1) + '…' : line
  // A copy: a piece of a long text would keep all of it in memory.
  return b4a.toString(b4a.from(cut))
}

function written(payload: unknown): string {
  if (typeof payload !== 'object' || payload === null || Array.isArray(payload)) {
    return plain(payload)
  }
  return Object.entries(payload)
    .map(([name, value]) => name + ' ' + plain(value))
    .join(' · ')
}

function plain(value: unknown): string {
  if (value === null || value === undefined) return ''
  return typeof value === 'object' ? JSON.stringify(value) : String(value)
}
