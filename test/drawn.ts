import tap from 'bare-tap'
import b4a from 'b4a'
import { drawn } from '../lib/drawn.ts'
import { jpegSizes } from '../lib/jpeg.ts'
import { jpegOf } from './crop.ts'

const { test } = tap

// The start of a PNG, which is where it says its size.
export function pngOf(width: number, height: number, depth = 8): Uint8Array {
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
  data[24] = depth
  return data
}

test('a picture says how much memory it takes to draw', (t) => {
  t.equal(drawn(pngOf(6000, 6000)), 144_000_000)
  t.equal(drawn(jpegOf(640, 480)), 640 * 480 * 4)
  // A 3 by 2 canvas, a comment, then a frame of 300 by 200.
  const gif = b4a.concat([
    b4a.from('GIF89a'),
    b4a.from('03000200000000', 'hex'),
    b4a.from('21fe02686900', 'hex'),
    b4a.from('2c000000002c01c80000', 'hex')
  ])
  t.equal(drawn(gif), 300 * 200 * 4)
  const webp = (kind: string, rest: string) =>
    b4a.concat([b4a.from('RIFF0000WEBP' + kind + '0000'), b4a.from(rest, 'hex')])
  t.equal(drawn(webp('VP8X', '000000002b0100c70000')), 300 * 200 * 4)
  t.equal(drawn(webp('VP8L', '2f2bc131000000000000')), 300 * 200 * 4)
  t.equal(drawn(webp('VP8 ', '0000009d012a2c01c800')), 300 * 200 * 4)
})

test('anything else has none to say', (t) => {
  t.equal(drawn(b4a.from('BM not one we show, whatever it is sent as')), null)
  t.equal(drawn(b4a.alloc(0)), null)
  t.equal(drawn(pngOf(1, 1).subarray(0, 20)), null)
  t.equal(drawn(b4a.from('GIF89a')), null)
})

test('what takes more than its size says is counted too', (t) => {
  t.equal(drawn(pngOf(100, 100, 16)), 100 * 100 * 8, 'more than 8 bits a colour')
  const inside = b4a.concat([jpegOf(24000, 1000), jpegOf(24000, 24000)])
  t.equal(drawn(inside), 24000 * 24000 * 4, 'a bigger one inside')
})

test('a JPEG made of thousands of others is refused at once', (t) => {
  const start = b4a.from('ffd8ffe00005ff', 'hex')
  const nested = b4a.concat([jpegOf(64, 48), ...new Array(100_000).fill(start)])
  const before = Date.now()
  t.equal(jpegSizes(nested), null)
  t.ok(Date.now() - before < 1000)
})
