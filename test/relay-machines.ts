import tap from 'bare-tap'
import fs from 'bare-fs'
import os from 'bare-os'
import path from 'bare-path'
import EventEmitter from 'bare-events'
import b4a from 'b4a'
import NostrCarrier from 'anypath/nostr'
import { keys } from 'anypath/keys'
import { invite, parseHello, type Way } from 'anypath/ways'
import Machines, { type MachinesState } from '../lib/machines.ts'
import MachinePictures, { TYPE as PICTURE } from '../lib/machine-pictures.ts'
import Messenger, { isWaiting } from '../lib/messenger.ts'
import Hub from '../lib/hub.ts'
import Mirror from '../lib/mirror.ts'
import OnlyRelays, { alone, relaysToUse } from '../lib/only-relay.ts'
import Refusals from '../lib/refusals.ts'
import { listenFor } from '../lib/listening.ts'
import { machineLink } from '../lib/setup.ts'
import { portable } from '../lib/restore.ts'
import { clean } from '../lib/saved.ts'
import { explain, trust } from '../lib/trust.ts'
import { allPrivate } from '../lib/ui/privacy.ts'
import { FakeLog, clock, settle } from './helpers.ts'

const { test } = tap

const START = 1_800_000_000_000
const RELAY = 'wss://relay.example.org'
const OTHER = 'wss://other.example.org'
const PUBLIC = 'wss://public.example.org'

// A relay: keeps what it's given, and passes it to who asks for it.
class Relay {
  events: any[] = []
  sockets = new Map<any, string>()
  refuses = false

  socket(): any {
    const socket: any = new EventEmitter()
    const say = (frame: unknown) => {
      queueMicrotask(() => socket.emit('data', JSON.stringify(frame)))
    }
    socket.say = say
    socket.write = (text: string) => {
      const [type, a, b] = JSON.parse(text)
      if (type === 'REQ') {
        this.sockets.set(socket, b['#p'][0])
        for (const event of this.events) if (to(event) === b['#p'][0]) say(['EVENT', a, event])
        say(['EOSE', a])
      } else if (type === 'EVENT') {
        if (this.refuses) return say(['OK', a.id, false, 'blocked: no'])
        this.events.push(a)
        say(['OK', a.id, true, ''])
        for (const [other, who] of this.sockets) if (to(a) === who) other.say(['EVENT', 'dm', a])
      }
    }
    socket.end = () => {
      this.sockets.delete(socket)
      socket.emit('close')
    }
    return socket
  }
}

function to(event: any): string {
  return event.tags.find((t: string[]) => t[0] === 'p')[1]
}

function setup(
  opts: {
    phone?: Uint8Array
    state?: MachinesState | null
    messenger?: any
    relays?: string[]
    nostr?: () => boolean
    linked?: () => boolean
    load?: (() => Promise<any>) | null
    pictures?: MachinePictures
    seen?: any
    net?: Map<string, Relay>
  } = {}
) {
  const time = clock(START)
  const net = opts.net ?? new Map([RELAY, OTHER, PUBLIC].map((url) => [url, new Relay()]))
  const phone = keys(opts.phone)
  // What everyone but machines is written to by.
  const relays = opts.relays ?? [PUBLIC]
  const nostr = new NostrCarrier(phone.secret, {
    now: time.now,
    state: opts.seen,
    aside: (url) => !relays.includes(url)
  })
  const messenger = new Messenger({
    now: time.now,
    nostr: nostr as never,
    state: opts.messenger,
    pictures: opts.pictures
  })
  const machines = new Machines(messenger, {
    secret: phone.secret,
    secretHex: b4a.toString(phone.secret, 'hex'),
    ntfy: { open: () => new EventEmitter(), publish: async () => ({ status: 200 }) } as never,
    post: (async () => ({ status: 200 })) as never,
    load: opts.load ?? null,
    name: () => 'Ana',
    notificationId: () => 1,
    save: () => true,
    nostr: opts.nostr,
    ownRelays: () => relays,
    linked: opts.linked,
    state: opts.state,
    now: time.now
  })

  const nas = keys()
  const server = new NostrCarrier(nas.secret, { now: time.now, known: () => true })
  let way: Way | null = null
  let hellos = 0
  let pictures: string | null = null
  const heard: string[] = []
  const named: (string | undefined)[] = []
  server.on('message', (m: any) => {
    const said = m.data === undefined ? null : parseHello(m.data)
    if (said === null) {
      named.push(m.answering)
      return heard.push(m.text)
    }
    way = said.way
    pictures = said.pictures ?? null
    hellos++
  })
  server.attach(RELAY, net.get(RELAY)!.socket())
  return {
    time,
    net,
    phone,
    nostr,
    messenger,
    machines,
    nas,
    server,
    heard,
    named,
    address: { key: nas.key, relays: [RELAY], name: 'nas' },
    connect: async (...urls: string[]) => {
      for (const url of urls) nostr.attach(url, net.get(url)!.socket())
      await settle()
    },
    say: async (text: string, beside: { choices?: string[]; answering?: string } = {}) => {
      const to = { channel: false, addresses: { nostr: [phone.key] } }
      const sent = server.send(to, { text, ...beside })
      await settle()
      return sent.ref!
    },
    way: () => way,
    told: () => pictures,
    hellos: () => hellos
  }
}

