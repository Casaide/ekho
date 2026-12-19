import type { LinkState } from './link.ts'

// What keeps ekho running off screen on Android: the foreground service's
// notification, whether the phone stays awake, and what to say if the system
// ends it anyway. Null when nothing is wanted, and the service stops.

export interface Wanted {
  radio: boolean
  irc: boolean
}

export interface States {
  radio: LinkState
  irc: LinkState
}

export interface Kept {
  title: string
  body: string
  // IRC servers ping and drop a client that doesn't answer, and a sleeping
  // phone doesn't. The radio needs no such thing: it queues for the phone.
  awake: boolean
  stopped: string
}

const said = (state: LinkState) => (state === 'on' ? 'connected' : state)

export function background(wanted: Wanted, states: States): Kept | null {
  if (!wanted.radio && !wanted.irc) return null
  const parts = []
  if (wanted.radio) parts.push('radio ' + said(states.radio))
  if (wanted.irc) parts.push('irc ' + said(states.irc))
  return {
    title: 'ekho is listening for messages',
    body: parts.join(' · '),
    awake: wanted.irc,
    stopped: 'Stopped listening for messages. Tap to start again.'
  }
}
