import type Ui from './index.ts'
import type { Contact } from '../types.ts'
import type { Line, Thing } from '../fleets.ts'
import type { Command, Reading, Row, Standing } from '../describes.ts'
import {
  argsOf,
  asks,
  beside,
  faults,
  firstOf,
  isHigh,
  labelOf,
  reads,
  stands
} from '../describes.ts'
import { displayName } from '../contacts.ts'
import {
  colors,
  view,
  text,
  scroll,
  input,
  clear,
  detach,
  rule,
  dot,
  press,
  back,
  button,
  chip,
  primary,
  topBar,
  titled,
  clock,
  dayLabel
} from './kit.ts'
import style from './style.ts'

// What a tap is about to do, asked first or filled in.
interface Asked {
  contact: string
  thing: string
  command: Command
  args: Record<string, unknown>
  label: string
  title: string
  says: string
  fields: { name: string; type: 'string' | 'number' | 'bool'; input: any }[]
  wrong: string
}

// A room's controls, drawn from what each thing in it says it can do and how
// it stands (lib/describes.ts), nothing here knowing any one of them. A tap
// runs once, only while connected; what may matter asks first.
export default class ControlsScreen {
  ui: Ui
  root: any

  _back: any
  _face: any
  _title: any
  _sub: any
  _body: any
  _list: any
  _sheet: any
  _asked: Asked | null
  // The one part of a thing whose every detail is shown.
  _open: string | null
  // The thing whose log is shown, and from which of its lines.
  _log: string | null
  _from: number
  _drawn: string

  constructor(ui: Ui) {
    this.ui = ui
    this._back = back(() => ui.goBack())
    this._face = view({})
    this._title = text('', { color: colors.text, fontSize: 18, fontWeight: 'bold' }, 1)
    this._sub = text('', { color: colors.muted, fontSize: 11 }, 1)
    this._body = scroll({ paddingHorizontal: 18, paddingTop: 4, paddingBottom: 24 })
    this._sheet = view({ display: 'none' })
    this._asked = null
    this._open = null
    this._log = null
    this._from = 0
    this._drawn = ''
    // As wide as reads well, on a big screen.
    this._list = view({ maxWidth: 560 })
    this._body.content.appendChild(this._list)
    this.root = view({ flex: 1 }, [
      topBar([
        this._back,
        press(
          view({ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 12 }, [
            this._face,
            titled(this._title, this._sub)
          ]),
          () => ui.toggleInfo()
        ),
        button('log', () => ui.openLog(), chip(colors.accent))
      ]),
      this._body,
      this._sheet
    ])
  }

  // Asking, back only closes that.
  get asking(): boolean {
    return this._asked !== null
  }

  cancel(): void {
    this._asked = null
    this._renderSheet()
  }

  render(): void {
    const contact = this.ui.selected
    const { fleets } = this.ui
    if (contact === null || contact.fleet === null || fleets === null) return
    if (this._asked !== null && this._asked.contact !== contact.id) this.cancel()
    const role = fleets.shown(contact.fleet)
    const things = fleets.things(contact.fleet)
    this._back.style = { ...this._back.style, display: this.ui.compact ? 'flex' : 'none' }
    this._title.text = displayName(contact)
    this._sub.text = standing(this.ui, contact)
    const connecting = fleets.connecting(contact.fleet)
    const off = fleets.error !== null || (role === null && !connecting)
    const color = off ? colors.failed : colors.muted
    this._sub.style = { ...this._sub.style, color }

    // Redrawn only as it changes: a tap isn't lost to a line elsewhere.
    const drawn = JSON.stringify([
      contact.id,
      displayName(contact),
      this.ui.picture(contact),
      role,
      fleets.role(contact.fleet),
      connecting,
      fleets.error,
      fleets.identity,
      this._open,
      this._from,
      this._log === null ? null : [this._log, fleets.log(contact.fleet, this._log)],
      // Some of it is said as how long ago.
      Math.floor(this.ui.messenger.now() / 60_000),
      things.map((t) => [t, [...t.runs], [...t.about.events]])
    ])
    if (drawn === this._drawn) return
    this._drawn = drawn
    clear(this._face)
    this._face.appendChild(this.ui.face(contact, 36))
    const content = this._list
    clear(content)
    if (fleets.error !== null) {
      content.appendChild(says(style.say('controls did not start: ' + fleets.error), colors.failed))
    } else if (role === null && !connecting) {
      content.appendChild(
        says(style.say('nothing can be run until it answers. ekho keeps trying.'))
      )
    }
    if (role === 'pending') this._waiting(contact, content)
    if (role !== null && role !== 'pending' && things.length === 0) {
      content.appendChild(says(style.say('nothing in it yet.')))
    }
    things.forEach((thing, i) => {
      if (i > 0) content.appendChild(rule())
      content.appendChild(this._thing(contact, thing, fleets.role(contact.fleet!)))
    })
  }

