import type Ui from './index.ts'
import type { Page } from './index.ts'
import { displayName } from '../contacts.ts'
import { bitchatSays, directly, ircSays, linkedSays, nostrSays, radioSays } from './paths.ts'
import { LOADING } from './role.ts'
import { chevron } from './icons.ts'
import { rings } from './echo.ts'
import { colors, drawn, press, text, view } from './kit.ts'
import { mix } from '../theme.ts'
import type { Drawn } from '../cards/icons.ts'
import style from './style.ts'

// What's behind the icons at the top of chats: you, a ring for each way your
// messages can go, the nearest first, whole where it works on this device, as
// under a message that waits, and by each how it stands: a radio that works may
// still have nobody in range. A tap on one opens its page, where it's changed.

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
  if (ui.linking.role === 'linked') return linked(ui)
  const near = bluetooth(ui)
  return [...(near === null ? [] : [near]), radio(ui), internet(ui), ...irc(ui)]
}

// All of them are the phone's, and changed there.
function linked(ui: Ui): Connection[] {
  const { on, state } = ui.proxied()!
  const to = { page: 'devices' as Page, names: [] }
  if (!on) {
    const says = ui.phoneAway ? "can't be reached" : state
    return [{ name: 'your phone', icon: 'devices', up: false, says, ...to }]
  }
  // An older phone says only these two.
  const said = state.split(' + ')
  return Object.entries(NAMES)
    .map(([way, { name, icon }]) => {
      const up = said.includes(name) || ui.wayUp(way) || (way === 'log' && ui.wayUp('bitchat'))
      return { name, icon, up, says: up ? 'through your phone' : 'not connected', ...to }
    })
    .filter(({ name, up }) => up || name !== 'irc')
}

function bluetooth(ui: Ui): Connection | null {
  const { nearby, setup } = ui
  const close = ui.closeBy()
  const direct = directly(ui)
  const names = [...close, ...direct].map(displayName)
  if (nearby === null && direct.length > 0) {
    const says = linkedSays(ui)
    return { name: 'direct', icon: 'direct', up: true, says, page: 'bluetooth', names }
  }
  // Bitchat's own chat goes over Bluetooth as well: said where it's all there is.
  const others = setup.bitchat && names.length === 0 && ui.wayUp('bitchat')
  if (ui.bitchat !== null && (others || (setup.bitchat && !setup.bluetooth))) {
    const up = others || ui.bitchat.state === 'on'
    return { ...NAMES.log, up, says: bitchatSays(ui), page: 'bitchat', names: [] }
  }
  if (nearby === null) return null
  const up = (setup.bluetooth && nearby.radio === 'on') || direct.length > 0
  const says = setup.bluetooth || direct.length > 0 ? linkedSays(ui) : 'off'
  return { ...NAMES.log, up, says, names }
}

function radio(ui: Ui): Connection {
  const names = [ui.radioInfo.longName ?? '']
  return { ...NAMES.lora, up: ui.messenger.radio !== null, says: radioSays(ui), names }
}

function internet(ui: Ui): Connection {
  const up = ui.wayUp('nostr')
  const coming = !up && ui.role('nostr') === LOADING
  const says = !ui.setup.nostr ? 'off' : coming ? 'connecting' : nostrSays(ui)
  return { ...NAMES.nostr, up, says, names: [] }
}

// Nobody needs a server: without one it's nothing that's missing.
function irc(ui: Ui): Connection[] {
  const { linking, messenger, setup } = ui
  const { keeper } = linking
  if (setup.server.host === '' && keeper === null) return []
  const up = ui.wayUp('irc')
  const says = !up && keeper !== null ? 'not connected · via ' + keeper : ircSays(ui, keeper)
  const names = [keeper ?? '', setup.server.host, messenger.irc?.nick ?? setup.nick]
  return [{ ...NAMES.irc, up, says, names }]
}

export default function drawConnections(ui: Ui, all: Connection[], onopen: () => void): any {
  const under = mix(colors.text, colors.ground, 0.06)
  const row = ({ name, icon, says, page, names, up }: Connection) =>
    press(
      view(
        {
          minHeight: 46,
          paddingVertical: 3,
          flexDirection: 'row',
          alignItems: 'center',
          gap: 10,
          cursor: 'pointer'
        },
        [
          drawn(icon, 18, up ? colors.text : colors.muted, under),
          view({ flex: 1, gap: 1 }, [
            text(style.say(name), { color: up ? colors.text : colors.soft, fontSize: 15 }, 1),
            text(style.say(says, names), { color: colors.muted, fontSize: 14 }, 2)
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
    [rings(lit, 72, colors.accent), view({ flex: 1 }, all.map(row))]
  )
}