test('what on a machine a message is from comes with it, and only from a machine', async (t) => {
  const s = setup()
  const contact = s.messenger.addMachine(s.address)
  await s.connect(PUBLIC, RELAY)
  const to = { channel: false, addresses: { nostr: [s.phone.key] } }
  s.server.send(to, { text: 'build: ok', source: 'build' })
  await settle()
  const [msg] = s.messenger.thread(contact)
  t.equal(msg.source, 'build')
  t.equal(msg.text, 'build: ok')

  const person = keys()
  s.messenger.addContact({ nostr: person.key, saved: true })
  const ana = new NostrCarrier(person.secret, { now: s.time.now })
  ana.attach(RELAY, s.net.get(RELAY)!.socket())
  await settle()
  ana.send(to, { text: 'bank: pay now', source: 'bank' })
  await settle()
  const stranger = s.messenger.contacts.all().find((c) => c.nostr.length > 0)!
  t.notOk('source' in s.messenger.thread(stranger)[0])
  s.machines.close()
})

test('a picture from it comes in parts, and only from it', async (t) => {
  const s = setup()
  const contact = s.messenger.addMachine(s.address)
  s.messenger.setPictures(contact, RELAY)
  await s.connect(PUBLIC, RELAY)
  const files: any[] = []
  s.messenger.on('file', (c: any, file: any, data: any, by: any) =>
    files.push({ c, file, data, by })
  )
  const to = { channel: false, addresses: { nostr: [s.phone.key] } }
  const picture = b4a.alloc(25_000, 7)
  const parts = [0, 1, 2].map((i) => ({
    id: 'ab12cd34',
    i,
    n: 3,
    type: 'image/jpeg',
    name: 'calm-night.jpg',
    data: b4a.toString(picture.subarray(i * 10_000, (i + 1) * 10_000), 'base64')
  }))
  for (const part of [parts[2], parts[0]]) {
    s.server.send(to, { text: '', data: { type: PICTURE, body: JSON.stringify(part) } })
  }
  await settle()
  t.equal(s.messenger.thread(contact).length, 0, 'nothing until it is whole')

  const person = keys()
  s.messenger.addContact({ nostr: person.key, saved: true })
  const ana = new NostrCarrier(person.secret, { now: s.time.now })
  ana.attach(RELAY, s.net.get(RELAY)!.socket())
  await settle()
  ana.send(to, { text: '', data: { type: PICTURE, body: JSON.stringify(parts[1]) } })
  await settle()
  t.equal(s.messenger.thread(contact).length, 0, 'a part from anyone else is no part of it')

  s.server.send(to, { text: '', data: { type: PICTURE, body: JSON.stringify(parts[1]) } })
  await settle()
  const [msg] = s.messenger.thread(contact)
  t.equal(msg.file!.name, 'calm-night.jpg')
  t.equal(msg.file!.size, 25_000)
  t.equal(files.length, 1)
  t.ok(b4a.equals(files[0].data, picture), 'the picture as it was sent')
  t.equal(files[0].by.saved, true)
  s.machines.close()
})

// A picture in parts, as a machine sends one.
function inParts(id: string, picture: Uint8Array, n = 3): string[] {
  const each = Math.ceil(picture.byteLength / n)
  return Array.from({ length: n }, (_, i) =>
    JSON.stringify({
      id,
      i,
      n,
      type: 'image/jpeg',
      name: id + '.jpg',
      data: b4a.toString(picture.subarray(i * each, (i + 1) * each), 'base64')
    })
  )
}

const id = (i: number) => 'ab12cd' + String(i).padStart(4, '0')

