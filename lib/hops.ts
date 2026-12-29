import meshtastic from 'bare-meshtastic'
import { field, fixed, number } from './raw.ts'

const { nodeId } = meshtastic

// How a radio was heard: how many others passed it on, 0 when it came
// straight to ours, or null when that isn't said; and whether it came over the
// internet (MQTT) part of the way.
export interface Through {
  hops: number | null
  internet: boolean
}

// Field numbers in Meshtastic's FromRadio and MeshPacket.
const PACKET = 2
const FROM = 1
const HOP_LIMIT = 9
const VIA_MQTT = 14
const HOP_START = 15

// Of a packet just heard: what bare-meshtastic says only of text messages, and
// there without telling none from not known. Null for anything else.
export function throughOf(data: Uint8Array): { id: string; through: Through } | null {
  const packet = field(data, PACKET)
  const from = packet === null ? null : fixed(packet, FROM)
  if (packet === null || from === null) return null
  const start = number(packet, HOP_START) ?? 0
  const hops = start === 0 ? null : Math.max(0, start - (number(packet, HOP_LIMIT) ?? 0))
  return { id: nodeId(from), through: { hops, internet: number(packet, VIA_MQTT) === 1 } }
}
