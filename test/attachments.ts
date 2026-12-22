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
