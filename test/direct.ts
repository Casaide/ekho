import tap from 'bare-tap'
import EventEmitter from 'bare-events'
import os from 'bare-os'
import path from 'bare-path'
import b4a from 'b4a'
import Corestore from 'corestore'
import crypto from 'hypercore-crypto'
import createTestnet from 'hyperdht/testnet'
import LogCarrier from 'anypath/log'
import Direct, { FAILING, SURE } from '../lib/direct.ts'
import Profiles from '../lib/profiles.ts'
import ProfileLinks from '../lib/profile-link.ts'
import { relayed } from '../lib/relay.ts'
import { linkKeyPair } from '../lib/agreements.ts'
import type { Person } from '../lib/agreements.ts'

const { test } = tap

const hex = (key: Uint8Array) => b4a.toString(key, 'hex')
async function until(done: () => boolean, ms = 20_000) {
  const end = Date.now() + ms
  while (!done()) {
    if (Date.now() > end) throw new Error('never happened')
    await new Promise((resolve) => setTimeout(resolve, 20))
  }
}

const quick = { every: 50, grace: 100, waits: [100] }

// Someone's phone on the testnet, agreed with whoever is in `people`.
function phone(name: string, dht: any, fill: number) {
  const pair = linkKeyPair(new Uint8Array(32).fill(fill), 0)
  const people: Person[] = []
  const wanted: string[] = []
  const direct = new Direct(
    { dht, need() {}, done() {} },
    {
      ...quick,
      people: () => ({ people, pair }),
      wanted: () => wanted
    }
  )
  return { name, by: hex(new Uint8Array(32).fill(fill)), dht, pair, people, wanted, direct }
}

type Phone = ReturnType<typeof phone>

function agree(me: Phone, them: Phone) {
  me.people.push({
    contact: them.name,
    by: them.by,
    key: hex(them.pair.publicKey),
    pair: me.pair
  })
  me.direct.check()
}

async function phones(t: any, ...names: string[]) {
  const testnet = await createTestnet(3)
  const all = names.map((name, i) => phone(name, testnet.createNode(), i + 1))
  t.teardown(async () => {
    for (const { direct, dht } of all) {
      await direct.close()
      await dht.destroy()
    }
    await testnet.destroy()
  })
  return all
}

const answering = (p: Phone) => until(() => p.dht.listening.size > 0 && p.direct._turning === null)

test(
  'two who agreed connect once one wants to, and nobody else',
  { timeout: 60_000 },
  async (t) => {
    const [ana, bo, eve] = await phones(t, 'ana', 'bo', 'eve')
    agree(ana, bo)
    agree(bo, ana)
    // Eve has Ana's key, and Ana never agreed.
    agree(eve, ana)
    await answering(ana)
    eve.wanted.push('ana')
    let failed = false
    eve.direct.on('failing', () => (failed = true))

    bo.wanted.push('ana')
    await until(() => ana.direct.linked().includes('bo') && bo.direct.linked().includes('ana'))
    t.deepStrictEqual(
      ana.direct.links().map(([, by]) => by),
      [bo.by]
    )
    await until(() => failed || eve.direct.links().length > 0, 40_000)
    t.ok(eve.direct.failing('ana'), 'after ' + FAILING + ' tries')
    t.equal(eve.direct.reach('ana'), 'away', 'nobody answers her')
    t.equal(bo.direct.reach('ana'), 'linked')
    t.deepStrictEqual(ana.direct.linked(), ['bo'])
  }
)

test('a connection dropped over what it sent is said', { timeout: 60_000 }, async (t) => {
  const [ana, bo] = await phones(t, 'ana', 'bo')
  agree(ana, bo)
  agree(bo, ana)
  await answering(ana)
  bo.wanted.push('ana')
  await until(() => ana.direct.links().length > 0 && bo.direct.links().length > 0)

  const warnings: Error[] = []
  ana.direct.on('warning', (err) => warnings.push(err as Error))
  const [[conn]] = ana.direct.links()
  const fault = new Error('Peer dropped', { cause: new TypeError('not what was expected') })
  ;(conn as any).destroy(fault)
  await until(() => warnings.length > 0)
  t.equal(warnings[0], fault)
})

