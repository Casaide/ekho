import EventEmitter from 'bare-events'
import type Link from './link.ts'
import type { Stopping, Timers } from './link.ts'
import type { RadioConnection } from './radio.ts'

// How long the first radio heard waits for others, with none chosen yet:
// radios say they're there several times a second.
const SETTLE = 3_000

// The radio this device uses. `ble` is what the system calls it over
// Bluetooth (an address on Android, an id only this device knows on Apple),
// `node` its node ID, known once it has connected, and `usb` a port picked
// from the list, until it says who's on it.
export interface Chosen {
  ble: string | null
  node: string | null
  usb: string | null
  name: string
}

// One to pick: found over Bluetooth, or a port something is plugged into.
export interface Found {
  id: string
  name: string | null
  via: Via
}

export type Via = 'bluetooth' | 'usb'

// Before a radio was chosen, only the node ID of the one connected last was
// kept: that one stays, rather than asking someone whose neighbour has one too.
export function fromBefore(own: unknown): Chosen | null {
  if (typeof own !== 'string' || !/^![0-9a-f]{8}$/.test(own)) return null
  return { ble: null, node: own, usb: null, name: 'your radio' }
}

// Which radio to connect to. The one chosen is the only one ever connected
// to, until the user picks another. With none chosen yet, the only one heard
// is taken; with several, the user is asked.
//
// Events: change.
export default class RadioChoice extends EventEmitter {
  chosen: Chosen | null
  // The list is open for the user to pick from.
  asking: boolean
  found: Found[]
  // How the radio connected last is.
  via: Via | null
  timers: Timers

  _take: ((id: string) => void) | null
  _timer: unknown

  constructor(chosen: Chosen | null = null, opts: { timers?: Timers } = {}) {
    super()

    this.chosen = chosen
    this.asking = false
    this.found = []
    this.via = null
    this.timers = opts.timers ?? {
      setTimeout: (fn, ms) => setTimeout(fn, ms),
      clearTimeout: (timer) => clearTimeout(timer as ReturnType<typeof setTimeout>)
    }

    this._take = null
    this._timer = null
  }

  // Radios are being listened for: `take` hears the one to connect to, once.
  // Returns what ends it.
  look(take: (id: string) => void): () => void {
    this._rest()
    if (!this.asking) this.found = []
    this._take = take
    return () => {
      if (this._take === take) this._rest()
    }
  }

  // A radio heard over Bluetooth; each is heard again and again, sometimes
  // without its name.
  hear(id: string, name: string | null): void {
    this._list({ id, name, via: 'bluetooth' })
    if (this.asking || this._take === null) return
    if (this.chosen !== null) {
      if (this.isChosen({ id, name, via: 'bluetooth' })) this._taken(id)
      return
    }
    if (this._timer !== null) return
    this._timer = this.timers.setTimeout(() => {
      this._timer = null
      const heard = this.found.filter((f) => f.via === 'bluetooth')
      if (heard.length === 1) return this._taken(heard[0].id)
      this.asking = true
      this.emit('change')
    }, SETTLE)
  }

  // Ports something is plugged into, for the list.
  plugged(ports: string[]): void {
    const there = this.found.filter((f) => f.via !== 'usb' || ports.includes(f.id))
    if (there.length !== this.found.length) {
      this.found = there
      this.emit('change')
    }
    for (const port of ports) this._list({ id: port, name: null, via: 'usb' })
  }

  // The user wants another radio: list them, connecting to none.
  ask(): void {
    this.asking = true
    this.found = []
    this.emit('change')
  }

  // The list closed with nothing picked: the one chosen stays.
  keep(): void {
    if (!this.asking) return
    this.asking = false
    this.found = []
    this.emit('change')
  }

  pick(radio: Found): void {
    const same = this.isChosen(radio)
    this.asking = false
    this.found = []
    if (!same) {
      this.chosen = {
        ble: radio.via === 'bluetooth' ? radio.id : null,
        node: null,
        usb: radio.via === 'usb' ? radio.id : null,
        name: radio.name ?? 'your radio'
      }
    }
    this.emit('change')
  }