  // Until someone there lets us: what to tell them.
  _waiting(contact: Contact, content: any): void {
    content.appendChild(
      says(
        style.say(
          'nothing can be run until whoever runs ' +
            displayName(contact) +
            ' lets you in. on its console you are:',
          [displayName(contact)]
        )
      )
    )
    content.appendChild(
      text((this.ui.fleets!.identity ?? '').slice(0, 12), {
        color: colors.text,
        fontSize: 15,
        fontWeight: 'bold',
        paddingVertical: 6
      })
    )
  }

  // Its name and what it's doing, then what it can do, then how the rest of it
  // stands. ekho says nothing of its own but what it reports as wrong.
  _thing(contact: Contact, thing: Thing, role: string | null): any {
    const { about, state, online } = thing
    const now = this.ui.messenger.now()
    const all = online ? stands(about, state) : NOTHING
    const { words, bars, rows, stats, details } = all
    const wrong = faults(all, now)
    const top = view({ gap: 5 }, [
      text(about.name, { color: colors.text, fontSize: 17, fontWeight: 'bold', lineHeight: 23 })
    ])
    if (!online) top.appendChild(says(style.say(thing.old === 'forgotten' ? 'not known' : 'off')))
    if (wrong.length > 0) {
      top.appendChild(
        view({ flexDirection: 'row', alignItems: 'center', gap: 8 }, [
          light('wrong'),
          text(firstOf(wrong, MOST_NAMED), {
            color: colors.failed,
            fontSize: 13,
            lineHeight: 19,
            flex: 1
          })
        ])
      )
    }
    if (words.length > 0) top.appendChild(says(words.join(' · '), colors.soft))
    const box = view({ gap: 16, paddingTop: 14, paddingBottom: 18 }, [top])
    for (const one of bars) box.appendChild(bar(one.label + part(one.progress), one.progress ?? 0))

    const can = online && thing.old === null && (role === 'admin' || role === 'user')
    const run = (command: Command, label: string, style: object = {}) =>
      this._button(contact, thing, command, label, can, style)
    const at = (row: Row) => about.commands.filter((c) => c.on === row.name)
    const known = (row: Row, most: number) => this._details(thing, row, details, most, now)

    const rest = about.commands.filter((c) => !rows.some((r) => c.on === r.name))
    if (online && rest.length > 0) {
      box.appendChild(paired(rest, (c) => labelled(c, state), run))
    }
    const ends = rest.flatMap((c) => ended(thing, c))
    if (ends.length > 0) box.appendChild(view({ gap: 6 }, ends))

    const runs = rows.filter((r) => at(r).length > 0)
    if (runs.length > 0) {
      const drawn = runs.map((r) => {
        const said = (c: Command) => beside(labelOf(c, state), r) + further(c)
        const buttons = at(r)
        const short = buttons.length === 1 && said(buttons[0]).length <= BESIDE
        return line(r, known(r, 2), {
          beside: short ? run(buttons[0], said(buttons[0])) : null,
          below: [
            ...(short ? [] : [paired(buttons, said, run)]),
            ...buttons.flatMap((c) => ended(thing, c))
          ]
        })
      })
      box.appendChild(ruled(drawn))
    }

    if (stats.length > 0) {
      box.appendChild(
        columns(
          stats.map((r) => stat(r, now)),
          16
        )
      )
    }
    const others = rows.filter((r) => !runs.includes(r))
    const plain = others.filter((r) => r.is === 'plain')
    if (plain.length > 0) {
      box.appendChild(ruled(plain.map((r) => line(r, known(r, 2), { beside: null, below: [] }))))
    }
    const lit = others.filter((r) => r.is !== 'plain')
    if (lit.length > 0) box.appendChild(grid(lit.map((r) => ({ row: r, more: known(r, 1) }))))
    box.appendChild(this._logOf(contact, thing, now))
    return box
  }

