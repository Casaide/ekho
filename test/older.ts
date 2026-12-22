import tap from 'bare-tap'
import Messenger from '../lib/messenger.ts'
import Hub from '../lib/hub.ts'
import type { Entry } from '../lib/hub.ts'
import Mirror from '../lib/mirror.ts'
import type { Command } from '../lib/types.ts'
import { FakeLog, settle } from './helpers.ts'

const { test } = tap

const PHONE = 'e'.repeat(64)
const LOG = 'f'.repeat(64)

// Lena, met in person, as a contact is saved.
const LENA = {
  id: 'ble:' + PHONE,
  name: 'Lena',
  ble: [PHONE],
  saved: true,
  conversations: [{ id: 'l1', logs: [] }]
}

function line(id: number, more: Record<string, unknown>) {
  const at = { contact: LENA.id, from: null, reason: null, address: 'l1', time: id, ref: id }
  return { id, text: 'line ' + id, via: 'ble', ...at, ...more }
}

// Lena's chat as v0.70 saved it.
const OLD = {
  contacts: [LENA],
  threads: {
    [LENA.id]: [
      line(1, { state: 'received', proof: { kind: 'key', key: LOG, via: 'ble' } }),
      line(2, { state: 'delivered', direct: true }),
      line(3, { state: 'received', via: 'nostr', also: 'ble' }),
      line(4, { state: 'sending' }),
      line(5, { state: 'sending', direct: true }),
      line(6, { state: 'sent', via: 'nostr' })
    ]
  }
}

const copy = (value: unknown) => JSON.parse(JSON.stringify(value))
const ways = (lines: any[]) => lines.map((m) => [m.via, m.link])
const lena = (messenger: Messenger) => messenger.contacts.byBle(PHONE)!

const NOW = [
  ['log', 'bluetooth'],
  ['log', 'direct'],
  ['nostr', 'bluetooth'],
  ['log', undefined],
  // Waiting too, whoever was connected when it was written.
  ['log', undefined],
  ['nostr', undefined]
]

// A log carrier that only says what becomes of a message.
function logs() {
  const on: Record<string, ((value: unknown) => void)[]> = {}
  return {
    name: 'log',
    state: 'on',
    caps: { text: 4096, direct: true, broadcast: false, private: true, receipts: 'delivered' },
    live: () => true,
    reaches: () => 'now',
    peers: () => [],
    send: () => ({ id: 77, via: 'log', state: 'sending', reason: null, address: 'l1', next: [] }),
    follow: () => {},
    unfollow: () => Promise.resolve(),
    on: (name: string, fn: (value: unknown) => void) => (on[name] ??= []).push(fn),
    off: () => {},
    emit: (name: string, value: unknown) => on[name]?.forEach((fn) => fn(value))
  }
}

test('older: a chat saved when the log was called ble reads as it was', (t) => {
  const messenger = new Messenger({ state: copy(OLD) })
  const lines = messenger.thread(lena(messenger))
  t.deepStrictEqual(ways(lines), NOW)
  t.equal(lines[0].proof!.via, 'log', 'and what proved it still counts')
  t.equal(lines[2].also, 'log')
  t.notOk(lines.some((m) => 'direct' in m))

  // Saved again, it reads the same.
  const again = new Messenger({ state: copy(messenger.toJSON()) })
  t.deepStrictEqual(ways(again.thread(lena(again))), NOW)
})

test('older: one waiting in the log since before is still delivered, with its link', (t) => {
  const carrier = logs()
  const messenger = new Messenger({ state: copy(OLD), logs: carrier as never })
  const waiting = messenger.thread(lena(messenger))[3]
  t.equal(waiting.state, 'sending')
  t.ok(messenger.waits(lena(messenger)))
  carrier.emit('sent', { id: 4, via: 'log', state: 'delivered', reason: null, link: 'direct' })
  t.equal(waiting.state, 'delivered')
  t.equal(waiting.link, 'direct')
})

