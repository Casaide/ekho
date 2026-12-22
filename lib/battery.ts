import meshtastic from 'bare-meshtastic'

const { decode, decodeTelemetry, PORT_TELEMETRY } = meshtastic

// A radio's battery: how full, or running on external power, and when the
// radio said so.
export interface Battery {
  // Percent, 1 to 100; null when plugged in, as radios don't say then.
  level: number | null
  plugged: boolean
  at: number
}

// At or under this many percent, the battery is said where you'd see it.
const LOW = 20

// What a message from the radio says about its own battery, or null when it
// says nothing. The radio's own line in its node list has it as it syncs, and
// its telemetry about once a minute after; bare-meshtastic's Client drops
// both, so they're read here from the message itself (`data`).
export function batteryOf(data: Uint8Array, own: number, now: number): Battery | null {
  let level: number | null = null
  const node = field(data, NODE_INFO)
  if (node !== null) {
    if (number(node, NODE_NUM) !== own) return null
    const metrics = field(node, NODE_METRICS)
    if (metrics !== null) level = number(metrics, METRICS_BATTERY)
  } else {
    const { packet } = decode(data)
    if (!packet || packet.from !== own || packet.data?.portnum !== PORT_TELEMETRY) return null
    level = decodeTelemetry(packet.data.payload).battery
  }
  // A radio with no battery to measure leaves it out, or says 0.
  if (!level) return null
  // Over 100 is Meshtastic's way of saying it's plugged in.
  return level > 100 ? { level: null, plugged: true, at: now } : { level, plugged: false, at: now }
}

export function low(battery: Battery | null): boolean {
  return battery !== null && battery.level !== null && battery.level <= LOW
}

// `87%`, or that it's plugged in.
export function said(battery: Battery): string {
  return battery.plugged ? 'plugged in' : battery.level + '%'
}

// Field numbers in Meshtastic's FromRadio, NodeInfo and DeviceMetrics.
const NODE_INFO = 4
const NODE_NUM = 1
const NODE_METRICS = 6
const METRICS_BATTERY = 1

// A protobuf message's field by its number: a nested message's bytes...
function field(data: Uint8Array, wanted: number): Uint8Array | null {
  const found = find(data, wanted)
  return found instanceof Uint8Array ? found : null
}

// ...or a number.
function number(data: Uint8Array, wanted: number): number | null {
  const found = find(data, wanted)
  return typeof found === 'number' ? found : null
}

function find(data: Uint8Array, wanted: number): Uint8Array | number | null {
  let at = 0
  const varint = () => {
    let value = 0
    let scale = 1
    while (at < data.length) {
      const byte = data[at++]
      value += (byte & 0x7f) * scale
      if (byte < 0x80) break
      scale *= 128
    }
    return value
  }
  while (at < data.length) {
    const tag = varint()
    const wire = tag & 7
    let value: Uint8Array | number | null = null
    if (wire === 0) value = varint()
    else if (wire === 2) {
      const length = varint()
      value = data.subarray(at, at + length)
      at += length
    } else at += wire === 1 ? 8 : 4
    if (Math.floor(tag / 8) === wanted) return value
  }
  return null
}
