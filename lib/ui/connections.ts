import type Ui from './index.ts'
import type { Page } from './index.ts'
import { displayName } from '../contacts.ts'
import { bitchatSays, directly, ircSays, linkedSays, nostrSays, radioSays } from './paths.ts'
import { chevron } from './icons.ts'
import { rings } from './echo.ts'
import { colors, drawn, press, text, view } from './kit.ts'
import { mix } from '../theme.ts'
import type { Drawn } from '../cards/icons.ts'
import style from './style.ts'

// What's behind the icons at the top of chats: you, a ring for each way your
// messages can go, the nearest first, lit where it's connected, and by each how
// it stands. A tap on one opens its page, where it's changed.

export interface Connection {
  name: string
  icon: Drawn
  up: boolean
  says: string
  page: Page
  // Those in what it says, as they are.
  names: string[]
}

const NAMES: Record<string, { name: string; icon: Drawn; page: Page }> = {
  log: { name: 'bluetooth', icon: 'bluetooth', page: 'bluetooth' },
  lora: { name: 'radio', icon: 'radio', page: 'radio' },
  nostr: { name: 'internet', icon: 'internet', page: 'nostr' },
  irc: { name: 'irc', icon: 'irc', page: 'setup' }
}

export function connections(ui: Ui): Connection[] {
  const { linking, messenger, nearby, setup } = ui
  // All of them are the phone's, and changed there.
  if (linking.role === 'linked') {
    if (ui.phoneAway) {
      const says = "can't be reached"
      return [{ name: 'your phone', icon: 'devices', up: false, says, page: 'devices', names: [] }]
    }
    return Object.entries(NAMES).map(([way, { name, icon }]) => {
      const up = ui.wayUp(way) || (way === 'log' && ui.wayUp('bitchat'))
      const says = up ? 'on, through your phone' : 'not connected on your phone'
      return { name, icon, up, says, page: 'devices', names: [] }
    })
  }
  const all: Connection[] = []
  const add = (way: string, on: boolean, says: string, names: string[] = [], up = ui.wayUp(way)) =>
    all.push({ ...NAMES[way], up, says: on ? says : 'off', names })

  // Bitchat's own chat goes over Bluetooth as well.
  const direct = directly(ui)
  const people = [...ui.closeBy(), ...direct].map(displayName)
  if (nearby === null && direct.length > 0) {
    const says = linkedSays(ui)
    all.push({ name: 'direct', icon: 'direct', up: true, says, page: 'bluetooth', names: people })
  } else if (nearby !== null && (setup.bluetooth || direct.length > 0 || !setup.bitchat)) {
    const up = ui.wayUp('log') || ui.wayUp('bitchat')
    add('log', setup.bluetooth || direct.length > 0, linkedSays(ui), people, up)
  } else if (ui.bitchat !== null && setup.bitchat) {
    all.push({
      name: 'bluetooth',
      icon: 'bluetooth',
      up: ui.wayUp('bitchat'),
      says: bitchatSays(ui),
      page: 'bitchat',
      names: []
    })
  }
  add('lora', true, radioSays(ui), [ui.radioInfo.longName ?? ''])
  add('nostr', setup.nostr, nostrSays(ui))
  // Nobody needs a server: without one it's nothing that's missing.
  if (setup.server.host !== '' || linking.keeper !== null) {
    const nick = messenger.irc?.nick ?? setup.nick
    const names = [linking.keeper ?? '', setup.server.host, nick]
    add('irc', true, ircSays(ui, linking.keeper), names)
  }
  return all
}

export default function drawConnections(ui: Ui, all: Connection[], onopen: () => void): any {
  const under = mix(colors.text, colors.ground, 0.06)
  const row = ({ name, icon, says, page, names, up }: Connection) =>
    press(
      view(
        {
          minHeight: 46,
          flexDirection: 'row',
          alignItems: 'center',
          gap: 10,
          cursor: 'pointer'
        },
        [
          drawn(icon, 18, up ? colors.text : colors.muted, under),
          view({ flex: 1, gap: 1 }, [
            text(style.say(name), { color: up ? colors.text : colors.soft, fontSize: 15 }, 1),
            text(style.say(says, names), { color: colors.muted, fontSize: 14 }, 1)
          ]),
          chevron(colors.muted)
        ]
      ),
      () => {
        onopen()
        ui.open(page)
      }
    )
  const lit = all.map(({ up }) => up)
  return view(
    {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 16,
      marginHorizontal: 14,
      marginTop: 10,
      paddingHorizontal: 14,
      paddingVertical: 6,
      borderRadius: 20,
      backgroundColor: colors.tint
    },
    [rings(lit, 84, colors.accent), view({ flex: 1 }, all.map(row))]
  )
}
