import type { LinkState } from './link.ts'
import type { Status } from './messenger.ts'

// The one line that says how messages go out right now: which path, why,
// and the one thing to do about it, if any. Every other screen takes it as
// read and marks only what differs from it.

export type Tone = 'lora' | 'irc' | 'busy' | 'off'

export interface Overview {
  tone: Tone
  // The path, or the state when there's none: `lora`, `irc`, `offline`.
  head: string
  // Why, after the head: `5 radios heard`, `radio off`.
  why: string
  // What a tap on the line's action does: open the radio, or IRC setup.
  action: 'radio' | 'setup' | null
}

export interface Local {
  radio: LinkState
  irc: LinkState
  // Whether each carrier can send now, as anypath says.
  lora: boolean
  ircLive: boolean
  heard: number
}

export interface Linked {
  // Connected to the phone right now.
  online: boolean
  // The phone's status, as its feed last said; null until it has.
  remote: Status | null
}

const busy = (state: LinkState) => state === 'connecting' || state === 'waiting'

function nodes(count: number): string {
  return count + (count === 1 ? ' radio heard' : ' radios heard')
}

export function overview(local: Local): Overview {
  if (local.lora) return { tone: 'lora', head: 'lora', why: nodes(local.heard), action: null }

  if (local.ircLive) {
    if (local.radio === 'on') {
      return { tone: 'irc', head: 'irc', why: 'no other radios heard', action: null }
    }
    if (busy(local.radio)) {
      return { tone: 'irc', head: 'irc', why: 'connecting to the radio', action: null }
    }
    return { tone: 'irc', head: 'irc', why: 'radio off', action: 'radio' }
  }

  if (busy(local.radio)) return { tone: 'busy', head: 'connecting', why: 'radio', action: null }
  if (busy(local.irc)) return { tone: 'busy', head: 'connecting', why: 'irc', action: null }

  if (local.radio === 'on') {
    return { tone: 'off', head: 'no path', why: 'no radios heard, irc off', action: 'setup' }
  }
  return { tone: 'off', head: 'offline', why: 'no radio, irc off', action: 'radio' }
}

// A device linked to a phone: the phone's route, said once.
export function linkedOverview(linked: Linked): Overview {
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
      head: 'lora',
      why: 'via your phone · ' + nodes(remote.heard),
      action: null
    }
  }
  if (remote.irc) {
    const why = remote.radio ? 'no radios heard' : 'radio off'
    return { tone: 'irc', head: 'irc', why: 'via your phone · ' + why, action: null }
  }
  return { tone: 'off', head: 'offline', why: 'your phone has no radio or irc', action: null }
}
