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
  cover,
  restyle,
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
  dayLabel,
  whenUntouched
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
  // The room drawn, and its pieces, by what each shows, to be used again while
  // that's the same: a tap, or one value changing, draws only its own piece
  // anew.
  _room: string | null
  _pieces: Map<string, any>
  _next: Map<string, any>
  // Just opened, the first of them are drawn at once and the rest a few at a
  // time after: how many more this time, or null once it's all there; and the
  // next time.
  _left: number | null
  _later: ReturnType<typeof setTimeout> | null
  _faceKey: string
  // The room a tap just opened, whose page shows with nothing in it yet, and
  // what's over it until there is.
  _opening: string | null
  _cover: any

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
    this._room = null
    this._pieces = new Map()
    this._next = new Map()
    this._left = null
    this._later = null
    this._faceKey = ''
    this._opening = null
    this._cover = cover()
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
      view({ flex: 1 }, [this._body, this._cover]),
      this._sheet
    ])
  }

  opened(contact: Contact, soon: boolean): void {
    this._opening = soon && this._room !== contact.id ? contact.id : null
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
    const face = [contact.id, displayName(contact), this.ui.picture(contact)].join('\u0000')
    if (this._faceKey !== face) {
      this._faceKey = face
      fill(this._face, [this.ui.face(contact, 36)])
    }
    if (this._opening !== contact.id) this._opening = null
    restyle(this._cover, { display: this._opening === null ? 'none' : 'flex' })
    if (this._opening !== null) return this._goOn()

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
    // Until it's all drawn, it isn't.
    this._drawn = ''
    // Another room's buttons are never used again: they run what's in that one.
    if (this._room !== contact.id) {
      this._room = contact.id
      this._pieces = new Map()
      clear(this._list)
      this._left = 0
    }
    if (this._left !== null) this._left = AT_ONCE
    this._next = new Map()
    const wanted: any[] = []
    const note = (words: string, color?: string) =>
      wanted.push(this._piece('note', [words, color], () => says(words, color)))
    if (fleets.error !== null) {
      note(style.say('controls did not start: ' + fleets.error), colors.failed)
    } else if (role === null && !connecting) {
      note(style.say('nothing can be run until it answers. ekho keeps trying.'))
    }
    if (role === 'pending') {
      const key = [displayName(contact), fleets.identity]
      wanted.push(this._piece('waiting', key, () => this._waiting(contact)))
    }
    if (role !== null && role !== 'pending' && things.length === 0) {
      note(style.say('nothing in it yet.'))
    }
    things.forEach((thing, i) => {
      if (i > 0) wanted.push(this._piece('rule', thing.key, () => rule()))
      wanted.push(this._thing(contact, thing, fleets.role(contact.fleet!)))
    })
    fill(this._list, wanted)
    this._pieces = this._next
    if (this._left !== null && this._left < 0) return this._goOn()
    this._left = null
    this._drawn = drawn
  }

  // The rest of a room just opened, once what's first is in view.
  _goOn(): void {
    if (this._later !== null) return
    this._later = setTimeout(() => {
      this._later = null
      if (this._body.destroyed || this.ui.page !== 'controls') return
      // Nothing in it yet, so no tap to lose.
      const opening = this._opening !== null
      this._opening = null
      if (opening || !whenUntouched(() => this._goOn())) this.render()
    }, 16)
  }

  // One piece of it: the one drawn before, while it shows the same. Null when
  // it's for later, as everything new after it is.
  _piece(kind: string, shows: unknown, make: () => any): any {
    const said = kind + ' ' + JSON.stringify(shows)
    // Two that show the same are two.
    let key = said
    for (let n = 2; this._next.has(key); n++) key = said + ' ' + n
    const before = this._pieces.get(key)
    const made = before !== undefined && !before.destroyed
    if (!made && kind !== 'group' && this._left !== null && this._left-- <= 0) return null
    const node = made ? before : make()
    this._next.set(key, node)
    return node
  }

  // A box that stays, whatever changes in it.
  _group(name: string, style: object, inside: any[]): any {
    const box = this._piece('group', name, () => view(style))
    fill(box, inside)
    return box
  }

  // Until someone there lets us: what to tell them.
  _waiting(contact: Contact): any {
    return view({}, [
      says(
        style.say(
          'nothing can be run until whoever runs ' +
            displayName(contact) +
            ' lets you in. on its console you are:',
          [displayName(contact)]
        )
      ),
      text((this.ui.fleets!.identity ?? '').slice(0, 12), {
        color: colors.text,
        fontSize: 15,
        fontWeight: 'bold',
        paddingVertical: 6
      })
    ])
  }

  // Its name and what it's doing, then what it can do, then how the rest of it
  // stands. ekho says nothing of its own but what it reports as wrong.
  _thing(contact: Contact, thing: Thing, role: string | null): any {
    const { about, state, online, key } = thing
    const now = this.ui.messenger.now()
    const all = online ? stands(about, state) : NOTHING
    const { words, bars, rows, stats, details } = all
    const wrong = firstOf(faults(all, now), MOST_NAMED)
    const off = online ? null : thing.old === 'forgotten' ? 'not known' : 'off'
    const parts: any[] = []
    const add = (kind: string, shows: unknown[], make: () => any) =>
      parts.push(this._piece(kind, [key, ...shows], make))
    add('top', [about.name, off, wrong, words], () => top(about.name, off, wrong, words))
    bars.forEach((one, i) => {
      const label = one.label + part(one.progress)
      add('bar', [i, label, one.progress], () => bar(label, one.progress ?? 0))
    })

    const can = online && thing.old === null && (role === 'admin' || role === 'user')
    // A button as it's drawn: its words, and whether it's running.
    const as = (command: Command, label: string): Run => ({
      command,
      label,
      running: thing.runs.get(command.name)?.state === 'running'
    })
    const run = (one: Run, style: object = {}) => this._button(contact, key, one, can, style)
    const at = (row: Row) => about.commands.filter((c) => c.on === row.name)
    const known = (row: Row, most: number) => this._details(thing, row, details, most, now)

    const rest = about.commands.filter((c) => !rows.some((r) => c.on === r.name))
    if (online && rest.length > 0) {
      const runs = rest.map((c) => as(c, labelled(c, state)))
      const drawn = twos(runs).map((two, i) =>
        this._piece('run', [key, i, can, two], () => buttons(two, run))
      )
      parts.push(this._group('rest ' + key, { gap: 8 }, drawn))
    }
    const ends = rest.flatMap((c) => ended(thing, c))
    if (ends.length > 0) add('ends', [ends], () => view({ gap: 6 }, ends.map(ending)))

    const runs = rows.filter((r) => at(r).length > 0)
    if (runs.length > 0) {
      const drawn = runs.map((r, i) => {
        const its = at(r).map((c) => as(c, beside(labelOf(c, state), r) + further(c)))
        const more = known(r, 2)
        const over = at(r).flatMap((c) => ended(thing, c))
        return this._piece('line', [key, i, can, r, more, its, over], () => {
          const short = its.length === 1 && its[0].label.length <= BESIDE
          const below = short
            ? []
            : [
                view(
                  { gap: 8 },
                  twos(its).map((two) => buttons(two, run))
                )
              ]
          return ruled(
            i > 0,
            line(r, more, {
              beside: short ? run(its[0]) : null,
              below: [...below, ...over.map(ending)]
            })
          )
        })
      })
      parts.push(this._group('runs ' + key, {}, drawn))
    }

    if (stats.length > 0) {
      const drawn = stats.map((r) => ({ ...r, says: reads(r, now) }))
      const rowsOf = pairs(drawn, () => true).map((two, i) =>
        this._piece('stats', [key, i, two], () => across(two.map(stat)))
      )
      parts.push(this._group('stats ' + key, { gap: 16 }, rowsOf))
    }
    const others = rows.filter((r) => !runs.includes(r))
    const plain = others.filter((r) => r.is === 'plain')
    if (plain.length > 0) {
      const drawn = plain.map((r, i) => {
        const more = known(r, 2)
        return this._piece('plain', [key, i, r, more], () =>
          ruled(i > 0, line(r, more, { beside: null, below: [] }))
        )
      })
      parts.push(this._group('plain ' + key, {}, drawn))
    }
    const lit = others.filter((r) => r.is !== 'plain')
    if (lit.length > 0) {
      const cells = lit.map((row) => ({ row, more: known(row, 1) }))
      const drawn = pairs(cells, () => true).map((two, i) =>
        this._piece('lit', [key, i, two], () =>
          view({ gap: 12 }, [
            across(two.map(cell)),
            ...two.flatMap(({ more }) => more.all.map(fact))
          ])
        )
      )
      parts.push(this._group('lit ' + key, { gap: 12 }, drawn))
    }
    parts.push(this._logOf(contact, thing, now))
    return this._group('thing ' + key, { gap: 16, paddingTop: 14, paddingBottom: 18 }, parts)
  }

  // Everything it reported lately, at a tap, newest first. Behind it as most
  // of that is of use only when something isn't as it should be.
  _logOf(contact: Contact, thing: Thing, now: number): any {
    const open = this._log === thing.key
    const { key } = thing
    const parts = [
      this._piece('log', [key, open], () =>
        press(
          view({ cursor: 'pointer', alignSelf: 'flex-start', paddingVertical: 4 }, [
            text(style.say(open ? 'hide reports' : 'everything it reported ›'), {
              color: colors.muted,
              fontSize: 13,
              lineHeight: 19
            })
          ]),
          () => {
            this._log = open ? null : key
            this._from = 0
            this.render()
          }
        )
      )
    ]
    const box = () => this._group('log ' + key, { gap: 8 }, parts)
    if (!open) return box()
    const lines = this.ui.fleets!.log(contact.fleet!, key)
    if (lines.length === 0) {
      parts.push(this._piece('empty', key, () => says(style.say('nothing yet.'))))
    }
    // Another record began meanwhile, shorter than the page shown.
    if (this._from >= lines.length) this._from = 0
    let day = dayLabel(now, now)
    for (const one of lines.slice(this._from, this._from + LINES)) {
      const its = dayLabel(one.at, now)
      if (its !== day) {
        parts.push(
          this._piece('day', [key, its], () => text(its, { color: colors.muted, fontSize: 11 }))
        )
      }
      day = its
      parts.push(this._piece('logged', [key, one], () => logged(one)))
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
    const newer = this._from > 0
    const older = lines.length > this._from + LINES
    parts.push(
      this._piece('pages', [key, newer, older], () =>
        view({ flexDirection: 'row', gap: 8 }, [
          ...(newer ? [turn('newer', -LINES)] : []),
          ...(older ? [turn('older', LINES)] : [])
        ])
      )
    )
    return box()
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
      all: open ? known.map((r) => ({ ...r, says: reads(r, now) })) : [],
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
    thing: string,
    { command, label, running }: Run,
    can: boolean,
    style: object
  ): any {
    const lit = can && !running
    return button(
      label + (running ? ' …' : ''),
      () => {
        if (lit) this._tap(contact, thing, command)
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
      return this.render()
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
    this.render()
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
// Pieces of a room drawn as it opens, and in each turn after.
const AT_ONCE = 8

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

// A reading, in the words it's drawn with.
type Said = Reading & { says: string }

// A button: what it runs, its words, and whether that's running.
interface Run {
  command: Command
  label: string
  running: boolean
}

// What's known of one part of a thing, as drawn beside its name.
interface More {
  caption: string
  high: boolean
  // Whether there's more of it, at a tap.
  closed: boolean
  all: Said[]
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
    ...more.all.map(fact),
    ...runs.below
  ])
}

// One that only says whether it's well.
function cell({ row, more }: { row: Row; more: More }): any {
  return view({ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10 }, [
    light(row.is),
    named(
      row,
      more,
      { color: row.is === 'ok' ? colors.soft : colors.text, fontSize: 13, lineHeight: 19 },
      row.is === 'ok' ? '' : row.value
    )
  ])
}

// One of the lines under each other, a faint rule over all but the first.
function ruled(rules: boolean, line: any): any {
  return view({}, rules ? [rule(colors.faint), line] : [line])
}

// Two beside each other, one alone as wide as if there were.
function across(two: any[]): any {
  return view(
    { flexDirection: 'row', alignItems: 'flex-start', gap: 16 },
    two.length === 1 ? [two[0], view({ flex: 1 })] : two
  )
}

// One thing a machine measures of itself.
function stat(reading: Said): any {
  const { label, value, of } = reading
  const color = isHigh(reading) ? colors.failed : colors.text
  const box = view({ flex: 1, gap: 3 }, [
    text(label, { color: colors.muted, fontSize: 11, lineHeight: 16 }),
    text(reading.says, { color, fontSize: 14, lineHeight: 20 })
  ])
  if (of !== null && typeof value === 'number') {
    box.appendChild(track(value / of, isHigh(reading) ? colors.failed : colors.accent))
  }
  return box
}

// One thing known of a part of it, once opened.
function fact(reading: Said): any {
  const color = isHigh(reading) ? colors.failed : colors.soft
  return view({ flexDirection: 'row', gap: 12, paddingLeft: 17 }, [
    text(reading.label, { color: colors.muted, fontSize: 12, lineHeight: 17, flex: 1 }),
    text(reading.says, { color, fontSize: 12, lineHeight: 17, flex: 1, textAlign: 'right' })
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
function twos(runs: Run[]): Run[][] {
  return pairs(runs, (one) => one.label.length <= HALF)
}

function buttons(two: Run[], run: (one: Run, style: object) => any): any {
  const style = { flex: 1, alignItems: 'center' }
  return view(
    { flexDirection: 'row', gap: 8 },
    two.map((one) => run(one, style))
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
function ended(thing: Thing, command: Command): { words: string; failed: boolean }[] {
  const run = thing.runs.get(command.name)
  if (run === undefined || run.why === '') return []
  return [{ words: command.label + ': ' + run.why, failed: run.state === 'failed' }]
}

function ending({ words, failed }: { words: string; failed: boolean }): any {
  return text(words, { color: failed ? colors.failed : colors.irc, fontSize: 12, lineHeight: 17 })
}

// Its name and what it's doing, over what it can do.
function top(name: string, off: string | null, wrong: string, words: string[]): any {
  const box = view({ gap: 5 }, [
    text(name, { color: colors.text, fontSize: 17, fontWeight: 'bold', lineHeight: 23 })
  ])
  if (off !== null) box.appendChild(says(style.say(off)))
  if (wrong !== '') {
    box.appendChild(
      view({ flexDirection: 'row', alignItems: 'center', gap: 8 }, [
        light('wrong'),
        text(wrong, { color: colors.failed, fontSize: 13, lineHeight: 19, flex: 1 })
      ])
    )
  }
  if (words.length > 0) box.appendChild(says(words.join(' · '), colors.soft))
  return box
}

// A box's children made `wanted`, moving only what's out of place.
function fill(box: any, pieces: any[]): void {
  const wanted = pieces.filter((piece) => piece !== null)
  const keep = new Set(wanted)
  for (const child of [...box.children]) if (!keep.has(child)) child.destroy()
  wanted.forEach((node, i) => {
    if (box.children[i] !== node) box.insertChild(node, i)
  })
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
