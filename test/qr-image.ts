import tap from 'bare-tap'
import fs from 'bare-fs'
import path from 'bare-path'
import os from 'bare-os'
import b4a from 'b4a'
import encodeQR from 'qr'
import { qrFile, qrImage } from '../lib/qr-image.ts'

const { test } = tap

const LINK = 'https://meshtastic.org/v/#' + 'CAkSJgoJ'.repeat(12)

test('a code as an image has every square where the code has it', (t) => {
  const image = qrImage(LINK)
  const data = new DataView(image.buffer, image.byteOffset, image.byteLength)
  const rows = squares()
  const size = data.getInt32(18, true)
  const each = size / rows.length
  t.equal(data.getInt32(22, true), -size, 'square, the top row first')
  t.equal(image.byteLength, data.getUint32(10, true) + size * size * 3)
  let wrong = 0
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dark = rows[Math.floor(y / each)][Math.floor(x / each)]
      const at = data.getUint32(10, true) + (y * size + x) * 3
      for (let i = 0; i < 3; i++) if (image[at + i] !== (dark ? 0 : 255)) wrong++
    }
  }
  t.equal(wrong, 0)
})

test('a code is written once, and none when it cannot be', (t) => {
  const dir = path.join(os.tmpdir(), 'ekho-code-' + Date.now())
  t.teardown(() => fs.rmSync(dir, { recursive: true, force: true }))
  const code = qrFile(dir, LINK)!
  t.equal(code.squares, squares().length)
  t.deepStrictEqual(qrFile(dir, LINK), code)
  t.equal(fs.readdirSync(dir).length, 1)
  t.equal(qrFile(code.source, LINK), null, 'a file where the folder should be')
})

function squares(): boolean[][] {
  return encodeQR(LINK, 'raw', { border: 4, textEncoder: (value) => b4a.from(value) })
}