  // Connected: this is the radio from now on. `ble` is null over USB.
  connected(radio: { node: string; name: string | null; ble: string | null; via: Via }): void {
    const known = this.chosen !== null && this.chosen.node === radio.node ? this.chosen : null
    this.chosen = {
      ble: radio.ble ?? known?.ble ?? null,
      node: radio.node,
      usb: null,
      name: radio.name ?? known?.name ?? radio.node
    }
    this.via = radio.via
    this.emit('change')
  }

  // The one chosen: by what the system calls it, or by its name, which ends
  // in its node ID's last four, for one so far used only over USB or on
  // another phone.
  isChosen({ id, name, via }: Found): boolean {
    const { chosen } = this
    if (chosen === null || via === 'usb') return false
    if (id === chosen.ble) return true
    if (chosen.node === null || name === null) return false
    return name.toLowerCase().endsWith('_' + chosen.node.slice(-4))
  }

  // As saved: a port picked is only good until something else is plugged in.
  toJSON(): Chosen | null {
    return this.chosen === null || this.chosen.usb !== null ? null : this.chosen
  }

  _list(radio: Found): void {
    const at = this.found.findIndex((f) => f.id === radio.id)
    const before = at === -1 ? null : this.found[at]
    const name = radio.name ?? before?.name ?? null
    if (before !== null && before.name === name) return
    if (before === null) this.found = [...this.found, radio]
    else this.found[at] = { ...radio, name }
    if (this.asking) this.emit('change')
  }

  _taken(id: string): void {
    const take = this._take!
    this._rest()
    take(id)
  }

  _rest(): void {
    this._take = null
    if (this._timer !== null) this.timers.clearTimeout(this._timer)
    this._timer = null
  }
}

// What the user does with the radio: connect, list the others, pick one,
// close the list, disconnect. `wanted` is whether it's to be kept connected.
export function radioActions(
  choice: RadioChoice,
  link: Link<any>,
  wanted: { get(): boolean; set(on: boolean): void }
) {
  // Over again, whatever it was looking for.
  const restart = () => {
    link.stop()
    link.start()
  }
  const disconnectRadio = () => {
    choice.keep()
    wanted.set(false)
    link.stop()
  }
  return {
    disconnectRadio,
    connectRadio() {
      wanted.set(true)
      link.start()
    },
    chooseRadio() {
      choice.ask()
      restart()
    },
    pickRadio(radio: Found) {
      choice.pick(radio)
      wanted.set(true)
      restart()
    },
    // Back to the radio it was on, or to none.
    keepRadio() {
      if (choice.chosen === null || !wanted.get()) return disconnectRadio()
      choice.keep()
      restart()
    }
  }
}

// Over USB when the radio is plugged in, else over Bluetooth. Another radio
// plugged in is passed over for the one chosen, and a port that isn't a radio
// too. While the user picks, nothing is connected to: ports are listed, and
// Bluetooth listens.
export async function connectChosen(
  choice: RadioChoice,
  opts: {
    ports: string[]
    // `node`: the only radio wanted there, or null for any.
    usb: (port: string, node: string | null) => Promise<RadioConnection>
    bluetooth: () => Promise<RadioConnection>
    stopping: Stopping
    onlog?: (line: string) => void
  }
): Promise<RadioConnection> {
  const { ports, usb, bluetooth, stopping, onlog = () => {} } = opts
  const { chosen } = choice
  if (choice.asking) {
    choice.plugged(ports)
    return bluetooth()
  }
  if (chosen !== null && chosen.usb !== null) return usb(chosen.usb, null)
  // Picked over Bluetooth and never connected: a port can't be told to be it.
  if (chosen !== null && chosen.node === null) return bluetooth()
  // A port another app holds, or ekho may not open: said when that's all
  // there is to say.
  let held: Error | null = null
  for (const port of ports) {
    try {
      return await usb(port, chosen === null ? null : chosen.node)
    } catch (err) {
      const { fatal, message } = err as Error & { fatal?: boolean }
      if (stopping.stopped) throw err
      if (fatal) held ??= err as Error
      onlog('usb ' + port + ': ' + message)
    }
  }
  if (held === null) return bluetooth()
  if (chosen === null) throw held
  return bluetooth().catch((err: Error & { fatal?: boolean }) => {
    throw err.fatal ? held : err
  })
}
