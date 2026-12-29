import tap from 'bare-tap'
import fs from 'bare-fs'
import os from 'bare-os'
import path from 'bare-path'
import NoiseSecretStream from '@hyperswarm/secret-stream'
import crypto from 'hypercore-crypto'
import b4a from 'b4a'
import native from 'bare-native'
import Attachments from '../lib/attachments.ts'
import { Folder } from '../lib/downloads.ts'
import Files from '../lib/files.ts'
import LinkedPhotos from '../lib/linked-photos.ts'
import Messenger from '../lib/messenger.ts'
import Player from '../lib/player.ts'
import Recorder from '../lib/recorder.ts'
import Voices from '../lib/voices.ts'
import { shapeOf } from '../lib/voice.ts'
import Ui from '../lib/ui/index.ts'
import { setKeepEdge } from '../lib/ui/kit.ts'
import type { Message } from '../lib/types.ts'
import {
  FakeBitchat,
  FakeMic,
  FakeNostr,
  FakeSpeaker,
  press,
  settle,
  sound,
  texts
} from './helpers.ts'

const { test } = tap
const { Window } = native

const ANA = '79be667ef9dcbbac55a06295ce870b07029bfcdb2dce28d959f2815b16f81798'
const BO = 'c6047f9441ed7d6d3045406e95c07cd85c778e4b8cef3ca7abac09b95c709ee5'
const LENA = 'a'.repeat(60) + 'beef'

async function until(done: () => unknown, ms = 20_000) {
  const end = Date.now() + ms
  while (!done()) {
    if (Date.now() > end) throw new Error('never happened')
    await new Promise((resolve) => setTimeout(resolve, 10))
  }
}

let n = 0
// Someone's ekho, which has the other as a contact. `old`: from before voice
// notes.
function person(t: any, key: string, other: string, name: string, { old = false } = {}) {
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
  const root = path.join(os.tmpdir(), 'ekho-notes-' + Date.now() + '-' + n++)
  const voices = old ? null : new Voices(path.join(root, 'voice'))
  let known: Attachments | null = null
  const files = new Files(path.join(root, 'files'), new Folder(path.join(root, 'to')), {
    say: (id, body) => known?.say(id, body) === true,
    voices
  })
  const near = { on: false }
  const attachments = new Attachments(messenger, files, {
    pick: async () => null,
    near: () => near.on,
    voices
  })
  known = attachments
  const ui = new Ui(messenger, {} as never, { compact: true })
  ui.attachments = attachments
  const mic = new FakeMic()
  const speaker = new FakeSpeaker()
  const clock = { now: 1000 }
  const player = new Player(speaker, { every: 5 })
  if (voices !== null) {
    ui.setVoice(player, new Recorder(mic, voices, { now: () => clock.now, every: 5 }))
  }
  const window = new Window(380, 800)
  window.content(ui.root)
  window.show()
  ui.select(contact)
  ui.render()
  t.teardown(async () => {
    ui.recording?.recorder.cancel()
    player.stop()
    window.hide()
    await files.close()
    await settle()
    fs.rmSync(root, { recursive: true, force: true })
  })
  return {
    key,
    nostr,
    messenger,
    contact,
    voices: voices!,
    files,
    attachments,
    near,
    ui,
    mic,
    speaker,
    player,
    clock,
    root
  }
}

type Person = ReturnType<typeof person>

const thread = (p: Person): Message[] => p.messenger.thread(p.contact)
const last = (p: Person): Message => thread(p).at(-1)!
const shows = (p: Person): string[] => {
  p.ui.render()
  return texts(p.ui.root)
}

// What each said over Nostr reaches the other, until neither says more.
function talk(a: Person, b: Person) {
  for (let round = 0; round < 10; round++) {
    const said = [a, b].map((p) => p.nostr.sends.splice(0))
    if (said[0].length + said[1].length === 0) return
    for (const { out } of said[0]) if (out.data) b.nostr.hearData(a.key, out.data)
    for (const { out } of said[1]) if (out.data) a.nostr.hearData(b.key, out.data)
  }
}