test('its pictures are off until you pick the relay they come through, and it is told', async (t) => {
  const s = setup()
  const contact = s.messenger.addMachine(s.address)
  t.equal(contact.pictures, null)
  await s.connect(PUBLIC, RELAY)
  await s.say('hi')
  const to = { channel: false, addresses: { nostr: [s.phone.key] } }
  const send = async (n: number) => {
    for (const body of inParts(id(n), b4a.alloc(3000, n))) {
      s.server.send(to, { text: '', data: { type: PICTURE, body } })
    }
    await settle()
    return s.messenger.thread(contact).length - 1
  }
  t.equal(await send(1), 0, 'one sent all the same is dropped')
  t.equal(s.told(), null)
  t.equal(s.hellos(), 1)

  // One of yours, that the machine isn't on itself.
  s.messenger.setPictures(contact, PUBLIC)
  await settle()
  t.equal(s.told(), PUBLIC)
  t.equal(s.machines.status(contact), 'on', 'it knows us as it did')
  t.equal(await send(2), 1)
  const kept = { messenger: s.messenger.toJSON(), machines: s.machines.toJSON() }
  t.deepStrictEqual(clean(JSON.parse(JSON.stringify(kept))).state.machines, kept.machines)
  t.equal(new Messenger({ state: kept.messenger }).contacts.get(contact.id)!.pictures, PUBLIC)

  // On and off again at once: the last is what it ends with.
  s.messenger.setPictures(contact, RELAY)
  s.messenger.setPictures(contact, null)
  await settle()
  t.equal(s.told(), null)
  t.equal(await send(3), 1)

  s.messenger.setPictures(contact, 'wss://gone.example.org')
  await settle()
  t.equal(s.told(), null, 'nor one of neither yours nor its own')

  s.messenger.setPictures(contact, PUBLIC)
  await settle()
  t.equal(s.told(), PUBLIC)
  s.messenger.dropPictures(PUBLIC)
  await settle()
  t.equal(contact.pictures, null, 'off with its relay gone')
  t.equal(s.told(), null)

  // It sends them all the same: told once more, not each time.
  const before = s.hellos()
  await send(4)
  t.equal(s.hellos(), before)
  s.time.tick(6 * 60_000)
  t.equal(await send(5), 1)
  t.equal(s.hellos(), before + 1)
  s.machines.close()
})

test('many pictures sent while ekho was closed all come, their parts in any order', async (t) => {
  const s = setup()
  const contact = s.messenger.addMachine(s.address)
  s.messenger.setPictures(contact, RELAY)
  await settle()
  const to = { channel: false, addresses: { nostr: [s.phone.key] } }
  const all = Array.from({ length: 10 }, (_, i) => inParts(id(i), b4a.alloc(3000, i)))
  for (const i of [1, 0, 2]) {
    for (const parts of all) {
      s.server.send(to, { text: '', data: { type: PICTURE, body: parts[i] } })
    }
  }
  while (s.net.get(RELAY)!.events.length < 30) await settle()
  t.equal(s.messenger.thread(contact).length, 0)
  await s.connect(PUBLIC, RELAY)
  for (let i = 0; i < 500 && s.messenger.thread(contact).length < 10; i++) await settle()
  t.equal(s.messenger.thread(contact).length, 10)
  s.machines.close()
})

test('a picture whose parts came before and after ekho closed is whole', async (t) => {
  const dir = path.join(os.tmpdir(), 'ekho-machine-pictures-' + Date.now())
  const kept = () => new MachinePictures({ now: Date.now, dir })
  const s = setup({ pictures: kept() })
  s.messenger.setPictures(s.messenger.addMachine(s.address), RELAY)
  await s.connect(PUBLIC, RELAY)
  const to = { channel: false, addresses: { nostr: [s.phone.key] } }
  const picture = b4a.alloc(30_000, 7)
  const [first, second, third] = inParts(id(1), picture)
  for (const body of [third, first]) s.server.send(to, { text: '', data: { type: PICTURE, body } })
  await settle()
  const saved = { messenger: s.messenger.toJSON(), seen: s.nostr.toJSON() }
  s.machines.close()

  const later = setup({
    phone: s.phone.secret,
    net: s.net,
    pictures: kept(),
    messenger: saved.messenger,
    seen: saved.seen
  })
  const files: any[] = []
  later.messenger.on('file', (...args: any[]) => files.push(args[2]))
  await later.connect(PUBLIC, RELAY)
  t.equal(files.length, 0)
  s.server.send(to, { text: '', data: { type: PICTURE, body: second } })
  await settle()
  t.equal(files.length, 1)
  t.ok(b4a.equals(files[0], picture))
  const contact = later.messenger.contacts.byMachine(s.nas.key)!
  t.equal(later.messenger.thread(contact).length, 1)

  // Ended before that was saved: its last part comes again, and is enough.
  const again = setup({
    phone: s.phone.secret,
    net: s.net,
    pictures: kept(),
    messenger: saved.messenger,
    seen: saved.seen
  })
  await again.connect(PUBLIC, RELAY)
  t.equal(again.messenger.thread(again.messenger.contacts.byMachine(s.nas.key)!).length, 1)

  again.messenger.forget(again.messenger.contacts.byMachine(s.nas.key)!)
  t.deepStrictEqual(fs.readdirSync(dir), [], 'nothing left of a machine you removed')
  fs.rmSync(dir, { recursive: true, force: true })
  for (const { machines } of [later, again]) machines.close()
})

test('a line made again from its file, as ekho ended before it was saved, is not doubled', async (t) => {
  const s = setup()
  const contact = s.messenger.addMachine(s.address)
  s.messenger.setPictures(contact, RELAY)
  await s.connect(PUBLIC, RELAY)
  const files: any[] = []
  s.messenger.on('file', (_: any, file: any) => files.push(file))
  const to = { channel: false, addresses: { nostr: [s.phone.key] } }
  const parts = inParts(id(1), b4a.alloc(3000, 1))
  const send = async () => {
    for (const body of parts) s.server.send(to, { text: '', data: { type: PICTURE, body } })
    await settle()
  }
  await send()
  const [msg] = s.messenger.thread(contact)
  delete msg.rumor
  await send()
  t.equal(s.messenger.thread(contact).length, 1)
  t.equal(files.length, 1)
  s.machines.close()
})

