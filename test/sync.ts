import tap from 'bare-tap'
import b4a from 'b4a'
import EventEmitter from 'bare-events'
import meshtastic from 'bare-meshtastic'
import sync from '../lib/sync.ts'
import { low, said } from '../lib/battery.ts'
import Heard from '../lib/heard.ts'
import { throughOf } from '../lib/hops.ts'
import { field, fixed, number } from '../lib/raw.ts'
import type { Battery } from '../lib/battery.ts'
import { contactLink, giving, parseLink } from '../lib/radio-link.ts'
import { fakeTimers, fromRadio, heard, position, proto, settle, wanted } from './helpers.ts'

const { test } = tap
const { Mailbox } = meshtastic

const OWN = 0xe2f4a910

// A radio over Bluetooth, as Mailbox sees one: each read is answered with the
// next message in its queue, or with nothing when it's empty; `deaf` ones
// get no answer at all.
class FakePeripheral extends EventEmitter {
  queue: Uint8Array[]
  asked: number
  deaf: boolean
  // Writes are never said to have got there.
  mute: boolean
  reads: number

  constructor() {
    super()
    this.queue = []
    this.asked = 0
    this.deaf = false
    this.mute = false
    this.reads = 0
  }

  read(characteristic: { uuid: string }) {
    this.reads++
    if (this.deaf) return
    this.emit('read', characteristic, this.queue.shift() ?? new Uint8Array(0))
  }

  write(characteristic: { uuid: string }, message: Uint8Array) {
    if (this.mute) return
    this.asked = wanted(message)
    this.emit('write', characteristic)
  }

  // A message put in its queue, and word that it's there.
  push(message: Uint8Array) {
    this.queue.push(message)
    this.emit('notify', { uuid: meshtastic.FROM_NUM_UUID })
  }
}

function setup() {
  const radio = new FakePeripheral()
  const timers = fakeTimers()
  const said: string[] = []
  const stalls: string[] = []
  const fromRadioChar = { uuid: meshtastic.FROM_RADIO_UUID }
  const mailbox = new Mailbox(
    radio as never,
    {
      toRadio: { uuid: meshtastic.TO_RADIO_UUID },
      fromRadio: fromRadioChar,
      fromNum: { uuid: meshtastic.FROM_NUM_UUID }
    } as never
  )
  const { client, stop } = sync(mailbox, {
    onstatus: (s) => said.push(s),
    onstall: (err) => stalls.push(err.message),
    first: { ms: 90_000, reason: 'no answer' },
    ask: () => radio.read(fromRadioChar),
    timers,
    acks: true
  })
  let ready = false
  client.on('ready', () => (ready = true))
  client.sync()
  return { radio, timers, said, stalls, client, stop, ready: () => ready }
}

test('sync: a long node list over a slow link finishes, however long it takes', async (t) => {
  const { radio, timers, said, stalls, client, ready } = setup()
  await settle()
  radio.push(fromRadio.myInfo(OWN))
  await settle()
  // 60 nodes, one every 4 seconds: 4 minutes in all.
  for (let i = 0; i < 60; i++) {
    timers.tick(4_000)
    radio.push(fromRadio.node(1000 + i, 'node ' + i))
    await new Promise((resolve) => setTimeout(resolve, 0))
  }
  await settle()
  t.equal(said.at(-1), 'getting its list of radios: 60 so far', 'the count shows as it goes')
  t.notOk(ready())
  radio.push(fromRadio.complete(radio.asked))
  await settle()
  t.ok(ready())
  t.equal(client.nodes.size, 60)
  timers.tick(10 * 60_000)
  t.deepStrictEqual(stalls, [], 'nothing waits once it finished')
})

