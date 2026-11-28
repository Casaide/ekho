import EventEmitter from 'bare-events'
import type {
  Caps,
  CarrierState,
  Outgoing,
  Peer,
  Reach,
  Seen,
  Sent
} from '../../lib/anypath/types.ts'

export const CAPS: Caps = {
  text: 100,
  direct: true,
  broadcast: true,
  replicate: false,
  files: 100,
  reactions: null,
  replies: null,
  receipts: null,
  throughput: 100,
  range: 'internet',
  private: false
}

// A carrier a test drives by hand: who it reaches, whether it's live, and
// what it saw are set directly; sends are recorded.
export default class FakeCarrier extends EventEmitter {
  name: string
  state: CarrierState
  caps: Caps
  reach: Record<string, Reach>
  isLive: boolean
  seen: Seen[]
  sends: { peer: Peer; out: Outgoing }[]

  constructor(name: string, opts: { caps?: Partial<Caps>; live?: boolean } = {}) {
    super()
    this.name = name
    this.state = 'on'
    this.caps = { ...CAPS, ...opts.caps }
    this.reach = {}
    this.isLive = opts.live ?? true
    this.seen = []
    this.sends = []
  }

  live(): boolean {
    return this.isLive
  }

  reaches(peer: Peer): Reach {
    const address = peer.addresses[this.name]?.[0]
    return address === undefined ? 'no' : (this.reach[address] ?? 'no')
  }

  send(peer: Peer, out: Outgoing): Sent {
    this.sends.push({ peer, out })
    return {
      id: 0,
      via: this.name,
      state: 'sent',
      reason: null,
      address: peer.addresses[this.name]?.[0] ?? null,
      as: 'native',
      next: []
    }
  }

  peers(): Seen[] {
    return this.seen
  }

  see(address: string, since: number, reach: Reach = 'now', name: string | null = null): void {
    this.seen.push({ carrier: this.name, address, name, since, reach, detail: {} })
  }
}

export function peer(addresses: Record<string, string[]>, channel = false): Peer {
  return { channel, addresses }
}