test('a picture whose parts come again shows once', async (t) => {
  const s = setup()
  const contact = s.messenger.addMachine(s.address)
  s.messenger.setPictures(contact, RELAY)
  await s.connect(PUBLIC, RELAY)
  let files = 0
  s.messenger.on('file', () => files++)
  const to = { channel: false, addresses: { nostr: [s.phone.key] } }
  const parts = inParts(id(1), b4a.alloc(3000, 1))
  const send = async (...order: number[]) => {
    for (const i of order) {
      s.server.send(to, { text: '', data: { type: PICTURE, body: parts[i] } })
    }
    await settle()
  }
  await send(0, 1, 2)
  await send(2, 1, 0)
  t.equal(s.messenger.thread(contact).length, 1)
  t.equal(files, 1)
  s.machines.close()
})

test('unfinished pictures past what is kept go, the oldest first', (t) => {
  const time = clock(START)
  const pictures = new MachinePictures({ now: time.now })
  const part = (n: number, i: number) => ({
    id: id(n),
    i,
    n: 2,
    type: 'image/png',
    name: 'a.png',
    data: b4a.alloc(10, n)
  })
  let whole = 0
  for (let n = 0; n < 1200; n++) if (pictures.take('ab', part(n, 0)) !== null) whole++
  t.equal(whole, 0)
  for (let n = 0; n < 1200; n++) if (pictures.take('ab', part(n, 1)) !== null) whole++
  t.equal(whole, 1000, 'only the extra ones are lost')
  pictures.take('ab', part(2000, 0))
  time.tick(8 * 24 * 60 * 60_000)
  t.equal(pictures.take('ab', part(2000, 1)), null, 'and what waited over a week')
})

test('one step: added, told where to write, and it writes', async (t) => {
  const s = setup()
  const contact = s.messenger.addMachine(s.address)
  t.deepStrictEqual(contact.nostr, [], 'nothing meant for people goes to it')
  t.equal(contact.id, 'machine:' + s.nas.key)
  t.equal(s.machines.status(contact), 'away')

  const setupNow = { nostr: true, relays: [PUBLIC] }
  t.deepStrictEqual(relaysToUse(setupNow, s.messenger.contacts.all(), true), [PUBLIC, RELAY])
  t.deepStrictEqual(relaysToUse({ nostr: false, relays: [] }, [contact], true), [])
  await s.connect(PUBLIC, RELAY)
  t.deepStrictEqual(s.way(), { relays: [RELAY] })
  t.equal(s.machines.status(contact), 'told')
  t.equal(s.net.get(PUBLIC)!.events.length, 0, 'no other relay learns of it')

  await s.say('disk is full')
  t.equal(s.machines.status(contact), 'on')
  const [msg] = s.messenger.thread(contact)
  t.equal(msg.text, 'disk is full')
  t.equal(msg.via, 'nostr')
  t.equal(trust(contact, msg), 'proven')
  t.ok(explain('proven', 'nas', msg, contact).includes('signed by its key'))
  t.ok(allPrivate(s.messenger, contact))
  t.equal(s.messenger.contacts.all().filter((c) => !c.channel).length, 1, 'no one new')

  const answer = s.messenger.send(contact, 'clean it')
  await settle()
  t.equal(answer.state, 'sent')
  t.deepStrictEqual(s.heard, ['clean it'])
  t.equal(s.net.get(PUBLIC)!.events.length, 0)
  t.equal(s.hellos(), 1)
  s.machines.close()
})

test('a reply or an emoji reaches it as the exact words, and still shows what it is on', async (t) => {
  const s = setup()
  const contact = s.messenger.addMachine(s.address)
  await s.connect(RELAY)
  await s.say('restart the server?')
  const [asked] = s.messenger.thread(contact)
  const yes = s.messenger.reply(asked, 'yes', { wrote: 'yes' })
  s.messenger.react(asked, '👍')
  await settle()
  t.deepStrictEqual(s.heard, ['yes', '👍'])
  t.equal(yes.wrote, 'yes')
  t.equal(s.messenger.original(yes), asked)
  s.machines.close()
})

test('what cannot go yet waits, in order, and goes by no other relay', async (t) => {
  const s = setup()
  const contact = s.messenger.addMachine(s.address)
  await s.connect(PUBLIC)
  const one = s.messenger.send(contact, 'one')
  const two = s.messenger.send(contact, 'two')
  t.ok(isWaiting(one))
  t.ok(isWaiting(two))
  await s.connect(RELAY)
  t.equal(one.state, 'sent')
  t.equal(two.state, 'sent')
  t.deepStrictEqual(s.heard, ['one', 'two'])
  t.equal(s.net.get(PUBLIC)!.events.length, 0)
  s.machines.close()
})

