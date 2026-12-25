import type { LinkState } from './link.ts'
import type { Status } from './messenger.ts'
import { low, said } from './battery.ts'
import type { Battery } from './battery.ts'

// The one line that says how messages go out right now: which path, why,
// and the one thing to do about it, if any. Every other screen takes it as
// read and marks only what differs from it.

export type Tone = 'lora' | 'irc' | 'other' | 'busy' | 'off'

export interface Overview {
  tone: Tone
  // The path, or the state when there's none: `radio`, `irc`, `offline`.
  head: string
  // Why, after the head: `5 radios heard`, `radio off`.
  why: string
  // What a tap on the line's action does: open the radio, or IRC setup.
  action: 'radio' | 'setup' | null
  // Worth saying before anything else: the radio's battery is low.
  warning?: string
  // Its charge then, `14%`.
  charge?: string
  // What's shown is from before, and these are still on their way.
  loading?: string
}

export interface Local {
  radio: LinkState
  // Waiting for the user to pick which radio is theirs.
  choosing?: boolean
  irc: LinkState
  // Whether each carrier can send now, as anypath says.
  lora: boolean
  ircLive: boolean
  // The linked device IRC goes through (`pi`), or null for this device's.
  via: string | null
  // Other paths up now (`nostr`, `ntfy`, `places`), in the order tried.
  others: string[]
  heard: number
  // Saved contacts close by over Bluetooth now: said after the route
  // (`irc · bluetooth`), since Bluetooth never sets it for everyone.
  near: number
  battery?: Battery | null
  // Paths shown as up from before, while they connect (lib/steady.ts).
  held?: string[]
}

export interface Linked {
  // Connected to the phone right now.
  online: boolean
  // The phone's status, as its feed last said; null until it has.
  remote: Status | null
  // Its radio's battery.
  battery?: Battery | null
  // Shown as before, while it's found again.
  held?: boolean
  // Its paths shown as up from before, while they connect there.
  loading?: string[]
}

const busy = (state: LinkState) => state === 'connecting' || state === 'waiting'

function nodes(count: number): string {
  return count + (count === 1 ? ' radio heard' : ' radios heard')
}

// The letters that fit beside the buttons on a phone 320 points across.
const LINE = 17

// The line in few enough words to be read whole on the narrowest phone: the
// way messages go, or that there's none, and a low radio battery where it
// fits beside that. The rest is a tap away.
export function short(line: Overview): string {
  const ways = line.head.split(' · ')
  const live = line.tone !== 'off' && line.tone !== 'busy'
  if (live && line.charge !== undefined) {
    if (line.tone === 'lora') return 'radio battery ' + line.charge
    const both = ways[0] + ' · battery ' + line.charge
    if (both.length <= LINE) return both
  }
  if (line.head.length <= LINE) return line.head
  return ways[0] + ', ' + (ways.length - 1) + ' more'
}

export function overview(local: Local): Overview {
  const line = warned(near(local), local.radio === 'on' ? local.battery : null)
  return loading(line, local.held ?? [])
}

// Only what the line names: another one still loading changes nothing said.
function loading(line: Overview, held: string[]): Overview {
  const named = held.filter((via) => line.tone === 'other' || via === line.tone)
  if (named.length === 0) return line
  const names = named.map((via) => (via === 'lora' ? 'radio' : (LABELS[via] ?? via)))
  return { ...line, loading: names.join(' and ') + ' loading' }
}

function warned(line: Overview, battery: Battery | null = null): Overview {
  if (battery === null || !low(battery)) return line
  const charge = said(battery)
  return { ...line, warning: 'radio battery ' + charge, charge }
}

function near(local: Local): Overview {
  const line = route(local)
  if (local.near === 0 || line.head.split(' · ').includes('bluetooth')) return line
  const who = local.near === 1 ? '1 contact close by' : local.near + ' contacts close by'
  // Nothing else can send yet, or at all: bluetooth is what there is.
  if (line.tone === 'busy' || line.tone === 'off') {
    const why = line.tone === 'busy' ? line.why + ' connecting' : line.why
    return { ...line, tone: 'other', head: 'bluetooth', why: why + ' · ' + who }
  }
  return { ...line, head: line.head + ' · bluetooth', why: line.why + ' · ' + who }
}

function route(local: Local): Overview {
  if (local.lora) {
    // None yet: only while it's shown from before.
    const why = local.heard === 0 ? 'radio loading' : nodes(local.heard)
    return { tone: 'lora', head: 'radio', why, action: null }
  }

  if (local.ircLive) {
    const via = local.via === null ? '' : 'via ' + local.via + ' · '
    if (local.radio === 'on') {
      return { tone: 'irc', head: 'irc', why: via + 'no other radios heard', action: null }
    }
    if (local.choosing) {
      return { tone: 'irc', head: 'irc', why: via + 'choose your radio', action: 'radio' }
    }
    if (busy(local.radio)) {
      return { tone: 'irc', head: 'irc', why: via + 'connecting to the radio', action: null }
    }
    return { tone: 'irc', head: 'irc', why: via + 'radio off', action: 'radio' }
  }

  if (busy(local.radio) && !local.choosing) {
    return { tone: 'busy', head: 'connecting', why: 'radio', action: null }
  }
  if (busy(local.irc)) return { tone: 'busy', head: 'connecting', why: 'irc', action: null }

  const head = local.others.length > 0 ? local.others.join(' · ') : null
  const tone = head === null ? 'off' : 'other'
  if (local.radio === 'on') {
    return { tone, head: head ?? 'offline', why: 'no radios heard, irc off', action: 'setup' }
  }
  const why = local.choosing ? 'choose your radio' : 'no radio, irc off'
  return { tone, head: head ?? 'offline', why, action: 'radio' }
}

// A device linked to a phone: the phone's route, said once.
export function linkedOverview(linked: Linked): Overview {
  const radio = linked.online && linked.remote !== null && linked.remote.radio
  const line = warned(phoneRoute(linked), radio ? linked.battery : null)
  if (linked.held) return { ...line, loading: 'finding your phone' }
  return loading(line, linked.loading ?? [])
}

function phoneRoute(linked: Linked): Overview {
  if (!linked.online) {
    return { tone: 'off', head: 'offline', why: 'phone not reachable', action: null }
  }
  const remote = linked.remote
  if (remote === null) {
    return { tone: 'busy', head: 'syncing', why: 'with your phone', action: null }
  }
  if (remote.route === 'lora' && remote.radio) {
    return {
      tone: 'lora',
      head: 'radio',
      why: 'via your phone · ' + (remote.heard === 0 ? 'radio loading' : nodes(remote.heard)),
      action: null
    }
  }
  if (remote.irc) {
    const why = remote.radio ? 'no radios heard' : 'radio off'
    return { tone: 'irc', head: 'irc', why: 'via your phone · ' + why, action: null }
  }
  const others = (remote.live ?? []).filter((via) => via !== 'lora' && via !== 'irc')
  if (others.length > 0) {
    return {
      tone: 'other',
      head: others.map((via) => LABELS[via as string] ?? via).join(' · '),
      why: 'via your phone · no radio or irc',
      action: null
    }
  }
  return { tone: 'off', head: 'offline', why: 'your phone has no radio or irc', action: null }
}

// Paths as people know them.
const LABELS: Record<string, string> = { geo: 'places', log: 'bluetooth' }
