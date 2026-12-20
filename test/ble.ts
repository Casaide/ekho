import tap from 'bare-tap'
import os from 'bare-os'
import path from 'bare-path'
import b4a from 'b4a'
import Corestore from 'corestore'
import NoiseSecretStream from '@hyperswarm/secret-stream'
import LogCarrier from 'anypath/log'
import Heard from '../lib/heard.ts'
import Contacts from '../lib/contacts.ts'
import Messenger from '../lib/messenger.ts'
import type { Contact } from '../lib/types.ts'
import { FakeRadio, clock } from './helpers.ts'

const { test } = tap

const IVAN = '!a7c3e91f'

function dir(name: string): string {
  return path.join(os.tmpdir(), 'ekho-test-' + name + '-' + Math.random().toString(16).slice(2))
}

// One phone: its store, its Bluetooth key pair, its conversations as logs.
function phone(t: any, name: string) {
  const c = clock()
  const store = new Corestore(dir(name))
  const keyPair = NoiseSecretStream.keyPair()
  const ble = new LogCarrier(store, b4a.alloc(32, name), { name: 'ble' })
  const radio = new FakeRadio()
  const messenger = new Messenger({
    heard: new Heard({ window: 60_000, now: c.now }),
    now: c.now,
    ble: ble as never
  })
  messenger.setRadio(radio as never)
  t.teardown(() => store.close())
  return { store, keyPair, ble, radio, messenger, key: b4a.toString(keyPair.publicKey, 'hex') }
}

type Phone = ReturnType<typeof phone>

// Two phones in range: one encrypted link, as ble-swarm hands it out.
async function link(a: Phone, b: Phone) {
  const x = new NoiseSecretStream(true, null, { keyPair: a.keyPair })
  const y = new NoiseSecretStream(false, null, { keyPair: b.keyPair })
  for (const s of [x, y, x.rawStream, y.rawStream]) s.on('error', () => {})
  x.rawStream.pipe(y.rawStream).pipe(x.rawStream)
  await Promise.all([x.opened, y.opened])
  a.ble.add(x as never)
  b.ble.add(y as never)
  return () => {
    x.destroy()
    y.destroy()
  }
}

// Met in person: each saves the other, with the other phone's key and log.
async function meet(a: Phone, b: Phone, extra: { node?: string } = {}) {
  const friend = a.messenger.addContact({ name: 'Friend', ble: [b.key], saved: true, ...extra })
  const me = b.messenger.addContact({ name: 'Me', ble: [a.key], saved: true })
  a.messenger.addLog(friend, 'f1')
  b.messenger.addLog(me, 'm1')
  const [mineA, mineB] = await Promise.all([a.ble.mine('f1'), b.ble.mine('m1')])
  a.messenger.addLog(friend, 'f1', mineB)
  b.messenger.addLog(me, 'm1', mineA)
  await Promise.all([a.ble.ready(), b.ble.ready()])
  return { friend, me }
}

function once(emitter: any, name: string, test = (_: any) => true): Promise<any> {
  return new Promise((resolve) => {
    const on = (value: any) => {
      if (!test(value)) return
      emitter.off(name, on)
      resolve(value)
    }
    emitter.on(name, on)
  })
}

function hearNode(radio: FakeRadio) {
  radio.emit('message', {
    from: IVAN,
    name: 'friend',
    text: 'up',
    snr: 5,
    rssi: -90,
    hops: 0,
    direct: true
  })
}

test('contacts: a Bluetooth key is an address like a node or a key', (t) => {
  const contacts = new Contacts()
  const key = 'e'.repeat(64)
  const ana = contacts.add({
    name: 'Ana',
    ble: [key],
    log: { id: 'x', key: null, encryption: null }
  })

  t.deepStrictEqual(ana.ble, [key])
  t.equal(contacts.byBle(key), ana)
  t.equal(contacts.byLog('x'), ana)

  const ivan = contacts.add({ name: 'Ivan', node: IVAN })
  t.deepStrictEqual(ivan.ble, [], 'none unless given')
  t.equal(ivan.log, null)
  contacts.link(ivan, { ble: 'f'.repeat(64) })
  t.equal(contacts.byBle('f'.repeat(64)), ivan)

  contacts.remove(ana)
  t.equal(contacts.byBle(key), null)
  t.equal(contacts.byLog('x'), null)
})