test('sync: a fast list says how far it is once a second, not for every radio', async (t) => {
  const { radio, timers, said, ready } = setup()
  await settle()
  radio.push(fromRadio.myInfo(OWN))
  await settle()
  // As a T1000-E sends them over Bluetooth: one every 60 ms, for 6 seconds.
  for (let i = 0; i < 100; i++) {
    timers.tick(60)
    radio.push(fromRadio.node(1000 + i, 'node ' + i))
    await new Promise((resolve) => setTimeout(resolve, 0))
  }
  t.equal(said[0], 'getting its list of radios: 1 so far', 'the first at once')
  t.ok(said.length >= 5 && said.length <= 7, said.length + ' said for 100 radios')
  timers.tick(1_000)
  t.equal(said.at(-1), 'getting its list of radios: 100 so far', 'and the last of them')
  const before = said.length
  radio.push(fromRadio.complete(radio.asked))
  await settle()
  t.ok(ready())
  timers.tick(5_000)
  t.equal(said.length, before, 'nothing more once it has them all')
})

test('sync: a read that goes unanswered is asked again, and the list carries on', async (t) => {
  const { radio, timers, said, stalls, ready } = setup()
  await settle()
  radio.push(fromRadio.myInfo(OWN))
  radio.push(fromRadio.node(1, 'one'))
  await settle()

  // The next read gets no answer, and no word comes that more is waiting.
  radio.deaf = true
  radio.push(fromRadio.node(2, 'two'))
  await settle()
  radio.queue.push(fromRadio.complete(radio.asked))
  radio.deaf = false
  timers.tick(5_000)
  await settle()
  t.ok(
    said.includes('waiting for the radio, 1 in its list so far: keep it close'),
    'says it waits, and what helps'
  )
  t.ok(ready(), 'finished')
  t.deepStrictEqual(stalls, [])
})

test('sync: a radio that goes silent half way ends it, once, with what to do', async (t) => {
  const { radio, timers, stalls } = setup()
  await settle()
  radio.push(fromRadio.myInfo(OWN))
  radio.push(fromRadio.node(1, 'one'))
  await settle()
  radio.deaf = true
  timers.tick(29_000)
  t.deepStrictEqual(stalls, [], 'half a minute of quiet first')
  timers.tick(60_000)
  t.deepStrictEqual(stalls, ['the radio stopped answering: keep it close, or turn it off and on'])
})

test('sync: a radio that never answers is given time for its PIN, and left alone meanwhile', async (t) => {
  const { radio, timers, stalls } = setup()
  await settle()
  const reads = radio.reads
  timers.tick(80_000)
  t.equal(radio.reads, reads)
  t.deepStrictEqual(stalls, [])
  timers.tick(20_000)
  t.deepStrictEqual(stalls, ['no answer'])
})

test('sync: hanging up stops the watching', async (t) => {
  const { radio, timers, stalls, stop } = setup()
  await settle()
  radio.push(fromRadio.myInfo(OWN))
  await settle()
  stop()
  timers.tick(10 * 60_000)
  t.deepStrictEqual(stalls, [])
})

test("sync: the radio's own battery is read as it syncs and from its telemetry", async (t) => {
  const { radio, client } = setup()
  const heard: Battery[] = []
  client.on('battery', (battery: Battery) => heard.push(battery))
  await settle()
  radio.push(fromRadio.myInfo(OWN))
  radio.push(fromRadio.node(7, 'someone', 12))
  radio.push(fromRadio.telemetry(7, 11))
  await settle()
  t.equal(client.battery, null, "others' batteries aren't ours")

  radio.push(fromRadio.node(OWN, 'mine', 87))
  await settle()
  t.equal(said(client.battery), '87%')
  t.notOk(low(client.battery))

  radio.push(fromRadio.telemetry(OWN, 101))
  await settle()
  t.equal(said(client.battery), 'plugged in')
  t.notOk(low(client.battery))

  radio.push(fromRadio.telemetry(OWN, 15))
  await settle()
  t.ok(low(client.battery))

  radio.push(fromRadio.telemetry(OWN, 0))
  await settle()
  t.equal(said(client.battery), '15%', 'a radio with none to measure says nothing')
  t.equal(heard.length, 3)
})