test('why someone cannot be reached is said once it is sure, and tried anew when woken', async (t: any) => {
  // A DHT where each try ends as told.
  let code = 'HOLEPUNCH_ABORTED'
  const dials: any[] = []
  const through: boolean[] = []
  const dht: any = Object.assign(new EventEmitter(), {
    suspended: false,
    createServer: () => ({ listen: async () => {}, close: async () => {} }),
    connect: (_key: unknown, { relayThrough }: any) => {
      through.push(relayThrough !== null)
      const conn: any = new EventEmitter()
      conn.destroy = () => {}
      dials.push(conn)
      return conn
    }
  })
  let now = 1000
  const relay = relayed('ab'.repeat(32))
  const pair = linkKeyPair(new Uint8Array(32).fill(1), 0)
  const people: Person[] = []
  const direct = new Direct(
    { dht, need() {}, done() {} },
    {
      people: () => ({ people, pair }),
      wanted: () => ['bo'],
      relays: () => [relay],
      now: () => now,
      every: 1e6
    }
  )
  t.teardown(() => direct.close())
  const stuck: unknown[] = []
  direct.on('stuck', (id, why) => stuck.push([id, why]))
  const fail = () => {
    now += 60_000
    direct.check()
    const conn = dials.pop()
    conn.emit('error', Object.assign(new Error(code), { code }))
    conn.emit('close')
  }

  t.equal(direct.reach('bo'), 'away', 'no key of theirs yet')
  people.push({ contact: 'bo', by: 'bo', key: 'b0'.repeat(32), pair })
  t.equal(direct.reach('bo'), 'connecting')
  for (let n = 1; n < SURE; n++) fail()
  t.equal(direct.reach('bo'), 'connecting', 'a first try can fail with nothing wrong')
  fail()
  t.equal(direct.reach('bo'), 'blocked', 'their phone answered')
  code = 'PEER_NOT_FOUND'
  fail()
  t.equal(direct.reach('bo'), 'away')
  t.deepStrictEqual(stuck, [['bo', 'HOLEPUNCH_ABORTED']], 'said once')

  t.deepStrictEqual(
    through,
    [false, true, true, true],
    'carried once their phone answered and it came to nothing'
  )

  direct.wake()
  t.equal(direct.reach('bo'), 'connecting')
  t.equal(dials.length, 1, 'and dialled at once')
  dials[0].emit('open')
  t.equal(direct.reach('bo'), 'linked')
})

test('once it takes a relay, it goes on naming it', async (t: any) => {
  let now = 1000
  const dials: any[] = []
  let answer: any = null
  const connection = (isInitiator: boolean) => {
    const conn: any = new EventEmitter()
    conn.destroyed = false
    conn.destroy = () => (conn.destroyed = true)
    conn.isInitiator = isInitiator
    conn.publicKey = b4a.alloc(32, 9)
    conn.remotePublicKey = b4a.alloc(32, 1)
    return conn
  }
  const dht: any = Object.assign(new EventEmitter(), {
    suspended: false,
    createServer: (_opts: unknown, onconnection: unknown) => {
      answer = onconnection
      return { listen: async () => {}, close: async () => {} }
    },
    connect: (_key: unknown, { relayThrough }: any) => {
      const conn = connection(true)
      dials.push({ conn, through: relayThrough !== null })
      return conn
    }
  })
  const relay = relayed('ab'.repeat(32))
  const relays = [relay]
  const pair = linkKeyPair(new Uint8Array(32).fill(1), 0)
  const people = [{ contact: 'bo', by: 'bo', key: '01'.repeat(32), pair }]
  const direct = new Direct(
    { dht, need() {}, done() {} },
    {
      people: () => ({ people, pair }),
      wanted: () => ['bo'],
      relays: () => relays,
      now: () => now,
      every: 1e6
    }
  )
  t.teardown(() => direct.close())
  const fail = (code: string) => {
    const { conn } = dials.at(-1)
    conn.emit('error', Object.assign(new Error(code), { code }))
    conn.emit('close')
    now += 60_000
    direct.check()
    return dials.at(-1).through
  }
  direct.check()
  await until(() => direct._turning === null)
  t.notOk(dials[0].through)
  t.ok(fail('HOLEPUNCH_ABORTED'))
  t.ok(fail('RELAY_ABORTED'), 'the relay failed: their phone had answered')
  t.ok(fail('CHANNEL_CLOSED'))
  t.equal(direct.reach('bo'), 'blocked')
  t.ok(fail('ETIMEDOUT'), 'which says neither')

  // Both carried: the keys decide, the same at both ends. Ours stands.
  const crossed = connection(false)
  answer(crossed)
  t.ok(crossed.destroyed)
  t.notOk(dials.at(-1).conn.destroyed)

  // Ours goes straight, and may never open. Theirs has.
  dials.at(-1).conn.emit('close')
  now += 60_000
  relays.length = 0
  direct.check()
  t.notOk(dials.at(-1).through)
  const theirs = connection(false)
  answer(theirs)
  t.deepStrictEqual(direct.linked(), ['bo'])
  t.ok(dials.at(-1).conn.destroyed)
  relays.push(relay)
  theirs.emit('close')
  direct.check()
  t.ok(dials.at(-1).through, 'gone again at once, it still takes it')

  fail('RELAY_ABORTED')
  const before = dials.length
  dials.at(-1).conn.emit('close')
  direct.wake()
  t.equal(dials.length, before + 1, 'tried at once')
  t.ok(dials.at(-1).through, 'by the relay')
  t.equal(direct.reach('bo'), 'connecting')

  t.notOk(fail('PEER_NOT_FOUND'), 'they no longer answer')
  t.ok(fail('HOLEPUNCH_ABORTED'))
  dht.emit('network-change')
  t.notOk(fail(''), 'another network: straight first')
})