  // Everything it reported lately, at a tap, newest first. Behind it as most
  // of that is of use only when something isn't as it should be.
  _logOf(contact: Contact, thing: Thing, now: number): any {
    const open = this._log === thing.key
    const name = view({ cursor: 'pointer', alignSelf: 'flex-start', paddingVertical: 4 }, [
      text(style.say(open ? 'hide reports' : 'everything it reported ›'), {
        color: colors.muted,
        fontSize: 13,
        lineHeight: 19
      })
    ])
    const box = view({ gap: 8 }, [
      press(name, () => {
        this._log = open ? null : thing.key
        this._from = 0
        this.render()
      })
    ])
    if (!open) return box
    const lines = this.ui.fleets!.log(contact.fleet!, thing.key)
    if (lines.length === 0) box.appendChild(says(style.say('nothing yet.')))
    // Another record began meanwhile, shorter than the page shown.
    if (this._from >= lines.length) this._from = 0
    let day = dayLabel(now, now)
    for (const one of lines.slice(this._from, this._from + LINES)) {
      const its = dayLabel(one.at, now)
      if (its !== day) box.appendChild(text(its, { color: colors.muted, fontSize: 11 }))
      day = its
      box.appendChild(logged(one))
    }
    // A page at a time: each new line draws the screen again.
    const turn = (words: string, by: number) =>
      button(
        words,
        () => {
          this._from += by
          this.render()
        },
        { ...chip(colors.muted), fontSize: 13 }
      )
    const pages = view({ flexDirection: 'row', gap: 8 })
    if (this._from > 0) pages.appendChild(turn('newer', -LINES))
    if (lines.length > this._from + LINES) pages.appendChild(turn('older', LINES))
    box.appendChild(pages)
    return box
  }

  // What's known of one part of a thing: the first of it under its name, and
  // all of it at a tap where there's more.
  _details(
    thing: Thing,
    row: Row,
    details: Map<string, Reading[]>,
    most: number,
    now: number
  ): More {
    const known = details.get(row.name) ?? []
    const id = thing.key + ' ' + row.name
    const more = known.length > most
    const open = more && this._open === id
    return {
      caption: open
        ? ''
        : known
            .slice(0, most)
            .map((r) => r.label + ' ' + reads(r, now))
            .join(' · '),
      high: known.some(isHigh),
      closed: more && !open,
      all: open ? known.map((r) => fact(r, now)) : [],
      onpress: more
        ? () => {
            this._open = open ? null : id
            this.render()
          }
        : null
    }
  }

  _button(
    contact: Contact,
    thing: Thing,
    command: Command,
    label: string,
    can: boolean,
    style: object
  ): any {
    const running = thing.runs.get(command.name)?.state === 'running'
    const lit = can && !running
    return button(
      label + (running ? ' …' : ''),
      () => {
        if (lit) this._tap(contact, thing.key, command)
      },
      {
        ...chip(lit ? colors.text : colors.hint),
        borderColor: lit ? colors.edge : colors.line,
        fontSize: 13,
        exact: true,
        ...style
      }
    )
  }

