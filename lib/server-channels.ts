import EventEmitter from 'bare-events'
import { readable } from './radio-link.ts'

// A channel as its server lists it.
export interface Listed {
  name: string
  users: number
  topic: string
}

// Whether the list is on its way, or why it isn't here: `old`, the device
// holding the nick has an ekho that can't ask for it; `failed`, no answer.
export type Listing = 'none' | 'asking' | 'old' | 'failed'

interface Answer {
  ok: boolean
  value?: unknown
  reason?: string
}

// Who can ask the server, each null while it can't: this device's own IRC, a
// linked one holding the nick for us (a Pi), or the phone, from a device linked
// to it, whose answer comes with all else the phone sees (`heard`).
export interface Askers {
  irc(): { ready: boolean; list(): void } | null
  remote(): { query(name: string, arg: string): Promise<Answer> } | null
  phone(): (() => void) | null
}

// How long a list is good for. Through another device each one stays in its
// history, so it isn't asked for on every look.
const FRESH = 10 * 60_000
// The most kept, and how much of a topic: linked devices are told them all.
const MOST = 2000
const TOPIC = 100
// The phone may have to ask a Pi in turn, and tells what it sees every 15 s.
const TIMEOUT = 45_000

// The channels the IRC server lists, busiest first, whichever device is logged
// in to it.
//
// Events: change.
export default class ServerChannels extends EventEmitter {
  list: Listed[] | null
  state: Listing

  _askers: Askers
  _now: () => number
  _timeout: number
  _at: number
  _timer: ReturnType<typeof setTimeout> | null
  // Which asking an answer is to.
  _asked: number
  // Whether it's our own IRC that was asked.
  _own: boolean

  constructor(askers: Askers, opts: { now?: () => number; timeout?: number } = {}) {
    super()
    this.list = null
    this.state = 'none'
    this._askers = askers
    this._now = opts.now ?? Date.now
    this._timeout = opts.timeout ?? TIMEOUT
    this._at = -Infinity
    this._timer = null
    this._asked = 0
    this._own = false
  }

  // Ask for it, unless it's on its way or was just here.
  ask(): void {
    if (this.state === 'asking') return
    // The phone knows how old its own is.
    const phone = this._askers.phone()
    if (phone === null && this.list?.length && this._now() - this._at < FRESH) return
    const asked = ++this._asked
    this._own = false
    this._become('asking')
    this._timer = setTimeout(() => this._ended('failed'), this._timeout)

    if (phone !== null) return phone()
    const irc = this._askers.irc()
    if (irc !== null && irc.ready) {
      this._own = true
      return irc.list()
    }
    const remote = this._askers.remote()
    if (remote === null) return this._ended('failed')
    remote.query('list', '').then((answer) => {
      if (asked !== this._asked || this.state !== 'asking') return
      if (answer.ok) this.heard(answer.value)
      else this._ended(answer.reason === 'UNKNOWN_QUERY' ? 'old' : 'failed')
    })
  }

  // The list, from whoever asked for it: the server's words or another
  // device's, so anything in it that isn't a channel is left out.
  heard(list: unknown): void {
    if (!Array.isArray(list)) return
    this.list = list
      .filter(isListed)
      .sort((a, b) => b.users - a.users)
      .slice(0, MOST)
      .map(({ name, users, topic }) => ({
        name,
        users,
        topic: readable([...topic.slice(0, 512).replace(COLOUR, '')].slice(0, TOPIC).join('')) ?? ''
      }))
    this._at = this._now()
    this._ended('none')
  }

  // Our own IRC closed: it won't answer any more.
  dropped(): void {
    if (this.state === 'asking' && this._own) this._ended('failed')
  }

  // Another server: none of it is known.
  reset(): void {
    this.list = null
    this._at = -Infinity
    this._asked++
    this._ended('none')
  }

  _ended(state: Listing): void {
    if (this._timer !== null) clearTimeout(this._timer)
    this._timer = null
    this._become(state)
  }

  _become(state: Listing): void {
    this.state = state
    this.emit('change')
  }
}

// A channel's name as typed, with or without its #, or null if it can't be one.
export function channelName(typed: string): string | null {
  const word = typed.trim()
  const name = word.startsWith('#') ? word : '#' + word
  return NAME.test(name) ? name : null
}

const NAME = /^#[^\s,\p{Cc}]{1,49}$/u
// A colour in IRC text: its mark goes with the control characters, not its number.
const COLOUR = /\x03(\d{1,2}(,\d{1,2})?)?/g

function isListed(one: any): one is Listed {
  return (
    typeof one?.name === 'string' &&
    NAME.test(one.name) &&
    readable(one.name) === one.name &&
    Number.isInteger(one.users) &&
    typeof one.topic === 'string'
  )
}
