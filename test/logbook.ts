import tap from 'bare-tap'
import os from 'bare-os'
import path from 'bare-path'
import b4a from 'b4a'
import Corestore from 'corestore'
import NoiseSecretStream from '@hyperswarm/secret-stream'
import Protomux from 'protomux'
import c from 'compact-encoding'
import LogCarrier from 'anypath/log'
import Logbook from '../lib/logbook.ts'
import Messenger from '../lib/messenger.ts'
import { portable } from '../lib/restore.ts'
import { trust } from '../lib/trust.ts'

const { test } = tap

const key = (fill: number) => b4a.toString(new Uint8Array(32).fill(fill), 'hex')
const ANA = key(1)
const BO = key(2)
const CHAT = 'met-once'

async function until(done: () => boolean, ms = 20_000) {
  const end = Date.now() + ms
  while (!done()) {
    if (Date.now() > end) throw new Error('never happened')
    await new Promise((resolve) => setTimeout(resolve, 10))
  }
}

// Someone's phone with a store of its own, as last saved.
function phone(t: any, by: string, saved: any = null) {
  const dir = path.join(os.tmpdir(), 'ekho-test-book-' + Math.random().toString(16).slice(2))
  const store = new Corestore(dir)
  const secret = b4a.from(by, 'hex')
  const logs = new LogCarrier(store, secret, { name: 'ble', answer: 10, state: saved?.logs })
  t.teardown(async () => {
    await logs.close()
    await store.close()
  })
  const messenger = new Messenger({ state: saved?.messenger ?? null })
  messenger.setLogs(logs as never)
  return { by, logs, messenger, book: new Logbook(messenger, logs) }
}

type Phone = ReturnType<typeof phone>

// Both met: each has the other's phone key and log.
async function meet(a: Phone, b: Phone) {
  for (const [me, them, name] of [
    [a, b, 'Bo'],
    [b, a, 'Ana']
  ] as const) {
    them.logs.follow(CHAT, { logs: [], devices: [me.by] })
    const log = await them.logs.mine(CHAT)
    const contact = me.messenger.addContact({ name, ble: [them.by], saved: true })
    me.messenger.addLog(contact, CHAT, log)
    me.messenger.met(contact, { ble: them.by, log: log.key })
  }
}

// A link between them, proved by each phone's key, as Nearby and Direct do.
async function link(t: any, a: Phone, b: Phone) {
  const x = new NoiseSecretStream(true, null)
  const y = new NoiseSecretStream(false, null)
  for (const s of [x, y, x.rawStream, y.rawStream]) s.on('error', () => {})
  x.rawStream.pipe(y.rawStream).pipe(x.rawStream)
  await Promise.all([x.opened, y.opened])
  a.logs.add(x, b4a.from(b.by, 'hex'))
  a.book.add(x, b.by)
  b.logs.add(y, b4a.from(a.by, 'hex'))
  b.book.add(y, a.by)
  t.teardown(() => x.destroy())
  return { x, y }
}

const contact = (p: Phone) => p.messenger.contacts.all()[0]
const lines = (p: Phone) => p.messenger.thread(contact(p)).map((m) => m.text)
const said = (p: Phone) =>
  JSON.parse(JSON.stringify({ messenger: p.messenger, logs: p.logs.toJSON() }))

test('a conversation goes on both ways after a phone is restored', async (t) => {
  const ana = phone(t, ANA)
  const bo = phone(t, BO)
  await meet(ana, bo)
  const first = await link(t, ana, bo)
  ana.messenger.send(contact(ana), 'one')
  await until(() => lines(bo).length === 1)
  bo.messenger.send(contact(bo), 'two')
  await until(() => lines(ana).length === 2)
  const backup = portable(said(ana))

  // Since the backup, more goes both ways; then ana's phone is gone.
  ana.messenger.send(contact(ana), 'three')
  await until(() => lines(bo).length === 3)
  bo.messenger.send(contact(bo), 'four')
  await until(() => lines(ana).length === 4)
  first.x.destroy()

  const again = phone(t, ANA, backup)
  t.deepStrictEqual(lines(again), ['one', 'two'])
  await link(t, again, bo)
  await until(() => lines(again).includes('four'))
  t.deepStrictEqual(lines(again), ['one', 'two', 'four'], 'what they wrote since comes in, once')

  const five = again.messenger.send(contact(again), 'five')
  await until(() => lines(bo).includes('five'))
  await until(() => five.state === 'delivered')
  t.deepStrictEqual(lines(bo), ['one', 'two', 'three', 'four', 'five'])
  const got = bo.messenger.thread(contact(bo)).at(-1)!
  t.equal(trust(contact(bo), got), 'proven', 'and is still proven to be hers')
  const six = bo.messenger.send(contact(bo), 'six')
  await until(() => lines(again).includes('six') && six.state === 'delivered')
  t.equal(contact(bo).conversations[0].logs.length, 2)
})

test('with nothing restored, nothing changes', async (t) => {
  const ana = phone(t, ANA)
  const bo = phone(t, BO)
  await meet(ana, bo)
  const before = JSON.stringify(contact(bo))
  await link(t, ana, bo)
  bo.messenger.send(contact(bo), 'hi')
  await until(() => lines(ana).length === 1)
  t.equal(JSON.stringify(contact(bo)), before)
})

test("a contact's phone can only say its own log, in your conversations", async (t) => {
  const bo = phone(t, BO)
  const ana = phone(t, ANA)
  await meet(ana, bo)
  const cy = bo.messenger.addContact({ name: 'Cy', ble: [key(3)], saved: true })
  bo.messenger.addLog(cy, 'with-cy', { key: key(9), encryption: key(9) })
  const before = JSON.stringify(bo.messenger.contacts.all())

  const x = new NoiseSecretStream(true, null)
  const y = new NoiseSecretStream(false, null)
  for (const s of [x, y, x.rawStream, y.rawStream]) s.on('error', () => {})
  x.rawStream.pipe(y.rawStream).pipe(x.rawStream)
  await Promise.all([x.opened, y.opened])
  t.teardown(() => x.destroy())
  bo.book.add(y, ANA)
  const channel = Protomux.from(x).createChannel({ protocol: 'ekho/logs' })
  const message = channel.addMessage({ encoding: c.raw })
  channel.open()
  const send = (value: unknown) => message.send(b4a.from(JSON.stringify(value)))
  const { key: own, encryption } = await bo.logs.mine(CHAT)
  send([{ id: CHAT, key: own, encryption }])
  send([{ id: 'with-cy', key: key(5), encryption: key(5) }])
  send([{ id: CHAT, key: key(9), encryption: key(9) }])
  send([{ id: CHAT, key: 'short', encryption: key(5) }, null, 7])
  send('nothing')
  message.send(b4a.from('{'))
  send([{ id: 'new', key: key(5), encryption: key(5) }])
  // Last, one that's fine, so all before it were read.
  send([{ id: CHAT, key: key(6), encryption: key(6) }])
  await until(() => contact(bo).conversations[0].logs.length === 2)
  contact(bo).conversations[0].logs.pop()
  contact(bo).proofs.pop()
  t.equal(JSON.stringify(bo.messenger.contacts.all()), before)
})
