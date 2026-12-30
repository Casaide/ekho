import { invite } from '../lib/connect.ts'
import tap from 'bare-tap'
import fs from 'bare-fs'
import os from 'bare-os'
import path from 'bare-path'
import EventEmitter from 'bare-events'
import crypto from 'hypercore-crypto'
import Attachments from '../lib/attachments.ts'
import type { Chosen } from '../lib/attachments.ts'
import type { Reach } from '../lib/direct.ts'
import Agreements, { standing } from '../lib/agreements.ts'
import Files, { TYPE } from '../lib/files.ts'
import { LARGEST } from '../lib/file-relay.ts'
import { Folder } from '../lib/downloads.ts'
import Messenger from '../lib/messenger.ts'
import Ui from '../lib/ui/index.ts'
import { size } from '../lib/sizes.ts'
import theme from '../lib/theme.ts'
import { shared } from '../lib/shared.ts'
import type { Contact } from '../lib/types.ts'
import Photos from '../lib/photos.ts'
import Irc from '../lib/irc.ts'
import { FakeNostr, FakeStream, plainJpeg, press, shrink, texts } from './helpers.ts'
import { low } from './low.ts'

const { test } = tap

const ANA = '79be667ef9dcbbac55a06295ce870b07029bfcdb2dce28d959f2815b16f81798'
const BO = 'c6047f9441ed7d6d3045406e95c07cd85c778e4b8cef3ca7abac09b95c709ee5'
const EVE = 'f9308a019258c31049344f85f89d5229b531c845836f99b08601f113bce036f9'

const settle = () => new Promise((resolve) => setTimeout(resolve, 50))

async function until(done: () => boolean, ms = 20_000) {
  const end = Date.now() + ms
  while (!done()) {
    if (Date.now() > end) throw new Error('never happened')
    await new Promise((resolve) => setTimeout(resolve, 10))
  }
}

let n = 0
// Someone's ekho with a relay on, and what's in it about the other.
function person(t: any, key: string, other: string, name: string) {
  const nostr = new FakeNostr()
  const messenger = new Messenger({ nostr: nostr as never })
  nostr.relay(true)
  messenger.setKeys({
    nostr: { publicKey: key, secretKey: new Uint8Array(32).fill(1) },
    ble: { publicKey: new Uint8Array(32), secretKey: new Uint8Array(64) },
    irc: null
  })
  const contact = messenger.contacts.add({ nostr: other, name })
  messenger.save(contact, true)
  const agreements = new Agreements(messenger, crypto.randomBytes(32), '0'.repeat(64))
  const root = path.join(os.tmpdir(), 'ekho-attach-' + Date.now() + '-' + n++)
  let known: Attachments | null = null
  const files = new Files(root, new Folder(path.join(root, 'to')), {
    say: (id, body) => known?.say(id, body) === true
  })
  const picks: (Uint8Array | null)[] = []
  const taken: (Uint8Array | null | Error)[] = []
  const take = async () => {
    const bytes = taken.shift()!
    if (bytes instanceof Error) throw bytes
    if (bytes !== null) picks.push(bytes)
    return bytes === null ? null : { ...(await pick())!, name: 'photo-20260101-120000.jpg' }
  }
  const pick = async () => {
    const bytes = picks.shift()!
    if (bytes === null) return null
    const chunks = (async function* () {
      yield bytes
    })()
    return { name: 'trip.jpg', size: bytes.byteLength, chunks, close: () => {} }
  }
  // What's chosen in the phone's photo picker, one time after another.
  const chosen: Chosen[] = []
  const choose = async () => chosen.shift()!
  const opened: string[] = []
  const photos = new Photos(path.join(root, 'photos'), shrink)
  known = new Attachments(messenger, files, {
    pick,
    choose,
    take,
    open: (ref) => opened.push(ref),
    photos
  })
  const ui = new Ui(messenger, {} as never, { compact: true })
  known.on('photo', (id: any) => ui.pictured(id))
  ui.attachments = known
  ui.select(contact)
  ui.render()
  t.teardown(async () => {
    await files.close()
    // Its photo is made after the file has gone, and not waited for.
    await photos._making
    fs.rmSync(root, { recursive: true, force: true })
  })
  return {
    key,
    nostr,
    messenger,
    contact,
    files,
    attachments: known,
    photos,
    picks,
    taken,
    chosen,
    opened,
    ui,
    agreements
  }
}

type Person = ReturnType<typeof person>

// What each said over Nostr reaches the other, until neither says more.
function talk(a: Person, b: Person) {
  for (let round = 0; round < 10; round++) {
    const said = [a, b].map((p) => p.nostr.sends.splice(0))
    if (said[0].length + said[1].length === 0) return
    for (const { out } of said[0]) if (out.data) b.nostr.hearData(a.key, out.data)
    for (const { out } of said[1]) if (out.data) a.nostr.hearData(b.key, out.data)
  }
}

const isOffer = (body: string | undefined) => body?.includes('"offer"') === true

const shows = (p: Person) => {
  p.ui.render()
  return texts(p.ui.root)
}

function couple(t: any) {
  const ana = person(t, ANA, BO, 'bo')
  const bo = person(t, BO, ANA, 'ana')
  return { ana, bo }
}

test('a file is sent from the message box, and one yes is enough for both', async (t: any) => {
  const { ana, bo } = couple(t)
  ana.picks.push(crypto.randomBytes(3_400_000))
  ana.ui._thread._toggleMenu()
  await press(ana.ui, 'Send a file')
  t.ok(
    shows(ana).some((s: string) => s.includes("You'll see each other's internet address")),
    'said before anything is picked'
  )
  await press(ana.ui, 'Choose a file')
  // Packing takes as long as the machine needs.
  await until(() => ana.files.records[0]?.state === 'offered')
  t.ok(shows(ana).includes('Not downloaded yet'))
  t.ok(shows(ana).includes('3.4 MB'))

  talk(ana, bo)
  t.equal(bo.messenger.unread(bo.contact), 0, 'the chat is open')
  t.equal(bo.messenger.thread(bo.contact)[0].text, '📎 trip.jpg · 3.4 MB')
  t.equal(standing(bo.contact), 'asks')
  t.notOk(
    shows(bo).includes('ana wants to send photos and files directly'),
    'one question, not two'
  )
  t.ok(shows(bo).some((s: string) => s.includes("You'll see each other's internet address")))
  await press(bo.ui, 'Download')
  t.equal(standing(bo.contact), 'both')
  talk(ana, bo)
  t.equal(standing(ana.contact), 'both')
  t.equal(ana.files.records[0].state, 'wanted')
  t.deepStrictEqual(ana.files.waiting(), [ana.contact.id], 'worth connecting for')
  t.equal(ana.agreements.people().length, 1)
  bo.ui.direct = { reach: () => 'away' } as never
  t.ok(shows(bo).includes('ana needs to open ekho'))
  t.ok(shows(bo).includes('Try again'))

  await press(bo.ui, 'Stop')
  talk(ana, bo)
  t.ok(shows(ana).includes('Stopped'), 'they had said yes')
  t.ok(shows(bo).includes('Stopped'))
})

// One as Android's photo picker hands it over.
const fromPicker = (name: string, bytes: Uint8Array, onclose = () => {}) => ({
  name,
  size: bytes.byteLength,
  chunks: (async function* () {
    yield bytes
  })(),
  close: onclose
})

