import b4a from 'b4a'

// What bare-meshtastic leaves out of a message from the radio, read from the
// message itself: a protobuf field by its number, as Meshtastic's own
// definitions give it. Null when it isn't there.

// A nested message, or bytes.
export function field(data: Uint8Array, wanted: number): Uint8Array | null {
  return find(data, wanted, 2) as Uint8Array | null
}

// A plain number.
export function number(data: Uint8Array, wanted: number): number | null {
  return find(data, wanted, 0) as number | null
}

// Four bytes as a number: `fixed32`, or `sfixed32`, which can be below zero.
export function fixed(data: Uint8Array, wanted: number): number | null {
  return four(find(data, wanted, 5) as Uint8Array | null, 'getUint32')
}

export function signed(data: Uint8Array, wanted: number): number | null {
  return four(find(data, wanted, 5) as Uint8Array | null, 'getInt32')
}

function four(bytes: Uint8Array | null, read: 'getUint32' | 'getInt32'): number | null {
  if (bytes === null || bytes.length < 4) return null
  return new DataView(bytes.buffer, bytes.byteOffset, 4)[read](0, true)
}

// Every nested message, or bytes, under a number that comes more than once.
export function each(data: Uint8Array, wanted: number): Uint8Array[] {
  const found: Uint8Array[] = []
  for (const [num, kind, value] of walk(data)) {
    if (num === wanted && kind === 2) found.push(value as Uint8Array)
  }
  return found
}

// Only of the kind asked for: a field of another kind under the same number
// is something else.
function find(data: Uint8Array, wanted: number, kind: number): Uint8Array | number | null {
  for (const [num, wire, value] of walk(data)) if (num === wanted && wire === kind) return value
  return null
}

// A message with some of its fields given other values, or none for null, and
// everything else in it kept as it was, known here or not. False and 0 are
// left out, as protobuf has them.
export function changed(
  data: Uint8Array,
  values: Record<number, number | boolean | Uint8Array | null | undefined>
): Uint8Array {
  const kept = []
  for (const [num, , , all] of walk(data)) if (!(num in values)) kept.push(all)
  for (const [num, value] of Object.entries(values)) {
    if (!value) continue
    if (typeof value === 'object') kept.push(bytes(Number(num), value))
    else kept.push(varint(Number(num), Number(value)))
  }
  return b4a.concat(kept)
}

// Each field: its number, its kind, its value, and the whole of it as it came.
function* walk(data: Uint8Array): Generator<[number, number, Uint8Array | number, Uint8Array]> {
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
    const from = at
    const tag = varint()
    const wire = tag & 7
    if (wire === 0) {
      const value = varint()
      yield [Math.floor(tag / 8), wire, value, data.subarray(from, at)]
    } else {
      const length = wire === 2 ? varint() : wire === 1 ? 8 : 4
      const start = at
      at += length
      yield [Math.floor(tag / 8), wire, data.subarray(start, at), data.subarray(from, at)]
    }
  }
}

// The most bytes a number takes, in any protobuf.
const LONGEST = 10

// Whether a message is all there: every field whole, to its last byte. The
// readers above take what they find; this is for one that came through a
// person's hands, a link cut short on the way say.
export function whole(data: Uint8Array): boolean {
  let at = 0
  const varint = () => {
    let value = 0
    let scale = 1
    for (const end = at + LONGEST; at < Math.min(end, data.length); scale *= 128) {
      const byte = data[at++]
      value += (byte & 0x7f) * scale
      if (byte < 0x80) return value
    }
    return NaN
  }
  while (at < data.length) {
    const wire = varint() % 8
    if (wire === 0) {
      if (Number.isNaN(varint())) return false
    } else if (wire === 2) {
      // `at += varint()` would add to where it was before reading that.
      const length = varint()
      at += length
    } else if (wire === 1) at += 8
    else if (wire === 5) at += 4
    else return false
    if (!(at <= data.length)) return false
  }
  return true
}

// The same, written.
export function varint(num: number, value: number): Uint8Array {
  return b4a.from([...digits(num * 8), ...digits(value)])
}

export function fixed32(num: number, value: number): Uint8Array {
  const n = value >>> 0
  return b4a.from([...digits(num * 8 + 5), n & 255, (n >>> 8) & 255, (n >>> 16) & 255, n >>> 24])
}

export function bytes(num: number, value: Uint8Array): Uint8Array {
  return b4a.concat([b4a.from([...digits(num * 8 + 2), ...digits(value.byteLength)]), value])
}

function digits(value: number): number[] {
  const out = []
  while (value > 127) {
    out.push((value % 128) | 128)
    value = Math.floor(value / 128)
  }
  out.push(value)
  return out
}