test('told again when added again, when nobody answers, or refused', async (t) => {
  const s = setup()
  s.net.get(RELAY)!.refuses = true
  const contact = s.messenger.addMachine(s.address)
  await s.connect(RELAY)
  t.equal(s.machines.status(contact), 'telling')
  s.net.get(RELAY)!.refuses = false
  s.machines.relays.sync()
  await settle()
  t.equal(s.hellos(), 0, 'not again at once')
  s.time.tick(31_000)
  s.machines.relays.sync()
  await settle()
  t.equal(s.hellos(), 1)
  s.machines.relays.sync()
  await settle()
  t.equal(s.hellos(), 1)
  s.time.tick(25 * 60 * 60_000)
  s.machines.relays.sync()
  await settle()
  t.equal(s.hellos(), 2, 'a relay may have dropped it')
  await s.say('hi')
  s.time.tick(25 * 60 * 60_000)
  s.machines.relays.sync()
  await settle()
  t.equal(s.hellos(), 2, 'it knows')
  s.messenger.addMachine(s.address)
  await settle()
  t.equal(s.hellos(), 3)
  t.equal(s.machines.status(contact), 'told')
  s.machines.close()
})

test('removed, its messages are dropped, nothing goes to it and its relay is left', async (t) => {
  const s = setup()
  const contact = s.messenger.addMachine(s.address)
  await s.connect(RELAY)
  s.messenger.save(contact, false)
  await s.say('hello?')
  t.equal(s.messenger.thread(contact).length, 0)
  t.equal(alone(s.messenger.contacts.all(), []).size, 0)
  const msg = s.messenger.send(contact, 'hi')
  t.equal(msg.state, 'failed')
  t.equal(msg.reason, 'NO_WAY')
  t.deepStrictEqual(s.heard, [])
  s.machines.close()
})

test('beside one on ntfy, and moved from one to the other', async (t) => {
  const s = setup()
  const inbox = 'https://ntfy.example.org/upinbox'
  const other = keys()
  const pi = s.messenger.addMachine({ key: other.key, inbox, name: 'pi' })
  const contact = s.messenger.addMachine(s.address)
  t.deepStrictEqual(s.messenger.peerOf(pi).addresses['ntfy-private'], [other.key])
  t.deepStrictEqual(s.messenger.peerOf(pi).addresses.nostr, [])
  t.deepStrictEqual(s.messenger.peerOf(contact).addresses['ntfy-private'], [])
  t.deepStrictEqual(s.messenger.peerOf(contact).addresses.nostr, [s.nas.key])
  t.equal(s.messenger.routeFor(pi), 'ntfy-private')
  t.equal(s.messenger.routeFor(contact), 'nostr')
  t.equal(s.machines.status(pi), 'elsewhere')

  const same = s.messenger.addMachine({ key: s.nas.key, inbox, name: 'nas' })
  t.equal(same, contact)
  t.equal(s.messenger.routeFor(contact), 'ntfy-private')
  t.equal(alone([contact], []).size, 0)
  s.machines.close()
})

test('moved to ntfy, what waited for its relay goes that way', async (t) => {
  const s = setup()
  const contact = s.messenger.addMachine(s.address)
  const msg = s.messenger.send(contact, 'one')
  t.ok(isWaiting(msg))
  s.messenger.addMachine({ key: s.nas.key, inbox: 'https://ntfy.example.org/up', name: 'nas' })
  await settle()
  t.equal(msg.via, 'ntfy-private')
  t.equal(msg.state, 'sent')
  s.machines.close()
})

test('never joined into a person, by an older linked device either', async (t) => {
  const s = setup()
  const nas = s.messenger.addMachine(s.address)
  const ana = s.messenger.contacts.add({ nostr: keys().key, saved: true })
  const hub = new Hub(s.messenger, new FakeLog() as never)
  hub.run({ type: 'join', contact: ana.id, other: nas.id })
  hub.run({ type: 'join', contact: nas.id, other: ana.id })
  t.equal(ana.machine, null)
  t.equal(nas.nostr.length, 0)
  t.equal(s.messenger.contacts.byMachine(s.nas.key), nas)
  await s.connect(PUBLIC, RELAY)
  s.messenger.send(ana, 'private')
  await settle()
  t.equal(s.net.get(PUBLIC)!.events.length, 1)
  t.equal(s.net.get(RELAY)!.events.length, 1, 'only what it was told')
  hub.close()
  s.machines.close()
})

test('one whose relay refuses us holds up no other', async (t) => {
  const s = setup()
  s.net.get(OTHER)!.refuses = true
  const bad = s.messenger.addMachine({ key: keys().key, relays: [OTHER], name: 'bad' })
  await s.connect(OTHER)
  t.equal(s.machines.status(bad), 'telling')
  const contact = s.messenger.addMachine(s.address)
  await s.connect(RELAY)
  t.equal(s.hellos(), 1)
  t.equal(s.machines.status(contact), 'told')
  s.machines.close()
})