test('photos you have are chosen together and sent, each by itself', async (t: any) => {
  const { ana, bo } = couple(t)
  ana.chosen.push({
    files: [
      fromPicker('1000000033.jpg', plainJpeg(1000, 500)),
      fromPicker('1000000031.png', plainJpeg(500, 500)),
      fromPicker('hut at dawn.jpg', plainJpeg(400, 500))
    ],
    left: 1
  })
  ana.ui._thread._toggleMenu()
  await press(ana.ui, 'Send photos')
  t.ok(
    shows(ana).some((s: string) => s.includes("You'll see each other's internet address")),
    'said before the picker opens'
  )
  t.equal(ana.chosen.length, 1)
  await press(ana.ui, 'Choose photos')
  t.equal(ana.ui._thread.menu.open, false)
  await until(() => ana.files.records.filter((r) => r.state === 'offered').length === 3)
  t.ok(shows(ana).includes("One photo couldn't be opened"))
  const [first, second, third] = ana.files.records.map((r) => r.name)
  t.ok(/^photo-\d{8}-\d{6}\.jpg$/.test(first), 'a number says nothing: ' + first)
  t.equal(second, first.replace('.jpg', '-2.png'))
  t.equal(third, 'hut at dawn.jpg', 'a name is kept')
  await until(() => ana.files.records.every((r) => ana.photos.get('out', r.id) !== null))
  talk(ana, bo)
  t.equal(bo.messenger.thread(bo.contact).length, 3)

  ana.messenger.setDirect(ana.contact, true)
  ana.chosen.push({ files: [], left: 0 })
  ana.ui._thread._toggleMenu()
  await press(ana.ui, 'Send photos')
  await settle()
  t.equal(ana.chosen.length, 0, 'connected, it opens at once')
  t.equal(ana.files.records.length, 3, 'none chosen, none sent')
})

test('photos left when they can no longer go to someone are said not to be sent', async (t: any) => {
  const { ana } = couple(t)
  let closed = 0
  // While the first is copied, `then` happens.
  const send = async (then: () => void) => {
    const first = fromPicker('1.jpg', plainJpeg(10, 10))
    const chunks = first.chunks
    first.chunks = (async function* () {
      then()
      yield* chunks
    })()
    const more = () => fromPicker('2.jpg', plainJpeg(10, 10), () => void closed++)
    await ana.ui.sendFiles(ana.contact, [first, more(), more()])
  }
  const NOTE = "2 of 3 weren't sent: files can't go to them any more"
  await send(() => ana.messenger.save(ana.contact, false))
  t.equal(closed, 2)
  t.equal(ana.ui._thread._noteText.text, NOTE, 'in their chat')
  t.equal(ana.ui._error, null)

  ana.ui.say(null)
  ana.messenger.save(ana.contact, true)
  await send(() => ana.messenger.forget(ana.contact))
  t.equal(closed, 4)
  t.equal(ana.ui._error?.message, NOTE, 'with their chat gone, over whatever is open')
  t.equal(ana.ui._thread._noteText.text, '')
})

test('photos chosen for someone gone meanwhile are let go of', async (t: any) => {
  const { ana } = couple(t)
  let closed = 0
  const choose = async () => {
    ana.messenger.forget(ana.contact)
    const one = () => fromPicker('1.jpg', plainJpeg(10, 10), () => void closed++)
    return { files: [one(), one()], left: 0 }
  }
  const attachments = new Attachments(ana.messenger, ana.files, { pick: async () => null, choose })
  await attachments.choose(ana.contact).then(
    () => t.fail('chosen'),
    (err: Error) => t.equal(err.message, 'NOBODY')
  )
  t.equal(closed, 2)

  const none = new Attachments(ana.messenger, ana.files, {
    pick: async () => null,
    choose: async () => ({ files: [], left: 0 })
  })
  t.equal((await none.choose(ana.contact)).files.length, 0, 'none chosen is no failure')
})

test('a photo is taken and sent in one go', async (t: any) => {
  const { ana, bo } = couple(t)
  ana.taken.push(plainJpeg(1000, 500))
  ana.ui._thread._toggleMenu()
  await press(ana.ui, 'Take a photo')
  t.ok(
    shows(ana).some((s: string) => s.includes("You'll see each other's internet address")),
    'said before the camera opens'
  )
  t.equal(ana.taken.length, 1, 'and not opened yet')
  await press(ana.ui, 'Open the camera')
  await until(() => ana.files.records[0]?.state === 'offered')
  t.equal(ana.ui._thread.menu.open, false)
  const { id } = ana.files.records[0]
  await until(() => ana.photos.get('out', id) !== null)
  t.ok(showing(ana, ana.photos.get('out', id)!.file), 'it shows in the chat')
  talk(ana, bo)
  t.ok(shows(bo).includes('photo-20260101-120000.jpg'))

  // Once connected there's nothing left to say first.
  await press(bo.ui, 'Download')
  talk(ana, bo)
  ana.messenger.setDirect(ana.contact, true)
  ana.taken.push(plainJpeg(500, 1000))
  ana.ui._thread._toggleMenu()
  await press(ana.ui, 'Take a photo')
  await until(() => ana.files.records.length === 2)
  const second = ana.files.records[1]
  await until(() => ana.photos.get('out', second.id) !== null)
  t.ok(second.state !== 'failed')
})

test('a photo not taken after all sends nothing, and one that fails says so', async (t: any) => {
  const { ana } = couple(t)
  ana.messenger.setDirect(ana.contact, true)
  const go = async (result: null | Error) => {
    ana.taken.push(result)
    ana.ui._thread._toggleMenu()
    await press(ana.ui, 'Take a photo')
    await settle()
  }
  await go(null)
  t.equal(ana.files.records.length, 0)
  await go(new Error('NO_CAMERA'))
  t.ok(shows(ana).includes('No camera app found'))
  await go(new Error('NO_PHOTO'))
  t.ok(shows(ana).includes("Couldn't get that photo. Take it again"))
  t.equal(ana.files.records.length, 0)
})

test('a photo goes to whoever they were joined with meanwhile, or nowhere once gone', async (t: any) => {
  const { ana } = couple(t)
  const { messenger, files } = ana
  let closed = 0
  let during = () => {}
  const take = async () => {
    during()
    const chunks = (async function* () {
      yield plainJpeg(100, 100)
    })()
    return { name: 'photo.jpg', size: null, chunks, close: () => void closed++ }
  }
  const attachments = new Attachments(messenger, files, { pick: take, take })
  const eve = messenger.contacts.add({ nostr: EVE, name: 'eve' })
  messenger.save(eve, true)
  during = () => messenger.emit('merged', ana.contact.id, eve.id)
  t.equal(await attachments.take(ana.contact), true)
  t.equal(files.records[0].contact, eve.id)
  t.equal(closed, 1)

  during = () => messenger.forget(eve)
  await attachments.take(eve).then(
    () => t.fail('sent'),
    (err: Error) => t.equal(err.message, 'NOBODY')
  )
  t.equal(closed, 2, 'let go of')
})

test('with no room for a photo, that is said before the camera opens', async (t: any) => {
  const { ana } = couple(t)
  ana.messenger.setDirect(ana.contact, true)
  ana.files._free = async () => 100 * 1024 * 1024
  ana.taken.push(plainJpeg(100, 100))
  ana.ui._thread._toggleMenu()
  await press(ana.ui, 'Take a photo')
  await settle()
  t.equal(ana.taken.length, 1)
  t.ok(shows(ana).includes('Not enough space to send that'))
})

