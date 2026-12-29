import type Ui from './index.ts'
import type { Contact } from '../types.ts'
import type { Writer } from '../messenger.ts'
import type { Person } from '../presence.ts'
import { displayName, isPassing, onlyInPlaces } from '../contacts.ts'
import { nameSeed } from '../sigil.ts'
import type { Called } from '../networks.ts'
import { calledSeen } from '../networks.ts'
import { networkMark } from './icons.ts'
import { colors, view, text, press, avatar, dot, ago } from './kit.ts'
import { apart, far } from '../map.ts'
import style from './style.ts'

// Farther than this, a radio heard straight by ours still isn't close by:
// from one hill to another that's many kilometres.
const NEAR = 10_000

// How far a radio is from ours, in metres, where both say where they are.
function away(ui: Ui, node: string): number | null {
  const { spots, own } = ui.where
  const me = spots.get(ui.presence.self.node ?? own ?? '')
  const them = spots.get(node)
  return me === undefined || them === undefined ? null : apart(me, them)
}

// Whether a radio is close by: heard with nothing in between, and not from far.
export function isNear(ui: Ui, node: string): boolean {
  return ui.messenger.heard.direct(node) && (away(ui, node) ?? 0) <= NEAR
}

// How a radio was heard, and from how far: `through 2 radios · 14 km away`.
export function howHeard(ui: Ui, node: string): string {
  const { heard } = ui.messenger
  const through = heard.through(node)
  const metres = away(ui, node)
  const how =
    through === null
      ? 'heard lately'
      : through.internet
        ? 'over the internet'
        : through.hops === null
          ? 'heard lately'
          : through.hops === 0
            ? 'heard directly'
            : 'through ' + through.hops + (through.hops === 1 ? ' radio' : ' radios')
  return metres === null ? how : how + ' · ' + far(metres) + ' away'
}

// Someone seen, `online` or `offline`: tapping opens their conversation,
// starting one if there wasn't one. How they're around, and their nodes and
// nicks, are in their info.
// `how`: what's said under their name, in place of online or offline.
export function personRow(
  ui: Ui,
  person: Person,
  contact: Contact | null,
  how: string | null = null
): any {
  const { messenger } = ui
  const { name, network } = contact !== null ? ui.called(contact) : seenAs(ui, person)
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
          : avatar(nameSeed(person.nicks[0]?.nick ?? person.nodes[0]?.id ?? person.name), 38, {
              picture: publicPicture(ui, person)
            }),
        view({ flex: 1, gap: 3 }, [
          view({ flexDirection: 'row', alignItems: 'center', gap: 8 }, [
            view({ flexShrink: 1 }, [
              text(name, { color: colors.text, fontSize: 14, fontWeight: 'bold' }, 1)
            ]),
            ...(network === null ? [] : [networkMark(network)]),
            dot(online)
          ]),
          text(
            style.say(
              how !== null
                ? how
                : online
                  ? 'online'
                  : contact !== null && onlyInPlaces(contact)
                    ? 'on bitchat'
                    : 'offline'
            ),
            { color: online ? colors.accent : colors.muted, fontSize: 11 },
            1
          )
        ])
      ]
    ),
    () => ui.pick(contact ?? addPerson(ui, person))
  )
}

// Someone who wrote in a Bitchat place, by their last line there: tapping
// opens who they are.
export function writerRow(ui: Ui, { who, msg }: Writer): any {
  const { messenger } = ui
  const contact = messenger.sender(msg)
  const name = contact !== null && !isPassing(contact) ? displayName(contact) : who.name
  const row = view({ flexDirection: 'row', gap: 12, paddingVertical: 8 }, [
    contact !== null ? ui.face(contact) : avatar(nameSeed(who.name), 38),
    view({ flex: 1, gap: 3 }, [
      text(name, { color: colors.text, fontSize: 14, fontWeight: 'bold' }, 1),
      text(
        style.say('wrote ' + ago(messenger.now() - msg.time)),
        { color: colors.muted, fontSize: 11 },
        1
      )
    ])
  ])
  if (!messenger.canOpen(msg)) return row
  row.style = { ...row.style, cursor: 'pointer' }
  return press(row, () => ui.showInfo(messenger.placePerson(msg)))
}

// Someone only on IRC goes by their nick, its ending and all.
function wholeName(person: Person): string {
  return person.nodes.length === 0 ? (person.nicks[0]?.nick ?? person.name) : person.name
}

function seenAs(ui: Ui, person: Person): Called {
  return ui.networkIcons ? calledSeen(person) : { name: wholeName(person), network: null }
}

// The picture on the public profile of someone on IRC, or null.
function publicPicture(ui: Ui, person: Person): string | null {
  for (const { nick } of person.nicks) {
    const found = ui.publics?.ofNick(nick) ?? null
    if (found !== null) return ui.shownBy(found)
  }
  return null
}

export function contactOf(ui: Ui, person: Person): Contact | null {
  return ui.messenger.contacts.of(person)
}

// Someone tapped with no conversation yet: start one, with every address
// we've seen them on. It doesn't save them to contacts.
export function addPerson(ui: Ui, person: Person): Contact {
  return ui.messenger.addContact({
    name: wholeName(person),
    nodes: person.nodes.map((n) => n.id),
    nicks: person.nicks.map((n) => n.nick)
  })
}
