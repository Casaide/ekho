import tap from 'bare-tap'
import b4a from 'b4a'
import { pixels } from '../lib/pixels.ts'
import { jpegOf } from './crop.ts'

const { test } = tap

// The start of a PNG, which is where it says its size.
export function pngOf(width: number, height: number): Uint8Array {
  const data = b4a.alloc(33)
  data.set(b4a.from('89504e470d0a1a0a0000000d49484452', 'hex'))
  data.set(
    [width >>> 24, width >>> 16, width >>> 8, width].map((n) => n & 255),
    16
  )
  data.set(
    [height >>> 24, height >>> 16, height >>> 8, height].map((n) => n & 255),
    20
  )
  return data
}

test('a picture says how many pixels it has', (t) => {
  t.equal(pixels(pngOf(6000, 6000)), 36_000_000)
  t.equal(pixels(jpegOf(640, 480)), 640 * 480)
  // A 3 by 2 canvas, a comment, then a frame of 300 by 200.
  const gif = b4a.concat([
    b4a.from('GIF89a'),
    b4a.from('03000200000000', 'hex'),
    b4a.from('21fe02686900', 'hex'),
    b4a.from('2c000000002c01c80000', 'hex')
  ])
  t.equal(pixels(gif), 300 * 200)
  const webp = (kind: string, rest: string) =>
    b4a.concat([b4a.from('RIFF0000WEBP' + kind + '0000'), b4a.from(rest, 'hex')])
  t.equal(pixels(webp('VP8X', '000000002b0100c70000')), 300 * 200)
  t.equal(pixels(webp('VP8L', '2f2bc131000000000000')), 300 * 200)
  t.equal(pixels(webp('VP8 ', '0000009d012a2c01c800')), 300 * 200)
})

test('anything else has none to say', (t) => {
  t.equal(pixels(b4a.from('BM not one we show, whatever it is sent as')), null)
  t.equal(pixels(b4a.alloc(0)), null)
  t.equal(pixels(pngOf(1, 1).subarray(0, 20)), null)
  t.equal(pixels(b4a.from('GIF89a')), null)
})
