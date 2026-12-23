import tap from 'bare-tap'
import os from 'bare-os'
import path from 'bare-path'
import b4a from 'b4a'
import createTestnet from 'hyperdht/testnet'
import BlindPairing from 'blind-pairing'
import crypto from 'hypercore-crypto'
import Devices from '../lib/devices.ts'
import { connect, stranger } from './helpers.ts'

const { test } = tap

function dir(name: string): string {
  return path.join(os.tmpdir(), 'ekho-test-' + name + '-' + Math.random().toString(16).slice(2))
}

function hex(key: Uint8Array): string {
  return b4a.toString(key, 'hex')
}

test('Bluetooth has its own key pair, never the swarm one', (t) => {
  const devices = new Devices(dir('keys'))
  t.teardown(() => devices.destroy())

  const swarm = hex(devices.keyPair.publicKey)
  const ble = hex(devices.bleKeyPair.publicKey)

  t.notEqual(ble, swarm)
  t.equal(devices.bleKeyPair.secretKey.byteLength, 64)
})

test('the Bluetooth key pair is the same on every run', (t) => {
  const first = new Devices(dir('first'))
  const again = new Devices(dir('again'), first.saved)
  t.teardown(async () => {
    await again.destroy()
    await first.destroy()
  })

  t.equal(hex(again.bleKeyPair.publicKey), hex(first.bleKeyPair.publicKey))
})

test('two installs have different Bluetooth keys', (t) => {
  const one = new Devices(dir('one'))
  const two = new Devices(dir('two'))
  t.teardown(async () => {
    await two.destroy()
    await one.destroy()
  })

  t.notEqual(hex(one.bleKeyPair.publicKey), hex(two.bleKeyPair.publicKey))
})

test(
  'linking swaps Bluetooth keys, and each side knows the other by it',
  { timeout: 120_000 },
  async (t) => {
    const testnet = await createTestnet(3)
    const { bootstrap } = testnet
    const phone = new Devices(dir('phone'), null, { bootstrap })
    const mac = new Devices(dir('mac'), null, { bootstrap })
    const stranger = new Devices(dir('stranger'), null, { bootstrap })
    t.teardown(async () => {
      await stranger.destroy()
      await mac.destroy()
      await phone.destroy()
      await testnet.destroy()
    })

    await phone.ready()
    await mac.ready()

    const code = phone.open()
    await phone.announced()
    await mac.join(code.replace('-', ''), 'mac')

    const macBle = hex(mac.bleKeyPair.publicKey)
    const phoneBle = hex(phone.bleKeyPair.publicKey)
    t.equal(phone.saved.devices[0].ble, macBle, 'the phone has the Mac’s Bluetooth key')
    t.equal(mac.saved.hub!.ble, phoneBle, 'the Mac has the phone’s Bluetooth key')

    t.equal(mac.saved.hub!.swarm, hex(phone.keyPair.publicKey), 'and its swarm key')

    t.ok(phone.knows(mac.bleKeyPair.publicKey), 'the phone knows the Mac over Bluetooth')
    t.ok(mac.knows(phone.bleKeyPair.publicKey), 'the Mac knows the phone over Bluetooth')
    t.notOk(phone.knows(stranger.bleKeyPair.publicKey), 'but not a stranger')
  }
)

test('an always-on device says it keeps IRC when linking', { timeout: 120_000 }, async (t) => {
  const testnet = await createTestnet(3)
  const { bootstrap } = testnet
  const phone = new Devices(dir('phone'), null, { bootstrap })
  const pi = new Devices(dir('pi'), null, { bootstrap })
  t.teardown(async () => {
    await pi.destroy()
    await phone.destroy()
    await testnet.destroy()
  })

  await phone.ready()
  await pi.ready()

  const code = phone.open()
  await phone.announced()
  // Only paths a device can keep are taken from what it asks.
  await pi.join(code.replace('-', ''), 'pi', { keeps: ['irc', 'everything'] })

  t.deepStrictEqual(phone.saved.devices[0].keeps, ['irc'])
  t.equal(phone.saved.devices[0].swarm, hex(pi.keyPair.publicKey))
  t.equal(phone.saved.devices[0].history?.key, hex(pi.history.key))
  // What it's given is made for keeping IRC: not the feed, nor the history.
  t.equal(pi.saved.hub!.key, hex(phone.keep.key))
  t.notOk(JSON.stringify(pi.saved).includes(phone.saved.feed))
  t.notOk(JSON.stringify(pi.saved).includes(phone.saved.history!))
  const asks = await phone.asksOf(phone.saved.devices[0])
  t.equal(pi.saved.hub!.asks?.key, hex(asks.key))
})