test('how each packet came: straight, through others, or over the internet', (t) => {
  const said = (limit: number, start: number, mqtt = 0) =>
    throughOf(
      proto([
        [
          2,
          b4a.concat([
            new Uint8Array([0x0d, 0xfe, 0xca, 0xad, 0x0b]),
            proto([
              [9, limit],
              [14, mqtt],
              [15, start]
            ])
          ])
        ]
      ])
    )
  t.deepStrictEqual(said(3, 3), { id: '!0badcafe', through: { hops: 0, internet: false } })
  t.equal(said(1, 3)!.through.hops, 2)
  t.equal(said(3, 0)!.through.hops, null, 'an older radio does not say')
  t.equal(said(3, 3, 1)!.through.internet, true)
  t.equal(throughOf(fromRadio.node(OWN, 'dom')), null)

  let now = 0
  const near = new Heard({ now: () => now })
  near.came('!0badcafe', { hops: 0, internet: false })
  near.came('!0badcafe', { hops: 2, internet: false })
  t.ok(near.direct('!0badcafe'), 'straight a moment ago')
  t.equal(near.through('!0badcafe')!.hops, 2)
  now += near.window + 1
  t.notOk(near.direct('!0badcafe'))
  near.came('!0badcaf1', { hops: 0, internet: true })
  t.notOk(near.direct('!0badcaf1'))
})

test('sync: where each radio says it is, from its list and as it says so', async (t) => {
  const { radio, client } = setup()
  const placed: string[] = []
  client.on('spot', (id: string) => placed.push(id))
  await settle()
  radio.push(fromRadio.myInfo(OWN))
  radio.push(fromRadio.node(7, 'someone', null, position(46.36, 14.11, 1_700_000_000)))
  radio.push(fromRadio.node(8, 'keeps it to themselves'))
  radio.push(fromRadio.position(9, position(-33.86, 151.2, 0, 13)))
  await settle()
  t.deepStrictEqual(placed, ['!00000007', '!00000009'])
  t.deepStrictEqual(client.spots.get('!00000007'), {
    lat: 46.36,
    lon: 14.11,
    about: 0,
    at: 1_700_000_000_000,
    name: 'someone'
  })
  t.equal(client.spots.get('!00000009').lat, -33.86, 'south of the equator')
  t.equal(client.spots.get('!00000009').about, 2918, 'rounded by its owner, and by how much')
})

test('sync: a message says its channel, its id and what it answers', async (t) => {
  const { radio, client } = setup()
  const heard: any[] = []
  client.on('message', (m: any) => heard.push(m))
  await settle()
  radio.push(fromRadio.myInfo(OWN))
  radio.push(fromRadio.text(7, 'hello', { id: 0xf0000001, channel: 2 }))
  radio.push(fromRadio.text(8, '👍', { id: 3, reply: 0xf0000001, emoji: true }))
  await settle()
  const [hello, thumb] = heard
  t.equal(hello.text, 'hello')
  t.equal(hello.id, 0xf0000001)
  t.equal(hello.channel, 2)
  t.equal(hello.reply, null)
  t.equal(hello.emoji, false)
  t.equal(thumb.channel, 0)
  t.equal(thumb.reply, 0xf0000001)
  t.equal(thumb.emoji, true)
})

test('sync: an answer goes out as Meshtastic has it', async (t) => {
  const { radio, client } = setup()
  await settle()
  const sent: Uint8Array[] = []
  const write = radio.write.bind(radio)
  radio.write = (c, message) => {
    sent.push(message)
    write(c, message)
  }
  client.send('👍', { to: 7, id: 0xf0000002, channel: 3, reply: { id: 0xf0000001, emoji: true } })
  client.send('plain', { id: 5 })
  await settle()
  const packet = field(sent[0], 1)!
  const data = field(packet, 4)!
  t.equal(fixed(packet, 2), 7)
  t.equal(number(packet, 3), 3)
  t.equal(fixed(packet, 6), 0xf0000002)
  t.equal(number(packet, 9), 3, 'three hops, as any message')
  t.equal(number(packet, 10), 1, 'its ack is wanted')
  t.equal(number(data, 1), 1)
  t.equal(b4a.toString(field(data, 2)!), '👍')
  t.equal(fixed(data, 7), 0xf0000001)
  t.equal(fixed(data, 8), 1)
  t.equal(fixed(field(field(sent[1], 1)!, 4)!, 7), null, 'any other message is as it was')
})

