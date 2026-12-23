import type Ui from './index.ts'
import type { Contact } from '../types.ts'
import type { Thing } from '../fleets.ts'
import type { Command, Row, Standing } from '../describes.ts'
import { argsOf, asks, beside, labelOf, stands, verdict } from '../describes.ts'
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
  back,
  button,
  chip,
  primary,
  topBar,
  titled
} from './kit.ts'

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
    this._drawn = ''
    // As wide as reads well, on a big screen.
    this._list = view({ maxWidth: 560 })
    this._body.content.appendChild(this._list)
    this.root = view({ flex: 1 }, [
      topBar([this._back, this._face, titled(this._title, this._sub)]),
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
    const role = fleets.role(contact.fleet)
    const things = fleets.things(contact.fleet)
    this._title.text = displayName(contact)
    this._sub.text = standing(this.ui, contact)
    this._sub.style = { ...this._sub.style, color: role === null ? colors.failed : colors.muted }

    // Redrawn only as it changes: a tap isn't lost to a line elsewhere.
    const drawn = JSON.stringify([
      contact.id,
      this.ui.picture(contact),
      role,
      things.map((t) => [t, [...t.runs], [...t.about.events]])
    ])
    if (drawn === this._drawn) return
    this._drawn = drawn
    clear(this._face)
    this._face.appendChild(this.ui.face(contact, 36))
    const content = this._list
    clear(content)
    if (fleets.error !== null) {
      content.appendChild(says('controls did not start: ' + fleets.error, colors.failed))
    } else if (role === null) {
      content.appendChild(says('nothing can be run until it answers. ekho keeps trying.'))
    }
    if (role === 'pending') this._waiting(contact, content)
    if (role !== null && role !== 'pending' && things.length === 0) {
      content.appendChild(says('nothing in it yet.'))
    }
    things.forEach((thing, i) => {
      if (i > 0) content.appendChild(rule())
      content.appendChild(this._thing(contact, thing, role))
    })
  }

  // Until someone there lets us: what to tell them.
  _waiting(contact: Contact, content: any): void {
    content.appendChild(
      says(
        'nothing can be run until whoever runs ' +
          displayName(contact) +
          ' lets you in. on its console you are:'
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

  // Its name and whether it's well, then what it says of itself, each part of
  // it that can be run where it stands, and what else it can do.
  _thing(contact: Contact, thing: Thing, role: string | null): any {
    const { about, state, online } = thing
    const { words, bars, rows } = online ? stands(about, state) : NOTHING
    const well = verdict(rows)
    const top = view({ gap: 5 }, [
      text(about.name, { color: colors.text, fontSize: 17, fontWeight: 'bold', lineHeight: 23 })
    ])
    if (!online) top.appendChild(says(role === null ? 'not known' : 'off'))
    if (well !== null) {
      top.appendChild(
        view({ flexDirection: 'row', alignItems: 'center', gap: 8 }, [
          light(well.is),
          text(well.words, { color: COLORS[well.is](), fontSize: 13, lineHeight: 19, flex: 1 })
        ])
      )
    }
    if (words.length > 0) top.appendChild(says(words.join(' · '), colors.soft))
    const box = view({ gap: 16, paddingTop: 14, paddingBottom: 18 }, [top])
    for (const one of bars) box.appendChild(bar(one))

    const can = online && (role === 'admin' || role === 'user')
    const press = (command: Command, label: string, style: object = {}) =>
      this._button(contact, thing, command, label, can, style)
    const at = (row: Row) => about.commands.filter((c) => c.on === row.name)
    const busy = rows.filter((r) => r.is === 'plain' || at(r).length > 0)
    if (busy.length > 0) {
      const lines = busy.map((r) =>
        line(
          r,
          at(r).map((c) => press(c, beside(label(c, state), r))),
          at(r).flatMap((c) => ended(thing, c))
        )
      )
      box.appendChild(
        view(
          {},
          lines.flatMap((l, i) => (i === 0 ? [l] : [rule(colors.faint), l]))
        )
      )
    }
    const quiet = rows.filter((r) => !busy.includes(r))
    if (quiet.length > 0) box.appendChild(grid(quiet))

    const rest = about.commands.filter((c) => !busy.some((r) => at(r).includes(c)))
    if (online && rest.length > 0) {
      box.appendChild(paired(rest, (c) => label(c, state), press))
    }
    const ends = (online ? rest : about.commands).flatMap((c) => ended(thing, c))
    if (ends.length > 0) box.appendChild(view({ gap: 6 }, ends))
    return box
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
    if (ask === null && fill.length === 0) return this._run(contact, key, command, args)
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
        input: input(type === 'bool' ? name + ' (yes or no)' : name)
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
        button(asked.label, () => this._yes(asked), { ...primary(), fontSize: 13 }),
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
    this.cancel()
    if (contact !== null) this._run(contact, asked.thing, asked.command, args)
  }

  // Gone meanwhile, it isn't run later, and the screen says it's off.
  _run(contact: Contact, key: string, command: Command, args: Record<string, unknown>): void {
    if (!this.ui.fleets!.run(contact.fleet!, key, command.name, args)) this.ui.render()
  }
}

// How it stands with a room, under its name.
export function standing(ui: Ui, contact: Contact): string {
  if (ui.linking.role === 'linked') return 'controlled from your phone'
  if (ui.fleets === null || ui.fleets.error !== null) return "can't be controlled here"
  const role = ui.fleets?.role(contact.fleet!) ?? null
  if (role === null) return 'not connected'
  return role === 'pending' ? 'waiting to be let in' : 'connected'
}

// What it's worth knowing about a room under its name: what isn't well in it,
// or that all is, where anything there says so.
export function wellbeing(ui: Ui, contact: Contact): { words: string; wrong: boolean } {
  const words = standing(ui, contact)
  if (words !== 'connected') return { words, wrong: false }
  const things = ui.fleets!.things(contact.fleet!)
  const off = things.filter((t) => !t.online).map((t) => t.about.name + ' is off')
  const wells = things
    .filter((t) => t.online)
    .map((t) => verdict(stands(t.about, t.state).rows))
    .filter((well) => well !== null)
  const not = wells.filter((well) => well.is !== 'ok')
  const count = off.length + not.reduce((sum, well) => sum + well.not, 0)
  if (count === 0) return { words: wells.length > 0 ? 'all well' : words, wrong: false }
  return {
    words: count === 1 ? (off[0] ?? not[0].words) : count + ' not well',
    wrong: off.length > 0 || not.some((well) => well.is === 'wrong')
  }
}

const NOTHING: Standing = { words: [], bars: [], rows: [] }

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

// One part of it, with what can be run on it. Where it's well, the light says
// so alone.
function line(row: Row, buttons: any[], ends: any[]): any {
  const words = view({ flex: 1, gap: 2 }, [
    text(row.label, {
      color: row.is === 'plain' && buttons.length === 0 ? colors.muted : colors.text,
      fontSize: 14,
      lineHeight: 20
    })
  ])
  const across: any[] = row.is === 'plain' ? [words] : [light(row.is), words]
  if (row.is !== 'ok' && row.value !== '') {
    const value = text(row.value, { color: COLORS[row.is](), fontSize: 13, lineHeight: 19 })
    // Beside a button there's little room left: under its name.
    if (buttons.length > 0) words.appendChild(value)
    else {
      value.style = { ...value.style, flex: 1, textAlign: 'right' }
      across.push(value)
    }
  }
  return view({ paddingVertical: buttons.length > 0 ? 8 : 10, gap: 6 }, [
    view({ flexDirection: 'row', alignItems: 'center', gap: 10 }, [...across, ...buttons]),
    ...ends
  ])
}

// Those that only say whether they're well, two beside each other.
function grid(rows: Row[]): any {
  const cell = (row: Row) =>
    view({ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10 }, [
      light(row.is),
      text(row.label + (row.is === 'ok' ? '' : ': ' + (row.value || 'not known')), {
        color: row.is === 'ok' ? colors.soft : COLORS[row.is](),
        fontSize: 13,
        lineHeight: 19,
        flex: 1
      })
    ])
  return view(
    { gap: 12 },
    pairs(rows, () => true).map((two) =>
      view({ flexDirection: 'row', gap: 12 }, [
        ...two.map(cell),
        ...(two.length === 1 ? [view({ flex: 1 })] : [])
      ])
    )
  )
}

// What it can do, two buttons beside each other where their words fit.
function paired(
  commands: Command[],
  named: (c: Command) => string,
  press: (c: Command, label: string, style: object) => any
): any {
  const style = { flex: 1, alignItems: 'center' }
  return view(
    { gap: 8 },
    pairs(commands, (c) => named(c).length <= HALF).map((some) =>
      view(
        { flexDirection: 'row', gap: 8 },
        some.map((c) => press(c, named(c), style))
      )
    )
  )
}

// The most characters on a button half as wide as a phone.
const HALF = 17

function pairs<T>(all: T[], fits: (one: T) => boolean): T[][] {
  const made: T[][] = []
  for (const one of all) {
    const last = made.at(-1)
    if (last?.length === 1 && fits(last[0]) && fits(one)) last.push(one)
    else made.push([one])
  }
  return made
}

function label(command: Command, state: Record<string, any>): string {
  const more = command.args.length > 0 && command.toggle === null
  return labelOf(command, state) + (more ? ' ›' : '')
}

// How its last run ended, where there's something to say.
function ended(thing: Thing, command: Command): any[] {
  const run = thing.runs.get(command.name)
  if (run === undefined || run.why === '') return []
  const color = run.state === 'failed' ? colors.failed : colors.irc
  return [text(command.label + ': ' + run.why, { color, fontSize: 12, lineHeight: 17 })]
}

function bar({ label, progress }: Standing['bars'][number]): any {
  const part = progress === null ? '' : ' · ' + Math.round(progress * 100) + '%'
  return view({ gap: 6 }, [
    text(label + part, { color: colors.soft, fontSize: 12 }),
    view({ height: 4, backgroundColor: colors.well }, [
      view({
        height: 4,
        width: Math.round((progress ?? 0) * 100) + '%',
        backgroundColor: colors.accent
      })
    ])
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
