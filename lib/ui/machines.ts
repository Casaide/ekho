import type Ui from './index.ts'
import type { Contact, MachineAddress } from '../types.ts'
import type { MachineStatus } from '../machines.ts'
import { shortKey } from 'anypath/keys'
import { displayName, isFleet, machineRelays } from '../contacts.ts'
import { machineLink } from '../setup.ts'
import { standing as standsRoom } from './controls.ts'
import {
  colors,
  view,
  text,
  scroll,
  input,
  clear,
  detach,
  label,
  back,
  press,
  button,
  chip,
  primary
} from './kit.ts'
import { titleBar } from './radio.ts'
import { PUSH_APPS, refusal } from './devices.ts'
import style from './style.ts'

// `~/settings/machines`: servers, scripts and homes that message you, and
// adding one from the link it shows, pasted here or opened from its code. It
// always asks first, with the keys to compare.
export default class MachinesScreen {
  ui: Ui
  root: any

  _back: any
  _body: any
  _link: any
  _name: any
  _wrong: boolean

  constructor(ui: Ui) {
    this.ui = ui
    this._back = back(() => this._leave())
    this._link = input('+ add a machine (paste its link)')
    this._link.returnKeyType = 'done'
    this._link.on('submit', () => this._paste())
    this._name = input('a name for it')
    this._wrong = false
    this._body = scroll({ padding: 18, gap: 10 })
    this.root = view({ flex: 1 }, [titleBar(this._back, 'machines'), this._body])
  }

  render(): void {
    const { content } = this._body
    this._back.style = { ...this._back.style, display: 'flex' }
    // Built once, so typing survives a redraw.
    detach(this._link)
    detach(this._name)
    clear(content)
    if (this.ui.adding !== null) return this._ask()
    if (this.ui.addingFleet !== null) return this._askRoom()

    content.appendChild(
      says(
        'a server, a script or your home can message you, and you can answer. private, through an ntfy server or nostr relays you choose on the machine.',
        colors.soft
      )
    )
    for (const contact of this.ui.machineContacts()) content.appendChild(this._row(contact))
    for (const contact of this.ui.roomContacts()) content.appendChild(this._row(contact))
    if (!this.ui.takesMachines() && !this.takesRooms) {
      content.appendChild(says(ELSEWHERE))
      return
    }
    content.appendChild(this._link)
    if (this._wrong) {
      content.appendChild(says("that isn't a machine's link or a room's key.", colors.failed))
    }
    content.appendChild(
      says(
        'on the machine, run "anypath link". scan the code it shows with your camera, or paste the link under it here.'
      )
    )
    if (this.takesRooms) {
      content.appendChild(
        says(
          'for a room with things to control, paste the key its master control shows ("mcp device").'
        )
      )
    }
  }

  // Before anything is saved: what it is, and the keys to compare.
  _ask(): void {
    const { content } = this._body
    const { key, name } = this.ui.adding!
    const known = this.ui.messenger.contacts.byMachine(key)
    const called = known !== null ? displayName(known) : name || 'a machine with no name'
    if (!this.ui.takesMachines(this.ui.adding)) {
      content.appendChild(says(ELSEWHERE))
      content.appendChild(button('ok', () => this._leave(), chip(colors.accent)))
      return
    }
    content.appendChild(label(known?.saved ? 'add it again?' : 'add this machine?'))
    content.appendChild(text(called, { color: colors.text, fontSize: 17, fontWeight: 'bold' }))
    content.appendChild(fact('its key', shortKey(key)))
    hosts(this.ui.adding!).forEach((host, i) => {
      content.appendChild(fact(i === 0 ? 'through' : '', host))
    })
    const own = this.ui.ownKey()
    if (own !== null) content.appendChild(fact('your key', shortKey(own)))
    const from = known?.saved ? where(known.machine!) : null
    const to = where(this.ui.adding!)
    if (from !== null && from !== to) {
      content.appendChild(
        says(
          'this changes where what you write goes: from ' +
            from +
            ' to ' +
            to +
            '. add it only if you just set ' +
            called +
            ' up again.',
          colors.failed,
          [called, from, to]
        )
      )
    }
    if (this._needsNostr()) {
      content.appendChild(says('nostr is off. adding it turns nostr on, as it comes that way.'))
    }
    content.appendChild(
      says(
        known?.saved
          ? 'you have it already. adding it again tells it how to reach this phone.'
          : 'add it only if its key is the one the machine shows. it then asks you the same about yours.'
      )
    )
    content.appendChild(
      view({ flexDirection: 'row', gap: 8 }, [
        button('add', () => this._add(), primary()),
        button('not now', () => this._leave(), chip(colors.muted))
      ])
    )
  }