  // As it stands now, not as when the button was drawn.
  _tap(contact: Contact, key: string, command: Command): void {
    const thing = this.ui.fleets!.things(contact.fleet!).find((t) => t.key === key)
    if (thing === undefined) return
    // Another one instead of what was being asked.
    this.cancel()
    const args = argsOf(command, thing.state)
    const ask = asks(command, thing.state)
    const label = labelOf(command, thing.state)
    const fill = command.toggle === null ? command.args : []
    if (ask === null && fill.length === 0) {
      // Not asked, its button is dim already.
      this._run(contact, key, command, args)
      return this.ui.render()
    }
    this._asked = {
      contact: contact.id,
      thing: key,
      command,
      args,
      label,
      title: thing.about.name + ': ' + label + '?',
      says: ask ?? '',
      fields: fill.map(({ name, type }) => ({
        name,
        type,
        input: input(type === 'bool' ? name + ' (yes or no)' : name, { exact: [name] })
      })),
      wrong: ''
    }
    this._renderSheet()
  }

  _renderSheet(): void {
    clear(this._sheet)
    const asked = this._asked
    if (asked === null) return void (this._sheet.style = { display: 'none' })
    this._sheet.style = { display: 'flex', backgroundColor: colors.panel }
    this._sheet.appendChild(rule(colors.edge))
    const inside = view({ gap: 12, padding: 18 })
    this._sheet.appendChild(inside)
    const { title, fields, wrong } = asked
    inside.appendChild(
      text(title, { color: colors.text, fontSize: 16, fontWeight: 'bold', lineHeight: 22 })
    )
    if (asked.says !== '') inside.appendChild(says(asked.says))
    for (const field of fields) inside.appendChild(field.input)
    if (wrong !== '') inside.appendChild(says(wrong, colors.failed))
    inside.appendChild(
      view({ flexDirection: 'row', gap: 8 }, [
        button(asked.label, () => this._yes(asked), { ...primary(), fontSize: 13, exact: true }),
        button('cancel', () => this.cancel(), { ...chip(colors.muted), fontSize: 13 })
      ])
    )
  }

  _yes(asked: Asked): void {
    const contact = this.ui.messenger.contacts.get(asked.contact)
    const args = { ...asked.args }
    for (const { name, type, input } of asked.fields) {
      const value = filled(type, input.value.trim())
      if (value === null) {
        asked.wrong = name + (input.value.trim() === '' ? ' is empty.' : " doesn't fit.")
        for (const field of asked.fields) detach(field.input)
        return this._renderSheet()
      }
      args[name] = value
    }
    if (contact !== null && !this._run(contact, asked.thing, asked.command, args)) {
      asked.wrong = "not sent: it can't be reached just now."
      for (const field of asked.fields) detach(field.input)
      return this._renderSheet()
    }
    this.cancel()
  }

  // Whether it was asked: gone meanwhile, it isn't run later.
  _run(contact: Contact, key: string, command: Command, args: Record<string, unknown>): boolean {
    return this.ui.fleets!.run(contact.fleet!, key, command.name, args)
  }
}

// How it stands with a room, under its name.
export function standing(ui: Ui, contact: Contact): string {
  if (ui.linking.role === 'linked') return 'controlled from your phone'
  const { fleets } = ui
  if (fleets === null || fleets.error !== null) return "can't be controlled here"
  // As last known, while ekho connects again.
  const role = fleets.shown(contact.fleet!)
  if (role === null) return fleets.connecting(contact.fleet!) ? 'connecting' : 'not connected'
  return role === 'pending' ? 'waiting to be let in' : 'connected'
}

// What's worth knowing about a room under its name: how it stands with it, or
// what's off in it or reported as wrong.
export function roomLine(ui: Ui, contact: Contact): { words: string; wrong: boolean } {
  const words = standing(ui, contact)
  if (words !== 'connected') return { words, wrong: false }
  const now = ui.messenger.now()
  const wrong = ui
    .fleets!.things(contact.fleet!)
    .filter((t) => t.old !== 'forgotten')
    .flatMap((t) => (t.online ? faults(stands(t.about, t.state), now) : [t.about.name + ' is off']))
  if (wrong.length === 0) return { words, wrong: false }
  // It has little room there.
  const more = wrong.length > 1 ? ' +' + (wrong.length - 1) : ''
  return { words: wrong[0] + more, wrong: true }
}