test('without a camera app to ask, only files are offered', (t: any) => {
  const { ana } = couple(t)
  ana.ui.attachments = new Attachments(ana.messenger, ana.files, { pick: async () => null })
  ana.ui._thread._toggleMenu()
  t.notOk(low(shows(ana)).includes('take a photo') || low(shows(ana)).includes('send photos'))
  t.ok(shows(ana).includes('Send a file'))
})

// The node showing the picture in `file`.
const showing = (p: Person, file: string) => {
  p.ui.render()
  const find = (node: any): any =>
    node.source === file ? node : (node.children ?? []).map(find).find(Boolean)
  return find(p.ui.root)
}

// What a finger on it presses.
const touchable = (node: any): any =>
  node.listenerCount?.('pointerdown') > 0 ? node : touchable(node.parent)

// What was written over Nostr since, heard by the other.
function words(from: Person, to: Person) {
  const said = from.nostr.sends.splice(0).map(({ out }: any) => out)
  for (const { text, answering } of said) {
    if (text !== '') to.nostr.emit('message', { via: 'nostr', from: from.key, text, answering })
  }
}

// Every icon of a kind on the screen.
function icons(node: any, kind: string): any[] {
  const within = (node.children ?? []).flatMap((child: any) => icons(child, kind))
  return node.icon === kind ? [node, ...within] : within
}

test('a photo or a file can be reacted and replied to, on both phones', async (t: any) => {
  const { ana, bo } = couple(t)
  // Two of one name, as two photos can begin alike.
  for (let i = 0; i < 2; i++) {
    ana.picks.push(crypto.randomBytes(2000))
    await ana.attachments.send(ana.contact)
  }
  talk(ana, bo)
  const [first, second] = bo.messenger.thread(bo.contact)
  const [sent, later] = ana.messenger.thread(ana.contact)

  shows(bo)
  await press(bo.ui, 'trip.jpg')
  t.equal(bo.ui._thread._open, first, 'a tap on its name has what to do with it')
  const sheet = texts(bo.ui._thread._detail)
  t.ok(sheet.includes('👍') && sheet.includes('Reply'))
  t.notOk(low(sheet).includes('copy'), 'no words to copy')
  await press(bo.ui, '👍')
  bo.messenger.react(second, '🔥')
  words(bo, ana)
  for (const [p, one, other] of [
    [bo, first, second],
    [ana, sent, later]
  ] as const) {
    const { on, lines } = p.messenger.reactions(p.contact)
    t.equal(on.get(one)?.[0].emoji, '👍', 'on the one it was for')
    t.equal(on.get(other)?.[0].emoji, '🔥')
    t.equal(lines.size, 2, 'and no line of its own')
    t.ok(shows(p).includes('🔥'))
  }

  bo.messenger.reply(first, 'where is this?')
  words(bo, ana)
  const reply = ana.messenger.thread(ana.contact).at(-1)!
  t.equal(ana.messenger.original(reply), sent)
  t.ok(
    shows(ana).some((s: string) => s.endsWith(': 📎 photo')),
    'said over the reply'
  )

  // From an ekho that names none, by its words: not a guess of which.
  ana.nostr.hear(BO, '↩️ "ana: 📎 trip.jpg…": 😮')
  t.equal(ana.messenger.reactions(ana.contact).lines.size, 2)
})

test('what a file is called stays out of an answer others can read', async (t: any) => {
  const { ana, bo } = couple(t)
  ana.picks.push(crypto.randomBytes(2000))
  await ana.attachments.send(ana.contact)
  talk(ana, bo)
  const [msg] = bo.messenger.thread(bo.contact)
  t.ok(bo.messenger.replyTo(msg).includes('trip.jpg'), 'said while the answer is private')
  // Their Nostr is off, and there's only IRC to answer by.
  bo.nostr.relay(false)
  bo.messenger.contacts.link(bo.contact, { nick: 'ana' })
  bo.contact.nostr = []
  const stream = new FakeStream()
  bo.messenger.setIrc(new Irc(stream as never, { nick: 'bo' }))
  stream.serve(':x 001 bo :Welcome\r\n')
  bo.messenger.react(msg, '👍')
  const line = bo.messenger.thread(bo.contact).at(-1)!
  t.equal(line.via, 'irc')
  t.ok(line.text.endsWith('👍'))
  t.notOk(line.text.includes('trip'))
})

test('a button on a file is not a tap on its message, and holding one is', async (t: any) => {
  const { ana, bo } = couple(t)
  ana.picks.push(crypto.randomBytes(2000))
  await ana.attachments.send(ana.contact)
  talk(ana, bo)
  const [msg] = bo.messenger.thread(bo.contact)
  shows(bo)
  await press(bo.ui, 'No thanks')
  t.equal(bo.ui._thread._open, null)
  t.ok(shows(bo).includes('You said no thanks'))

  const card = bo.ui._thread._files.get(msg)!
  const name = card.children[0]
  name.emit('pointerdown', { x: 5, y: 5 })
  await new Promise((resolve) => setTimeout(resolve, 700))
  name.emit('pointerup', { x: 5, y: 5 })
  await settle()
  t.equal(bo.ui._thread._open, msg)
  bo.ui._thread._sheet.facts = true
  bo.ui._thread._renderDetail(bo.contact)
  const facts = texts(bo.ui._thread._detail)
  t.ok(facts.includes('trip.jpg · 2 KB'), 'what it is')
  t.ok(facts.includes('You said no thanks'), 'and how it stands')
  t.notOk(low(facts).includes('path'), 'not how it was said there is one')
  bo.ui._thread._toggle(msg)

  const swiped = bo.ui._thread._files.get(msg)!.children[0]
  swiped.emit('pointerdown', { x: 200, y: 5 })
  for (const x of [180, 140, 90, 60]) swiped.emit('pointermove', { x, y: 5 })
  swiped.emit('pointerup', { x: 60, y: 5 })
  // Once it has slid back, which takes a busy machine longer.
  await until(() => bo.ui._thread._replyTo !== null)
  t.equal(bo.ui._thread._replyTo, msg, 'swiped left, it is answered')
})

test('a photo sent shows in the chat, and large with a tap', async (t: any) => {
  const { ana, bo } = couple(t)
  ana.picks.push(plainJpeg(1000, 500))
  await ana.attachments.send(ana.contact)
  const { id } = ana.files.records[0]
  await until(() => ana.photos.get('out', id) !== null)
  const { file, large } = ana.photos.get('out', id)!
  const node = showing(ana, file)
  t.deepStrictEqual(
    [node.style.width, node.style.height],
    [232, 116],
    'whole, as wide as it can be'
  )
  t.notOk(low(shows(ana)).includes('trip.jpg'), 'in place of its name')
  t.ok(shows(ana).includes('Not downloaded yet'), 'and how it stands')

  talk(ana, bo)
  t.ok(shows(bo).includes('trip.jpg'), 'theirs asks first, by name')
  t.ok(shows(bo).includes(size(ana.files.records[0].size)), 'with its size')
  t.ok(shows(bo).includes('Download'))

  touchable(node).emit('pointerdown', { x: 2, y: 2 })
  touchable(node).emit('pointerup', { x: 2, y: 2 })
  await settle()
  t.equal(ana.ui.page, 'photo')
  t.ok(showing(ana, large), 'the large one')
  t.ok(shows(ana).includes('you'))
  t.ok(
    shows(ana).some((words: string) => / · trip\.jpg$/.test(words)),
    'when, and its name'
  )
  t.notOk(low(shows(ana)).includes('open'), 'ours is not kept')
  ana.ui.goBack()
  t.equal(ana.ui.page, 'thread')
  shows(ana)
  t.equal(
    fs.readdirSync(ana.photos.dir).filter((name: any) => name.endsWith('.copy')).length,
    0,
    'the copy it was made from is gone'
  )
})