test('joining a code nobody answers gives up', { timeout: 60_000 }, async (t) => {
  const testnet = await createTestnet(3)
  const { bootstrap } = testnet
  const mac = new Devices(dir('alone'), null, { bootstrap })
  t.teardown(async () => {
    await mac.destroy()
    await testnet.destroy()
  })

  await mac.ready()

  const started = Date.now()
  await t.rejects(mac.join('abcdefghjk', 'mac', { timeout: 1000 }), /no answer/)
  t.ok(Date.now() - started < 10_000, 'soon after the timeout')
  t.equal(mac.saved.hub, null, 'not linked')
})

// What `reader` gets of the first entry in `owner`'s outbox: null if nothing
// comes.
async function read(reader: Devices, owner: Devices): Promise<unknown> {
  const core = reader.store.get({
    key: owner.outbox.key,
    valueEncoding: 'json',
    encryption: { key: b4a.from(owner.saved.outbox, 'hex') }
  })
  await core.ready()
  return core.get(0, { timeout: 2000 }).catch(() => null)
}

function hubOf(phone: Devices) {
  return {
    key: hex(phone.feed.key),
    encryption: phone.saved.feed,
    swarm: hex(phone.keyPair.publicKey),
    topic: hex(phone.feed.discoveryKey),
    applied: 0
  }
}

test('a linked device replicates with its phone, and nobody else', async (t) => {
  const phone = new Devices(dir('phone'))
  const mac = new Devices(dir('mac'))
  const stranger = new Devices(dir('stranger'))
  t.teardown(() => Promise.all([stranger.destroy(), mac.destroy(), phone.destroy()]))
  for (const devices of [phone, mac, stranger]) await devices.ready()

  mac.saved.hub = hubOf(phone)
  phone.saved.devices = [
    {
      name: 'mac',
      swarm: hex(mac.keyPair.publicKey),
      outbox: { key: hex(mac.outbox.key), encryption: mac.saved.outbox },
      done: 0
    }
  ]
  // One that would take anything it's given.
  stranger.saved.hub = { ...hubOf(phone), swarm: hex(mac.keyPair.publicKey) }
  await mac.outbox.append({ type: 'sync' } as never)

  connect(mac, stranger)
  t.equal(await read(stranger, mac), null, 'nothing for a stranger, even one with the key')
  connect(mac, phone)
  t.deepStrictEqual(await read(phone, mac), { type: 'sync' }, 'the phone gets it')
})

test('forgetting a device hangs up on it', async (t) => {
  const phone = new Devices(dir('phone'))
  const mac = new Devices(dir('mac'))
  t.teardown(() => Promise.all([mac.destroy(), phone.destroy()]))
  await phone.ready()
  await mac.ready()

  const device = {
    name: 'mac',
    swarm: hex(mac.keyPair.publicKey),
    outbox: { key: hex(mac.outbox.key), encryption: mac.saved.outbox },
    done: 0
  }
  phone.saved.devices = [device]
  mac.saved.hub = hubOf(phone)
  const conns = connect(phone, mac)
  await new Promise((resolve) => conns.b.once('open', resolve))
  const closed = new Promise((resolve) => conns.b.once('close', () => resolve(true)))
  phone.forget(device)
  t.ok(await closed, 'the open connection is gone')
  t.notOk(phone.knows(mac.keyPair.publicKey))
})

// Connections from keys that aren't linked, one for each of `count`.
function strangers(testnet: any, devices: Devices, count: number): any[] {
  const node = testnet.createNode()
  return Array.from({ length: count }, () => {
    const conn = node.connect(devices.keyPair.publicKey, { keyPair: crypto.keyPair() })
    conn.on('error', () => {})
    return conn
  })
}

const closed = (conn: any) => new Promise((resolve) => conn.on('close', () => resolve(true)))

test('nobody unknown gets in with no code shown', { timeout: 60_000 }, async (t) => {
  const { bootstrap, testnet } = await net()
  const phone = new Devices(dir('phone'), null, { bootstrap })
  t.teardown(() => phone.destroy().then(() => testnet.destroy()))
  await phone.ready()
  phone.need('linked')
  await phone.swarm.listen()
  const { server } = phone.swarm
  const refuses = server.firewall
  let refused = 0
  server.firewall = (...args: unknown[]) => {
    const no = refuses(...args)
    if (no) refused++
    return no
  }
  await Promise.all(strangers(testnet, phone, 3).map(closed))
  t.ok(refused >= 3, 'each asked, and was refused')
  t.equal(phone.swarm.stats.connects.server.opened, 0)
})