test('older: a linked device on an older ekho is told ble, and direct where it was', async (t) => {
  const carrier = logs()
  const messenger = new Messenger({ state: copy(OLD), logs: carrier as never })
  const feed = new FakeLog<Entry>()
  const hub = new Hub(messenger, feed)
  await hub.ready()

  const first = copy(await feed.get(0))
  t.equal(first.format, 7, 'no newer format, which would stop it')
  const told = first.state.threads[LENA.id]
  t.deepStrictEqual(
    told.map((m: any) => [m.via, m.also, m.direct]),
    [
      ['ble', undefined, undefined],
      ['ble', undefined, true],
      ['nostr', 'ble', undefined],
      ['ble', undefined, undefined],
      ['ble', undefined, undefined],
      ['nostr', undefined, undefined]
    ]
  )
  t.equal(told[0].proof.via, 'ble')
  t.deepStrictEqual(first.status.live, ['ble'])

  // What's sent and what becomes of it, too.
  const from = feed.length
  messenger.send(lena(messenger), 'hi')
  carrier.emit('sent', { id: 77, via: 'log', state: 'delivered', reason: null, link: 'direct' })
  await settle()
  const after: any[] = []
  for (let i = from; i < feed.length; i++) after.push(copy(await feed.get(i)))
  const said = after.filter((e) => e.msg !== undefined).map((e) => e.msg)
  t.ok(said.length > 1)
  t.ok(said.every((m) => m.via === 'ble'))
  t.equal(said[0].direct, undefined, 'waiting')
  t.equal(said.at(-1).direct, true)
  t.notOk(JSON.stringify(after).includes('"log"'))

  // It asks for the log by its old name.
  hub.run({ type: 'send', local: 1, contact: LENA.id, text: 'x', via: 'ble' } as never)
  t.equal(messenger.thread(lena(messenger)).at(-1)!.text, 'hi', 'only as read from its core')
  const outbox = new FakeLog<Command>()
  hub.follow(outbox, 'mac')
  outbox.append({ type: 'send', local: 2, contact: LENA.id, text: 'yo', via: 'ble' } as never)
  await settle()
  const last = messenger.thread(lena(messenger)).at(-1)!
  t.equal(last.text, 'yo')
  t.equal(last.via, 'log')
})

test('older: a phone on an older ekho is read as it says, and asked in its words', async (t) => {
  const feed = new FakeLog<Entry>()
  const outbox = new FakeLog<Command>()
  const status = { radio: false, irc: false, heard: 0, route: 'irc', live: ['ble', 'nostr'] }
  feed.append({ format: 7, next: 7, type: 'state', state: copy(OLD), status, hidden: {} } as never)
  const mac = new Messenger()
  const mirror = new Mirror(mac, feed, outbox)
  await mirror.update()
  t.deepStrictEqual(ways(mac.thread(lena(mac))), NOW)
  t.deepStrictEqual(mac.status().live, ['log', 'nostr'])

  const sent = { ...line(4, { state: 'delivered', direct: true }) }
  feed.append({ format: 7, next: 7, type: 'update', msg: sent } as never)
  await settle()
  t.deepStrictEqual(ways(mac.thread(lena(mac)))[3], ['log', 'direct'])

  mac.near = new Set([LENA.id])
  t.equal(mac.routeFor(lena(mac)), 'log')
  t.equal(mac.send(lena(mac), 'hi').via, 'log')
  await settle()
  t.equal(((await outbox.get(0)) as any).via, 'ble')
})

test('older: between two of now, a link that is not known stays so', async (t) => {
  const carrier = logs()
  const messenger = new Messenger({ state: copy(OLD), logs: carrier as never })
  const feed = new FakeLog<Entry>()
  await new Hub(messenger, feed).ready()
  const mac = new Messenger()
  await new Mirror(mac, feed, new FakeLog<Command>()).update()
  t.deepStrictEqual(ways(mac.thread(lena(mac))), NOW)

  // Their answer came another way: delivered, and how isn't known.
  carrier.emit('sent', { id: 4, via: 'log', state: 'delivered', reason: null })
  await settle()
  const line = mac.thread(lena(mac))[3]
  t.equal(line.state, 'delivered')
  t.equal(line.link, undefined)
})