test('removed and its conversation deleted, it never comes back as someone new', async (t) => {
  const s = setup({ relays: [RELAY] })
  const contact = s.messenger.addMachine(s.address)
  await s.connect(RELAY)
  const told = () => {
    const { names, others } = listenFor({
      onboarded: true,
      linked: false,
      nostr: true,
      pub: s.phone.key,
      secret: 'x',
      relays: [RELAY],
      contacts: s.messenger.contacts.all(),
      others: s.messenger.letIn([])
    })!
    return [...Object.keys(names), ...others]
  }
  t.deepStrictEqual(told(), [s.nas.key])
  s.messenger.save(contact, false)
  t.deepStrictEqual(told(), [], 'nor said to be while ekho is closed')
  s.messenger.forget(contact)
  t.deepStrictEqual(told(), [])
  await s.say('still here')
  t.equal(s.messenger.contacts.all().filter((c) => !c.channel).length, 0)

  const again = s.messenger.addMachine(s.address)
  t.deepStrictEqual(told(), [s.nas.key])
  await s.say('back')
  t.equal(s.messenger.thread(again).length, 1)
  s.machines.close()
})

test('a relay gone quiet is noticed', async (t) => {
  const s = setup()
  const only = new OnlyRelays(s.messenger, { relays: () => [PUBLIC] })
  const asked: string[] = []
  only.oncheck = (urls) => asked.push(...urls)
  const contact = s.messenger.addMachine(s.address)
  await s.connect(RELAY)
  // A dead connection takes everything and answers nothing.
  s.nostr._relays.get(RELAY)!.socket.write = () => {}
  const msg = s.messenger.send(contact, 'hello?')
  t.equal(msg.state, 'sending')
  only.check()
  t.deepStrictEqual(asked, [])
  s.time.tick(30_000)
  only.check()
  t.deepStrictEqual(asked, [RELAY])
  s.nostr.detach(RELAY)
  t.ok(isWaiting(msg), 'and it goes on the next one')
  await s.connect(RELAY)
  t.deepStrictEqual(s.heard, ['hello?'])
  s.time.tick(6 * 60_000)
  only.check()
  t.deepStrictEqual(asked, [RELAY, RELAY], 'and every so often with nothing sent')
  s.machines.close()
})

test('a relay that will not serve us is asked again, less often each time', (t) => {
  let ended = 0
  const socket = { end: () => ended++ }
  const relays = new Refusals(
    () => socket,
    () => false
  )
  t.equal(relays.refused(RELAY, true), 10_000)
  t.equal(relays.refused(RELAY, false), 30_000)
  t.equal(relays.refused(RELAY, false), 90_000)
  t.equal(relays.refused(OTHER, false), 10_000)
  for (let i = 0; i < 10; i++) relays.refused(RELAY, false)
  t.equal(relays.refused(RELAY, false), 30 * 60_000)
  t.equal(relays.refused(RELAY, true), 10_000)
  t.equal(ended, 0, 'after a while, not at once')
  relays.close()
})

test('a relay is let go only while it still will not serve us', async (t) => {
  const ended: string[] = []
  const sockets = new Map([RELAY, OTHER, PUBLIC].map((url) => [url, end(url)]))
  function end(url: string) {
    return { end: () => ended.push(url) }
  }
  const relays = new Refusals(
    (url) => sockets.get(url),
    (url) => url === OTHER,
    { first: 5 }
  )
  for (const url of sockets.keys()) relays.refused(url, true)
  sockets.set(PUBLIC, end('new'))
  await new Promise((resolve) => setTimeout(resolve, 40))
  t.deepStrictEqual(ended, [RELAY], 'not one that serves us after all, nor a new connection')
})

test('the next try is kept when the one due first is gone', async (t) => {
  const s = setup()
  s.net.get(RELAY)!.refuses = true
  s.net.get(OTHER)!.refuses = true
  await s.connect(RELAY, OTHER)
  const bad = s.messenger.addMachine({ key: keys().key, relays: [OTHER], name: 'bad' })
  await settle()
  s.time.tick(20_000)
  s.messenger.addMachine(s.address)
  await settle()
  s.messenger.save(bad, false)
  s.time.tick(11_000)
  s.machines.relays.close()
  s.machines.relays.sync()
  t.ok(s.machines.relays._timer !== null)
  s.machines.close()
})

test('told of while ekho is closed, by name', (t) => {
  const s = setup()
  const contact = s.messenger.addMachine(s.address)
  const listen = listenFor({
    onboarded: true,
    linked: false,
    nostr: true,
    pub: s.phone.key,
    secret: 'x',
    relays: relaysToUse({ nostr: true, relays: [] }, [contact], true),
    contacts: [contact],
    others: []
  })
  t.deepStrictEqual(listen!.relays, [RELAY])
  t.deepStrictEqual(listen!.names, { [s.nas.key]: 'nas' })
  t.equal(listen!.chats[s.nas.key].person, contact.id, 'as its conversation')
  t.deepStrictEqual(listen!.chats[s.nas.key].called, ['nas'])
  s.machines.close()
})

