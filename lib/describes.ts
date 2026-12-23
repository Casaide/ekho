// What a subsystem says it can do and how it stands (`describe`, from
// github.com/subsystemio/runtime), read into what ekho draws. It's another
// machine's word: whatever isn't in shape is left out, never trusted to be.

export interface Command {
  name: string
  label: string
  // What it takes, in order.
  args: { name: string; type: 'string' | 'number' | 'bool' }[]
  // What to say before running it, or null to run at a tap. One that doesn't
  // say is asked about: running it by mistake may matter.
  ask: string | null
  // Not asked while this is known not to be so, by the name of a yes or no in
  // its state.
  askWhen: string | null
  // One that turns something on and off: which, and its label for each.
  toggle: { arg: string; field: string; on: string; off: string } | null
  // The part of its state it's for, by name: its button goes there.
  on: string | null
}

export interface Happening {
  label: string
  // What comes after starts afresh: a line across the chat.
  change: boolean
}

export interface Field {
  name: string
  label: string
  display: string
  // The values it should have, where it says so, and those that pass by
  // themselves, such as one starting.
  ok: Value[] | null
  busy: Value[]
}

export interface Description {
  name: string
  commands: Command[]
  // Those said in the chat: only ones it has words for.
  events: Map<string, Happening>
  state: Field[]
}

type Value = string | number | boolean

// One part of its state on a line of its own. `plain`: it never said what's
// well for it; `unknown`: it hasn't said how that stands.
export interface Row {
  name: string
  label: string
  value: string
  is: 'ok' | 'busy' | 'wrong' | 'plain' | 'unknown'
}

// How it stands, as drawn: a few words, what's on its way, and the rest a
// line each.
export interface Standing {
  words: string[]
  bars: { label: string; progress: number | null }[]
  rows: Row[]
}

const MOST = 40
const MOST_FIELDS = 2 * MOST
const WORDS = 80
// What isn't well, named one by one up to this many.
const MOST_NAMED = 3
const SENTENCES = 240
// More than anything has to say, in characters: past it, it's not read.
const LONGEST = 64_000

export function describes(json: string, id: string): Description {
  const said = parse(json)
  return {
    name: words(said.label, WORDS) ?? plain(id),
    commands: list(said.commands).map(command),
    events: new Map(
      list(said.events)
        .filter((e) => words(e.label, WORDS) !== null)
        .map((e) => [e.name, { label: words(e.label, WORDS)!, change: e.role === 'change' }])
    ),
    state: list(said.state).map((s) => ({
      name: s.name,
      label: words(s.label, WORDS) ?? plain(s.name),
      display: typeof s.display === 'string' ? s.display : 'text',
      ok: s.ok === undefined ? null : values(s.ok),
      busy: values(s.busy)
    }))
  }
}

// Its label, which for one that turns something on and off says what a tap
// does now; and what it's run with then.
export function labelOf(command: Command, state: Record<string, any>): string {
  const { toggle } = command
  if (toggle === null) return command.label
  return state[toggle.field] === true ? toggle.on : toggle.off
}

export function argsOf(command: Command, state: Record<string, any>): Record<string, unknown> {
  const { toggle } = command
  return toggle === null ? {} : { [toggle.arg]: state[toggle.field] !== true }
}

// What to ask before running it now, or null.
export function asks(command: Command, state: Record<string, any>): string | null {
  if (command.ask === null) return null
  return command.askWhen !== null && state[command.askWhen] === false ? null : command.ask
}

// How it stands, in the order it says. Whatever has a value of its own to
// read, or something to run, gets a line; what's only so or not, a word.
export function stands(about: Description, state: Record<string, any>): Standing {
  const words: string[] = []
  const bars: Standing['bars'] = []
  const rows: Row[] = []
  for (const field of [...about.state, ...undeclared(about, state)]) {
    const { name, label, display, ok } = field
    if (display === 'hidden') continue
    const value = Object.hasOwn(state, name) ? state[name] : undefined
    const own = ok !== null || about.commands.some((c) => c.on === name)
    if (value === undefined) {
      if (own) rows.push({ name, label, value: 'not known', is: 'unknown' })
    } else if (display === 'progress') {
      if (typeof value !== 'object') continue
      const { received, total } = value
      const known = Number.isFinite(received) && total > 0
      bars.push({ label, progress: known ? Math.min(1, Math.max(0, received / total)) : null })
    } else if (own) {
      rows.push({ name, label, value: said(value), is: standing(field, value) })
    } else if (typeof value === 'boolean') {
      if (value) words.push(label)
    } else if (display === 'count' && Number.isFinite(value)) {
      words.push(value + ' ' + label)
    } else if (said(value) !== '') {
      rows.push({ name, label, value: said(value), is: 'plain' })
    }
  }
  return { words, bars, rows }
}

function standing({ ok, busy }: Field, value: unknown): Row['is'] {
  if (ok === null) return 'plain'
  if (ok.includes(value as Value)) return 'ok'
  return busy.includes(value as Value) ? 'busy' : 'wrong'
}

function said(value: unknown): string {
  if (typeof value === 'boolean') return value ? 'yes' : 'no'
  if (typeof value === 'object') return ''
  return words(String(value), WORDS) ?? ''
}