// Lines of a log shown at once.
const LINES = 30

// What's wrong with a thing, named one by one up to this many.
const MOST_NAMED = 3

const NOTHING: Standing = { words: [], bars: [], rows: [], stats: [], details: new Map() }

const COLORS: Record<Row['is'], () => string> = {
  ok: () => colors.accent,
  busy: () => colors.text,
  wrong: () => colors.failed,
  plain: () => colors.text,
  unknown: () => colors.muted
}

function light(is: Row['is']): any {
  return dot(is !== 'unknown', is === 'busy' ? colors.muted : COLORS[is]())
}

// What's known of one part of a thing, as drawn beside its name.
interface More {
  caption: string
  high: boolean
  // Whether there's more of it, at a tap.
  closed: boolean
  all: any[]
  onpress: (() => void) | null
}

// The name of a part and, under it, how it is where that isn't well, and
// what's known of it.
function named(row: Row, more: More, style: object, value: string): any {
  const box = view({ flex: 1, gap: 2 }, [
    text(row.label + (more.closed ? ' ›' : ''), { fontSize: 14, lineHeight: 20, ...style })
  ])
  if (value !== '') {
    box.appendChild(text(value, { color: COLORS[row.is](), fontSize: 13, lineHeight: 19 }))
  }
  if (more.caption !== '') {
    const color = more.high ? colors.failed : colors.muted
    box.appendChild(text(more.caption, { color, fontSize: 12, lineHeight: 17 }))
  }
  if (more.onpress === null) return box
  box.style = { ...box.style, cursor: 'pointer' }
  return press(box, more.onpress)
}

// One part of it, with what can be run on it. Where it's well, the light says
// so alone.
function line(row: Row, more: More, runs: { beside: any; below: any[] }): any {
  // Its value stands across from its name where nothing else is there.
  const across = row.is === 'plain' && runs.beside === null
  const words = named(
    row,
    more,
    { color: across ? colors.muted : colors.text },
    row.is === 'ok' || across ? '' : row.value
  )
  const all = row.is === 'plain' ? [words] : [light(row.is), words]
  if (across) {
    const style = { color: colors.text, fontSize: 13, lineHeight: 19, flex: 1, textAlign: 'right' }
    all.push(text(row.value, style))
  }
  if (runs.beside !== null) all.push(runs.beside)
  return view({ paddingVertical: runs.beside === null ? 10 : 8, gap: 8 }, [
    view({ flexDirection: 'row', alignItems: 'center', gap: 10 }, all),
    ...more.all,
    ...runs.below
  ])
}

// Those that only say whether they're well, two beside each other, what's
// opened of one under both.
function grid(cells: { row: Row; more: More }[]): any {
  const cell = ({ row, more }: { row: Row; more: More }) =>
    view({ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10 }, [
      light(row.is),
      named(
        row,
        more,
        { color: row.is === 'ok' ? colors.soft : colors.text, fontSize: 13, lineHeight: 19 },
        row.is === 'ok' ? '' : row.value
      )
    ])
  return view(
    { gap: 12 },
    pairs(cells, () => true).flatMap((two) => [
      columns(two.map(cell)),
      ...two.flatMap(({ more }) => more.all)
    ])
  )
}

// Lines under each other, a faint rule between.
function ruled(lines: any[]): any {
  return view(
    {},
    lines.flatMap((l, i) => (i === 0 ? [l] : [rule(colors.faint), l]))
  )
}

function columns(cells: any[], gap = 12): any {
  return view(
    { gap },
    pairs(cells, () => true).map((two) =>
      view(
        { flexDirection: 'row', alignItems: 'flex-start', gap: 16 },
        two.length === 1 ? [two[0], view({ flex: 1 })] : two
      )
    )
  )
}

