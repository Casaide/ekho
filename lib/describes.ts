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
}

export interface Description {
  name: string
  commands: Command[]
  // Those said in the chat: only ones it has words for.
  events: Map<string, Happening>
  state: Field[]
}

// One of its values, as drawn.
export type Shown = { label: string; progress: number | null } | { words: string }

const MOST = 40
const MOST_FIELDS = 2 * MOST
const WORDS = 80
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
      display: typeof s.display === 'string' ? s.display : 'text'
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

// How it stands, in the order it says: words for its line, and a bar for
// each thing on its way.
export function shows(about: Description, state: Record<string, any>): Shown[] {
  const shown: Shown[] = []
  for (const { name, label, display } of [...about.state, ...undeclared(about, state)]) {
    if (!Object.hasOwn(state, name) || display === 'hidden') continue
    const value = state[name]
    if (display === 'progress') {
      if (typeof value !== 'object' || value === null) continue
      const { received, total } = value
      const known = Number.isFinite(received) && Number.isFinite(total) && total > 0
      shown.push({ label, progress: known ? Math.min(1, Math.max(0, received / total)) : null })
    } else if (typeof value === 'boolean') {
      if (value) shown.push({ words: label })
    } else if (display === 'count' && Number.isFinite(value)) {
      shown.push({ words: value + ' ' + label })
    } else if (typeof value === 'string' || typeof value === 'number') {
      const said = words(String(value), WORDS)
      if (said !== null) shown.push({ words: label + ': ' + said })
    }
  }
  return shown
}

// What it reports without having said how it's drawn.
function undeclared(about: Description, state: Record<string, any>): Field[] {
  return Object.keys(state)
    .filter((name) => name !== '' && !about.state.some((f) => f.name === name))
    .slice(0, MOST)
    .map((name) => ({ name, label: plain(name), display: 'text' }))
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

export function parse(json: string): Record<string, any> {
  if (json.length > LONGEST) return {}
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
      : null
  }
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