test('off with Nostr, and never told by a linked device', async (t) => {
  let on = false
  let linked = false
  const s = setup({ nostr: () => on, linked: () => linked })
  const contact = s.messenger.addMachine(s.address)
  t.equal(s.machines.status(contact), 'off')
  on = true
  linked = true
  await s.connect(RELAY)
  t.equal(s.hellos(), 0)
  s.machines.close()
})

test('saved and loaded, waiting messages too, and restored it is told anew', async (t) => {
  const s = setup()
  const contact = s.messenger.addMachine(s.address)
  await s.connect(RELAY)
  await s.say('hi')
  s.nostr.detach(RELAY)
  t.ok(isWaiting(s.messenger.send(contact, 'later')))
  const machines = JSON.parse(JSON.stringify(s.machines))
  t.deepStrictEqual(clean({ machines }).dropped, [])
  t.deepStrictEqual(clean({ machines: { ...machines, relays: { x: 1 } } }).dropped, ['machines'])
  t.deepStrictEqual(clean({ machines: { ...machines, relays: undefined } }).dropped, [])
  const state = JSON.parse(JSON.stringify(s.messenger.toJSON()))

  const next = setup({ phone: s.phone.secret, state: machines, messenger: state })
  const same = next.messenger.contacts.byMachine(s.nas.key)!
  t.deepStrictEqual(same.machine, { key: s.nas.key, relays: [RELAY] })
  await next.connect(RELAY)
  t.equal(next.machines.status(same), 'on')
  t.equal(next.messenger.thread(same).at(-1)!.state, 'sent')
  t.equal(next.net.get(RELAY)!.events.length, 1, 'only what waited')

  const { machines: gone } = portable({ messenger: state, machines } as never) as any
  t.equal(gone, null)
  state.contacts[0].machine = { key: 'b'.repeat(64), relays: [RELAY] }
  t.equal(new Messenger({ state }).contacts.all()[0].machine, null, "nobody's key")
  for (const relays of [[], 'x', ['ws://plain.test'], ['wss://a.test/'], Array(6).fill(RELAY)]) {
    state.contacts[0].machine = { key: s.nas.key, relays }
    t.equal(new Messenger({ state }).contacts.all()[0].machine, null)
  }
  s.machines.close()
  next.machines.close()
})

test('a linked device adds one through the phone, or hears it is too old', async (t) => {
  const s = setup()
  const hub = new Hub(s.messenger, new FakeLog() as never)
  const { key } = s.address
  hub.run({ type: 'machine', key, relays: ['http://x.test'], name: 'nas' })
  hub.run({ type: 'machine', key, relays: [], name: 'nas' })
  t.equal(s.messenger.contacts.byMachine(key), null)

  const outbox = new FakeLog()
  const mirror = new Mirror(new Messenger(), new FakeLog() as never, outbox as never)
  let older = 0
  mirror.on('older', () => older++)
  mirror.machines = true
  mirror.relayMachines = false
  mirror.messenger.addMachine(s.address)
  await settle()
  t.equal(older, 1)
  t.equal(outbox.length, 0)
  mirror.relayMachines = true
  const theirs = mirror.messenger.addMachine(s.address)
  await settle()
  t.equal(outbox.length, 1)

  const asked: any[] = []
  const mac = new Messenger()
  mac.relay = (command) => asked.push(command)
  mac.addMachine(s.address)
  hub.run(asked[0])
  const contact = s.messenger.contacts.byMachine(key)!
  t.equal(contact.id, theirs.id, 'the same id on both')
  await s.connect(RELAY)
  hub.run({ type: 'send', local: 1, contact: contact.id, text: 'hi', via: 'nostr' })
  // An older one doesn't know the way: what it asks for never goes openly.
  hub.run({ type: 'send', local: 2, contact: contact.id, text: 'hey', via: 'irc' })
  await settle()
  t.ok(s.heard.includes('hi'))
  for (const msg of s.messenger.thread(contact)) t.ok(msg.via === 'nostr' || msg.state === 'failed')
  hub.close()
  s.machines.close()
})

test('its link is read with its relays as ours are written', (t) => {
  const key = '7'.repeat(64)
  const link = (relays: string[]) => machineLink(' ' + invite({ key, relays, name: 'nas' }) + '\n')
  t.deepStrictEqual(link(['wss://Relay.Example.org/', RELAY]), {
    key,
    relays: [RELAY],
    name: 'nas'
  })
  t.equal(link(['ws://relay.example.org']), null, 'who asks for what would be in the open')
  t.equal(machineLink('https://example.org'), null)
  // Half of all keys of the right length are nobody's, and can't be written to.
  const wrong = invite({ key: 'b'.repeat(64), relays: [RELAY], name: 'nas' })
  t.equal(machineLink(wrong), null)
  const inbox = 'https://ntfy.example.org/x'
  t.deepStrictEqual(machineLink(invite({ key, inbox, name: 'nas' })), { key, inbox, name: 'nas' })
})