test('nobody agreed, so nothing is answered', { timeout: 30_000 }, async (t) => {
  const [ana] = await phones(t, 'ana')
  ana.direct.check()
  await new Promise((resolve) => setTimeout(resolve, 200))
  t.equal(ana.dht.listening.size, 0)
})

test('both dialling at once end with one connection', { timeout: 60_000 }, async (t) => {
  const [ana, bo] = await phones(t, 'ana', 'bo')
  agree(ana, bo)
  agree(bo, ana)
  await answering(ana)
  await answering(bo)
  ana.wanted.push('bo')
  bo.wanted.push('ana')
  ana.direct.check()
  bo.direct.check()
  await until(() => ana.direct.linked().length === 1 && bo.direct.linked().length === 1)
  await new Promise((resolve) => setTimeout(resolve, 1000))
  const [[a]] = ana.direct.links() as any
  const [[b]] = bo.direct.links() as any
  t.ok(b4a.equals(a.handshakeHash, b.handshakeHash), 'the same one')
})

test('no longer agreed, it closes and lets nobody back', { timeout: 60_000 }, async (t) => {
  const [ana, bo] = await phones(t, 'ana', 'bo')
  agree(ana, bo)
  agree(bo, ana)
  await answering(ana)
  bo.wanted.push('ana')
  await until(() => bo.direct.linked().length === 1 && ana.direct.linked().length === 1)
  ana.people.length = 0
  ana.direct.check()
  t.deepStrictEqual(ana.direct.linked(), [])
  await until(() => bo.direct.failing('ana'), 40_000)
  t.equal(ana.dht.listening.size, 0)
})

test('off screen it lets go, and back it connects again', { timeout: 60_000 }, async (t) => {
  const [ana, bo] = await phones(t, 'ana', 'bo')
  agree(ana, bo)
  agree(bo, ana)
  await answering(ana)
  bo.wanted.push('ana')
  await until(() => ana.direct.linked().length === 1)
  ana.direct.away(true)
  t.deepStrictEqual(ana.direct.linked(), ['bo'], 'not at once')
  await until(() => ana.dht.listening.size === 0 && ana.direct.linked().length === 0)
  ana.direct.away(false)
  await until(() => ana.direct.linked().length === 1, 40_000)
  t.pass('connected again')
})

test('asleep with the app and back', { timeout: 60_000 }, async (t) => {
  const [ana, bo] = await phones(t, 'ana', 'bo')
  agree(ana, bo)
  agree(bo, ana)
  await answering(ana)
  ana.direct.away(true)
  await ana.dht.suspend()
  await new Promise((resolve) => setTimeout(resolve, 200))
  ana.direct.away(false)
  await ana.dht.resume()
  bo.wanted.push('ana')
  await until(() => ana.direct.linked().length === 1, 40_000)
  t.pass('connected')
})

