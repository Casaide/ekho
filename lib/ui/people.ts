import type Ui from './index.ts'
import type { Contact } from '../types.ts'
import type { Person } from '../presence.ts'
import { displayName } from '../contacts.ts'
import { nameSeed } from '../sigil.ts'
import { colors, view, text, press, avatar, dot } from './kit.ts'

// Someone seen, `online` or `offline`: tapping opens their conversation,
// starting one if there wasn't one. How they're around, and their nodes and
// nicks, are in their info.
export function personRow(ui: Ui, person: Person, contact: Contact | null): any {
  const { messenger } = ui
  const name = contact !== null ? displayName(contact) : person.name
  const online =
    person.nodes.some((n) => n.heard < messenger.heard.window) ||
    person.nicks.length > 0 ||
    (contact !== null && ui.isOnline(contact))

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
          text(
            online ? 'online' : 'offline',
            { color: online ? colors.accent : colors.muted, fontSize: 11 },
            1
          )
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
