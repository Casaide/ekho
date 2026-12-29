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
  // Minutes between short wakes to check connections, 0 for none: relays
  // and topics are sockets the phone can't tell have dropped while it
  // sleeps (CHECK_MINUTES), and looking for contacts close by is a timer, which
  // stands still then.
  check: number
  stopped: string
}

// About as often as Android allows while the phone is idle (once every nine
// minutes or so): a message waits at most this long when a connection
// dropped quietly, at the cost of the phone awake half a minute each time.
export const CHECK_MINUTES = 10

const said = (state: LinkState) => (state === 'on' ? 'connected' : state)

// `woken`: a device that stays on keeps IRC and wakes this phone by push
// when a message comes (lib/waking.ts), so while this phone's own IRC is off
// it needn't stay awake for it. `bluetooth`: on, so saved contacts close by
// stay linked while ekho is off screen; Android freezes an app without a
// service, and their phones would see you go offline. Bluetooth links
// keep themselves alive, so no staying awake for them, only the wakes that
// look for whoever came close. `relays`: Nostr
// relays or ntfy topics on: frozen, ekho hears nothing from them.
// `listening`: the listener tells of direct messages once ekho is gone. No staying
// awake for them: relays keep what was sent, and a dropped socket reconnects
// and asks for what it missed.
export function background(
  wanted: Wanted,
  states: States,
  opts: { woken?: boolean; bluetooth?: boolean; relays?: boolean; listening?: boolean } = {}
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
    // Awake anyway needs no wakes.
    check: (relays || opts.bluetooth === true) && !(wanted.irc && !woken) ? CHECK_MINUTES : 0,
    stopped:
      woken && wanted.radio
        ? 'Stopped listening to the radio. IRC still reaches you. Tap to start again.'
        : opts.listening === true
          ? STOPPED_LISTENING
          : STOPPED
  }
}

// What the phone shows once ekho is gone while it was listening (swiped
// away, ended by Android, the phone restarted or ekho updated): it can't
// start again by itself, so this has to say it plainly.
export const STOPPED = 'ekho isn’t running, so messages can’t reach you. Tap to open it.'
// The same while the listener carries on without it (lib/listening.ts):
// direct messages over the internet still say so, nothing else does.
export const STOPPED_LISTENING =
  'ekho is closed. You’ll still hear of new direct messages over the internet; open it for the rest.'

// Why ekho went the last time it was listening, as the service says.
export interface LastStop {
  reason: 'killed' | 'swiped' | 'boot' | 'update'
  at: number
}

// What to say about it once ekho is open again, if anything, and what the
// one button does: `battery` asks to run without battery limits, `how` opens
// how to keep a phone maker's own app killer away. A restart or an update
// needs no word: the phone's notification said it, and it's not a fault.
export function stopNotice(
  last: LastStop | null,
  unrestricted: boolean
): { text: string; action: 'battery' | 'how' | null } | null {
  if (last === null) return null
  if (last.reason === 'swiped') {
    return {
      text: 'ekho was swiped away, so you may have missed messages. Don’t swipe it away to get them at once.',
      action: null
    }
  }
  if (last.reason !== 'killed') return null
  if (!unrestricted) {
    return {
      text: 'Android stopped ekho to save battery, so you may have missed messages. Let it run without battery limits.',
      action: 'battery'
    }
  }
  return {
    text: 'Your phone stopped ekho in the background, so you may have missed messages. Some phones need one more setting.',
    action: 'how'
  }
}
