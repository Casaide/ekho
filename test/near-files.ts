import tap from 'bare-tap'
import fs from 'bare-fs'
import os from 'bare-os'
import path from 'bare-path'
import b4a from 'b4a'
import Attachments from '../lib/attachments.ts'
import Files from '../lib/files.ts'
import type { FileRecord } from '../lib/files.ts'
import { Folder } from '../lib/downloads.ts'
import Messenger from '../lib/messenger.ts'
import Photos from '../lib/photos.ts'
import { FakeBitchat, plainJpeg, shrink } from './helpers.ts'

const { test } = tap

const LENA = 'a'.repeat(60) + 'beef'
const IVAN = 'b'.repeat(64)

async function until(done: () => boolean, ms = 10_000) {
  const end = Date.now() + ms
  while (!done()) {
    if (Date.now() > end) throw new Error('never happened')
    await new Promise((resolve) => setTimeout(resolve, 10))
  }
}

let n = 0
function setup(t: any, opts: { root?: string; records?: FileRecord[]; state?: any } = {}) {
  const near = new FakeBitchat()
  const messenger = new Messenger({ state: opts.state ?? null })
  messenger.setBitchat(near as never)
  const chat = messenger.openNear()
  const root = opts.root ?? path.join(os.tmpdir(), 'ekho-near-' + Date.now() + '-' + n++)
  t.teardown(() => fs.rmSync(root, { recursive: true, force: true }))
  const files = new Files(path.join(root, 'files'), new Folder(path.join(root, 'to')), {
    records: opts.records
  })
  t.teardown(() => files.close())
  const attachments = new Attachments(messenger, files, {
    pick: async () => null,
    photos: new Photos(path.join(root, 'photos'), shrink)
  })
  return { near, messenger, chat, files, attachments, root }
}

function picked(name: string, bytes: Uint8Array) {
  const chunks = (async function* () {
    yield bytes
  })()
  return { name, size: bytes.byteLength, chunks, close: () => {} }
}

const file = (name: string | null, type: string, data: Uint8Array) => ({
  text: '',
  file: { name, type, data }
})

test('near files: one of theirs waits here, and is saved with a tap', async (t) => {
  const { near, messenger, files, attachments, root } = setup(t)
  near.tell(LENA, '', { name: 'lena', ...file('list.txt', 'text/plain', b4a.from('milk')) })
  const [lena] = messenger.requests()
  const [msg] = messenger.thread(lena)
  t.equal(msg.text, '📎 list.txt · 4 bytes')
  const record = attachments.of(msg)!
  t.equal(record.state, 'offered', 'nothing is in the downloads by itself')
  t.equal(attachments.connects(lena), false)

  attachments.get(record)
  await until(() => record.state === 'done')
  t.equal(b4a.toString(fs.readFileSync(path.join(root, 'to', 'list.txt'))), 'milk')
  await until(() => fs.readdirSync(path.join(root, 'files')).length === 0)
  t.ok(files)
})

test('near files: it waits through a restart', async (t) => {
  const first = setup(t)
  first.near.tell(LENA, '', { name: 'lena', ...file(null, 'audio/mp4', b4a.from('hello')) })
  const state = JSON.parse(JSON.stringify(first.messenger.toJSON()))
  const records = JSON.parse(JSON.stringify(first.files.records))
  const { messenger, attachments, root } = setup(t, { root: first.root, records, state })
  const lena = messenger.contacts.byBitchat(LENA)!
  const record = attachments.of(messenger.thread(lena)[0])!
  t.equal(record.name, 'voice.m4a', 'named for what it is')
  attachments.get(record)
  await until(() => record.state === 'done')
  t.ok(fs.existsSync(path.join(root, 'to', 'voice.m4a')))
})

test('near files: a name from outside saves nowhere else', async (t) => {
  const { near, messenger, attachments, root } = setup(t)
  near.tell(LENA, '', file('../../.bashrc', 'text/plain', b4a.from('x')))
  const [lena] = messenger.requests()
  const record = attachments.of(messenger.thread(lena)[0])!
  attachments.get(record)
  await until(() => record.state === 'done')
  t.deepStrictEqual(fs.readdirSync(path.join(root, 'to')), ['bashrc'])
})

test('near files: one of ours goes whole, and is delivered once they have it', async (t) => {
  const { near, messenger, attachments } = setup(t)
  near.near.add(LENA)
  near.tell(LENA, 'hi', { name: 'lena' })
  const [lena] = messenger.requests()
  t.equal(attachments.why(lena), null)
  await attachments.offer(lena, picked('list.txt', b4a.from('milk')))
  const msg = messenger.thread(lena).at(-1)!
  t.equal(msg.via, 'bitchat')
  t.equal(attachments.of(msg)!.state, 'wanted')
  const { out } = near.sends[0]
  t.equal(out.file.name, 'list.txt')
  t.equal(out.file.type, 'text/plain')
  t.equal(b4a.toString(out.file.data), 'milk')

  near.arrived(1)
  t.equal(attachments.of(msg)!.state, 'done')
  t.equal(msg.state, 'delivered')
})

test('near files: a photo is made small, and shows in the chat', async (t) => {
  const { near, messenger, attachments } = setup(t)
  near.near.add(LENA)
  near.tell(LENA, 'hi', { name: 'lena' })
  const [lena] = messenger.requests()
  await attachments.offer(lena, picked('trip.png', plainJpeg(2000, 1000)))
  const { out } = near.sends[0]
  t.equal(out.file.name, 'trip.jpg')
  t.equal(out.file.type, 'image/jpeg')
  t.ok(out.file.data.byteLength <= 100_000)
  t.ok(attachments.photo(messenger.thread(lena).at(-1)!))
})