  // A room to control, by the key its Master Control shows (`mcp device`).
  _askRoom(): void {
    const { content } = this._body
    const key = this.ui.addingFleet!
    content.appendChild(label('control this room?'))
    // As its own console writes keys.
    content.appendChild(fact('its key', key.slice(0, 12) + '…'))
    this._name.value = ''
    content.appendChild(this._name)
    content.appendChild(
      says(
        'add it only if this is the key its master control shows. whoever runs it then lets you in there.'
      )
    )
    content.appendChild(
      view({ flexDirection: 'row', gap: 8 }, [
        button('add', () => this._addRoom(), primary()),
        button('not now', () => this._leave(), chip(colors.muted))
      ])
    )
  }

  _addRoom(): void {
    const name = this._name.value.trim() || 'a room'
    const contact = this.ui.messenger.addFleet(this.ui.addingFleet!, name)
    this.ui.addingFleet = null
    this.ui.open('chats')
    this.ui.select(contact)
  }

  _row(contact: Contact): any {
    if (contact.fleet !== null) return this._line(contact, standsRoom(this.ui, contact), true)
    const status = linked(this.ui) ? null : (this.ui.machines?.status(contact) ?? null)
    return this._line(
      contact,
      status === null ? 'through your phone' : SHORT[status],
      status === null || FINE.includes(status)
    )
  }

  _line(contact: Contact, words: string, fine: boolean): any {
    return press(
      view(
        {
          flexDirection: 'row',
          alignItems: 'center',
          gap: 12,
          paddingVertical: 8,
          cursor: 'pointer'
        },
        [
          this.ui.face(contact),
          view({ flex: 1, gap: 3 }, [
            text(displayName(contact), { color: colors.text, fontSize: 14, fontWeight: 'bold' }, 1),
            text(style.say(words), { color: fine ? colors.muted : colors.failed, fontSize: 11 })
          ])
        ]
      ),
      () => this.ui.showInfo(contact)
    )
  }

  // The phone is let into a room, not what's linked to it.
  get takesRooms(): boolean {
    return this.ui.fleets !== null && !linked(this.ui)
  }

  _paste(): void {
    const key = this._link.value.trim().toLowerCase()
    if (this.takesRooms && isFleet(key)) {
      this._link.value = ''
      this._wrong = false
      this.ui.addingFleet = key
      return this.render()
    }
    const invite = machineLink(this._link.value)
    this._wrong = invite === null
    if (invite === null) return this.render()
    this._link.value = ''
    this.ui.addMachine(invite)
  }

  _needsNostr(): boolean {
    return 'relays' in this.ui.adding! && !linked(this.ui) && !this.ui.setup.nostr
  }

  _add(): void {
    if (this._needsNostr()) this.ui.actions.setNostr(true)
    const contact = this.ui.messenger.addMachine(this.ui.adding!)
    this.ui.adding = null
    // Something shared still waits for its chat.
    if (this.ui.incoming !== null) return this.ui.back()
    // Its info over chats: how it stands, and your key while it asks.
    this.ui.open('chats')
    this.ui.showInfo(contact)
  }

  _leave(): void {
    this.ui.adding = this.ui.addingFleet = null
    this.ui.back()
  }
}

