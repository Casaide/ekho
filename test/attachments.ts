import tap from 'bare-tap'
import fs from 'bare-fs'
import os from 'bare-os'
import path from 'bare-path'
import EventEmitter from 'bare-events'
import crypto from 'hypercore-crypto'
import Attachments from '../lib/attachments.ts'
import Agreements, { standing } from '../lib/agreements.ts'
import Files, { TYPE } from '../lib/files.ts'
import { Folder } from '../lib/downloads.ts'
import Messenger from '../lib/messenger.ts'
import Ui from '../lib/ui/index.ts'
import { size } from '../lib/sizes.ts'
import { shared } from '../lib/shared.ts'
import type { Contact } from '../lib/types.ts'
import { FakeNostr, press, texts } from './helpers.ts'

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
  const pick = async () => {
    const bytes = picks.shift()!
    if (bytes === null) return null
    const chunks = (async function* () {
      yield bytes
    })()
    return { name: 'trip.jpg', size: bytes.byteLength, chunks, close: () => {} }
  }
  const opened: string[] = []
  known = new Attachments(messenger, files, { pick, open: (ref) => opened.push(ref) })
  const ui = new Ui(messenger, {} as never, { compact: true })
  ui.attachments = known
  ui.select(contact)
  ui.render()
  t.teardown(async () => {
    await files.close()
    fs.rmSync(root, { recursive: true, force: true })
  })
  return {
    key,
    nostr,
    messenger,
    contact,
    files,
    attachments: known,
    picks,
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
  await press(ana.ui, 'send a file')
  t.ok(
    shows(ana).some((s: string) => s.includes("you'll each see the other's internet address")),
    'said before anything is picked'
  )
  await press(ana.ui, 'choose a file')
  // Packing takes as long as the machine needs.
  await until(() => ana.files.records[0]?.state === 'offered')
  t.ok(shows(ana).includes('waiting for bo to say yes'))
  t.ok(shows(ana).includes('3.4 MB'))

  talk(ana, bo)
  t.equal(bo.messenger.unread(bo.contact), 0, 'the chat is open')
  t.equal(bo.messenger.thread(bo.contact)[0].text, '📎 trip.jpg · 3.4 MB')
  t.equal(standing(bo.contact), 'asks')
  t.notOk(shows(bo).includes('ana wants to connect directly'), 'one question, not two')
  t.ok(shows(bo).some((s: string) => s.includes("you'll each see the other's internet address")))
  await press(bo.ui, 'get it')
  t.equal(standing(bo.contact), 'both')
  talk(ana, bo)
  t.equal(standing(ana.contact), 'both')
  t.equal(ana.files.records[0].state, 'wanted')
  t.deepStrictEqual(ana.files.waiting(), [ana.contact.id], 'worth connecting for')
  t.equal(ana.agreements.people().length, 1)
  t.ok(shows(bo).includes('goes on when you both have ekho open'))

  await press(bo.ui, 'stop')
  talk(ana, bo)
  t.ok(shows(ana).includes('stopped'), 'they had said yes')
  t.ok(shows(bo).includes('stopped'))
})

test('nothing picked, an empty file and nobody to send to', async (t: any) => {
  const { ana } = couple(t)
  ana.picks.push(null, new Uint8Array(0))
  t.equal(await ana.attachments.send(ana.contact), false)
  t.equal(ana.contact.direct, null, 'nothing agreed to for a file never picked')
  ana.ui.sendFile(ana.contact)
  await settle()
  t.ok(shows(ana).includes("that file is empty, so there's nothing to send"))
  t.equal(ana.messenger.thread(ana.contact).length, 0)

  const { attachments, messenger } = ana
  t.equal(attachments.why(ana.contact), null)
  const stranger = messenger.contacts.add({ nick: 'joe' })
  t.equal(attachments.why(stranger), 'only to people in your contacts')
  messenger.save(stranger, true)
  t.equal(attachments.why(stranger), 'connect with them on ekho first')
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
  ana.attachments.link(conn, EVE, 'ble')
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
  t.ok(shows(ana).includes('only the start of it: the rest is too long for a message'))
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
  t.ok(shows(ana).includes("// can't take files"))
  t.ok(shows(ana).includes('connect with them on ekho first'), 'joe says why')
  await press(ana.ui, 'joe')
  t.equal(ana.ui.page, 'share', 'and he is no button')
  await press(ana.ui, 'bo')
  t.ok(shows(ana).includes('📎 2 files · 8 KB'))
  t.ok(shows(ana).some((s: string) => s.includes("you'll each see the other's internet address")))
  t.equal(ana.files.records.length, 0)
  t.equal(ana.contact.direct, null, 'nothing agreed to yet')

  // They stay with that chat, not the next one opened.
  ana.ui.select(joe)
  t.notOk(shows(ana).includes('📎 2 files · 8 KB'))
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
  t.notOk(shows(ana).includes('📎 2 files · 8 KB'), 'gone from the box')
})

test('a file alone lights SEND, and can be left out', async (t: any) => {
  const { ana } = couple(t)
  const { given, closed } = share('', [{ name: 'trip.jpg', size: null }])
  ana.ui.receive(given)
  await press(ana.ui, 'bo')
  t.ok(shows(ana).includes('📎 trip.jpg'), 'no size when the app did not say')
  t.ok(ana.ui._thread._composer._ready)
  await press(ana.ui, 'remove')
  t.notOk(ana.ui._thread._composer._ready)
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
  t.ok(shows(ana).includes("couldn't open what was shared"))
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
  t.ok(texts(ui.root).includes('no chats yet'))
  ui._share._find.value = 'zed'
  ui.render()
  t.ok(texts(ui.root).includes('nothing found'))
  ui._share._find.value = ''
  ui.render()
  t.ok(texts(ui.root).includes('no chats yet'))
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

test('adding a machine goes back to a share that waits for a chat', async (t: any) => {
  const ui = new Ui(new Messenger(), {} as never, { compact: true })
  const { given, closed } = share('', [{ name: 'trip.jpg', size: 10 }])
  ui.receive(given)
  ui.addMachine({ key: ANA, inbox: 'https://ntfy.example/nas', name: 'nas' } as never)
  await press(ui, 'add')
  t.equal(ui.page, 'share')
  t.equal(ui.messenger.contacts.all().filter((c: any) => c.machine).length, 1)
  t.deepStrictEqual(closed, [])
})