test('contacts saved before Bluetooth come back with no keys', (t) => {
  const contacts = new Contacts([{ id: IVAN, name: 'Ivan', nodes: [IVAN], nicks: [] }])
  t.deepStrictEqual(contacts.get(IVAN)!.ble, [])
  t.equal(contacts.get(IVAN)!.log, null)
})

test('a friend close by gets messages over Bluetooth, delivered', async (t) => {
  const mine = phone(t, 'a')
  const theirs = phone(t, 'b')
  const { friend, me } = await meet(mine, theirs)
  const unlink = await link(mine, theirs)

  t.equal(mine.messenger.routeFor(friend), 'ble')

  const arrived = once(theirs.messenger, 'message')
  const delivered = once(mine.messenger, 'update', (m) => m.state === 'delivered')
  const msg = mine.messenger.send(friend, 'on the bus?')
  t.equal(msg.via, 'ble')
  const got = await arrived
  t.equal(got.text, 'on the bus?')
  t.equal(got.via, 'ble')
  t.equal(got.state, 'received')
  t.equal(got.contact, me.id, 'in the thread of whoever they met')
  await delivered
  t.equal(msg.state, 'delivered')
  unlink()
})

test('Bluetooth comes before the radio, even with their node heard', async (t) => {
  const mine = phone(t, 'a')
  const theirs = phone(t, 'b')
  const { friend } = await meet(mine, theirs, { node: IVAN })
  const unlink = await link(mine, theirs)
  hearNode(mine.radio)

  t.equal(mine.messenger.routeFor(friend), 'ble')
  unlink()
})

test('apart, the usual way: the radio for a heard node', async (t) => {
  const mine = phone(t, 'a')
  const theirs = phone(t, 'b')
  const { friend } = await meet(mine, theirs, { node: IVAN })
  hearNode(mine.radio)

  t.equal(mine.messenger.routeFor(friend), 'lora')
})

test('with no other way, it waits and goes once the phones are close', async (t) => {
  const mine = phone(t, 'a')
  const theirs = phone(t, 'b')
  const { friend, me } = await meet(mine, theirs)

  t.equal(mine.messenger.routeFor(friend), 'ble', 'nothing else reaches them')
  const msg = mine.messenger.send(friend, 'see you at the gate')
  t.equal(msg.state, 'sending', 'waiting for them')

  const arrived = once(theirs.messenger, 'message')
  const unlink = await link(mine, theirs)
  const got = await arrived
  t.equal(got.text, 'see you at the gate')
  t.equal(got.contact, me.id, 'in the thread of whoever they met')
  unlink()
})

test('Bluetooth never sets the route for everyone else', async (t) => {
  const mine = phone(t, 'a')
  const theirs = phone(t, 'b')
  await meet(mine, theirs)
  const unlink = await link(mine, theirs)
  t.ok(mine.ble.live(), 'a phone is linked')
  t.ok(mine.messenger.route() !== 'ble', 'only those met go over it')
  unlink()
})

test('joining two contacts keeps both sets of Bluetooth keys and the log', (t) => {
  const { messenger } = phone(t, 'a')
  const a = messenger.addContact({ name: 'Ana', ble: ['1'.repeat(64)] })
  messenger.addLog(a, 'l1')
  const b: Contact = messenger.addContact({ name: 'Ana', node: IVAN, ble: ['2'.repeat(64)] })

  messenger.link(b, { ble: '1'.repeat(64) })

  t.equal(messenger.contacts.byBle('1'.repeat(64)), b)
  t.equal(messenger.contacts.byBle('2'.repeat(64)), b)
  t.equal(messenger.contacts.byLog('l1'), b)
  t.equal(messenger.contacts.get(a.id), null)
})