function couple(t: any, opts = {}) {
  return { ana: person(t, ANA, BO, 'bo'), bo: person(t, BO, ANA, 'ana', opts) }
}

// Close by, over Bluetooth.
function meet(t: any, a: Person, b: Person) {
  const one = new NoiseSecretStream(true)
  const two = new NoiseSecretStream(false)
  for (const s of [one, two, one.rawStream, two.rawStream]) s.on('error', () => {})
  one.rawStream.pipe(two.rawStream).pipe(one.rawStream)
  t.teardown(() => {
    one.destroy()
    two.destroy()
  })
  a.near.on = b.near.on = true
  a.attachments.link(one, b.key, 'bluetooth')
  b.attachments.link(two, a.key, 'bluetooth')
}

const mic = (p: Person) => p.ui.recording!.mic
const down = (p: Person, x = 5) => mic(p).emit('pointerdown', { x, y: 5, pointerId: 1 })
const move = (p: Person, x: number) => mic(p).emit('pointermove', { x, y: 5, pointerId: 1 })
const up = (p: Person, x = 5) => mic(p).emit('pointerup', { x, y: 5, pointerId: 1 })

// Holds the microphone for as long as it says, and lets go.
async function hold(p: Person, ms = 3000) {
  p.ui.render()
  down(p)
  await until(() => p.mic.file !== null)
  await settle()
  p.clock.now += ms
  // Longer than a tap.
  p.ui.recording!._down -= 1000
  up(p)
}

// A note got from the other, already here.
async function got(p: Person, ms = 2000): Promise<Message> {
  const id = b4a.toString(crypto.randomBytes(16), 'hex')
  const voice = { ms, shape: shapeOf([1]) }
  const record: any = { id, contact: p.contact.id, way: 'in', name: 'x.m4a', size: 9, voice }
  Object.assign(record, { state: 'done', saved: 'x', moved: Date.now(), at: Date.now() })
  p.files.records.push(record)
  // Its line first, as Files has it: a file without one is cleaned up.
  p.messenger.file(p.contact, { id, name: 'x.m4a', size: 9, voice }, { via: 'nostr' } as never)
  const saving = await p.voices.create('x', record)
  await saving.write(sound(ms))
  await saving.commit()
  return last(p)
}

test('voice notes: hold, let go, and it is played on the other phone', async (t: any) => {
  const { ana, bo } = couple(t)
  meet(t, ana, bo)
  t.equal(shows(ana).includes('SEND'), true)
  t.equal(mic(ana).style.display, 'flex', 'in place of SEND, with nothing typed')
  await hold(ana)
  await until(() => thread(ana).length === 1)
  t.equal(last(ana).text, '🎤 voice note · 0:03')
  await until(() => ana.attachments.voice(last(ana)) !== null)

  await until(() => (talk(ana, bo), thread(bo).length === 1))
  t.deepStrictEqual(last(bo).file!.voice, last(ana).file!.voice)
  await until(() => (talk(ana, bo), bo.attachments.voice(last(bo)) !== null))
  t.deepStrictEqual(
    fs.readFileSync(bo.attachments.voice(last(bo))!),
    fs.readFileSync(ana.attachments.voice(last(ana))!),
    'it came without a tap'
  )
  t.notOk(fs.existsSync(path.join(bo.root, 'to')), 'and is not among the downloads')
  await until(() => (talk(ana, bo), last(ana).state === 'delivered'))

  t.notEqual(last(bo).heard, true)
  t.ok(shows(bo).includes('0:03'))
  await press(bo.ui, '0:03')
  t.equal(bo.speaker.played.length, 1)
  t.equal(last(bo).heard, true)
  bo.speaker.ms = 1000
  await until(() => shows(bo).includes('0:01'))
  await press(bo.ui, '1×')
  t.equal(bo.speaker.speed, 1.5)
  await press(bo.ui, '0:01')
  t.equal(bo.player.key, null, 'a tap stops it')
  t.ok(shows(bo).includes('0:01'), 'where it was')
})