test('near files: too big, too old, or gone, it says so', async (t) => {
  const { near, messenger, attachments } = setup(t)
  near.near.add(LENA)
  near.tell(LENA, 'hi', { name: 'lena' })
  const [lena] = messenger.requests()
  const big = attachments.offer(lena, picked('film.mp4', new Uint8Array(100_001)))
  await t.rejects(big, { message: 'TOO_BIG' })
  t.equal(near.sends.length, 0)

  await attachments.offer(lena, picked('a.txt', b4a.from('a')))
  near.settle(1, 'failed', 'NO_ANSWER')
  const record = attachments.of(messenger.thread(lena).at(-1)!)!
  t.equal(record.state, 'failed')
  t.equal(record.problem, 'away')

  near.old.add(LENA)
  t.equal(attachments.why(lena), 'old')
  near.near.delete(LENA)
  t.equal(attachments.why(lena), 'away')
})

test('near files: to everyone near, and from them', async (t) => {
  const { near, messenger, chat, attachments } = setup(t)
  t.equal(attachments.why(chat), 'away')
  near.near.add(LENA)
  t.equal(attachments.why(chat), null)
  await attachments.offer(chat, picked('map.pdf', b4a.from('map')))
  near.settle(1, 'sent')
  t.equal(attachments.of(messenger.thread(chat)[0])!.state, 'done')

  near.say(LENA, '', { name: 'lena', ...file('cat.jpg', 'image/jpeg', plainJpeg(10, 10)) })
  const msg = messenger.thread(chat)[1]
  t.equal(msg.from, 'lena#beef')
  t.equal(attachments.of(msg)!.state, 'offered')
})

test('near files: too many at once, and the oldest of theirs goes', (t) => {
  const { near, files, messenger } = setup(t)
  const send = (from: string, i: number) =>
    near.tell(from, '', { id: from + i, ...file(i + '.txt', 'text/plain', b4a.from('x' + i)) })
  send(IVAN, 0)
  for (let i = 0; i < 30; i++) send(LENA, i)
  const waits = files.records.filter((r) => r.state === 'offered')
  t.equal(waits.length, 21)
  t.ok(
    waits.some((r) => r.from === IVAN),
    'never someone else’s'
  )
  const [first] = files.records.filter((r) => r.from === LENA)
  t.deepStrictEqual([first.state, first.problem], ['failed', 'full'])
  t.equal(messenger.requests().length, 2)
  for (let i = 30; i < 100; i++) send(LENA, i)
  t.ok(files.records.length <= 42, 'those gone are soon forgotten')
})

test('near files: strangers cannot take the room of a contact', (t) => {
  const { near, files, messenger } = setup(t)
  const lena = messenger.addContact({ bitchat: [LENA], name: 'Lena' })
  messenger.save(lena, true)
  const large = new Uint8Array(6 * 1024 * 1024)
  for (let i = 0; i < 12; i++) {
    const from = String(i % 10).repeat(64)
    near.say(from, '', { id: 'm' + i, name: 's', ...file('a.jpg', 'image/jpeg', large) })
  }
  near.tell(LENA, '', { ...file('b.jpg', 'image/jpeg', large) })
  const waits = files.records.filter((r) => r.state === 'offered')
  t.equal(waits.filter((r) => r.from !== LENA).length, 8, '50 MB of them')
  t.equal(waits.filter((r) => r.from === LENA).length, 1)
  for (let i = 0; i < 30; i++) near.tell(LENA, '', file('c.txt', 'text/plain', b4a.from('hi')))
  const hers = files.records.filter((r) => r.state === 'offered' && r.from === LENA)
  t.equal(hers.length, 31, 'and all of theirs is kept')
})

test('near files: turned off and on, what waited is still there', (t) => {
  const { near, files, messenger } = setup(t)
  near.say(LENA, '', { name: 'lena', ...file('a.txt', 'text/plain', b4a.from('milk')) })
  messenger.closeNear()
  t.equal(files.records[0].state, 'offered')
  const [msg] = messenger.thread(messenger.openNear())
  t.equal(msg.file!.id, files.records[0].id)
})

test('near files: turned off, a photo is there again once it is back on', async (t) => {
  const { near, messenger, attachments } = setup(t)
  near.tell(LENA, '', { name: 'lena', ...file('hut.jpg', 'image/jpeg', plainJpeg(300, 300)) })
  const [lena] = messenger.requests()
  near.say(LENA, '', { name: 'lena', ...file('hut.jpg', 'image/jpeg', plainJpeg(300, 200)) })
  const [msg] = messenger.thread(messenger.openNear())
  attachments.get(attachments.of(msg)!)
  await until(() => attachments.photo(msg) !== null)

  messenger.closeNear()
  // Any other chat's messages going has the photos looked over.
  messenger.forget(lena)
  await new Promise((resolve) => setTimeout(resolve, 200))
  const [back] = messenger.thread(messenger.openNear())
  const photo = attachments.photo(back)
  t.ok(photo !== null && fs.existsSync(photo.file))

  messenger.closeNear()
  t.ok(messenger.dropParted('nearby'))
  await until(() => !fs.existsSync(photo!.file))
})