test('a photo of ours has how it goes on it, and nothing once it arrived', async (t: any) => {
  const { ana, bo } = couple(t)
  ana.picks.push(plainJpeg(1000, 500))
  await ana.attachments.send(ana.contact)
  const record = ana.files.records[0]
  await until(() => ana.photos.get('out', record.id) !== null)
  const msg = ana.messenger.thread(ana.contact)[0]
  const { file } = ana.photos.get('out', record.id)!
  const node = showing(ana, file)
  const card = ana.ui._thread._files.get(msg)!
  const on = () => ['bar', 'stop'].filter((k) => card.over[k].style.display !== 'none')
  const inside = () => texts(card)
  t.deepStrictEqual(on(), ['stop'])
  t.deepStrictEqual(inside(), [], 'no words on it or under it')

  talk(ana, bo)
  ana.messenger.setDirect(ana.contact, true)
  bo.messenger.setDirect(bo.contact, true)
  shows(bo)
  await press(bo.ui, 'Download')
  talk(ana, bo)
  t.ok(shows(ana).includes('Waiting'))
  t.deepStrictEqual(on(), ['bar', 'stop'])
  // On its way, as with a link up (test/files.ts).
  let moving = true
  ana.files.runs = () => moving
  record.have = Math.round(record.size / 3)
  t.ok(shows(ana).includes('Sending'))
  t.equal(card.across.style.flex, record.have)

  moving = false
  ana.files.hear(ana.contact.id, JSON.stringify({ v: 1, id: record.id, is: 'got' }))
  t.ok(shows(ana).includes('Delivered'))
  t.deepStrictEqual(on(), [])
  t.deepStrictEqual(inside(), [])
  t.equal(showing(ana, file), node, 'the same picture all along, so it never blinks')
  t.equal(msg.state, 'delivered', 'kept with its line')
  const sheet = () => texts(ana.ui._thread._detail)
  ana.ui._thread._toggle(msg)
  ana.ui._thread._sheet.facts = true
  ana.ui._thread._renderDetail(ana.contact)
  t.ok(sheet().includes('bo has it'), 'in words in its details')
  ana.ui._thread._toggle(msg)

  // Long over, or on a linked device.
  ana.files.records = []
  t.ok(shows(ana).includes('Delivered'))
  ana.ui._thread._toggle(msg)
  ana.ui._thread._sheet.facts = true
  ana.ui._thread._renderDetail(ana.contact)
  t.ok(sheet().includes('bo has it'))
})

test('a photo that waits says for what, and can be tried again', async (t: any) => {
  const { ana, bo } = couple(t)
  let reach: Reach = 'connecting'
  let online = true
  ana.ui.direct = { reach: () => reach } as never
  ana.ui.onNetwork = () => online
  ana.picks.push(plainJpeg(1000, 500))
  await ana.attachments.send(ana.contact)
  const record = ana.files.records[0]
  await until(() => ana.photos.get('out', record.id) !== null)
  bo.files.hear(bo.contact.id, ana.nostr.sends.map(({ out }: any) => out.data?.body).find(isOffer))
  ana.messenger.setDirect(ana.contact, true)
  ana.files.hear(ana.contact.id, JSON.stringify({ v: 1, id: record.id, is: 'want' }))
  t.equal(record.state, 'wanted')
  const card = () => texts(ana.ui._thread._files.get(ana.messenger.thread(ana.contact)[0]))
  shows(ana)
  t.deepStrictEqual(card(), ['Waiting for bo to allow connecting directly'], 'their yes first')

  talk(ana, bo)
  bo.messenger.setDirect(bo.contact, true)
  talk(ana, bo)
  t.ok(shows(ana).includes('Connecting'))
  t.deepStrictEqual(card(), [], 'nothing under it while it connects')

  reach = 'away'
  t.ok(shows(ana).includes('Waiting'))
  t.deepStrictEqual(card(), ['bo needs to open ekho', 'Try again'])

  reach = 'blocked'
  shows(ana)
  const blocked = "Your networks can't connect. Try Wi-Fi on either phone"
  t.deepStrictEqual(card(), [blocked, 'Try again'])
  const woken: unknown[] = []
  ana.attachments.on('wake', (id: unknown) => woken.push(id))
  ana.nostr.sends.splice(0)
  await press(ana.ui, 'Try again')
  t.deepStrictEqual(woken, [ana.contact.id], 'connects from here')
  t.ok(
    ana.nostr.sends.some(({ out }: any) => isOffer(out.data?.body)),
    'and has theirs connect'
  )

  online = false
  shows(ana)
  t.deepStrictEqual(card(), ['Waiting for internet'], 'nothing to try again')
  online = true

  // On its way.
  ana.files.runs = () => true
  t.ok(shows(ana).includes('Sending'))
  t.deepStrictEqual(card(), [])
})

test('by the relay two keep to, a photo asks for no connection and says how it stands', async (t: any) => {
  const { ana, bo } = couple(t)
  const url = 'wss://ours.test'
  let up = true
  const held = new Map<string, Uint8Array>()
  const put = (_url: string, _key: string, i: number, data: Uint8Array) => {
    held.set(String(i), data)
    return Promise.resolve()
  }
  const relay = {
    up: () => up,
    put,
    get: async () => [held.get('0')!],
    drop: async () => held.clear()
  }
  for (const p of [ana, bo]) {
    p.files._relay = relay as never
    p.files._through = () => url
    p.messenger.nostr!.up = () => up
  }
  const card = (p: Person) => texts(p.ui._thread._files.get(p.messenger.thread(p.contact)[0]))
  up = false
  ana.picks.push(plainJpeg(1000, 500))
  await ana.attachments.send(ana.contact)
  const record = ana.files.records[0]
  await until(() => ana.photos.get('out', record.id) !== null)
  t.equal(ana.contact.direct, null, 'nobody agrees to show an address')
  t.ok(shows(ana).includes('Waiting'))
  t.deepStrictEqual(card(ana), ["Can't reach your relay"])

  up = true
  ana.files.go()
  await until(() => ana.files.runs(record) === false && held.size === 1)
  t.ok(shows(ana).includes('Not downloaded yet'))
  t.deepStrictEqual(card(ana), [])

  talk(ana, bo)
  t.notOk(shows(bo).some((words) => words.includes('internet address')))
  await press(bo.ui, 'Download')
  await until(() => bo.files.records[0].state === 'done')
  t.equal(bo.contact.direct, null)
  talk(ana, bo)
  t.ok(shows(ana).includes('Delivered'))
  t.equal(held.size, 0)
})