test('voice notes: on an ekho from before them, one is a file', async (t: any) => {
  const { ana, bo } = couple(t, { old: true })
  meet(t, ana, bo)
  await hold(ana)
  await until(() => (talk(ana, bo), thread(bo).length === 1))
  t.equal(last(bo).file!.voice, undefined)
  t.ok(/^📎 voice_\d{8}_\d{6}\.m4a/.test(last(bo).text), last(bo).text)
  bo.attachments.get(bo.attachments.of(last(bo))!)
  await until(() => (talk(ana, bo), bo.attachments.of(last(bo))!.state === 'done'))
  t.equal(fs.readdirSync(path.join(bo.root, 'to')).length, 1)
})

test('voice notes: slid away, too short or tapped', async (t: any) => {
  const { ana, bo } = couple(t)
  meet(t, ana, bo)
  ana.ui.render()
  down(ana)
  await until(() => ana.mic.file !== null)
  t.ok(shows(ana).includes('‹ slide to cancel'))
  ana.clock.now += 3000
  move(ana, -100)
  up(ana, -100)
  t.equal(ana.ui.recording!.recorder.state, 'off')
  await settle()
  t.equal(thread(ana).length, 0)

  await hold(ana, 200)
  await until(() => shows(ana).includes('hold it while you talk, or tap it to start'))
  t.equal(thread(ana).length, 0)

  // A tap: it goes on without the finger, until SEND or the bin.
  down(ana)
  up(ana)
  await until(() => ana.mic.file !== null)
  await settle()
  ana.clock.now += 4000
  ana.ui.render()
  t.equal(mic(ana).style.display, 'none')
  await press(ana.ui, 'SEND')
  await until(() => thread(ana).length === 1)
  t.equal(last(ana).file!.voice!.ms, 4000)
  // Another tap on SEND right after is the same one: no draft goes with it.
  ana.ui._thread._input.value = 'a draft'
  await press(ana.ui, 'SEND')
  t.equal(thread(ana).length, 1)
  ana.ui._thread._input.value = ''
  await until(() => !ana.ui.recording!.waits(ana.contact))

  ana.ui.render()
  down(ana)
  up(ana)
  await until(() => ana.mic.file !== null)
  ana.clock.now += 4000
  ana.ui.recording!._discard.emit('pointerdown', { x: 1, y: 1 })
  ana.ui.recording!._discard.emit('pointerup', { x: 1, y: 1 })
  await settle()
  t.equal(ana.ui.recording!.recorder.state, 'off')
  t.equal(thread(ana).length, 1)
  await until(() => fs.readdirSync(ana.voices.dir).length === 1)
})

// Android's own swipe back begins there, and takes the finger with it.
test('voice notes: slid from the edge of the screen, and the finger taken', async (t: any) => {
  const kept: unknown[][] = []
  setKeepEdge((...args) => kept.push(args))
  t.teardown(() => setKeepEdge(() => {}))
  const { ana, bo } = couple(t)
  meet(t, ana, bo)
  ana.ui.render()
  t.deepStrictEqual(kept.at(-1), [mic(ana), 40, 40])

  down(ana)
  await until(() => ana.mic.file !== null)
  mic(ana).emit('pointercancel', { x: -20, y: 5, pointerId: 1 })
  await settle()
  t.equal(ana.ui.recording!.recorder.state, 'recording', 'taken, it goes on')
  t.equal(ana.ui.recording!._discard.style.display, 'flex', 'with a way out')
})

test('voice notes: a chat left with one being recorded keeps it for a yes', async (t: any) => {
  const { ana, bo } = couple(t)
  meet(t, ana, bo)
  const kit = ana.messenger.contacts.add({ nostr: 'ab'.repeat(32), name: 'kit' })
  ana.messenger.save(kit, true)
  down(ana)
  up(ana)
  await until(() => ana.mic.file !== null)
  await settle()
  ana.clock.now += 4000
  ana.ui.select(kit)
  ana.ui.render()
  t.equal(ana.ui.recording!.recorder.state, 'held')
  await until(() => ana.mic.file === null)
  t.equal(ana.ui.recording!.root.style.display, 'none', 'not over another chat')
  down(ana)
  up(ana)
  t.ok(
    shows(ana).some((s) => s.includes("your voice note to bo isn't sent yet")),
    'one at a time'
  )
  ana.ui.select(ana.contact)
  t.ok(shows(ana).includes('not sent yet'))
  await press(ana.ui, 'SEND')
  await until(() => thread(ana).length === 1)
  t.equal(ana.messenger.thread(kit).length, 0)
})