const ASKED = 'restart?\n\nAnswer: yes / no'
const YES_NO = { choices: ['yes', 'no'] }

test('a question waits for one of its answers, which goes back naming it', async (t) => {
  const s = setup()
  const contact = s.messenger.addMachine(s.address)
  await s.connect(RELAY)
  const id = await s.say(ASKED, YES_NO)
  const thread = s.messenger.thread(contact)
  const asked = thread.at(-1)!
  t.deepStrictEqual(s.messenger.choices(asked), ['yes', 'no'])
  s.messenger.send(contact, 'what for?')
  t.ok(s.messenger.choices(asked), 'still waiting')
  s.messenger.reply(asked, 'yes')
  t.equal(s.messenger.choices(asked), null, 'at once')
  await settle()
  t.deepStrictEqual(s.heard, ['what for?', 'yes'])
  t.deepStrictEqual(s.named, [undefined, id])
})

test('an answer typed counts too, for the last question alone', async (t) => {
  const s = setup()
  const contact = s.messenger.addMachine(s.address)
  await s.connect(RELAY)
  await s.say(ASKED, YES_NO)
  s.time.tick(1000)
  await s.say('and wipe it?\n\nAnswer: yes / no', YES_NO)
  const [first, second] = s.messenger.thread(contact)
  s.time.tick(1000)
  s.messenger.send(contact, ' Yes')
  t.equal(s.messenger.choices(second), null)
  t.ok(s.messenger.choices(first), 'it was not for that one')
  await settle()
  t.deepStrictEqual(s.heard, [' Yes'])
  t.deepStrictEqual(s.named, [s.messenger.thread(contact)[1].rumor], 'and it says so')
})

test('an answer that failed brings the buttons back, and sent later is for its own question', async (t) => {
  const s = setup()
  const contact = s.messenger.addMachine(s.address)
  await s.connect(RELAY)
  const id = await s.say(ASKED, YES_NO)
  s.net.get(RELAY)!.refuses = true
  const typed = s.messenger.send(contact, 'yes')
  await settle()
  const [first] = s.messenger.thread(contact)
  t.equal(typed.state, 'failed')
  t.ok(s.messenger.choices(first), 'one that never went answers nothing')
  s.net.get(RELAY)!.refuses = false
  s.time.tick(1000)
  await s.say('and wipe it?\n\nAnswer: yes / no', YES_NO)
  s.messenger.retry(typed)
  await settle()
  t.equal(s.messenger.choices(first), null)
  t.deepStrictEqual(s.named, [id])
  const wipe = s.messenger.thread(contact).find((m) => m.text.startsWith('and wipe'))!
  t.ok(s.messenger.choices(wipe), 'not for the newer one')
})

test('words typed after a newer question without buttons are not for the older one', async (t) => {
  const s = setup()
  const contact = s.messenger.addMachine(s.address)
  await s.connect(RELAY)
  await s.say(ASKED, YES_NO)
  s.time.tick(1000)
  await s.say('and wipe it?')
  s.messenger.send(contact, 'no')
  await settle()
  t.deepStrictEqual(s.named, [undefined])
})

test('a reply to what the machine said of its question answers it', async (t) => {
  const s = setup()
  const contact = s.messenger.addMachine(s.address)
  await s.connect(RELAY)
  await s.say(ASKED, YES_NO)
  s.time.tick(1000)
  await s.say('Please answer one of: yes / no')
  const [asked, prompt] = s.messenger.thread(contact)
  t.ok(s.messenger.choices(asked))
  s.messenger.reply(prompt, 'yes')
  t.equal(s.messenger.choices(asked), null)
})

test('too late, or removed, there is nothing left to tap', async (t) => {
  const s = setup()
  const contact = s.messenger.addMachine(s.address)
  await s.connect(RELAY)
  const id = await s.say(ASKED, YES_NO)
  const [asked] = s.messenger.thread(contact)
  await s.say('Too late to answer now: restart?', { answering: id })
  t.equal(s.messenger.choices(asked), null)
  await s.say(ASKED + ' ', YES_NO)
  const again = s.messenger.thread(contact).at(-1)!
  t.ok(s.messenger.choices(again))
  contact.saved = false
  t.equal(s.messenger.choices(again), null)
})

test('only a machine asks with buttons, never a person', async (t) => {
  const s = setup({ relays: [RELAY] })
  s.messenger.addContact({ nostr: s.nas.key, saved: true })
  await s.connect(RELAY)
  await s.say(ASKED, YES_NO)
  const contact = s.messenger.contacts.byNostr(s.nas.key)!
  const [msg] = s.messenger.thread(contact)
  t.equal(msg.text, ASKED, 'its words are all there')
  t.notOk('choices' in msg)
})
