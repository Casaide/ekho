import tap from 'bare-tap'
import b4a from 'b4a'
import Crop from '../lib/crop.ts'
import { jpegSize, jpegTurn, jpegWithin } from '../lib/jpeg.ts'
import { PICTURE_SIZE } from '../lib/profiles.ts'

const { test } = tap

// The start of a JPEG `width` by `height`: a JFIF header, then the frame.
export function jpegOf(width: number, height: number, filler = 200): Uint8Array {
  const head = [0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, ...new Array(14).fill(0)]
  const frame = [0xff, 0xc0, 0x00, 0x11, 0x08, height >> 8, height & 255, width >> 8, width & 255]
  const data = new Uint8Array(head.length + frame.length + filler)
  data.set(head)
  data.set(frame, head.length)
  return data
}

// A JPEG whose camera says how it was held, by its Exif orientation, written
// in either byte order.
export function jpegHeld(orientation: number, little = false): Uint8Array {
  const number = (value: number, bytes: number) => {
    const big = Array.from({ length: bytes }, (_, i) => (value >> (8 * (bytes - 1 - i))) & 255)
    return little ? big.reverse() : big
  }
  // Two entries: the camera's own size of something, then the orientation.
  const entry = (tag: number, value: number) => [
    ...number(tag, 2),
    ...number(3, 2),
    ...number(1, 4),
    ...number(value, 2),
    0,
    0
  ]
  const tiff = [
    ...(little ? [0x49, 0x49] : [0x4d, 0x4d]),
    ...number(42, 2),
    ...number(8, 4),
    ...number(2, 2),
    ...entry(0x0100, 640),
    ...entry(0x0112, orientation),
    ...number(0, 4)
  ]
  const exif = [0x45, 0x78, 0x69, 0x66, 0, 0, ...tiff]
  const plain = jpegOf(640, 480)
  // After the JFIF header, as some cameras put it.
  const at = 20
  return new Uint8Array([
    ...plain.subarray(0, at),
    0xff,
    0xe1,
    0,
    exif.length + 2,
    ...exif,
    ...plain.subarray(at)
  ])
}

test('a JPEG says how far to turn it to stand upright, by how its camera was held', (t) => {
  for (const little of [false, true]) {
    t.equal(jpegTurn(jpegHeld(1, little)), 0)
    t.equal(jpegTurn(jpegHeld(3, little)), 180, 'upside down')
    t.equal(jpegTurn(jpegHeld(6, little)), 90)
    t.equal(jpegTurn(jpegHeld(8, little)), 270)
  }
  t.equal(jpegTurn(jpegHeld(99)), 0, 'no such orientation')
  t.equal(jpegTurn(jpegOf(640, 480)), 0, "one that doesn't say")
  t.equal(jpegTurn(new Uint8Array([0x89, 0x50, 0x4e, 0x47])), 0, 'not a JPEG')
  const held = jpegHeld(3)
  const filled = [...held.subarray(0, 20), 0xff, 0xff, ...held.subarray(20)]
  t.equal(jpegTurn(new Uint8Array(filled)), 180, 'past fill bytes')
  for (let end = 0; end < 60; end++) t.ok(jpegTurn(held.subarray(0, end)) === 0, 'cut short')
})

test('a JPEG says its size in its frame header, past the headers before it', (t) => {
  t.deepStrictEqual(jpegSize(jpegOf(640, 480)), { width: 640, height: 480 })
  t.deepStrictEqual(jpegSize(jpegOf(300, 1000)), { width: 300, height: 1000 })
  t.equal(jpegSize(new Uint8Array([0x89, 0x50, 0x4e, 0x47])), null, 'not a JPEG')
  t.equal(jpegSize(jpegOf(640, 480).subarray(0, 22)), null, 'cut short')
  t.equal(jpegSize(jpegOf(0, 480)), null, 'no width')
})

test('a JPEG is as big as the biggest picture in it, however it hides one', (t) => {
  t.ok(jpegWithin(jpegOf(160, 160), 640))
  t.notOk(jpegWithin(jpegOf(8000, 160), 640))
  t.notOk(jpegWithin(new Uint8Array(100), 640))
  // One inside, after its own: small is fine, as Android's maps are.
  const pair = (width: number) => b4a.concat([jpegOf(160, 160), jpegOf(width, width)])
  t.ok(jpegWithin(pair(160), 640))
  t.notOk(jpegWithin(pair(8000), 640))
  // A whole one in what isn't a segment, which decoders read into: 8000
  // pixels a side, with a frame of 8 after it.
  const hidden = b4a.from(
    '/9j/AACf/+AAEEpGSUYAAQEAAAEAAQAA/9sAQwAbEhQXFBEbFxYXHhwbIChCKyglJShROj0wQmBVZWRfVV1baniZgWpxkHNbXYW1hpCeo6utq2eAvMm6pseZqKuk/8AACwgfQB9AAQERAP/EABQAAQAAAAAAAAAAAAAAAAAAAAL/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/9oACAEBAAA/AC//2f/AAAsIAAgACAEBEQD/2Q==',
    'base64'
  )
  t.equal(jpegSize(hidden), null)
  t.notOk(jpegWithin(hidden, 640))
})

test('the square starts as the largest in the middle', (t) => {
  const crop = new Crop(640, 480)
  t.deepStrictEqual(crop.square(), { x: 80, y: 0, side: 480 })
  const tall = new Crop(480, 640)
  t.deepStrictEqual(tall.square(), { x: 0, y: 80, side: 480 })
})

test('dragging moves the square, never off the picture', (t) => {
  const crop = new Crop(640, 480)
  crop.move(-50, 0)
  t.deepStrictEqual(crop.square(), { x: 30, y: 0, side: 480 })
  crop.move(-500, -500)
  t.deepStrictEqual(crop.square(), { x: 0, y: 0, side: 480 }, 'stops at the edge')
  crop.move(1000, 1000)
  t.deepStrictEqual(crop.square(), { x: 160, y: 0, side: 480 })
})

test('zooming shrinks the square about its centre, as far as the picture allows', (t) => {
  const crop = new Crop(640, 480)
  t.equal(crop.most, 3, 'no square smaller than the picture made from it')
  crop.setZoom(2)
  t.deepStrictEqual(crop.square(), { x: 200, y: 120, side: 240 })
  crop.move(-1000, 0)
  t.deepStrictEqual(crop.square(), { x: 0, y: 120, side: 240 })
  crop.setZoom(10)
  t.equal(crop.zoom, 3)
  t.equal(crop.square().side, PICTURE_SIZE)
  // Zoomed out again near an edge: pushed back inside.
  crop.setZoom(1)
  t.deepStrictEqual(crop.square(), { x: 0, y: 0, side: 480 })
  crop.setZoom(0)
  t.equal(crop.zoom, 1)
})

test('a picture too small to zoom does not, and a big one zooms at most four times', (t) => {
  t.equal(new Crop(200, 150).most, 1)
  t.equal(new Crop(100, 80).square().side, 80)
  t.equal(new Crop(4000, 3000).most, 4)
})