// Tapped, not held: it goes on until SEND.
async function begun(p: Person, ms = 4000) {
  p.ui.render()
  down(p)
  up(p)
  await until(() => p.mic.file !== null)
  await settle()
  p.clock.now += ms
  p.ui.render()
}

test('voice notes: out of reach since it was begun, it waits until what that takes is said', async (t: any) => {
  const { ana, bo } = couple(t)
  meet(t, ana, bo)
  ana.near.on = true
  ana.ui.recordNote(ana.contact)
  await until(() => ana.mic.file !== null)
  await settle()
  ana.clock.now += 4000
  ana.near.on = false
  const said: boolean[] = []
  ana.messenger.on('direct', (_: unknown, on: unknown) => said.push(on as boolean))
  if (ana.contact.direct?.on === true) ana.messenger.setDirect(ana.contact, false)
  said.length = 0
  await press(ana.ui, 'SEND')
  await settle()
  t.equal(thread(ana).length, 0)
  t.equal(ana.ui.recording!.recorder.state, 'held')
  t.deepStrictEqual(said, [], 'nothing was agreed to')
  t.ok(shows(ana).some((s) => s.includes("the other's internet address")))
  await press(ana.ui, 'send voice note')
  await until(() => thread(ana).length === 1)
  t.equal(last(ana).file!.voice!.ms, 4000, 'the one that waited')
  await until(() => said.length > 0)
  t.notOk(ana.ui._thread.menu.open, 'and the page is gone')
  t.deepStrictEqual(said, [true])
})

test('voice notes: one that could not be sent is still there', async (t: any) => {
  const { ana, bo } = couple(t)
  meet(t, ana, bo)
  await begun(ana)
  const { offer } = ana.attachments
  ana.attachments.offer = () => Promise.reject(new Error('NO_SPACE'))
  await press(ana.ui, 'SEND')
  await until(() => shows(ana).includes('not enough space here to send that'))
  t.equal(ana.ui.recording!.recorder.state, 'held')
  t.ok(shows(ana).includes('not sent yet'))
  ana.attachments.offer = offer
  await until(() => !ana.ui.recording!._sending)
  await press(ana.ui, 'SEND')
  await until(() => thread(ana).length === 1)
  t.equal(last(ana).file!.voice!.ms, 4000)
})

test('voice notes: whoever it was for joined into someone, or gone', async (t: any) => {
  const { ana, bo } = couple(t)
  meet(t, ana, bo)
  const kit = ana.messenger.contacts.add({ nostr: 'ab'.repeat(32), name: 'kit' })
  ana.messenger.save(kit, true)
  await begun(ana)
  ana.ui.select(kit)
  ana.ui.render()
  t.equal(ana.ui.recording!.recorder.state, 'held')
  ana.messenger.emit('merged', ana.contact.id, kit.id)
  t.equal(ana.ui.recording!.on(kit), true, 'it goes with them')
  ana.messenger.emit('forgotten', kit.id)
  t.equal(ana.ui.recording!.recorder.state, 'off')
  await until(() => fs.readdirSync(ana.voices.dir).length === 0)
})

test('voice notes: whoever it was for gone while it goes, the next can be recorded', async (t: any) => {
  const { ana, bo } = couple(t)
  meet(t, ana, bo)
  const kit = ana.messenger.contacts.add({ nostr: 'ab'.repeat(32), name: 'kit' })
  ana.messenger.save(kit, true)
  await begun(ana)
  ana.attachments.offer = async () => {
    ana.messenger.forget(ana.contact)
    throw new Error('NOBODY')
  }
  await press(ana.ui, 'SEND')
  await until(() => !ana.ui.recording!._sending)
  t.equal(ana.ui.recording!.recorder.state, 'off')
  await until(() => fs.readdirSync(ana.voices.dir).length === 0)
  ana.ui.select(kit)
  await begun(ana)
  t.equal(ana.ui.recording!.on(kit), true)
})

