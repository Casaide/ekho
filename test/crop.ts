import tap from 'bare-tap'
import Crop from '../lib/crop.ts'
import { jpegSize } from '../lib/jpeg.ts'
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

test('a JPEG says its size in its frame header, past the headers before it', (t) => {
  t.deepStrictEqual(jpegSize(jpegOf(640, 480)), { width: 640, height: 480 })
  t.deepStrictEqual(jpegSize(jpegOf(300, 1000)), { width: 300, height: 1000 })
  t.equal(jpegSize(new Uint8Array([0x89, 0x50, 0x4e, 0x47])), null, 'not a JPEG')
  t.equal(jpegSize(jpegOf(640, 480).subarray(0, 22)), null, 'cut short')
  t.equal(jpegSize(jpegOf(0, 480)), null, 'no width')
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