test('a relay that turns files down never has anyone agree to connect', async (t: any) => {
  const { ana } = couple(t)
  const relay = {
    up: () => true,
    put: () => Promise.reject(new Error('RELAY_REFUSED')),
    get: async () => [],
    drop: async () => {}
  }
  ana.files._relay = relay as never
  ana.files._through = () => 'wss://ours.test'
  t.equal(ana.attachments.connects(ana.contact), false)
  t.equal(ana.attachments.connects(ana.contact, null, LARGEST + 1), true, 'too big for it')
  const picked = [1, 2, 3].map((n) => fromPicker(n + '.jpg', plainJpeg(400, 300)))
  await ana.ui.sendFiles(ana.contact, picked)
  await until(() => ana.attachments.connects(ana.contact))
  t.equal(ana.files.records.length, 3)
  t.equal(ana.contact.direct, null)
})

test('trying one again agrees to nothing that was not on screen', async (t: any) => {
  const { ana, bo } = couple(t)
  let url: string | null = 'wss://ours.test'
  for (const p of [ana, bo]) {
    p.files._relay = { up: () => false, drop: async () => {} } as never
    p.files._through = () => url
  }
  await ana.ui.sendFiles(ana.contact, [fromPicker('1.jpg', plainJpeg(400, 300))])
  talk(ana, bo)
  const [record] = bo.files.records
  bo.attachments.get(record)
  t.equal(bo.contact.direct, null)
  record.problem = 'space'
  url = null
  bo.files.emit('update')
  bo.ui.render()
  await press(bo.ui, 'Try again')
  t.equal(record.problem, null)
  t.equal(bo.contact.direct, null)
  t.ok(
    shows(bo).some((s) => s.includes('internet address')),
    'said with the way to agree'
  )
  await press(bo.ui, 'Connect')
  t.equal(bo.contact.direct?.on, true)
})

test('a photo of ours is stopped from its corner', async (t: any) => {
  const { ana } = couple(t)
  ana.picks.push(plainJpeg(1000, 500))
  await ana.attachments.send(ana.contact)
  const record = ana.files.records[0]
  await until(() => ana.photos.get('out', record.id) !== null)
  shows(ana)
  const [stop] = icons(ana.ui._thread._list, 'stop')
  stop.emit('pointerdown', { x: 2, y: 2 })
  stop.emit('pointerup', { x: 2, y: 2 })
  await settle()
  t.equal(record.state, 'stopped')
  t.equal(ana.ui.page, 'thread', 'not a tap on the photo')
  t.ok(shows(ana).includes('Stopped'))
  t.equal(stop.style.display, 'none')
})

test('a file sent says it arrived by its time, as any message does', async (t: any) => {
  const { ana, bo } = couple(t)
  ana.picks.push(crypto.randomBytes(2000))
  await ana.attachments.send(ana.contact)
  talk(ana, bo)
  const record = ana.files.records[0]
  const [msg] = ana.messenger.thread(ana.contact)
  shows(ana)
  t.notOk(texts(ana.ui._thread._files.get(msg)).some((s: string) => low(s).includes('waiting')))
  ana.files.hear(ana.contact.id, JSON.stringify({ v: 1, id: record.id, is: 'got' }))
  const said = shows(ana)
  t.ok(said.includes('Delivered'))
  t.notOk(low(said).includes('bo has it'))
})

test('a photo got shows in the chat once it is here, and opens from its own screen', async (t: any) => {
  const { ana, bo } = couple(t)
  ana.picks.push(plainJpeg(300, 900))
  await ana.attachments.send(ana.contact)
  talk(ana, bo)
  // As it is once it came across (test/files.ts).
  const record = bo.files.records[0]
  const saved = path.join(bo.files.root, 'trip.jpg')
  fs.mkdirSync(bo.files.root, { recursive: true })
  fs.writeFileSync(saved, plainJpeg(300, 900))
  Object.assign(record, { state: 'done', have: record.size, saved })
  shows(bo)
  await until(() => bo.photos.get('in', record.id) !== null)
  const { file, large } = bo.photos.get('in', record.id)!
  const node = showing(bo, file)
  t.deepStrictEqual([node.style.width, node.style.height], [97, 290])
  t.notOk(low(shows(bo)).includes('in your downloads'), 'nothing but the picture')
  t.notOk(low(shows(bo)).includes('open'))
  bo.ui.showPhoto(bo.messenger.thread(bo.contact)[0], bo.photos.get('in', record.id)!)
  t.ok(showing(bo, large))
  t.ok(shows(bo).includes('ana'))
  await press(bo.ui, 'Open')
  t.deepStrictEqual(bo.opened, [saved])

  bo.ui.goBack()
  fs.rmSync(saved)
  t.ok(showing(bo, file), 'still here once the file is moved')
  // Its record is let go long before its line.
  bo.files.records = []
  t.ok(showing(bo, file))
  bo.messenger.forget(bo.contact)
  t.equal(bo.photos.get('in', record.id), null, 'gone with the chat')
})

test('photos and files are together a tap from their info, each a tap from its message', async (t: any) => {
  const { ana, bo } = couple(t)
  ana.picks.push(plainJpeg(300, 900))
  await ana.attachments.send(ana.contact)
  talk(ana, bo)
  bo.ui.toggleInfo()
  t.ok(shows(bo).includes('1 file'), 'a photo not here yet is a file')
  await press(bo.ui, 'Photos, files and links')
  t.ok(shows(bo).some((s: string) => s.startsWith('Not downloaded · ')))
  await press(bo.ui, 'trip.jpg')
  t.equal(bo.ui.page, 'thread', 'to say yes to it in the chat')
  t.ok(shows(bo).includes('Download'))

  const record = bo.files.records[0]
  const saved = path.join(bo.files.root, 'trip.jpg')
  fs.mkdirSync(bo.files.root, { recursive: true })
  fs.writeFileSync(saved, plainJpeg(300, 900))
  Object.assign(record, { state: 'done', have: record.size, saved })
  bo.ui.toggleInfo()
  shows(bo)
  await until(() => bo.photos.get('in', record.id) !== null)
  t.ok(shows(bo).includes('1 photo'))
  await press(bo.ui, 'Photos, files and links')
  const photo = bo.photos.get('in', record.id)!
  const node = showing(bo, photo.file)
  t.equal(node.style.width, node.style.height, 'a square each')
  touchable(node).emit('pointerdown', { x: 2, y: 2 })
  touchable(node).emit('pointerup', { x: 2, y: 2 })
  await settle()
  t.equal(bo.ui.page, 'photo')
  t.ok(showing(bo, photo.large))
  bo.ui.goBack()
  t.equal(bo.ui.page, 'gallery', 'back to the others')
  bo.ui.showPhoto(bo.messenger.thread(bo.contact)[0], photo)
  shows(bo)
  const [way] = icons(bo.ui._photo.root, 'message')
  way.emit('pointerdown', { x: 2, y: 2 })
  way.emit('pointerup', { x: 2, y: 2 })
  await settle()
  t.equal(bo.ui.page, 'thread')
  bo.ui.showPhoto(bo.messenger.thread(bo.contact)[0], photo)
  shows(bo)
  t.equal(icons(bo.ui._photo.root, 'message').length, 0, 'not from the chat itself')
})