test('voice notes: nothing plays while one is recorded', async (t: any) => {
  const { ana, bo } = couple(t)
  meet(t, ana, bo)
  await hold(ana)
  await until(() => thread(ana).length === 1)
  await until(() => ana.attachments.voice(last(ana)) !== null)
  await begun(ana)
  await press(ana.ui, '0:03')
  t.equal(ana.speaker.played.length, 0)
  t.ok(shows(ana).includes('finish recording first'))
})

test('voice notes: seen but not arrived, it says what became of it', async (t: any) => {
  const { ana, bo } = couple(t)
  meet(t, ana, bo)
  await hold(ana)
  await until(() => thread(ana).length === 1)
  last(ana).read = true
  t.notOk(shows(ana).includes('read'))
  await until(() => (talk(ana, bo), last(ana).state === 'delivered'))
  t.ok(shows(ana).includes('read'))
})

test('voice notes: what it takes is said before anything is recorded', async (t: any) => {
  const { ana } = couple(t)
  ana.ui.render()
  t.equal(mic(ana).style.display, 'flex')
  down(ana)
  t.equal(ana.mic.files.length, 0)
  up(ana)
  t.ok(
    shows(ana).some((s) => s.includes("you'll each see the other's internet address")),
    'it takes connecting directly'
  )
  await press(ana.ui, 'start recording')
  await until(() => ana.mic.file !== null)

  const one = couple(t).ana
  one.messenger.save(one.contact, false)
  one.ui.render()
  t.equal(mic(one).style.display, 'none', 'no microphone where a note cannot go')
  one.ui._thread._toggleMenu()
  await press(one.ui, 'record a voice note')
  t.equal(one.mic.files.length, 0, 'and its line says why')
})

test('voice notes: the microphone is asked for the first time, and not before', async (t: any) => {
  const { ana, bo } = couple(t)
  meet(t, ana, bo)
  ana.mic.granted = false
  ana.ui.render()
  t.equal(ana.mic.asked, 0)
  down(ana)
  up(ana)
  await until(() => shows(ana).some((s) => s.includes("isn't allowed to use the microphone")))
  ana.mic.allows = true
  down(ana)
  up(ana)
  await until(() => shows(ana).some((s) => s.startsWith('hold the microphone while you talk')))
  t.equal(ana.mic.files.length, 0)
  t.equal(ana.mic.asked, 2)
})

test('voice notes: with something typed, SEND sends that', async (t: any) => {
  const { ana, bo } = couple(t)
  meet(t, ana, bo)
  const { input } = ana.ui._thread._composer
  input.value = 'hi'
  input.emit('change', 'hi')
  ana.ui.render()
  t.equal(mic(ana).style.display, 'none')
  input.value = ''
  input.emit('change', '')
  ana.ui.render()
  t.equal(mic(ana).style.display, 'flex')
})

test('voice notes: one after another, as long as nothing is said in between', async (t: any) => {
  const { bo } = couple(t)
  const one = await got(bo)
  const two = await got(bo)
  bo.messenger.send(bo.contact, 'words')
  const three = await got(bo)
  bo.ui.render()
  bo.ui.voices!.toggle(one)
  await settle()
  bo.speaker.emit('end')
  t.equal(bo.player.key, 'in-' + two.file!.id)
  await settle()
  bo.speaker.emit('end')
  t.equal(bo.player.key, null)
  t.notEqual(three.heard, true)

  bo.ui.voices!.toggle(three)
  await settle()
  bo.messenger.forget(bo.contact)
  t.equal(bo.player.key, null, 'one deleted is not heard to its end')
  await until(() => fs.readdirSync(bo.voices.dir).length === 0)
})

test('voice notes: from someone who takes a yes to connect with, one waits for it', async (t: any) => {
  const { ana, bo } = couple(t)
  meet(t, ana, bo)
  bo.near.on = false
  await hold(ana)
  await until(() => (talk(ana, bo), thread(bo).length === 1))
  await settle()
  t.equal(bo.attachments.of(last(bo))!.state, 'offered')
  t.ok(shows(bo).includes('download'))
})

