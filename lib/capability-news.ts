import type { Contact, Message } from './types.ts'
import { writesToYou, cameToYou } from './capabilities.ts'

// When to tell Boldly something happened (Casaide/boldly docs/android.md):
// each event names only that it did, and Boldly reads what through its verb.
// `check` is called whenever anything it looks at may have changed, and says
// each event only on a real change, so a busy radio or IRC says nothing.
//
// nearby.changed: someone came into reach or left it, or a way to them did.
// node.found: a radio not heard for the window is heard again, or for the first time.
// radio.changed: our radio connected or was lost, or its battery went low or back.
// message.arrived: a saved contact, a machine or a topic wrote to you.
// message.read: you read a chat of theirs, in ekho or from Boldly.

// What `nearby.list` gives, as far as telling goes.
export type People = { id: string; ways: string[] }[]

export interface Watched {
  people(): People
  // Radios heard inside the window, by node.
  radios(): string[]
  radio(): boolean
  battery(): number | null
}

// At or under this many percent the battery is low, as on ekho's own screen.
const LOW = 20

export default class CapabilityNews {
  watched: Watched
  tell: (event: string) => void

  _people: string | null
  _radios: Set<string> | null
  _radio: string | null

  constructor(watched: Watched, tell: (event: string) => void) {
    this.watched = watched
    this.tell = tell
    // Null until first looked at: what's there at the start is no news.
    this._people = null
    this._radios = null
    this._radio = null
  }

  check(): void {
    const people = this.watched
      .people()
      .map((p) => p.id + ':' + p.ways.join(','))
      .sort()
      .join(' ')
    if (this._people !== null && people !== this._people) this.tell('nearby.changed')
    this._people = people

    const radios = new Set(this.watched.radios())
    const found = this._radios !== null && [...radios].some((r) => !this._radios!.has(r))
    if (found) this.tell('node.found')
    this._radios = radios

    const level = this.watched.battery()
    const radio = this.watched.radio() + ':' + (level !== null && level <= LOW)
    if (this._radio !== null && radio !== this._radio) this.tell('radio.changed')
    this._radio = radio
  }

  // A message that came, said only when it's one `message.since` gives.
  message(msg: Message, contact: Contact): void {
    if (cameToYou(msg) && writesToYou(contact)) this.tell('message.arrived')
  }

  read(contact: Contact): void {
    if (writesToYou(contact)) this.tell('message.read')
  }
}
