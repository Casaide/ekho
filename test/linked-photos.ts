import tap from 'bare-tap'
import fs from 'bare-fs'
import os from 'bare-os'
import path from 'bare-path'
import b4a from 'b4a'
import crypto from 'hypercore-crypto'
import NoiseSecretStream from '@hyperswarm/secret-stream'
import Attachments from '../lib/attachments.ts'
import Files from '../lib/files.ts'
import LinkedPhotos from '../lib/linked-photos.ts'
import Messenger from '../lib/messenger.ts'
import PhotoLink from '../lib/photo-link.ts'
import Photos from '../lib/photos.ts'
import Ui from '../lib/ui/index.ts'
import { Folder } from '../lib/downloads.ts'
import type { Contact, Message } from '../lib/types.ts'
import { plainJpeg, shrink, texts } from './helpers.ts'

const { test } = tap

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

async function until(check: () => unknown, ms = 10_000): Promise<boolean> {
  const end = Date.now() + ms
  while (!check()) {
    if (Date.now() > end) return false
    await wait(10)
  }
  return true
}

// Two ends of one connection.
function pair(t: any): { a: any; b: any } {
  const a = new NoiseSecretStream(true)
  const b = new NoiseSecretStream(false)
  for (const s of [a, b, a.rawStream, b.rawStream]) s.on('error', () => {})
  a.rawStream.pipe(b.rawStream).pipe(a.rawStream)
  t.teardown(() => {
    a.destroy()
    b.destroy()
  })
  return { a, b }
}

let n = 0
// One end: the phone makes copies of photos, a linked device can't.
function end(t: any, makes: boolean) {
  const root = path.join(os.tmpdir(), 'ekho-lent-' + Date.now() + '-' + n++)
  const messenger = new Messenger({})
  const files = new Files(root, new Folder(path.join(root, 'to')), { say: () => true })
  const photos = new Photos(path.join(root, 'photos'), makes ? shrink : null)
  const attachments = new Attachments(messenger, files, { photos })
  const errors: Error[] = []
  const lent = new LinkedPhotos(attachments, (err) => errors.push(err))
  t.teardown(async () => {
    await files.close()
    await photos._making
    fs.rmSync(root, { recursive: true, force: true })
  })
  return { root, messenger, files, photos, attachments, lent, errors }
}

type End = ReturnType<typeof end>

// A phone with a chat, and a linked device showing it.
function both(t: any) {
  const phone = end(t, true)
  const mac = end(t, false)
  const ana = phone.messenger.contacts.add({ nostr: 'a'.repeat(64), name: 'ana' })
  phone.messenger.save(ana, true)
  const tell = () => mac.messenger.adopt(JSON.parse(JSON.stringify(phone.messenger.toJSON())))
  tell()
  return { phone, mac, ana, tell }
}

// A photo in the chat, got or not yet.
async function photo(phone: End, ana: Contact, name = 'hut.jpg', here = true): Promise<any> {
  const id = b4a.toString(crypto.randomBytes(16), 'hex')
  const saved = path.join(phone.root, id + '-' + name)
  const record: any = { id, contact: ana.id, way: 'in', name, size: 900 }
  Object.assign(record, { state: 'offered', saved: null, moved: Date.now(), at: Date.now() })
  phone.files.records.push(record)
  phone.messenger.file(ana, { id, name, size: 900 }, { via: 'nostr' } as never)
  const got = () => {
    fs.writeFileSync(saved, plainJpeg(300, 900))
    Object.assign(record, { state: 'done', saved })
    phone.files.emit('update')
  }
  if (here) got()
  return { id, got }
}

const line = (of: End, id: string): Message =>
  of.messenger.contacts
    .all()
    .flatMap((c) => of.messenger.thread(c))
    .find((m) => m.file?.id === id)!

function connected(t: any, phone: End, mac: End, linked = () => true) {
  const { a, b } = pair(t)
  phone.lent.answer(a, linked)
  mac.lent.ask(b)
  return { a, b }
}

