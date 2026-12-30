import { displayName } from '../contacts.ts'
import { said } from '../battery.ts'
import { LOADING } from './role.ts'
import { needsCountry } from './radio-setup.ts'
import type { Role } from './role.ts'
import type Ui from './index.ts'
import type { Contact } from '../types.ts'

// How each way messages go stands on this device, in a few words: beside it in
// settings, and under the icons at the top of chats (lib/ui/connections.ts).

// The radio by its name once connected, with how many it hears.
export function radioSays(ui: Ui): string {
  const { radio, messenger } = ui
  if (ui.choice.asking) return 'choose your radio'
  if (radio.state === 'off') return 'not connected'
  if (radio.state !== 'on') return radio.detail || radio.state
  const name = ui.radioInfo.longName ?? 'connected'
  if (needsCountry(ui)) return name + ' · choose your country'
  const { battery } = ui
  return (
    name +
    ' · ' +
    (battery === null ? '' : 'battery ' + said(battery) + ' · ') +
    messenger.heard.count() +
    ' heard'
  )
}

// The server and nick, and the always-on device it goes through, if one
// keeps it.
export function ircSays(ui: Ui, keeper: string | null): string {
  const { irc, messenger, setup } = ui
  const via = keeper === null ? '' : 'via ' + keeper + ' · '
  if (irc.state === 'on' || keeper !== null) {
    return via + setup.server.host + ' · as ' + (messenger.irc?.nick ?? setup.nick)
  }
  if (irc.state === 'off' && setup.server.host === '') return via + 'not set up'
  if (irc.state === 'off') return via + (irc.detail || 'not logged in')
  return via + (irc.detail || irc.state)
}

// Who's close by, or why nobody can be: the phone's Bluetooth off, or
// ekho not allowed it.
function bluetoothSays(ui: Ui): string {
  if (!ui.setup.bluetooth) return 'phones close by, no radio or internet'
  const near = ui.closeBy()
  if (near.length === 1) return displayName(near[0]) + ' close by'
  if (near.length > 1) return near.length + ' contacts close by'
  const state = ui.nearby?.bt.state ?? 'on'
  // Also while the phone's radio is starting up or resetting.
  if (state === 'waiting') return "your phone's bluetooth is off"
  if (state === 'unauthorized') return 'not allowed in android settings'
  if (state === 'unsupported') return "this device can't"
  if (state === 'starting' || state === 'off') return 'starting'
  return 'none of your contacts close by'
}

// Contacts connected to directly over the internet.
export function directly(ui: Ui): Contact[] {
  const { across, contacts } = ui.messenger
  return [...across].map((id) => contacts.get(id)).filter((c) => c !== null)
}

// Bluetooth and direct connections carry the same conversations, so they're one
// way.
export function linkedSays(ui: Ui): string {
  const direct = directly(ui)
  if (direct.length === 0) return bluetoothSays(ui)
  const near = ui.closeBy().length > 0 || ui.bluetoothProblem() !== null
  const who = direct.length === 1 ? displayName(direct[0]) : direct.length + ' contacts'
  return (near ? bluetoothSays(ui) + ' · ' : '') + who + ' connected directly'
}

export function bitchatSays(ui: Ui): string {
  if (!ui.setup.bitchat) return 'chat with everyone close by'
  const near = ui.bitchat?.people().length ?? 0
  if (near > 0) return near + (near === 1 ? ' person' : ' people') + ' close by'
  return ui.bitchatProblem() ?? 'nobody close by'
}

export function nostrSays(ui: Ui): string {
  const { setup } = ui
  if (!setup.nostr) return 'messages to you wait'
  const relays = setup.relays.length
  if (relays === 0) return 'no relay yet'
  const all = relays + (relays === 1 ? ' relay' : ' relays')
  return ui.role('nostr') === 'off' ? 'not connected · ' + all : all
}

// In use or ready through this device's IRC or a linked device's.
export function ircRole(ui: Ui): string {
  const roles = ui.messenger.paths.carriers
    .filter((c) => c.name === 'irc' || (c as { network?: string }).network === 'irc')
    .map((c) => ui.role(c.name))
  const role = ['in use', 'ready', LOADING].find((r) => roles.includes(r as Role)) ?? 'off'
  return role
}