test('someone unknown we reach is hung up on', { timeout: 60_000 }, async (t) => {
  const { bootstrap, testnet } = await net()
  const phone = new Devices(dir('phone'), null, { bootstrap })
  t.teardown(() => phone.destroy().then(() => testnet.destroy()))
  await phone.ready()
  phone.need('linked')
  const server = testnet.createNode().createServer((conn: any) => conn.on('error', () => {}))
  await server.listen(crypto.keyPair())
  // Watched from our end: on a testnet theirs may never say it's there, and
  // then ours goes by itself in a while.
  const reached = new Promise<any>((resolve) => phone.swarm.on('connection', resolve))
  phone.swarm.joinPeer(server.publicKey)
  const conn = await reached
  t.ok(conn.destroying, 'at once')
})

test(
  'someone who can not be reached costs only that connection',
  { timeout: 60_000 },
  async (t) => {
    const { bootstrap, testnet } = await net()
    const phone = new Devices(dir('phone'), null, { bootstrap })
    t.teardown(() => phone.destroy().then(() => testnet.destroy()))
    await phone.ready()
    phone.need('linked')
    const { dht } = phone.swarm
    const stream = dht.createRawStream()
    const failed = new Promise((resolve) => stream.on('error', resolve))
    stream.connect(dht.socket, 1, 1234, 'nowhere')
    t.ok(await failed)
  }
)

test('a code lets a few unknown ones in, until it closes', { timeout: 60_000 }, async (t) => {
  const { bootstrap, testnet } = await net()
  const phone = new Devices(dir('phone'), null, { bootstrap, strangers: { max: 2 } })
  t.teardown(() => phone.destroy().then(() => testnet.destroy()))
  await phone.ready()
  phone.open()
  const { server } = phone.swarm
  const { publicKey } = crypto.keyPair()
  t.notOk(server.firewall(publicKey, null), 'someone unknown may connect')
  // As the network would hand them over: on a testnet it may never do so.
  const conns = Array.from({ length: 4 }, () => stranger(phone))
  let gone = 0
  for (const conn of conns) conn.on('close', () => gone++)
  await until(() => gone === 2 && phone.swarm.connections.size === 2)
  t.pass('two stay')
  phone.close()
  await until(() => gone === 4)
  t.pass('and go with the code')
  t.ok(server.firewall(publicKey, null), 'nobody unknown may any more')
})

test(
  'a request made without the code is let go, and the code works',
  { timeout: 60_000 },
  async (t) => {
    const { bootstrap, testnet } = await net()
    const [phone, mac, other] = ['phone', 'mac', 'other'].map(
      (name) => new Devices(dir(name), null, { bootstrap })
    )
    t.teardown(async () => {
      await Promise.all([phone.destroy(), mac.destroy(), other.destroy()])
      await testnet.destroy()
    })
    await Promise.all([phone.ready(), mac.ready(), other.ready()])
    const code = phone.open()
    await phone.announced()
    const member = phone._member
    const onadd = member.onadd
    let asked = 0
    member.onadd = async (request: any) => {
      await onadd(request)
      asked++
    }

    // A request made with another code.
    const { invite } = BlindPairing.createInvite(crypto.randomBytes(32), {
      discoveryKey: member.discoveryKey
    })
    other.need('join')
    other.pairing.addCandidate({ invite, userData: b4a.alloc(100), onadd() {} })
    await until(() => asked > 0)
    t.equal(member._pendingRequests.size, 0)
    t.equal(phone.saved.devices.length, 0)

    await mac.join(code.replace('-', ''), 'mac', { timeout: 40_000 })
    t.equal(phone.saved.devices.length, 1)
  }
)

test('devices linked before this version link again', (t) => {
  const old = new Devices(dir('old'))
  const again = new Devices(dir('again'), {
    ...old.saved,
    version: 2,
    hub: { key: 'a'.repeat(64), encryption: 'b'.repeat(64), applied: 3 } as never
  })
  t.teardown(() => Promise.all([again.destroy(), old.destroy()]))
  t.equal(again.saved.hub, null)
  t.ok(again.dropped, 'and is told to')
  t.notOk(old.dropped)
})

test('nobody on the network is told of a device with nothing linked', async (t) => {
  const { bootstrap, testnet } = await net()
  const devices = new Devices(dir('quiet'), null, { bootstrap, linger: 50 })
  t.teardown(() => devices.destroy().then(() => testnet.destroy()))
  await devices.ready()
  t.equal(devices.dht, null, 'not made')
  await devices.suspend()
  await devices.resume()
  t.equal(devices.dht, null, 'nor by coming back on screen')

  devices.open()
  t.ok(devices.dht, 'a code needs it')
  await devices.dht.fullyBootstrapped()
  devices.close()
  t.notOk(devices.dht.suspended, 'kept a moment')
  await until(() => devices.dht.suspended)
  t.pass('then quiet again')

  devices.need('direct')
  await until(() => !devices.dht.suspended)
  await devices.suspend()
  t.ok(devices.dht.suspended, 'asleep with the app, though needed')
  devices.open()
  await devices.resume()
  t.notOk(devices.dht.suspended)
  devices.done('direct')
  await new Promise((resolve) => setTimeout(resolve, 200))
  t.notOk(devices.dht.suspended, 'the code still needs it')
})