test('sync: a message that makes no sense is an error, never a crash', async (t) => {
  const { radio, client } = setup()
  const errors: Error[] = []
  client.on('error', (err: Error) => errors.push(err))
  await settle()
  radio.push(new Uint8Array([0x12, 0x7f, 0x01]))
  await settle()
  t.ok(errors.length >= 1)
})

test('sync: a message says whether it came locked to our radio, and by whose key', async (t) => {
  const { radio, client } = setup()
  const heard: any[] = []
  client.on('message', (m: any) => heard.push(m))
  await settle()
  radio.push(fromRadio.myInfo(OWN))
  radio.push(fromRadio.text(7, 'locked', { key: b4a.alloc(32, 5) }))
  radio.push(fromRadio.text(7, 'not'))
  await settle()
  t.equal(heard[0].locked, true)
  t.equal(heard[0].key, '05'.repeat(32))
  t.equal(heard[1].locked, false)
  t.equal(heard[1].key, null)
})

test('sync: a message to a radio with a key goes locked with it, or not at all', async (t) => {
  const { radio, client } = setup()
  await settle()
  const sent: Uint8Array[] = []
  const write = radio.write.bind(radio)
  radio.write = (c, message) => {
    sent.push(message)
    write(c, message)
  }
  let changed = 0
  client.on('keys', () => changed++)
  const user = (num: number, key: Uint8Array | null) =>
    proto([
      [
        4,
        proto([
          [1, num],
          [
            2,
            proto([
              [2, b4a.from('radio ' + num)],
              ...((key === null ? [] : [[8, key]]) as [number, Uint8Array][])
            ])
          ]
        ])
      ]
    ])
  const last = () => {
    const packet = field(sent.at(-1)!, 1)!
    const key = field(packet, 16)
    return { flag: number(packet, 17), key: key === null ? null : b4a.toString(key, 'hex') }
  }
  const theirs = b4a.alloc(32, 7)

  radio.push(fromRadio.myInfo(OWN))
  radio.push(user(7, theirs))
  await settle()
  client.send('ours has said no key', { to: 7, id: 1 })
  await settle()
  t.deepStrictEqual(last(), { flag: null, key: null }, 'an older radio would ignore it')

  radio.push(user(OWN, b4a.alloc(32, 9)))
  radio.push(user(8, null))
  await settle()
  t.ok(changed > 0, 'said as keys come')
  client.send('hi', { to: 7, id: 2 })
  await settle()
  t.deepStrictEqual(last(), { flag: 1, key: '07'.repeat(32) })
  t.equal(b4a.toString(field(field(field(sent.at(-1)!, 1)!, 4)!, 2)!), 'hi')
  t.equal(fixed(field(field(sent.at(-1)!, 1)!, 4)!, 7), null, 'answering nothing')
  client.send('yes', { to: 7, id: 3, reply: { id: 2 } })
  await settle()
  t.deepStrictEqual(last(), { flag: 1, key: '07'.repeat(32) }, 'an answer too')
  client.send('hi', { to: 8, id: 4 })
  await settle()
  t.equal(last().flag, null, 'not to one with no key')
  client.send('hi all', { id: 5 })
  await settle()
  t.equal(last().flag, null, 'nor on a channel')

  // It couldn't: said, and not tried again until its key is heard again.
  const ack = b4a.concat([
    proto([
      [1, 5],
      [2, proto([[3, 34]])]
    ]),
    b4a.from([(6 << 3) | 5, 2, 0, 0, 0])
  ])
  radio.push(proto([[2, b4a.concat([b4a.from([13, 7, 0, 0, 0]), proto([[4, ack]])])]]))
  await settle()
  t.ok(client.refused.has('!00000007'))
  client.send('hi', { to: 7, id: 6 })
  await settle()
  t.equal(last().flag, null)
  radio.push(user(7, theirs))
  await settle()
  client.send('hi', { to: 7, id: 7 })
  await settle()
  t.equal(last().flag, 1)
})

