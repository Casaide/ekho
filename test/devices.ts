import tap from 'bare-tap'
import os from 'bare-os'
import path from 'bare-path'
import b4a from 'b4a'
import createTestnet from 'hyperdht/testnet'
import Devices from '../lib/devices.ts'
import { open as unseal } from '../lib/seal.ts'
import NoiseSecretStream from '@hyperswarm/secret-stream'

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

  const swarm = hex(devices.swarm.keyPair.publicKey)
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

    t.equal(mac.saved.hub!.swarm, hex(phone.swarm.keyPair.publicKey), 'and its swarm key')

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
  t.equal(phone.saved.devices[0].swarm, hex(pi.swarm.keyPair.publicKey))
  t.equal(phone.saved.devices[0].history?.key, hex(pi.history.key))
  t.equal(phone.saved.devices[0].asks?.key, hex(pi.asks.key))
  // What it's given is made for keeping IRC: not the feed, nor the history.
  t.equal(pi.saved.hub!.key, hex(phone.keep.key))
  t.equal(pi.saved.hub!.history, undefined)
  t.notOk(JSON.stringify(pi.saved).includes(phone.saved.feed))
  t.notOk(JSON.stringify(pi.saved).includes(phone.saved.history!))
  t.equal(pi.saved.hub!.asks?.key, hex(phone.asks.key))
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

// A connection between two devices, as the swarm would hand each its end.
function connect(a: Devices, b: Devices): { a: any; b: any } {
  const one = new NoiseSecretStream(true, null, { keyPair: a.swarm.keyPair })
  const two = new NoiseSecretStream(false, null, { keyPair: b.swarm.keyPair })
  one.rawStream.pipe(two.rawStream).pipe(one.rawStream)
  one.on('open', () => {
    a.swarm.connections.add(one)
    a.swarm.emit('connection', one)
  })
  two.on('open', () => {
    b.swarm.connections.add(two)
    b.swarm.emit('connection', two)
  })
  for (const [devices, conn] of [
    [a, one],
    [b, two]
  ] as const) {
    conn.on('close', () => devices.swarm.connections.delete(conn))
  }
  return { a: one, b: two }
}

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
    swarm: hex(phone.swarm.keyPair.publicKey),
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
      swarm: hex(mac.swarm.keyPair.publicKey),
      outbox: { key: hex(mac.outbox.key), encryption: mac.saved.outbox },
      done: 0
    }
  ]
  // One that would take anything it's given.
  stranger.saved.hub = { ...hubOf(phone), swarm: hex(mac.swarm.keyPair.publicKey) }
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
    swarm: hex(mac.swarm.keyPair.publicKey),
    outbox: { key: hex(mac.outbox.key), encryption: mac.saved.outbox },
    done: 0
  }
  phone.saved.devices = [device]
  const conns = connect(phone, mac)
  await new Promise((resolve) => conns.b.once('open', resolve))
  const closed = new Promise((resolve) => conns.b.once('close', () => resolve(true)))
  phone.forget(device)
  t.ok(await closed, 'the open connection is gone')
  t.notOk(phone.knows(mac.swarm.keyPair.publicKey))
})

test('devices linked before this version link again', (t) => {
  const old = new Devices(dir('old'))
  const again = new Devices(dir('again'), {
    ...old.saved,
    version: 2,
    hub: { key: 'a'.repeat(64), encryption: 'b'.repeat(64), applied: 3 } as never
  })
  t.teardown(() => Promise.all([again.destroy(), old.destroy()]))
  t.equal(again.saved.hub, null)
})

// A request to link, as pairing hands it over, and what came of it.
function candidate(userData: object) {
  const result: { data: Uint8Array | null; denied: boolean } = { data: null, denied: false }
  return {
    result,
    userData: b4a.from(JSON.stringify(userData)),
    open: () => {},
    deny: () => (result.denied = true),
    confirm: ({ additional }: any) => (result.data = additional.data)
  }
}

function asks(devices: Devices, more: object = {}) {
  return candidate({
    name: 'device',
    swarm: hex(devices.swarm.keyPair.publicKey),
    outbox: { key: hex(devices.outbox.key), encryption: devices.saved.outbox },
    ...more
  })
}

test('only the device let in can read what linking hands over, and only one is', async (t) => {
  const phone = new Devices(dir('phone'))
  const mac = new Devices(dir('mac'))
  const other = new Devices(dir('other'))
  t.teardown(() => Promise.all([other.destroy(), mac.destroy(), phone.destroy()]))
  for (const devices of [phone, mac, other]) await devices.ready()

  let onadd: (candidate: unknown) => void = () => {}
  phone.pairing.addMember = (opts: any) => {
    onadd = opts.onadd
    return { close: () => {} }
  }
  phone.open()
  const first = asks(mac)
  const second = asks(other)
  onadd(first)
  onadd(second)

  const sealed = b4a.toString(first.result.data!, 'base64')
  t.equal(unseal<any>(mac.swarm.keyPair, sealed).encryption, phone.saved.feed)
  t.equal(unseal(other.swarm.keyPair, sealed), null, 'nobody else opens it')
  t.ok(second.result.denied, 'the code is used up')
  t.equal(phone.saved.devices.length, 1)
})

test('a code for an always-on device lets nothing else in', async (t) => {
  const phone = new Devices(dir('phone'))
  const mac = new Devices(dir('mac'))
  t.teardown(() => Promise.all([mac.destroy(), phone.destroy()]))
  for (const devices of [phone, mac]) await devices.ready()

  let onadd: (candidate: unknown) => void = () => {}
  phone.pairing.addMember = (opts: any) => {
    onadd = opts.onadd
    return { close: () => {} }
  }
  phone.open({ keeper: true })
  const full = asks(mac)
  onadd(full)
  t.ok(full.result.denied)
  const keeper = asks(mac, { keeps: ['irc'] })
  onadd(keeper)
  t.notOk(keeper.result.denied)
})