test('a device linked before is on the network from the start, until forgotten', async (t) => {
  const { bootstrap, testnet } = await net()
  const other = new Devices(dir('other'), null, { bootstrap })
  const saved = { ...other.saved }
  saved.devices = [
    {
      name: 'mac',
      swarm: hex(other.keyPair.publicKey),
      outbox: { key: hex(other.keyPair.publicKey), encryption: other.saved.outbox },
      done: 0
    }
  ]
  const phone = new Devices(dir('phone'), saved, { bootstrap, linger: 50 })
  t.teardown(async () => {
    await phone.destroy()
    await other.destroy()
    await testnet.destroy()
  })
  t.ok(phone.dht)
  await phone.ready()
  phone.forget(phone.saved.devices[0])
  await until(() => phone.dht.suspended)
  t.pass('quiet once the last is forgotten')
})

test('a code nobody answered leaves the network quiet', { timeout: 60_000 }, async (t) => {
  const { bootstrap, testnet } = await net()
  const mac = new Devices(dir('unanswered'), null, { bootstrap, linger: 50 })
  t.teardown(() => mac.destroy().then(() => testnet.destroy()))
  await mac.ready()
  await t.rejects(mac.join('abcdefghjk', 'mac', { timeout: 300 }), /no answer/)
  await until(() => mac.dht.suspended)
  t.pass()
})

test('a time it could not go quiet does not stop the next', async (t) => {
  const { bootstrap, testnet } = await net()
  const devices = new Devices(dir('failing'), null, { bootstrap, linger: 20 })
  t.teardown(() => devices.destroy().then(() => testnet.destroy()))
  await devices.ready()
  const warnings: string[] = []
  devices.on('warning', (err: any) => warnings.push(err.message))
  devices.need('direct')
  const { swarm } = devices
  const suspend = swarm.suspend
  swarm.suspend = () => Promise.reject(new Error('no socket'))
  devices.done('direct')
  await until(() => warnings.length > 0)
  t.deepStrictEqual(warnings, ['no socket'], 'said, not thrown')
  swarm.suspend = suspend
  devices.need('direct')
  devices.done('direct')
  await until(() => devices.dht.suspended)
  t.pass()
})

test('a wake that finds no socket is tried again until one is found', async (t) => {
  const { bootstrap, testnet } = await net()
  const devices = new Devices(dir('no-socket'), null, { bootstrap, linger: 20, retry: 100 })
  t.teardown(() => devices.destroy().then(() => testnet.destroy()))
  await devices.ready()
  const warnings: string[] = []
  devices.on('warning', (err: any) => warnings.push(err.message))
  devices.need('linked')
  await devices.dht.fullyBootstrapped()
  await devices.suspend()

  const allow = noSockets(devices.dht, 2)
  await t.rejects(devices.resume(), /no socket/)
  await until(() => warnings.length > 0)
  t.deepStrictEqual(warnings, ['no socket'], 'tried again, and still none')
  await until(() => devices.swarm.suspended === false)
  allow()
  t.notOk(devices.dht.suspended)
  await devices.dht.findNode(devices.dht.id ?? devices.keyPair.publicKey).finished()
  t.pass('and it can ask the network things')
})

test('no longer needed after a wake that failed, the network is quiet', async (t) => {
  const { bootstrap, testnet } = await net()
  const devices = new Devices(dir('no-socket-quiet'), null, { bootstrap, linger: 20, retry: 100 })
  t.teardown(() => devices.destroy().then(() => testnet.destroy()))
  await devices.ready()
  devices.need('direct')
  await devices.dht.fullyBootstrapped()
  await devices.suspend()
  const allow = noSockets(devices.dht, 1)
  await t.rejects(devices.resume(), /no socket/)
  devices.done('direct')
  await until(() => devices.dht.suspended)
  allow()
  t.ok(devices.swarm.suspended)
})

// The next `times` the DHT asks the system for its sockets, there are none.
function noSockets(dht: any, times: number): () => void {
  const { io } = dht
  const bind = io._bindSockets
  io._bindSockets = () => {
    if (times-- > 0) return Promise.reject(new Error('no socket'))
    return bind.call(io)
  }
  return () => {
    io._bindSockets = bind
  }
}

async function net() {
  const testnet = await createTestnet(3)
  return { testnet, bootstrap: testnet.bootstrap }
}

async function until(done: () => boolean, ms = 20_000) {
  const end = Date.now() + ms
  while (!done()) {
    if (Date.now() > end) throw new Error('never happened')
    await new Promise((resolve) => setTimeout(resolve, 20))
  }
}
