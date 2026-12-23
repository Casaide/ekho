import type Ui from './index.ts'
import type { Contact } from '../types.ts'
import type { Thing } from '../fleets.ts'
import type { Command, Shown } from '../describes.ts'
import { argsOf, asks, labelOf, shows } from '../describes.ts'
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
  _sheet: any
  _asked: Asked | null
  _drawn: string

  constructor(ui: Ui) {
    this.ui = ui
    this._back = back(() => ui.goBack())
    this._face = view({})
    this._title = text('', { color: colors.text, fontSize: 18, fontWeight: 'bold' }, 1)
    this._sub = text('', { color: colors.muted, fontSize: 11 }, 1)
    this._body = scroll({ paddingHorizontal: 18, paddingTop: 14, paddingBottom: 24 })
    this._sheet = view({ display: 'none' })
    this._asked = null
    this._drawn = ''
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
    const { content } = this._body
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
    for (const thing of things) content.appendChild(this._thing(contact, thing, role))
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

  _thing(contact: Contact, thing: Thing, role: string | null): any {
    const { about, state, online } = thing
    const shown = shows(about, state)
    const line = shown
      .filter((s) => 'words' in s)
      .map((s) => s.words)
      .join(' · ')
    const box = view({
      gap: 12,
      paddingTop: 10
    })
    box.appendChild(
      view({ flexDirection: 'row', alignItems: 'baseline', gap: 10 }, [
        text(about.name, { color: colors.text, fontSize: 15, fontWeight: 'bold' }),
        text(online ? line : role === null ? 'not known' : 'off', {
          color: online ? colors.soft : colors.muted,
          fontSize: 12,
          flex: 1,
          textAlign: 'right'
        })
      ])
    )
    for (const s of shown) if ('progress' in s) box.appendChild(bar(s))

    const can = online && (role === 'admin' || role === 'user')
    const buttons = view({ flexDirection: 'row', flexWrap: 'wrap', gap: 8 })
    for (const command of about.commands) {
      const running = thing.runs.get(command.name)?.state === 'running'
      const more = command.args.length > 0 && command.toggle === null
      buttons.appendChild(
        button(
          labelOf(command, state) + (more ? ' ›' : '') + (running ? ' …' : ''),
          () => {
            if (can && !running) this._tap(contact, thing.key, command)
          },
          {
            ...chip(can ? colors.text : colors.hint),
            borderColor: can ? colors.edge : colors.line,
            fontSize: 13
          }
        )
      )
    }
    box.appendChild(buttons)
    for (const command of about.commands) {
      const run = thing.runs.get(command.name)
      if (run === undefined || run.why === '') continue
      const color = run.state === 'failed' ? colors.failed : colors.irc
      box.appendChild(text(command.label + ': ' + run.why, { color, fontSize: 12, lineHeight: 17 }))
    }
    box.appendChild(rule())
    return box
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
    if (ask === null && fill.length === 0) return this._run(contact, key, command, args, label)
    this._asked = {
      contact: contact.id,
      thing: key,
      command,
      args,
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
        button(asked.command.label, () => this._yes(asked), { ...primary(), fontSize: 13 }),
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
    if (contact !== null) {
      this._run(contact, asked.thing, asked.command, args, asked.command.label)
    }
  }

  _run(
    contact: Contact,
    key: string,
    command: Command,
    args: Record<string, unknown>,
    label: string
  ): void {
    // Gone meanwhile: it isn't run later, and the screen says it's off.
    if (!this.ui.fleets!.run(contact.fleet!, key, command.name, args)) return this.ui.render()
    // One that keeps a record says it itself, to all your devices.
    if (!this.ui.fleets!.records(contact.fleet!)) {
      this.ui.messenger.happened(contact, 'you: ' + label)
    }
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

function bar({ label, progress }: Extract<Shown, { progress: number | null }>): any {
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
