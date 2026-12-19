import tap from 'bare-tap'
import os from 'bare-os'
import path from 'bare-path'
import b4a from 'b4a'
import createTestnet from 'hyperdht/testnet'
import Devices from '../lib/devices.ts'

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
  // Each has the other's history and asks cores, to read and to do.
  t.equal(phone.saved.devices[0].history?.key, hex(pi.history.key))
  t.equal(phone.saved.devices[0].asks?.key, hex(pi.asks.key))
  t.equal(pi.saved.hub!.history?.key, hex(phone.history.key))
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