test('one still offered asks first, whatever photo came under the same id', async (t: any) => {
  const { ana, bo } = couple(t)
  ana.picks.push(plainJpeg(300, 900))
  await ana.attachments.send(ana.contact)
  talk(ana, bo)
  const from = path.join(bo.files.root, 'from')
  fs.mkdirSync(bo.files.root, { recursive: true })
  fs.writeFileSync(from, plainJpeg(40, 40))
  await bo.photos.make(bo.files.records[0], from)
  t.equal(bo.attachments.photo(bo.messenger.thread(bo.contact)[0]), null)
  t.ok(shows(bo).includes('Download'))
})

test('a photo made as its chat is deleted does not stay', async (t: any) => {
  const { ana } = couple(t)
  ana.picks.push(plainJpeg(1000, 500))
  await ana.attachments.send(ana.contact)
  const { id } = ana.files.records[0]
  ana.messenger.forget(ana.contact)
  await until(() => fs.readdirSync(ana.photos.dir).length === 0)
  await settle()
  t.equal(ana.photos.get('out', id), null)
  t.deepStrictEqual(fs.readdirSync(ana.photos.dir), [])
})

test('a file that only says it is a photo stays a file', async (t: any) => {
  const { ana, bo } = couple(t)
  const warned: string[] = []
  ana.attachments.on('warning', (err: any) => warned.push(err.message))
  ana.picks.push(crypto.randomBytes(5000))
  await ana.attachments.send(ana.contact)
  await until(() => warned.length > 0)
  t.ok(shows(ana).some((words: string) => words.startsWith('trip.jpg')))
  talk(ana, bo)
  const record = bo.files.records[0]
  const saved = path.join(bo.files.root, 'gone.jpg')
  Object.assign(record, { state: 'done', have: record.size, saved })
  shows(bo)
  await settle()
  t.ok(shows(bo).includes('Open'), 'and one gone from the downloads')
})

test('nothing picked, an empty file and nobody to send to', async (t: any) => {
  const { ana } = couple(t)
  ana.picks.push(null, new Uint8Array(0))
  t.equal(await ana.attachments.send(ana.contact), false)
  t.equal(ana.contact.direct, null, 'nothing agreed to for a file never picked')
  ana.ui.sendFile(ana.contact)
  await settle()
  t.ok(shows(ana).includes('That file is empty'))
  t.equal(ana.messenger.thread(ana.contact).length, 0)

  const { attachments, messenger } = ana
  t.equal(attachments.why(ana.contact), null)
  const stranger = messenger.contacts.add({ nick: 'joe' })
  t.equal(attachments.why(stranger), 'unconnected')
  messenger.save(stranger, true)
  t.equal(attachments.why(stranger), 'unconnected', 'saving them is not enough')
  messenger.save(ana.contact, false)
  t.equal(attachments.why(ana.contact), 'unsaved')
})

test('who a photo cannot go to is said on its line, and a tap says why and what helps', async (t: any) => {
  const { ana } = couple(t)
  const { messenger, ui, contact } = ana
  const says = (words: string) => shows(ana).some((s: string) => s.includes(words))
  messenger.save(contact, false)
  ui._thread._toggleMenu()
  t.equal(shows(ana).filter((s: string) => s === 'Contacts only').length, 3, 'photos and files')
  await press(ui, 'Take a photo')
  t.ok(says('Save bo to your contacts'))
  t.notOk(low(shows(ana)).includes('open the camera'))
  await press({ root: ui._thread.menu.root, render: () => ui.render() }, 'Save to contacts')
  t.ok(contact.saved)
  t.ok(shows(ana).includes('Open the camera'), 'saved, it goes on from there')
  t.equal(ana.files.records.length, 0, 'and opens nothing by itself')

  const joe = messenger.contacts.add({ nick: 'joe' })
  const asks: string[] = []
  messenger.connect = (who: any) => {
    asks.push(who.id)
    return who
  }
  ui.select(joe)
  ui._thread._toggleMenu()
  t.equal(shows(ana).filter((s: string) => s === 'Connect first').length, 3)
  await press(ui, 'Send a file')
  t.ok(says('To send joe photos and files, connect on ekho first'))
  await press({ root: ui._thread.menu.root, render: () => ui.render() }, 'Ask to connect')
  t.deepStrictEqual(asks, [joe.id])
  t.notOk(ui._thread.menu.open, 'the rest is up to them')

  messenger.asked = () => true
  ui._thread._toggleMenu()
  await press(ui, 'Send a file')
  t.ok(says('Waiting for them to accept'))
  t.notOk(low(shows(ana)).includes('ask to connect'), 'once is enough')

  ui.setup.nostr = false
  ui.render()
  t.ok(says('Turn on Nostr'))
})

test('someone who walks out of reach with the menu open is not sent to unasked', async (t: any) => {
  const { ana } = couple(t)
  let near = true
  ana.attachments._near = () => near
  ana.picks.push(new Uint8Array(5000))
  ana.ui._thread._toggleMenu()
  near = false
  ana.ui.render()
  await press(ana.ui, 'Send a file')
  t.ok(shows(ana).some((s: string) => s.includes("You'll see each other's internet address")))
  t.equal(ana.picks.length, 1, 'nothing picked yet')
  t.equal(ana.contact.direct, null)
})

test('someone who walks out of reach on the last step is said to be, first', async (t: any) => {
  const { ana } = couple(t)
  let near = true
  ana.attachments._near = () => near
  ana.picks.push(new Uint8Array(5000))
  ana.messenger.save(ana.contact, false)
  ana.ui._thread._toggleMenu()
  await press(ana.ui, 'Send a file')
  await press({ root: ana.ui._thread.menu.root, render: () => ana.ui.render() }, 'Save to contacts')
  const warned = () =>
    shows(ana).some((s: string) => s.includes("You'll see each other's internet address"))
  t.notOk(warned(), 'close by, nothing to say')
  near = false
  await press(ana.ui, 'Choose a file')
  t.equal(ana.picks.length, 1, 'nothing picked yet')
  t.ok(warned())
})

test('a yes from the menu answers the asking it shows', async (t: any) => {
  const { ana } = couple(t)
  const { messenger, ui } = ana
  const joe = messenger.contacts.add({ nick: 'joe' })
  let ask: any = {
    id: 1,
    contact: joe.id,
    text: invite({ key: '11'.repeat(32), code: 'aaaaaaaaaa' })
  }
  const said: any[] = []
  messenger.asking = () => ask
  messenger.connect = (who: any, to: any) => {
    said.push(to)
    return who
  }
  ui.select(joe)
  ui._thread._toggleMenu()
  await press(ui, 'Send a file')
  ask = { ...ask, id: 2 }
  ui.render()
  await press({ root: ui._thread.menu.root, render: () => ui.render() }, 'Connect')
  t.deepStrictEqual(said, [ask])
})

test('only a saved contact can offer one, and deleting them ends it', async (t: any) => {
  const { ana, bo } = couple(t)
  ana.picks.push(crypto.randomBytes(5000), crypto.randomBytes(5000))
  await ana.attachments.send(ana.contact)
  const offer = ana.nostr.sends.find((s) => s.out.data?.type === TYPE)!.out.data!
  bo.nostr.hearData(EVE, offer)
  t.equal(bo.files.records.length, 0)
  talk(ana, bo)
  t.equal(bo.files.records.length, 1)

  bo.messenger.save(bo.contact, false)
  t.equal(bo.files.records[0].state, 'refused')
  talk(ana, bo)
  t.equal(ana.files.records[0].state, 'refused')
  await ana.attachments.send(ana.contact)
  talk(ana, bo)
  t.equal(bo.files.records.length, 1, 'no more from them')
})

