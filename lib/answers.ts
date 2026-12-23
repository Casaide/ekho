import b4a from 'b4a'
import meshtastic from 'bare-meshtastic'
import { bytes, field, fixed, fixed32, number, varint } from './raw.ts'

const { BROADCAST, PORT_TEXT_MESSAGE, randomId } = meshtastic

// What a radio's text message says besides its words, all dropped by
// bare-meshtastic: its own id, the radio's channel it came on, the message it
// answers, as a reply or as a reaction (its text the emoji), and whether it
// came locked to our radio alone, with the key of the one that sent it (hex).
export interface Extra {
  id: number
  channel: number
  reply: number | null
  emoji: boolean
  locked: boolean
  key: string | null
}

// Field numbers in Meshtastic's FromRadio and ToRadio, MeshPacket and Data.
const FROM_PACKET = 2
const TO_PACKET = 1
const TO = 2
const CHANNEL = 3
const DATA = 4
const ID = 6
const HOP_LIMIT = 9
const WANT_ACK = 10
const PUBLIC_KEY = 16
const LOCKED = 17
const PORT = 1
const PAYLOAD = 2
const REPLY = 7
const EMOJI = 8

const HOPS = 3
const KEY = 32

export function extraOf(message: Uint8Array): Extra | null {
  const packet = field(message, FROM_PACKET)
  const data = packet === null ? null : field(packet, DATA)
  if (data === null || number(data, PORT) !== PORT_TEXT_MESSAGE) return null
  const locked = number(packet!, LOCKED) === 1
  const key = locked ? field(packet!, PUBLIC_KEY) : null
  return {
    id: fixed(packet!, ID) ?? 0,
    channel: number(packet!, CHANNEL) ?? 0,
    reply: fixed(data, REPLY) || null,
    emoji: (fixed(data, EMOJI) ?? 0) !== 0,
    locked,
    key: key?.length === KEY ? b4a.toString(key, 'hex') : null
  }
}

// A text message for the radio to send, as bare-meshtastic's `textMessage`
// with the fields it lacks: what it answers, and the key it's to be locked
// with, or not sent at all.
export function textPacket(
  text: string,
  opts: {
    to?: number
    id?: number
    channel?: number
    reply?: { id: number; emoji?: boolean }
    lock?: string | null
  }
): Uint8Array {
  const data = b4a.concat([
    varint(PORT, PORT_TEXT_MESSAGE),
    bytes(PAYLOAD, b4a.from(text)),
    ...(opts.reply === undefined ? [] : [fixed32(REPLY, opts.reply.id)]),
    ...(opts.reply?.emoji === true ? [fixed32(EMOJI, 1)] : [])
  ])
  const packet = b4a.concat([
    fixed32(TO, opts.to ?? BROADCAST),
    varint(CHANNEL, opts.channel ?? 0),
    bytes(DATA, data),
    fixed32(ID, opts.id ?? randomId()),
    varint(HOP_LIMIT, HOPS),
    varint(WANT_ACK, 1),
    ...(opts.lock ? [bytes(PUBLIC_KEY, b4a.from(opts.lock, 'hex')), varint(LOCKED, 1)] : [])
  ])
  return bytes(TO_PACKET, packet)
}
