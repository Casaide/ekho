import tap from 'bare-tap'
import fs from 'bare-fs'
import os from 'bare-os'
import path from 'bare-path'
import b4a from 'b4a'
import Pictures from '../lib/pictures.ts'

const { test } = tap

test('a picture is saved to a file, read back, and the oldest go once there are too many', async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ekho-pictures-'))
  t.teardown(() => fs.rmSync(root, { recursive: true }))
  const pictures = new Pictures(path.join(root, 'previews'), { max: 25 })
  await pictures.trim()
  t.equal(await pictures.read('a.png'), null)

  for (const name of ['c.png', 'a.png', 'b.png']) {
    t.equal(await pictures.save(name, b4a.alloc(10, name)), path.join(pictures.dir, name))
    await new Promise((resolve) => setTimeout(resolve, 20))
  }
  const trimmed = pictures.trim()
  t.equal(await pictures.read('c.png'), null, 'not read on its way out')
  await trimmed
  const { file, bytes } = (await pictures.read('b.png'))!
  t.equal(file, path.join(pictures.dir, 'b.png'))
  t.ok(b4a.equals(bytes, b4a.alloc(10, 'b.png')))
  t.ok(await pictures.read('a.png'))
})