test('someone met in person offers only over a path that proves them', async (t: any) => {
  const { ana, bo } = couple(t)
  bo.contact.verified = 1
  ana.picks.push(crypto.randomBytes(5000))
  await ana.attachments.send(ana.contact)
  const sent = [...ana.nostr.sends]
  talk(ana, bo)
  t.equal(bo.files.records.length, 0)
  bo.contact.proofs.push({ path: 'nostr', key: ANA, how: 'met', since: 0 } as never)
  for (const { out } of sent) if (out.data?.type === TYPE) bo.nostr.hearData(ANA, out.data)
  t.equal(bo.files.records.length, 1)
  t.equal(bo.messenger.trust(bo.messenger.thread(bo.contact)[0]), 'proven')
})

test('two contacts joined keep their files and links', async (t: any) => {
  const { ana, bo } = couple(t)
  ana.picks.push(crypto.randomBytes(5000))
  await ana.attachments.send(ana.contact)
  talk(ana, bo)
  const other = bo.messenger.contacts.add({ nick: 'annie' }) as Contact
  const { messenger } = bo
  messenger.save(other, true)
  messenger.join(other, bo.contact)
  t.equal(bo.files.records[0].contact, other.id)
  t.equal(bo.files.records[0].state, 'offered', 'not taken as someone gone')
  t.ok(bo.attachments.of(messenger.thread(other)[0]))
})

test('a link to someone met just now is theirs once they are saved', (t: any) => {
  const { ana } = couple(t)
  const conn = new EventEmitter()
  ana.attachments.link(conn, EVE, 'bluetooth')
  t.equal(ana.files._links.size, 0)
  const eve = ana.messenger.contacts.add({ nostr: EVE })
  t.equal(ana.files._links.size, 0)
  ana.messenger.save(eve, true)
  t.equal(ana.files._links.size, 1)
  conn.emit('close')
  t.equal(ana.files._links.size, 0)
})

test('sizes in words', (t: any) => {
  t.equal(size(812), '812 bytes')
  t.equal(size(999), '999 bytes')
  t.equal(size(3_400_000), '3.4 MB')
  t.equal(size(120_000_000), '120 MB')
  t.equal(size(999_960), '1 MB')
  t.equal(size(4_000_000_000), '4 GB')
})

// Something another app shared, as the addon gives it, and which of its
// files were closed.
function share(text: string, files: { name: string; size: number | null }[] = [], left = 0) {
  const closed: string[] = []
  const given = shared({ text, files, left }, (file) => ({
    ...file,
    chunks: (async function* () {
      yield crypto.randomBytes(file.size ?? 1000)
    })(),
    close: () => closed.push(file.name)
  }))
  return { given, closed }
}

test('words shared from another app wait in the message box of the chat picked', async (t: any) => {
  const { ana } = couple(t)
  ana.messenger.addChannel('#hiking')
  ana.ui._thread._input.value = 'look:'
  ana.ui.receive(share('Trail map\nhttps://example.com/trail').given)
  t.equal(ana.ui.page, 'share')
  t.ok(shows(ana).includes('Trail map https://example.com/trail'), 'on one line')
  t.ok(shows(ana).includes('#hiking'), 'words can go to anyone')
  await press(ana.ui, 'bo')
  t.equal(ana.ui.page, 'thread')
  t.equal(ana.ui._thread._input.value, 'look: Trail map https://example.com/trail')
  t.equal(ana.messenger.thread(ana.contact).length, 0, 'nothing goes by itself')
  ana.ui._thread._send()
  t.equal(ana.messenger.thread(ana.contact)[0].text, 'look: Trail map https://example.com/trail')
  t.equal(ana.ui._thread._input.value, '')
  t.equal(ana.ui.goBack(), true)
  t.equal(ana.ui.page, 'chats', 'not back to a share that was dealt with')
})

test('a chat picked in the share menu itself opens with it in the message box', (t: any) => {
  const { ana } = couple(t)
  const { given } = share('Trail map')
  ana.ui.receive({ ...given, to: ana.contact.id })
  t.equal(ana.ui.page, 'thread')
  t.equal(ana.ui.selected, ana.contact)
  t.equal(ana.ui._thread._input.value, 'Trail map')
  t.equal(ana.messenger.thread(ana.contact).length, 0, 'SEND still decides')
})

test('picked there but gone, or not taking files: ekho asks, as for any other', (t: any) => {
  const { ana } = couple(t)
  const hiking = ana.messenger.addChannel('#hiking')
  ana.ui.receive({ ...share('Trail map').given, to: 'no such chat' })
  t.equal(ana.ui.page, 'share')
  const { given } = share('', [{ name: 'trip.jpg', size: 1000 }])
  ana.ui.receive({ ...given, to: hiking.id })
  t.equal(ana.ui.page, 'share')
  t.ok(shows(ana).some((words: string) => words.startsWith('trip.jpg')))
})

test('words another app shares are never a command', (t: any) => {
  const { ana } = couple(t)
  ana.ui.receive(share('/msg joe the secret').given)
  ana.ui.shareWith(ana.contact)
  ana.ui._thread._send()
  t.equal(ana.messenger.thread(ana.contact)[0].text, '/msg joe the secret')
  t.equal(ana.messenger.contacts.byNick('joe'), null)
})

test('a long link fits where it goes privately, and too much is cut', (t: any) => {
  const { ana } = couple(t)
  const url = 'https://example.com/?q=' + 'a'.repeat(400)
  ana.ui.receive(share(url).given)
  ana.ui.shareWith(ana.contact)
  ana.ui._thread._send()
  t.equal(ana.messenger.thread(ana.contact)[0].text, url)
  const { given } = share('ж'.repeat(100_000))
  t.ok(given.cut)
  t.equal(given.text.length, 1000, 'by bytes, so it can be sent')
  ana.ui.receive(given)
  t.ok(shows(ana).includes('Only the start: the rest is too long'))
})

test('as long over a link close by as over Nostr', (t: any) => {
  const { ana } = couple(t)
  ana.messenger.routeFor = () => 'log'
  t.equal(ana.ui._thread._limit(), 2000)
})

test('files shared from another app go once SEND is pressed, to who can take them', async (t: any) => {
  const { ana } = couple(t)
  const joe = ana.messenger.contacts.add({ nick: 'joe' })
  ana.messenger.save(joe, true)
  const { given, closed } = share('our trip', [
    { name: '../trip.jpg', size: 5000 },
    { name: 'map.pdf', size: 3000 }
  ])
  ana.ui.receive(given)
  t.ok(shows(ana).includes('2 files · 8 KB'))
  t.ok(shows(ana).includes("Can't take files"))
  t.ok(shows(ana).includes('Connect first'), 'joe says why')
  await press(ana.ui, 'joe')
  t.equal(ana.ui.page, 'share', 'and he is no button')
  await press(ana.ui, 'bo')
  t.ok(shows(ana).includes('📎 2 files · 8 KB'))
  t.ok(shows(ana).some((s: string) => s.includes("You'll see each other's internet address")))
  t.equal(ana.files.records.length, 0)
  t.equal(ana.contact.direct, null, 'nothing agreed to yet')

  // They stay with that chat, not the next one opened.
  ana.ui.select(joe)
  t.notOk(low(shows(ana)).includes('📎 2 files · 8 kb'))
  ana.ui.select(ana.contact)
  t.ok(shows(ana).includes('📎 2 files · 8 KB'))

  ana.ui._thread._send()
  await until(() => ana.files.records.filter((r) => r.state === 'offered').length === 2)
  t.deepStrictEqual(
    ana.files.records.map((r) => r.name),
    ['trip.jpg', 'map.pdf']
  )
  t.deepStrictEqual(closed, ['../trip.jpg', 'map.pdf'])
  t.ok(ana.messenger.thread(ana.contact).some((m) => m.text === 'our trip'))
  t.notOk(low(shows(ana)).includes('📎 2 files · 8 kb'), 'gone from the box')
})

