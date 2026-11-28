import type EventEmitter from 'bare-events'

// Whether a carrier is up: a Link's states, plus the two ble-swarm adds for
// a device without the hardware or without permission.
export type CarrierState =
  'unsupported' | 'unauthorized' | 'off' | 'connecting' | 'on' | 'waiting' | 'failed'

// Whether a carrier can get something to a peer: `now` it was heard or is
// connected, `maybe` it might, `no` it can't.
export type Reach = 'now' | 'maybe' | 'no'

// What a carrier can do. Fixed once it's configured.
export interface Caps {
  // Most bytes in one message, 0 if it carries none.
  text: number
  // Can address one person.
  direct: boolean
  // Can send to a channel or a room.
  broadcast: boolean
  // Hands out connections for replication.
  replicate: boolean
  // Practical largest payload in bytes.
  files: number
  // `native`: the network has them. `text`: sent as a written line.
  reactions: 'native' | 'text' | null
  replies: 'native' | 'text' | null
  receipts: 'delivered' | 'relayed' | null
  // Typical bytes per second.
  throughput: number
  range: 'internet' | 'radio' | 'room'
  // Encrypted end to end.
  private: boolean
}

// Someone, or a channel, as each carrier addresses them: carrier name to
// addresses, best first. The app owns who's who; a carrier reads only its own.
export interface Peer {
  channel: boolean
  addresses: Record<string, string[]>
}

export interface Outgoing {
  text: string
  // Sent as `/me` does, where the carrier has it: what was done.
  action?: string
}

export type SentState = 'sending' | 'sent' | 'relayed' | 'delivered' | 'failed'

// One message handed to a carrier, and what became of it. The carrier
// updates it and emits `sent` with it as it changes.
export interface Sent {
  // The carrier's own id for it (a LoRa packet ID), or 0.
  id: number
  // Null when no carrier was on to take it.
  via: string | null
  state: SentState
  reason: string | null
  // The exact address it went to.
  address: string | null
  // How a reaction or reply went: as the network has them, or as text.
  as: 'native' | 'text'
  // The other carriers that could take it, best first, for a retry the
  // user chooses.
  next: string[]
}

// A message that came in over a carrier.
export interface Incoming {
  via: string
  // Who sent it, as that carrier addresses them.
  from: string
  text: string
  action?: string
}

// Someone a carrier can see right now, or saw lately.
export interface Seen {
  carrier: string
  address: string
  name: string | null
  // Milliseconds since last heard, or Infinity if only known.
  since: number
  reach: Reach
  // What the carrier knows besides: signal and hops on LoRa, channels and
  // network on IRC.
  detail: Record<string, unknown>
}

// One carrier: a way to reach people. Events: update (state, caps or peers
// changed), sent (Sent), message (Incoming), and for a carrier that
// replicates, connection (conn, { via, caps }).
export interface Carrier extends EventEmitter {
  readonly name: string
  readonly state: CarrierState
  readonly caps: Caps
  // Can it reach anyone at all now? The fallback route when no peer is named.
  live(): boolean
  reaches(peer: Peer): Reach
  send(peer: Peer, out: Outgoing): Sent
  peers(): Seen[]
}
