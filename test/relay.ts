import tap from 'bare-tap'
import b4a from 'b4a'
import blind from 'blind-relay'
import crypto from 'hypercore-crypto'
import createTestnet from 'hyperdht/testnet'
import Relay, { comesAsPhone, relaySecret, relayed } from '../lib/relay.ts'
import Keep from '../lib/keep.ts'
import Keeping from '../lib/keeping.ts'

const { test } = tap

const hex = (key: Uint8Array) => b4a.toString(key, 'hex')
const secret = relaySecret(new Uint8Array(32).fill(1), 0, 'aa'.repeat(32))

async function until(done: () => boolean, ms = 20_000) {
  const end = Date.now() + ms
  while (!done()) {
    if (Date.now() > end) throw new Error('never happened')
    await new Promise((resolve) => setTimeout(resolve, 20))
  }
}

async function net(t: any, opts = {}) {
  const testnet = await createTestnet(3)
  const [pi, phone, contact] = [0, 1, 2].map(() => testnet.createNode())
  const relay = new Relay(pi, opts)
  comesAsPhone(phone, () => [relayed(secret)])
  t.teardown(async () => {
    await relay.close()
    await testnet.destroy()
  })
  await relay.set(secret)
  return { relay, pi, phone, contact, key: relayed(secret).relay.publicKey }
}

// One end asking to be put together with whoever has the same token.
function ask(dht: any, key: Uint8Array, first: boolean, token: Uint8Array) {
  const conn = dht.connect(key)
  conn.on('error', () => {})
  const stream = dht.createRawStream({ framed: true })
  stream.on('error', () => {})
  const end = { conn, stream, met: false }
  blind.Client.from(conn, { id: conn.publicKey })
    .pair(first, token, stream)
    .on('error', () => {})
    .on('data', (id: number) => {
      end.met = true
      const { socket, remotePort, remoteHost } = conn.rawStream
      stream.connect(socket, id, remotePort, remoteHost)
    })
  return end
}

test('relay: how its keys are made never changes', (t: any) => {
  t.equal(secret, '3687fd2b021bfcaca8592d1de2a955205161646f7a3416d77bc975d01ce931ff')
  t.equal(
    hex(relayed(secret).relay.publicKey),
    '36c7b351ed34d130638f5e44da39f08e3f73cae1b1e433c85f0f5893d11effea'
  )
  t.equal(
    hex(relayed(secret).phone.publicKey),
    '867d349e3d5ad36a2e39e3fe6a8d3e8a1f62e09a9d89924b79804fb66f7cfca8'
  )
  t.notEqual(relaySecret(new Uint8Array(32).fill(1), 1, 'aa'.repeat(32)), secret, 'made anew')
  t.notEqual(relaySecret(new Uint8Array(32).fill(1), 0, 'ab'.repeat(32)), secret, 'one a device')
})

test('relay: carries what has the phone at one end', { timeout: 60_000 }, async (t: any) => {
  const { relay, phone, contact, key } = await net(t)
  const token = blind.token()
  const a = ask(phone, key, true, token)
  const b = ask(contact, key, false, token)
  await until(() => a.met && b.met)
  t.equal(relay.carrying, 1)
  let got = ''
  b.stream.on('data', (data: Uint8Array) => (got += b4a.toString(data)))
  // Framed, as an encrypted stream writes: its length, then what it says. Both
  // speak, which is how the relay learns where each is.
  const hello = b4a.concat([b4a.from([5, 0, 0]), b4a.from('hello')])
  b.stream.write(hello)
  a.stream.write(hello)
  await until(() => got.endsWith('hello'))
  t.pass('across')
  a.conn.destroy()
  await until(() => relay.carrying === 0)
  t.pass('and over with either end')
})

test('relay: nothing between two others, who are let go', { timeout: 60_000 }, async (t: any) => {
  const { relay, pi, contact, key } = await net(t)
  const token = blind.token()
  const a = ask(contact, key, true, token)
  const b = ask(contact, key, false, token)
  await until(() => a.conn.destroyed && b.conn.destroyed)
  t.equal(relay.carrying, 0)
  t.ok(pi.listening.size > 0, 'still there for the phone')
})

test('relay: someone the phone never meets is let go', { timeout: 60_000 }, async (t: any) => {
  const { contact, key } = await net(t, { idle: 500 })
  const alone = ask(contact, key, true, blind.token())
  await until(() => alone.conn.destroyed)
  t.notOk(alone.met)
})

test('relay: full, it still lets the phone in', { timeout: 60_000 }, async (t: any) => {
  const { relay, phone, contact, key } = await net(t, { most: 1 })
  const token = blind.token()
  ask(contact, key, true, blind.token())
  await until(() => relay._conns.size === 1)
  const late = ask(contact, key, false, token)
  const a = ask(phone, key, true, token)
  await until(() => relay._conns.size === 2)
  await until(() => late.conn.destroyed, 40_000)
  t.notOk(a.met)
})

test('relay: off, or given a new secret, it answers to the last no more', async (t: any) => {
  const { relay, pi } = await net(t)
  const other = relaySecret(new Uint8Array(32).fill(1), 1, 'aa'.repeat(32))
  const answers = () => [...pi.listening].map((s: any) => hex(s.publicKey))
  t.deepStrictEqual(answers(), [hex(relayed(secret).relay.publicKey)])
  await relay.set(other)
  t.deepStrictEqual(answers(), [hex(relayed(other).relay.publicKey)])
  await relay.set(null)
  t.deepStrictEqual(answers(), [])
})

test('relay: the phone gives an always-on device what to carry by, sealed', async (t: any) => {
  const entries: any[] = []
  const log: any = {
    get length() {
      return entries.length
    },
    get: async (n: number) => entries[n],
    append: async (entry: any) => entries.push(entry),
    on: () => {}
  }
  const pair = crypto.keyPair()
  const keep = new Keep(log)
  keep.relay(hex(pair.publicKey), secret)
  keep.seal(hex(pair.publicKey), { type: 'relay', secret: 'nonsense' })
  keep.relay(hex(crypto.keyPair().publicKey), null)
  await keep.flushed()
  t.notOk(JSON.stringify(entries).includes(secret))
  const keeping = new Keeping(log, pair)
  const said: unknown[] = []
  keeping.on('relay', (s) => said.push(s))
  await keeping.update()
  t.deepStrictEqual(said, [secret], 'only what is for it, and only a secret')
  keep.relay(hex(pair.publicKey), null)
  await keep.flushed()
  await keeping.update()
  t.equal(keeping.relay, null)
})