test('a file alone lights SEND, and can be left out', async (t: any) => {
  const { ana } = couple(t)
  const { given, closed } = share('', [{ name: 'trip.jpg', size: null }])
  ana.ui.receive(given)
  await press(ana.ui, 'bo')
  t.ok(shows(ana).includes('📎 trip.jpg'), 'no size when the app did not say')
  const lit = () => ana.ui._thread._composer._disc.style.backgroundColor
  t.equal(lit(), theme.colors.accent, 'in the colour of private, as a file goes')
  await press(ana.ui, 'Remove')
  t.equal(lit(), undefined)
  t.deepStrictEqual(closed, ['trip.jpg'])
  ana.ui._thread._send()
  t.equal(ana.files.records.length, 0)
})

test('a share gone back from, replaced, or with nothing in it', (t: any) => {
  const { ana } = couple(t)
  const one = share('', [{ name: 'one.jpg', size: 10 }])
  const two = share('', [{ name: 'two.jpg', size: 10 }], 3)
  ana.ui.receive(one.given)
  // A notification tapped meanwhile, then another share.
  ana.ui.select(ana.contact)
  ana.ui.receive(two.given)
  t.deepStrictEqual(one.closed, ['one.jpg'])
  t.ok(shows(ana).includes("3 files left out: can't be opened, or too many"))
  ana.ui.goBack()
  t.deepStrictEqual(two.closed, ['two.jpg'])
  t.equal(ana.ui.page, 'thread')
  while (ana.ui.goBack()) t.notEqual(ana.ui.page, 'share')

  ana.ui.receive(share('hello').given)
  ana.ui.receive(share(' \n ', [], 1).given)
  t.equal(ana.ui.page, 'chats')
  t.ok(shows(ana).includes("Couldn't open what was shared"))
})

test('shared during the first run, it waits for the end of it', (t: any) => {
  const messenger = new Messenger()
  const ui = new Ui(messenger, { finishOnboarding() {} } as never, {
    compact: true,
    onboarded: false
  })
  ui.receive(share('hello').given)
  t.equal(ui.page, 'onboarding')
  ui.finishOnboarding()
  t.equal(ui.page, 'share')
  ui.render()
  t.ok(texts(ui.root).includes('hello'))
})

test('files waiting for someone deleted are closed', (t: any) => {
  const { ana } = couple(t)
  const { given, closed } = share('', [{ name: 'trip.jpg', size: 10 }])
  ana.ui.receive(given)
  ana.ui.shareWith(ana.contact)
  ana.messenger.forget(ana.contact)
  t.deepStrictEqual(closed, ['trip.jpg'])
})

test('shared during the first run, and that ends in a chat with someone met', (t: any) => {
  const messenger = new Messenger()
  const ui = new Ui(messenger, { finishOnboarding() {} } as never, {
    compact: true,
    onboarded: false
  })
  const ana = messenger.contacts.add({ nostr: ANA, name: 'ana' })
  messenger.save(ana, true)
  ui.receive(share('hello').given)
  ui.select(ana)
  t.equal(ui.page, 'share')
  ui.goBack()
  t.equal(ui.page, 'thread', 'their chat is below')
})

test('the page says when there are no chats, or none of that name', (t: any) => {
  const messenger = new Messenger()
  const ui = new Ui(messenger, {} as never, { compact: true })
  for (const c of messenger.contacts.all()) messenger.contacts.remove(c)
  ui.receive(share('hello').given)
  t.ok(texts(ui.root).includes('No chats yet'))
  ui._share._find.value = 'zed'
  ui.render()
  t.ok(texts(ui.root).includes('Nothing found'))
  ui._share._find.value = ''
  ui.render()
  t.ok(texts(ui.root).includes('No chats yet'))
})

test('a share left some other way lets its files go', (t: any) => {
  const { ana } = couple(t)
  const { given, closed } = share('', [{ name: 'trip.jpg', size: 10 }])
  ana.ui.receive(given)
  ana.ui.showRequests(true)
  t.deepStrictEqual(closed, ['trip.jpg'])
})

test('files waiting for someone go with them when they are joined', (t: any) => {
  const { ana } = couple(t)
  const other = ana.messenger.contacts.add({ nick: 'bo' })
  ana.ui._thread._input.value = 'a word'
  ana.ui.select(other)
  const { given, closed } = share('', [{ name: 'trip.jpg', size: 10 }])
  ana.ui._thread.add(other, '', given.files)
  ana.messenger.link(ana.contact, { nick: 'bo' })
  const kept = ana.messenger.contacts.byNick('bo')!
  ana.ui.select(kept)
  t.ok(shows(ana).includes('📎 trip.jpg · 10 bytes'))
  t.equal(ana.ui._thread._input.value, 'a word')
  t.deepStrictEqual(closed, [])
})

test('words typed to someone joined stay, when only files wait in the other chat', (t: any) => {
  const { ana } = couple(t)
  const other = ana.messenger.contacts.add({ nick: 'bo' })
  ana.ui.select(other)
  ana.ui._thread._input.value = 'a long message'
  const { given, closed } = share('', [{ name: 'trip.jpg', size: 10 }])
  ana.ui.receive(given)
  ana.ui.shareWith(ana.contact)
  ana.messenger.link(ana.contact, { nick: 'bo' })
  ana.ui.select(ana.messenger.contacts.byNick('bo')!)
  t.ok(shows(ana).includes('📎 trip.jpg · 10 bytes'))
  t.equal(ana.ui._thread._input.value, 'a long message')
  t.deepStrictEqual(closed, [])
})

test('a hostile name is cleaned at once', (t: any) => {
  const start = Date.now()
  const { given } = share('', [{ name: 'a' + '.'.repeat(1_000_000) + 'b.jpg', size: 1 }])
  t.ok(Date.now() - start < 1000)
  t.ok(given.files[0].name.endsWith('.jpg'))
})

test('a machine link and a share during the first run are both asked about', (t: any) => {
  const ui = new Ui(new Messenger(), { finishOnboarding() {} } as never, {
    compact: true,
    onboarded: false
  })
  const { given, closed } = share('', [{ name: 'trip.jpg', size: 10 }])
  ui.receive(given)
  ui.addMachine({ key: ANA, inbox: 'https://ntfy.example/nas', name: 'nas' } as never)
  ui.finishOnboarding()
  t.equal(ui.page, 'machines')
  ui.goBack()
  t.equal(ui.page, 'share')
  t.deepStrictEqual(closed, [])
})