export interface Verdict {
  words: string
  is: 'ok' | 'busy' | 'wrong'
  // How many parts aren't well.
  not: number
}

// Whether all is well, or what isn't, by name, the worst first: null for
// something that never says what's well for it.
export function verdict(rows: Row[]): Verdict | null {
  const wrong = rows.filter((r) => r.is === 'wrong')
  const not = [...wrong, ...rows.filter((r) => r.is === 'busy' || r.is === 'unknown')]
  if (!rows.some((r) => r.is !== 'plain' && r.is !== 'unknown')) return null
  if (not.length === 0) return { words: 'all well', is: 'ok', not: 0 }
  const named = not.slice(0, MOST_NAMED).map((r) => r.label + ': ' + (r.value || 'not known'))
  const more = not.length - named.length
  return {
    words: named.join(' · ') + (more > 0 ? ' · and ' + more + ' more' : ''),
    is: wrong.length > 0 ? 'wrong' : 'busy',
    not: not.length
  }
}

// A command's label where its part of the state is named beside it, without
// saying that again: `restart`, for `restart music` beside `music`.
export function beside(label: string, row: Row): string {
  const name = row.label.toLowerCase()
  const whole = label.toLowerCase()
  if (whole.endsWith(' ' + name)) return label.slice(0, -name.length - 1)
  return whole.startsWith(name + ' ') ? label.slice(name.length + 1) : label
}

// What it reports without having said how it's drawn.
function undeclared(about: Description, state: Record<string, any>): Field[] {
  return Object.keys(state)
    .filter((name) => name !== '' && !about.state.some((f) => f.name === name))
    .slice(0, MOST)
    .map((name) => ({ name, label: plain(name), display: 'text', ok: null, busy: [] }))
}

// How it stands, as it reports it: only what can be drawn is kept.
export function stateOf(json: string): Record<string, any> {
  const kept: [string, unknown][] = []
  for (const [name, value] of Object.entries(parse(json))) {
    if (kept.length === MOST_FIELDS) break
    if (name.length > WORDS) continue
    if (typeof value === 'boolean' || typeof value === 'number') kept.push([name, value])
    else if (typeof value === 'string') kept.push([name, value.slice(0, SENTENCES)])
    else if (typeof value === 'object' && value !== null) {
      const { received, total } = value
      const known = Number.isFinite(received) && Number.isFinite(total)
      kept.push([name, known ? { received, total } : {}])
    }
  }
  return Object.fromEntries(kept)
}

export function parse(json: string, longest = LONGEST): Record<string, any> {
  if (json.length > longest) return {}
  try {
    const value = JSON.parse(json)
    return typeof value === 'object' && value !== null && !Array.isArray(value) ? value : {}
  } catch {
    return {}
  }
}

function command(c: Record<string, any>): Command {
  const label = words(c.label, WORDS) ?? plain(c.name)
  const args = Object.entries(typeof c.args === 'object' && c.args !== null ? c.args : {})
    .slice(0, MOST)
    .map(([name, type]) => ({ name, type: kind(type) }))
  const one = args.length === 1 && args[0].type === 'bool' && typeof c.field === 'string'
  return {
    name: c.name,
    label,
    args,
    ask: c.ask === false ? null : (words(c.ask, SENTENCES) ?? ''),
    askWhen: typeof c.askWhen === 'string' ? c.askWhen : null,
    toggle: one
      ? {
          arg: args[0].name,
          field: c.field,
          on: words(c.labels?.on, WORDS) ?? label + ': on',
          off: words(c.labels?.off, WORDS) ?? label + ': off'
        }
      : null,
    on: typeof c.on === 'string' ? c.on : null
  }
}

function values(said: unknown): Value[] {
  return (Array.isArray(said) ? said.slice(0, MOST) : [said]).filter((v) =>
    ['string', 'number', 'boolean'].includes(typeof v)
  )
}

function kind(type: unknown): 'string' | 'number' | 'bool' {
  if (type === 'bool' || type === 'boolean') return 'bool'
  return type === 'uint' || type === 'int' || type === 'number' || type === 'float'
    ? 'number'
    : 'string'
}

// Those with a name, once each.
function list(value: unknown): Record<string, any>[] {
  const named = new Map<string, Record<string, any>>()
  for (const one of Array.isArray(value) ? value.slice(0, MOST) : []) {
    if (typeof one !== 'object' || one === null) continue
    if (typeof one.name !== 'string' || one.name === '' || one.name.length > WORDS) continue
    if (!named.has(one.name)) named.set(one.name, one)
  }
  return [...named.values()]
}

// On one line, and no longer than there's room for.
function words(value: unknown, most: number): string | null {
  if (typeof value !== 'string') return null
  const line = value.replace(/\s+/g, ' ').trim()
  return line === '' ? null : line.slice(0, most)
}

// A name as code has it, in words: `showHints` as `show hints`.
function plain(name: string): string {
  return name
    .replace(/([a-z\d])([A-Z])/g, '$1 $2')
    .replace(/[-_]+/g, ' ')
    .toLowerCase()
    .slice(0, WORDS)
}