// How it stands with a machine, in its info, and what to do about it.
export function standing(ui: Ui, contact: Contact): any[] {
  const { machines } = ui
  if (machines === null) return []
  const name = displayName(contact)
  const status = machines.status(contact)
  const about = (words: string, color?: string) => says(words, color, [name])
  const again = (words: string) =>
    button(words, () => void machines.use(machines.app() ?? machines.apps()[0].id), primary())
  const pick = machines
    .apps()
    .map((a) =>
      button(a.name, () => void machines.use(a.id), { ...chip(colors.accent), exact: true })
    )
  const find = button(
    'find a push app',
    () => ui.actions.openUrl(PUSH_APPS),
    pick.length === 0 ? primary() : chip(colors.accent)
  )
  const row = (items: any[]) => view({ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }, items)
  // It asks about this one, whenever it gets to it.
  const own = ui.ownKey()
  const yours = own === null ? [] : [fact('your key', shortKey(own))]
  // Linked, it's the phone's: its machine, and its key.
  if (linked(ui)) return [about(name + ' messages you through your phone.'), ...yours]
  const relays = machineRelays(contact).length > 0
  switch (status) {
    case 'off':
      return [
        about('nostr is off, so ' + name + ' can’t message you, nor you it.', colors.failed),
        row([button('turn on nostr', () => ui.actions.setNostr(true), primary())])
      ]
    case 'away':
      return [
        says(
          (machineRelays(contact).length === 1 ? 'its relay isn’t' : 'none of its relays is') +
            ' connected right now. messages go and come once this device reaches it.'
        ),
        ...yours
      ]
    case 'on':
      return [
        about(
          machines.here
            ? name +
                ' can message you, even when ekho is closed' +
                (relays ? ', unless its relay asks you to sign in.' : '.')
            : name + ' can message you. what it says while ekho is closed comes when you open it.'
        ),
        ...yours
      ]
    case 'telling':
      return [
        about(
          'telling ' +
            name +
            ' how to reach you… ' +
            (relays ? 'its relay hasn’t taken it yet.' : 'it needs its ntfy server online.')
        ),
        ...yours
      ]
    case 'told':
      return [
        about(
          name +
            ' was told how to reach you, and hasn’t written since. if it asks about your key, compare it with this one and say yes there.'
        ),
        ...yours,
        says('if it stays like this, run "anypath link" on it and add it again.')
      ]
    case 'starting':
      return [says('waiting for your push app to answer… if it doesn’t, open it once.')]
    case 'app':
      return [
        about(
          'you can message ' +
            name +
            ', but its messages can’t reach you yet: install a push app, such as ntfy or sunup, open it once, then come back.'
        ),
        row([find])
      ]
    case 'choose':
      return [says('which push app should bring its messages?'), row(pick)]
    case 'refused': {
      const app = machines.apps().find((a) => a.id === machines.app())?.name ?? 'your push app'
      return [
        says(refusal(app, machines.reason(contact)), colors.failed, [app]),
        row(machines.apps().length === 0 ? [find] : [again('try again')])
      ]
    }
    case 'broken':
      return [
        says('something went wrong on this phone, so its messages can’t reach you.', colors.failed),
        ...(machines.apps().length === 0 ? [] : [row([again('try again')])])
      ]
    default:
      return [says(ELSEWHERE)]
  }
}

const ELSEWHERE =
  'machines on ntfy message a phone. link this device to your phone, and what they say shows here too.'

const FINE: MachineStatus[] = ['on', 'told', 'telling', 'starting', 'away']

const SHORT: Record<MachineStatus, string> = {
  on: 'can message you',
  told: 'waiting to hear from it…',
  telling: 'being told how to reach you…',
  starting: 'waiting for your push app…',
  app: 'needs a push app to reach you',
  choose: 'choose a push app',
  refused: 'your push app said no',
  broken: 'its messages can’t reach you',
  elsewhere: 'messages your phone',
  off: 'needs nostr on to reach you',
  away: 'its relay isn’t connected'
}

export function fact(name: string, value: string): any {
  return view({ flexDirection: 'row', gap: 10 }, [
    text(style.say(name), { color: colors.muted, fontSize: 12, width: 64 }),
    text(value, { color: colors.text, fontSize: 12, flex: 1 }, 1)
  ])
}

function says(words: string, color: string = colors.muted, names: string[] = []): any {
  return text(style.say(words, names), { color, fontSize: 12, lineHeight: 18 })
}

function linked(ui: Ui): boolean {
  return ui.linking.role === 'linked'
}

// Where a machine reads, to tell from another: the server and the topic, as
// that's random, or its relays.
function where(machine: MachineAddress): string {
  const urls = 'relays' in machine ? [...machine.relays].sort() : [machine.inbox]
  return urls.map((url) => url.replace(/^\w+:\/\//, '')).join(', ')
}

function hosts(machine: MachineAddress): string[] {
  const urls = 'relays' in machine ? machine.relays : [machine.inbox]
  return urls.map((url) => new URL(url).host)
}
