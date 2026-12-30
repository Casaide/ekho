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

test('relay: full, whoever waits longest makes room', { timeout: 60_000 }, async (t: any) => {
  const { relay, phone, contact, key } = await net(t, { most: 2 })
  const stranger = ask(contact, key, true, blind.token())
  await until(() => relay._ends.size === 1)
  const token = blind.token()
  const b = ask(contact, key, false, token)
  await until(() => relay._ends.size === 2)
  const a = ask(phone, key, true, token)
  await until(() => a.met && b.met)
  t.ok(stranger.conn.destroying)
  const late = ask(contact, key, true, blind.token())
  await until(() => late.conn.destroyed)
  t.equal(relay.carrying, 1, 'never one that is carried')
})

test(
  'relay: nothing is made for one who pairs with themself, or asks for much',
  { timeout: 60_000 },
  async (t: any) => {
    const { pi, contact, key } = await net(t)
    let made = 0
    const { createRawStream } = pi
    pi.createRawStream = (opts: any) => {
      if (opts.framed) made++
      return createRawStream.call(pi, opts)
    }
    const flood = async (each: (n: number) => [boolean, Uint8Array][]) => {
      const conn = contact.connect(key)
      conn.on('error', () => {})
      const client = blind.Client.from(conn, { id: conn.publicKey })
      client.on('error', () => {})
      conn.cork?.()
      for (let n = 0; n < 200; n++) {
        for (const [isInitiator, token] of each(n)) {
          client._pair.send({ isInitiator, token, id: 1, seq: 0 })
        }
      }
      conn.uncork?.()
      await until(() => conn.destroyed)
    }
    await flood(() => {
      const token = blind.token()
      return [
        [true, token],
        [false, token]
      ]
    })
    await flood(() => [[true, blind.token()]])
    t.equal(made, 2, 'only what the two connections are themselves')
  }
)

test('relay: one long message is never waited for', { timeout: 60_000 }, async (t: any) => {
  const { relay, contact, key } = await net(t)
  const conn = contact.connect(key)
  conn.on('error', () => {})
  await until(() => relay._ends.size === 1)
  const [end] = relay._ends
  // It says it's 16 MB, and never ends.
  conn.rawStream.write(b4a.concat([b4a.from([255, 255, 255]), b4a.alloc(1024 * 1024)]))
  await until(() => end.conn.destroyed, 5000)
  t.equal(relay._ends.size, 0)
})

test("relay: the DHT's own limits come back, and it tries again to answer", async (t: any) => {
  const { relay, pi } = await net(t, { retry: 50 })
  const raised = pi._randomPunchLimit
  await relay.set(null)
  t.ok(pi._randomPunchLimit < raised)

  const { createServer } = pi
  let fails = 1
  pi.createServer = (...args: any[]) => {
    if (fails-- > 0) throw new Error('no network')
    return createServer.apply(pi, args)
  }
  const warnings: string[] = []
  relay.on('warning', (err: any) => warnings.push(err.message))
  await relay.set(secret)
  t.equal(pi.listening.size, 0)
  await until(() => pi.listening.size === 1)
  t.deepStrictEqual(warnings, ['no network'])

  fails = 1
  await relay.set(null)
  void relay.set(secret)
  await relay.set(null)
  await new Promise((resolve) => setTimeout(resolve, 200))
  t.equal(pi.listening.size, 0, 'told not to since, it stays off')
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

  // Read by an ekho that knew nothing of it, then updated.
  keep.relay(hex(pair.publicKey), secret)
  await keep.flushed()
  const updated = new Keeping(log, pair, { applied: log.length })
  await until(() => updated.relay === secret)
  t.pass('found where it had read already')
  const knows = new Keeping(log, pair, { applied: log.length, relay: null })
  await knows.update()
  t.equal(knows.relay, null, 'looked for once only')
})
