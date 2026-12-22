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

// Only of the kind asked for: a field of another kind under the same number
// is something else.
function find(data: Uint8Array, wanted: number, kind: number): Uint8Array | number | null {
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
    else {
      const length = wire === 2 ? varint() : wire === 1 ? 8 : 4
      value = data.subarray(at, at + length)
      at += length
    }
    if (Math.floor(tag / 8) === wanted && wire === kind) return value
  }
  return null
}
