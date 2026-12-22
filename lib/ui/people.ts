import type Ui from './index.ts'
import type { Contact } from '../types.ts'
import type { Person } from '../presence.ts'
import { displayName } from '../contacts.ts'
import { nameSeed } from '../sigil.ts'
import { colors, view, text, press, avatar, dot, ago } from './kit.ts'

// Someone seen, `online` or `offline` in one word, with the ways they're
// around: tapping opens their conversation, starting one if there wasn't
// one. Their nodes and nicks are in their info.
export function personRow(ui: Ui, person: Person, contact: Contact | null): any {
  const { messenger } = ui
  const name = contact !== null ? displayName(contact) : person.name
  const window = messenger.heard.window
  const heard = Math.min(Infinity, ...person.nodes.map((n) => n.heard))
  const ways: string[] = []
  if (heard < window) ways.push('radio')
  if (person.nicks.length > 0) ways.push('irc')
  if (contact !== null && ui.closeBy().includes(contact)) ways.push('bluetooth')
  const online = ways.length > 0
  const line = online
    ? 'online · ' + ways.join(', ')
    : heard === Infinity
      ? contact === null
        ? 'offline'
        : ui.reachLine(contact)
      : 'offline · heard ' + ago(heard)

  return press(
    view(
      {
        flexDirection: 'row',
        gap: 12,
        paddingVertical: 8,
        cursor: 'pointer'
      },
      [
        contact !== null
          ? ui.face(contact)
          : avatar(nameSeed(person.nicks[0]?.nick ?? person.nodes[0]?.id ?? person.name)),
        view({ flex: 1, gap: 3 }, [
          view({ flexDirection: 'row', alignItems: 'center', gap: 8 }, [
            text(name, { color: colors.text, fontSize: 14, fontWeight: 'bold' }, 1),
            dot(online)
          ]),
          text(line, { color: online ? colors.accent : colors.muted, fontSize: 11 }, 1)
        ])
      ]
    ),
    () => ui.select(contact ?? addPerson(ui, person))
  )
}

export function contactOf(ui: Ui, person: Person): Contact | null {
  return ui.messenger.contacts.of(person)
}

// Someone tapped with no conversation yet: start one, with every address
// we've seen them on. It doesn't save them to contacts.
export function addPerson(ui: Ui, person: Person): Contact {
  return ui.messenger.addContact({
    name: person.name,
    nodes: person.nodes.map((n) => n.id),
    nicks: person.nicks.map((n) => n.nick)
  })
}