test('sync: what the radio keeps of each radio, its key too, and giving it one from a link', async (t) => {
  const { radio, client } = setup()
  await settle()
  radio.push(fromRadio.myInfo(OWN))
  await settle()
  t.equal(client.users.size, 0)

  const ana = parseLink(ANA)!
  const other = { ...ana, key: '7'.repeat(64) }
  // A line of its list is as an announcement is, with the same user inside.
  const list = (user: typeof ana) => {
    const contact = field(field(giving(user, OWN), 1)!, 4)!
    return field(field(field(contact, 2)!, 66)!, 2)!
  }
  radio.push(
    proto([
      [
        4,
        proto([
          [1, 0x0badcafe],
          [2, list(ana)]
        ])
      ]
    ])
  )
  await settle()
  t.deepStrictEqual(client.users.get('!0badcafe'), ana)
  t.equal(client.nodes.get(0x0badcafe).user.longName, 'Ana Pocket')

  // Another key announced under its name: the radio keeps the first.
  radio.push(heard(0x0badcafe, 4, list(other)))
  await settle()
  t.equal(client.users.get('!0badcafe').key, ana.key)

  const bo = { ...ana, id: '!0b0b0b0b', longName: 'Bo' }
  const sent: Uint8Array[] = []
  radio.write = (_: unknown, message: Uint8Array) => {
    sent.push(message)
  }
  client.give(bo)
  await settle()
  const packet = field(sent[0], 1)!
  t.equal(fixed(packet, 2), OWN, 'only to our own radio')
  const data = field(packet, 4)!
  t.equal(number(data, 1), 6, 'as an admin message')
  const contact = field(field(data, 2)!, 66)!
  t.equal(contactLink(parseLink(link(contact))!), contactLink(bo))
  t.equal(number(contact, 3), null, 'never blocked by a link')
  t.equal(number(contact, 4), null, 'nor counted as checked')
  t.equal(client.given.get('!0b0b0b0b'), ana.key)
  t.equal(client.users.has('!0b0b0b0b'), false, 'kept only once the radio says so')
  t.equal(client.nodes.get(0x0b0b0b0b).user.longName, 'Bo', 'and can be written to')
})

// Made with Meshtastic's own Python library.
const ANA =
  'https://meshtastic.org/v/#CP6Vt10SSgoJITBiYWRjYWZlEgpBbmEgUG9ja2V0GgNBTkEiBjEyMzQ1NigJOAFCIAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8g'

function link(contact: Uint8Array): string {
  return (
    'https://meshtastic.org/v/#' +
    b4a.toString(contact, 'base64').replace(/\+/g, '-').replace(/\//g, '_')
  )
}

test('sync: a message comes under its sender’s full name, their short one beside it', async (t) => {
  const { radio, client } = setup()
  await settle()
  radio.push(fromRadio.myInfo(OWN))
  radio.push(fromRadio.node(0x0badcafe, 'Ana Pocket'))
  await settle()
  const said: unknown[] = []
  client.on('message', (m: any) => said.push([m.name, m.short]))
  radio.push(fromRadio.text(0x0badcafe, 'hi'))
  radio.push(fromRadio.text(0x0b0b0b0b, 'hi'))
  await settle()
  t.deepStrictEqual(said, [
    ['Ana Pocket', 'Ana'],
    ['!0b0b0b0b', undefined]
  ])
})

test('sync: a radio that goes silent as it is told to keep a change still lets go', async (t) => {
  const { radio, timers, client, ready } = setup()
  await settle()
  radio.push(fromRadio.myInfo(OWN))
  radio.push(fromRadio.complete(radio.asked))
  await settle()
  t.ok(ready())
  let closed = false
  client.on('close', () => (closed = true))
  radio.mute = true
  const done = client.finish()
  await settle()
  timers.tick(10_000)
  await done
  await settle()
  t.ok(closed, 'the link hears that it is over, and connects again')
  t.equal(client.kept, false)
})
