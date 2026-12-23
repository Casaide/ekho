import tap from 'bare-tap'
import fs from 'bare-fs'
import os from 'bare-os'
import path from 'bare-path'
import Photos, { isPhoto, setAside } from '../lib/photos.ts'
import type { FileRecord, Picked } from '../lib/files.ts'
import { plainJpeg, shrink } from './helpers.ts'

const { test } = tap

let n = 0
function folder(t: any) {
  const dir = path.join(os.tmpdir(), 'ekho-photos-' + Date.now() + '-' + n++)
  t.teardown(() => fs.rmSync(dir, { recursive: true, force: true }))
  return dir
}

const record = (fill: string, name = 'a.jpg', size = 10) =>
  ({ id: fill.repeat(32), way: 'in', name, size }) as FileRecord

function picked(name: string, size: number | null, ...parts: Uint8Array[]): Picked {
  const chunks = (async function* () {
    yield* parts
  })()
  return { name, size, chunks, close() {} }
}

async function read({ chunks }: Picked): Promise<number> {
  let bytes = 0
  for await (const chunk of chunks) bytes += chunk.byteLength
  return bytes
}

test('what counts as a photo', (t) => {
  for (const name of ['a.jpg', 'IMG.JPEG', 'b.heic', 'c.png', 'd.webp']) t.ok(isPhoto(name), name)
  for (const name of ['a.jpg.exe', 'jpg', 'a.svg', 'a.mp4', '']) t.notOk(isPhoto(name), name)
})

test('made once, and there the next run, in the size it says', async (t) => {
  const dir = folder(t)
  const photos = new Photos(dir, shrink)
  const from = path.join(dir, 'from')
  fs.writeFileSync(from, plainJpeg(2000, 1000))
  const one = record('1')
  t.ok(photos.wants(one))
  const making = photos.make(one, from)
  t.notOk(photos.wants(one), 'not twice at once')
  await making
  const photo = photos.get('in', one.id)!
  t.deepStrictEqual([photo.width, photo.height], [640, 320])
  t.ok(fs.existsSync(photo.file))
  t.ok(fs.existsSync(photo.large))
  t.equal(photos.get('out', one.id), null)

  const again = new Photos(dir, shrink)
  t.deepStrictEqual(again.get('in', one.id), photo)
  t.notOk(again.wants(one))
  await again.keep(() => new Set(['in-' + one.id]))
  t.deepStrictEqual(
    (fs.readdirSync(dir) as string[]).sort(),
    [path.basename(photo.file), path.basename(photo.large)].sort(),
    'anything else is cleared'
  )
  await again.keep(() => new Set())
  t.equal(again.get('in', one.id), null)
  t.deepStrictEqual(fs.readdirSync(dir), [])
})

test('one that cannot be read is tried once a run, and leaves nothing', async (t) => {
  const dir = folder(t)
  const photos = new Photos(dir, shrink)
  await t.rejects(photos.make(record('2'), path.join(dir, 'nowhere')))
  t.notOk(photos.wants(record('2')))
  t.deepStrictEqual(fs.readdirSync(dir), [])
  t.notOk(photos.wants(record('3', 'a.pdf')))
  t.notOk(photos.wants(record('3', 'a.jpg', 200 * 1024 * 1024)), 'too big a file')
})

test('a picked photo is copied as it is read, and cleared', async (t) => {
  const dir = folder(t)
  const photos = new Photos(dir, shrink)
  const copy = photos.copying(picked('a.jpg', null, new Uint8Array(5), new Uint8Array(7)))
  t.equal(copy.file(), null)
  const reading = read(copy.picked)
  await photos.keep(() => new Set())
  t.equal(await reading, 12)
  t.equal(fs.statSync(copy.file()!).size, 12, 'never cleared while it is needed')
  await copy.done()
  t.deepStrictEqual(fs.readdirSync(dir), [])

  const map = picked('a.pdf', 5, new Uint8Array(5))
  t.equal(photos.copying(map).picked, map, 'only photos')
})

test('a photo still goes when no copy of it can be kept', async (t) => {
  const dir = folder(t)
  const photos = new Photos(dir, shrink)
  fs.rmSync(dir, { recursive: true })
  const copy = photos.copying(picked('a.jpg', 5, new Uint8Array(5)))
  t.equal(await read(copy.picked), 5)
  t.equal(copy.file(), null)
  await copy.done()
})

test('one whose line goes while it is made is cleared', async (t) => {
  const dir = folder(t)
  const photos = new Photos(dir, shrink)
  const from = dir + '.from'
  fs.writeFileSync(from, plainJpeg(2000, 1000))
  t.teardown(() => fs.rmSync(from, { force: true }))
  const one = record('1')
  const making = photos.make(one, from)
  await photos.keep(() => new Set())
  await making
  t.equal(photos.get('in', one.id), null)
  t.deepStrictEqual(fs.readdirSync(dir), [])
})

test('no copy of a photo is kept where it would leave no room to send it', async (t) => {
  const MB = 1024 * 1024
  const dir = folder(t)
  const kept = async (free: number) => {
    const photos = new Photos(dir, shrink, { free: async () => free })
    const copy = photos.copying(picked('a.jpg', 10 * MB, new Uint8Array(5)))
    t.equal(await read(copy.picked), 5, 'it goes all the same')
    const file = copy.file()
    await copy.done()
    return file !== null
  }
  t.notOk(await kept(219 * MB))
  t.ok(await kept(220 * MB))
})

test('with nothing to make them, only those made before show', async (t) => {
  const dir = folder(t)
  const from = dir + '.from'
  fs.writeFileSync(from, plainJpeg(2000, 1000))
  t.teardown(() => fs.rmSync(from, { force: true }))
  const one = record('1')
  await new Photos(dir, shrink).make(one, from)
  const photos = new Photos(dir, null)
  t.ok(photos.get('in', one.id))
  t.notOk(photos.wants(record('2')))
  const file = picked('a.jpg', 5, new Uint8Array(5))
  t.equal(photos.copying(file).picked, file)
})

test('put aside, they are kept and no longer shown', async (t) => {
  const dir = folder(t)
  setAside(dir)
  t.notOk(fs.existsSync(dir), 'nothing to put aside')
  const parent = path.join(dir, 'photos')
  const from = path.join(dir, 'from')
  const one = record('1')
  const photos = new Photos(parent, shrink)
  fs.writeFileSync(from, plainJpeg(2000, 1000))
  await photos.make(one, from)
  setAside(parent)
  t.equal(new Photos(parent, shrink).get('in', one.id), null)
  const [aside] = (fs.readdirSync(dir) as string[]).filter((n) => n.startsWith('photos.damaged-'))
  t.equal(fs.readdirSync(path.join(dir, aside)).length, 2)
})