// One thing a machine measures of itself.
function stat(reading: Reading, now: number): any {
  const { label, value, of } = reading
  const color = isHigh(reading) ? colors.failed : colors.text
  const box = view({ flex: 1, gap: 3 }, [
    text(label, { color: colors.muted, fontSize: 11, lineHeight: 16 }),
    text(reads(reading, now), { color, fontSize: 14, lineHeight: 20 })
  ])
  if (of !== null && typeof value === 'number') {
    box.appendChild(track(value / of, isHigh(reading) ? colors.failed : colors.accent))
  }
  return box
}

// One thing known of a part of it, once opened.
function fact(reading: Reading, now: number): any {
  const color = isHigh(reading) ? colors.failed : colors.soft
  return view({ flexDirection: 'row', gap: 12, paddingLeft: 17 }, [
    text(reading.label, { color: colors.muted, fontSize: 12, lineHeight: 17, flex: 1 }),
    text(reads(reading, now), { color, fontSize: 12, lineHeight: 17, flex: 1, textAlign: 'right' })
  ])
}

// One line of a log: when, what, and what came with it.
function logged({ at, text: words, detail, failed }: Line): any {
  const said = view({ flex: 1, gap: 1 }, [
    text(words, { color: failed ? colors.failed : colors.soft, fontSize: 12, lineHeight: 17 })
  ])
  if (detail !== '') {
    said.appendChild(text(detail, { color: colors.muted, fontSize: 12, lineHeight: 17 }))
  }
  return view({ flexDirection: 'row', gap: 12 }, [
    text(clock(at), { color: colors.muted, fontSize: 12, lineHeight: 17 }),
    said
  ])
}

// What it can do, two buttons beside each other where their words fit.
function paired(
  commands: Command[],
  said: (c: Command) => string,
  run: (c: Command, label: string, style: object) => any
): any {
  const style = { flex: 1, alignItems: 'center' }
  return view(
    { gap: 8 },
    pairs(commands, (c) => said(c).length <= HALF).map((some) =>
      view(
        { flexDirection: 'row', gap: 8 },
        some.map((c) => run(c, said(c), style))
      )
    )
  )
}

// The most characters on a button half as wide as a phone, with ` …` as it
// runs, and on one beside a name.
const HALF = 15
const BESIDE = 12

function pairs<T>(all: T[], fits: (one: T) => boolean): T[][] {
  const made: T[][] = []
  for (const one of all) {
    const last = made.at(-1)
    if (last?.length === 1 && fits(last[0]) && fits(one)) last.push(one)
    else made.push([one])
  }
  return made
}

function labelled(command: Command, state: Record<string, any>): string {
  return labelOf(command, state) + further(command)
}

// That a tap asks for something first.
function further({ args, toggle }: Command): string {
  return args.length > 0 && toggle === null ? ' ›' : ''
}

// How its last run ended, where there's something to say.
function ended(thing: Thing, command: Command): any[] {
  const run = thing.runs.get(command.name)
  if (run === undefined || run.why === '') return []
  const color = run.state === 'failed' ? colors.failed : colors.irc
  return [text(command.label + ': ' + run.why, { color, fontSize: 12, lineHeight: 17 })]
}

function part(progress: number | null): string {
  return progress === null ? '' : ' · ' + Math.round(progress * 100) + '%'
}

function bar(label: string, share: number): any {
  return view({ gap: 6 }, [
    text(label, { color: colors.soft, fontSize: 12 }),
    track(share, colors.accent)
  ])
}

function track(share: number, color: string): any {
  const width = Math.round(Math.min(1, Math.max(0, share)) * 100) + '%'
  return view({ height: 4, backgroundColor: colors.well }, [
    view({ height: 4, width, backgroundColor: color })
  ])
}

// What was typed, as what it takes, or null if it isn't.
function filled(type: 'string' | 'number' | 'bool', value: string): unknown {
  if (value === '') return null
  if (type === 'string') return value
  if (type === 'number') return Number.isFinite(Number(value)) ? Number(value) : null
  const said = value.toLowerCase()
  return said === 'yes' ? true : said === 'no' ? false : null
}

function says(words: string, color = colors.muted): any {
  return text(words, { color, fontSize: 13, lineHeight: 19 })
}