test(
  'a chat and a profile go over it with no relay, and no other chat does',
  { timeout: 60_000 },
  async (t) => {
    const [ana, bo] = await phones(t, 'ana', 'bo')
    const logs = [ana, bo].map((p, i) => {
      const dir = path.join(os.tmpdir(), 'ekho-direct-' + p.name + '-' + hex(crypto.randomBytes(4)))
      const store = new Corestore(dir)
      return { store, carrier: new LogCarrier(store, new Uint8Array(32).fill(i)) }
    })
    t.teardown(async () => {
      for (const { carrier, store } of logs) {
        await carrier.close()
        await store.close()
      }
    })
    const [anas, bos] = logs.map((l) => l.carrier)
    anas.follow('bo', { logs: [], devices: [bo.by] })
    bos.follow('ana', { logs: [], devices: [ana.by] })
    const keys = { ana: await anas.mine('bo'), bo: await bos.mine('ana') }
    anas.follow('bo', { logs: [keys.bo], devices: [bo.by] })
    bos.follow('ana', { logs: [keys.ana], devices: [ana.by] })
    // Bo somehow has the keys of Ana's chat with someone else.
    anas.follow('eve', { logs: [], devices: [hex(new Uint8Array(32).fill(9))] })
    const others = await anas.mine('eve')
    anas.send({ channel: false, addresses: { log: ['eve'] } }, { text: 'not for bo' })
    const spied = logs[1].store.get({
      key: b4a.from(others.key, 'hex'),
      encryption: { key: b4a.from(others.encryption, 'hex') }
    })
    await spied.ready()

    const profiles = [new Profiles(), new Profiles()]
    profiles[0].set({ name: 'Ana', about: '', picture: null })
    ;[ana, bo].forEach((p, i) => {
      const links = new ProfileLinks(profiles[i], { allowed: () => true })
      p.direct.on('link', (conn, by) => {
        logs[i].carrier.add(conn as never, b4a.from(by as string, 'hex'))
        links.add(conn, by as string)
      })
    })
    const got: string[] = []
    bos.on('message', (m: any) => got.push(m.text))
    const sent = anas.send({ channel: false, addresses: { log: ['bo'] } }, { text: 'hi bo' })
    let state = sent.state
    anas.on('sent', (s: any) => {
      if (s.id === sent.id) state = s.state
    })

    agree(ana, bo)
    agree(bo, ana)
    await answering(bo)
    ana.wanted.push('bo')
    await until(() => got.length > 0 && state === 'delivered' && profiles[1].get(ana.by) !== null)
    t.deepStrictEqual(got, ['hi bo'])
    t.equal(profiles[1].get(ana.by)!.name, 'Ana')
    await new Promise((resolve) => setTimeout(resolve, 300))
    t.equal(spied.length, 0, 'only the chat the two have')
    await spied.close()
  }
)

test('off screen, it stays while something is on its way, and connects when woken', async (t: any) => {
  const [ana, ben] = await phones(t, 'ana', 'ben')
  agree(ana, ben)
  agree(ben, ana)
  let busy = true
  ana.direct._busy = () => busy
  ana.direct._awake = 300
  ana.wanted.push('ben')
  await answering(ben)
  await until(() => ana.direct.linked().length === 1)

  ana.direct.away(true)
  await new Promise((resolve) => setTimeout(resolve, 400))
  t.equal(ana.direct.linked().length, 1, 'a file is on its way')
  busy = false
  await until(() => ana.direct.linked().length === 0)
  t.notOk(ana.direct.holding)

  ana.direct.wake()
  t.ok(ana.direct.holding)
  await until(() => ana.direct.linked().length === 1)
  await until(() => ana.direct.linked().length === 0)
  t.notOk(ana.direct.active, 'and lets go again')
})

test('the network is needed only while someone agreed and ekho is on screen', async (t) => {
  const testnet = await createTestnet(3)
  const said: string[] = []
  const net = {
    dht: null as any,
    need() {
      this.dht ??= testnet.createNode()
      if (said.at(-1) !== 'need') said.push('need')
    },
    done() {
      if (said.at(-1) !== 'done') said.push('done')
    }
  }
  const pair = linkKeyPair(new Uint8Array(32).fill(1), 0)
  const people: Person[] = []
  const direct = new Direct(net, { ...quick, people: () => ({ people, pair }) })
  t.teardown(async () => {
    await direct.close()
    await net.dht.destroy()
    await testnet.destroy()
  })
  direct.check()
  t.equal(net.dht, null, 'nobody agreed')
  people.push({ contact: 'bo', by: 'b', key: 'c'.repeat(64), pair })
  direct.check()
  await until(() => net.dht.listening.size > 0)
  direct.away(true)
  await until(() => said.at(-1) === 'done')
  direct.away(false)
  t.equal(said.at(-1), 'need')
  people.pop()
  direct.check()
  t.equal(said.at(-1), 'done', 'they changed their mind')
})