test('voice notes: so many come by themselves, until some are played', async (t: any) => {
  const { ana, bo } = couple(t)
  bo.near.on = true
  const notes = []
  for (let i = 0; i < 20; i++) notes.push(await got(bo))
  meet(t, ana, bo)
  await hold(ana)
  await until(() => (talk(ana, bo), thread(bo).length === 21))
  await settle()
  t.equal(bo.attachments.of(last(bo))!.state, 'offered')
  bo.ui.voices!.toggle(last(bo))
  await until(() => (talk(ana, bo), bo.speaker.played.length === 1))
  t.equal(bo.player.key, 'in-' + last(bo).file!.id, 'played once it came, as it was asked for')
})

test('voice notes: from and to Bitchat', async (t: any) => {
  const { ana } = couple(t)
  const near = new FakeBitchat()
  ana.messenger.setBitchat(near as never)
  near.near.add(LENA)
  const file = { name: 'voice_1.m4a', type: 'audio/mp4', data: sound(9000) }
  near.tell(LENA, '', { name: 'lena', file })
  const [lena] = ana.messenger.requests()
  const [msg] = ana.messenger.thread(lena)
  t.equal(msg.text, '🎤 voice note · 0:09')
  t.equal(ana.attachments.voice(msg), null, 'from a stranger nothing is saved by itself')
  ana.ui.select(lena)
  ana.ui.render()
  ana.ui.voices!.toggle(msg)
  await until(() => ana.speaker.played.length === 1)
  t.deepStrictEqual(fs.readFileSync(ana.speaker.played[0][0]), b4a.from(file.data))

  t.equal(ana.attachments.longest(lena), 36_723)
  await hold(ana)
  await until(() => near.sends.length === 1)
  const { out } = near.sends[0]
  t.ok(/^voice_\d{8}_\d{6}\.m4a$/.test(out.file.name))
  t.equal(out.file.type, 'audio/mp4')
  t.equal(ana.messenger.thread(lena).at(-1)!.text, '🎤 voice note · 0:03')

  near.tell(LENA, '', { file: { name: 'song.m4a', type: 'audio/mp4', data: b4a.from('no') } })
  t.equal(ana.messenger.thread(lena).at(-1)!.file!.voice, undefined, 'not one that says nothing')
})

test('voice notes: on a linked device, one comes from the phone as it is played', async (t: any) => {
  const phone = person(t, BO, ANA, 'ana')
  const mac = person(t, BO, ANA, 'ana')
  const msg = await got(phone)
  const other = await got(phone)
  mac.messenger.adopt(JSON.parse(JSON.stringify(phone.messenger.toJSON())))
  const one = new NoiseSecretStream(true)
  const two = new NoiseSecretStream(false)
  for (const s of [one, two, one.rawStream, two.rawStream]) s.on('error', () => {})
  one.rawStream.pipe(two.rawStream).pipe(one.rawStream)
  t.teardown(() => (one.destroy(), two.destroy()))
  const errors: Error[] = []
  for (const [of, conn] of [
    [phone, one],
    [mac, two]
  ] as [Person, any][]) {
    for (const voices of [false, true]) {
      const lent = new LinkedPhotos(of.attachments, (err) => errors.push(err), { voices })
      if (of === phone) lent.answer(conn, () => true)
      else lent.ask(conn)
    }
  }
  const [contact] = mac.messenger.contacts.all()
  const [shown] = mac.messenger.thread(contact)
  mac.ui.select(contact)
  mac.ui.render()
  await settle()
  t.equal(mac.attachments.voice(shown), null, 'not before')
  mac.ui.voices!.toggle(shown)
  await until(() => mac.speaker.played.length === 1)
  t.deepStrictEqual(
    fs.readFileSync(mac.speaker.played[0][0]),
    fs.readFileSync(phone.attachments.voice(msg)!)
  )
  await phone.voices.clear(['in-' + other.file!.id])
  const [, gone] = mac.messenger.thread(contact)
  mac.ui.voices!.toggle(gone)
  await settle()
  await until(() => !mac.attachments.fetch(gone))
  t.deepStrictEqual(errors, [])
})
