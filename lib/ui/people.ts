import type Ui from './index.ts'
import type { Contact } from '../types.ts'
import type { Person } from '../presence.ts'
import { displayName } from '../contacts.ts'
import { colors, view, text, press, avatar, dot, ago } from './kit.ts'

// What a bridged nick's suffix means, in words.
const BRIDGED: Record<string, string> = {
  meshtastic: 'meshtastic via irc',
  meshcore: 'meshcore via irc',
  bitchat: 'bitchat via irc',
  nostr: 'nostr via irc'
}

// Someone seen, with where: tapping opens their conversation, starting one
// if there wasn't one.
export function personRow(ui: Ui, person: Person, contact: Contact | null): any {
  const { messenger } = ui
  const name = contact !== null ? displayName(contact) : person.name
  const heardRecently = person.nodes.some((n) => n.heard < messenger.heard.window)
  const lines: any[] = []

  for (const node of person.nodes) {
    lines.push(
      text(
        'lora · ' +
          node.id +
          ' · ' +
          (node.heard === Infinity ? 'not heard yet' : 'heard ' + ago(node.heard)),
        {
          color: node.heard < messenger.heard.window ? colors.lora : colors.muted,
          fontSize: 11
        },
        1
      )
    )
  }
  for (const nick of person.nicks) {
    lines.push(
      text(
        (BRIDGED[nick.network] ?? 'irc') + ' · ' + nick.nick + ' · ' + nick.channels.join(' '),
        { color: colors.irc, fontSize: 11 },
        1
      )
    )
  }
  if (lines.length === 0) lines.push(text('not seen', { color: colors.muted, fontSize: 11 }))

  return press(
    view(
      {
        flexDirection: 'row',
        gap: 12,
        paddingVertical: 8,
        cursor: 'pointer'
      },
      [
        avatar(name),
        view({ flex: 1, gap: 3 }, [
          view({ flexDirection: 'row', alignItems: 'center', gap: 8 }, [
            text(name, { color: colors.text, fontSize: 14, fontWeight: 'bold' }, 1),
            dot(
              heardRecently || person.nicks.length > 0,
              heardRecently ? colors.accent : colors.irc
            )
          ]),
          ...lines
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