test('a photo on the phone shows on a linked device, large once opened', async (t: any) => {
  const { phone, mac, ana, tell } = both(t)
  const { id } = await photo(phone, ana)
  tell()
  connected(t, phone, mac)
  t.equal(mac.attachments.photo(line(mac, id)), null)
  t.ok(mac.attachments.coming(line(mac, id)))
  t.ok(await until(() => mac.attachments.photo(line(mac, id))))
  const small = mac.attachments.photo(line(mac, id))!
  const there = phone.photos.get('in', id)!
  t.deepStrictEqual([small.width, small.height], [there.width, there.height])
  t.deepStrictEqual(fs.readFileSync(small.file), fs.readFileSync(there.file))
  t.equal(small.large, small.file, 'only the small one until it is opened')

  mac.attachments.look(line(mac, id), small)
  t.ok(await until(() => mac.attachments.photo(line(mac, id))!.large !== small.file))
  const { large } = mac.attachments.photo(line(mac, id))!
  t.deepStrictEqual(fs.readFileSync(large), fs.readFileSync(there.large))

  const again = new Photos(mac.photos.dir, null)
  t.equal(again.get('in', id)!.large, large, 'kept for the next run')
  t.deepStrictEqual(mac.errors, [])
})

test('one not downloaded on the phone is a file, and a photo once it is', async (t: any) => {
  const { phone, mac, ana, tell } = both(t)
  const { id, got } = await photo(phone, ana, 'hut.jpg', false)
  tell()
  connected(t, phone, mac)
  t.equal(mac.attachments.photo(line(mac, id)), null)
  t.ok(await until(() => !mac.attachments.coming(line(mac, id))), 'said not to be there')
  got()
  t.ok(await until(() => mac.attachments.photo(line(mac, id))))
})

test('asked for while apart, or lost halfway, it comes over the next connection', async (t: any) => {
  const { phone, mac, ana, tell } = both(t)
  const { id } = await photo(phone, ana)
  tell()
  mac.attachments.photo(line(mac, id))
  const first = connected(t, phone, mac)
  first.a.destroy()
  await wait(50)
  t.equal(mac.attachments.photo(line(mac, id)), null)
  connected(t, phone, mac)
  t.ok(await until(() => mac.attachments.photo(line(mac, id))))
})

test('a device no longer linked is sent none', async (t: any) => {
  const { phone, mac, ana, tell } = both(t)
  const { id } = await photo(phone, ana)
  tell()
  connected(t, phone, mac, () => false)
  mac.attachments.photo(line(mac, id))
  await wait(300)
  t.equal(mac.attachments.photo(line(mac, id)), null)
})

test('its photo goes with its message', async (t: any) => {
  const { phone, mac, ana, tell } = both(t)
  const { id } = await photo(phone, ana)
  tell()
  connected(t, phone, mac)
  mac.attachments.photo(line(mac, id))
  t.ok(await until(() => mac.attachments.photo(line(mac, id))))
  const { file } = mac.photos.get('in', id)!
  phone.messenger.forget(ana)
  mac.messenger.setContacts(JSON.parse(JSON.stringify(phone.messenger.contacts.all())))
  t.ok(await until(() => !fs.existsSync(file)))
})

test('what is not a photo, too big, or not asked for is not kept', async (t: any) => {
  const { phone, mac, ana, tell } = both(t)
  const one = await photo(phone, ana)
  const two = await photo(phone, ana)
  tell()
  const { a, b } = pair(t)
  let link: PhotoLink | null = null
  PhotoLink.await(a, () => (link = new PhotoLink(a)))
  mac.lent.ask(b)
  mac.attachments.photo(line(mac, one.id))
  t.ok(await until(() => link?.opened))
  await link!.send({ key: 'in-' + two.id, large: false }, plainJpeg(300, 300))
  await link!.send({ key: 'in-' + one.id, large: false }, b4a.alloc(3 * 1024 * 1024))
  await link!.send({ key: '../../x', large: false }, plainJpeg(300, 300))
  await link!.send({ key: 'in-' + one.id, large: false }, plainJpeg(700, 700))
  t.ok(await until(() => mac.errors.length === 1))
  t.deepStrictEqual(fs.readdirSync(mac.photos.dir), [])
  t.notOk(mac.attachments.coming(line(mac, one.id)), 'and not asked for again')
})

