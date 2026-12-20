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

// `woken`: a device that stays on keeps IRC and wakes this phone by push
// when a message comes (lib/waking.ts), so while this phone's own IRC is off
// it needn't stay awake for it. `bluetooth`: on, so saved contacts close by
// stay linked while ekho is off screen; Android freezes an app without a
// service, and their phones would see you go offline. Bluetooth links
// keep themselves alive, so no staying awake for them. `relays`: Nostr
// relays or ntfy topics on: frozen, ekho hears nothing from them. No staying
// awake for them: relays keep what was sent, and a dropped socket reconnects
// and asks for what it missed.
export function background(
  wanted: Wanted,
  states: States,
  opts: { woken?: boolean; bluetooth?: boolean; relays?: boolean } = {}
): Kept | null {
  const relays = opts.relays === true
  if (!wanted.radio && !wanted.irc && opts.bluetooth !== true && !relays) return null
  const woken = opts.woken === true && states.irc === 'off'
  return {
    title: 'ekho is listening for messages',
    // The radio's state only: IRC's is in the app, and here it read as
    // something wrong while another device holds the nick.
    body: wanted.radio
      ? 'radio ' + said(states.radio)
      : opts.bluetooth === true
        ? 'bluetooth on'
        : '',
    awake: wanted.irc && !woken,
    stopped:
      woken && wanted.radio
        ? 'Stopped listening to the radio. IRC still reaches you. Tap to start again.'
        : 'Stopped listening for messages. Tap to start again.'
  }
}