test('photos on a linked device are under photos, and open large', async (t: any) => {
  const { phone, mac, ana, tell } = both(t)
  const { id } = await photo(phone, ana)
  const other = await photo(phone, ana, 'talk.mp4')
  tell()
  const ui = new Ui(mac.messenger, {} as never, { compact: true })
  ui.attachments = mac.attachments
  mac.attachments.on('photo', (which: any) => ui.pictured(which))
  ui.select(mac.messenger.contacts.get(ana.id)!)
  ui.showGallery()
  ui.render()
  t.ok(texts(ui.root).includes('photos · 1'), 'before it is here too')
  t.ok(texts(ui.root).includes('files · 1'))
  connected(t, phone, mac)
  t.ok(await until(() => mac.photos.get('in', id)))
  ui.render()
  const msg = line(mac, id)
  ui.showPhoto(msg, mac.attachments.photo(msg)!)
  ui.render()
  const shown = () => (ui._photo as any)._image.source
  t.equal(shown(), mac.photos.get('in', id)!.file, 'the small one at once')
  t.ok(await until(() => shown() === path.join(mac.photos.dir, 'in-' + id + '.jpg')))
  t.equal(mac.photos.get('in', other.id), null)
})

test('each is asked for once, however often it is drawn, also when it cannot be saved', async (t: any) => {
  const { phone, mac, ana, tell } = both(t)
  const ids: string[] = []
  for (let i = 0; i < 10; i++) ids.push((await photo(phone, ana)).id)
  tell()
  connected(t, phone, mac)
  t.ok(await until(() => mac.lent._links.length === 1))
  const [link] = mac.lent._links
  const ask = link.ask.bind(link)
  let asks = 0
  link.ask = (which) => {
    asks++
    ask(which)
  }
  const draw = () => ids.map((id) => mac.attachments.photo(line(mac, id)))
  mac.attachments.on('photo', draw)
  const take = mac.photos.take.bind(mac.photos)
  mac.photos.take = async (...args) => {
    draw()
    await take(...args)
  }
  t.ok(await until(() => draw().every((shown) => shown !== null)))
  t.equal(asks, 10)

  const { id } = await photo(phone, ana)
  tell()
  fs.rmSync(mac.photos.dir, { recursive: true })
  ids.push(id)
  t.ok(await until(() => (draw(), mac.errors.length > 0)))
  for (let i = 0; i < 20; i++) {
    draw()
    await wait(5)
  }
  t.equal(mac.errors.length, 1)
  t.equal(asks, 11)
})

test('a small copy that comes late leaves the large one', async (t: any) => {
  const { photos } = end(t, false)
  const key = 'in-' + 'a'.repeat(32)
  await photos.take(key, false, plainJpeg(300, 300))
  await photos.take(key, true, plainJpeg(900, 900))
  await photos.take(key, false, plainJpeg(300, 300))
  t.notEqual(photos.get('in', 'a'.repeat(32))!.large, photos.get('in', 'a'.repeat(32))!.file)
})

test('a copy the phone cannot read is said not to be there', async (t: any) => {
  const { phone, mac, ana, tell } = both(t)
  const { id } = await photo(phone, ana)
  tell()
  t.ok(await until(() => phone.attachments.find('In-' + id)))
  fs.rmSync(phone.photos.get('in', id)!.file)
  connected(t, phone, mac)
  mac.attachments.photo(line(mac, id))
  t.ok(await until(() => !mac.attachments.coming(line(mac, id))))
  t.equal(phone.errors.length, 1)
})
