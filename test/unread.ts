import tap from 'bare-tap'
import os from 'bare-os'
import path from 'bare-path'
import fs from 'bare-fs'
import b4a from 'b4a'
import Corestore from 'corestore'
import Irc from '../lib/irc.ts'
import Messenger from '../lib/messenger.ts'
import Devices from '../lib/devices.ts'
import type { Device } from '../lib/devices.ts'
import Linker from '../lib/linker.ts'
import Mirror from '../lib/mirror.ts'
import { FakeLog, FakeStream, settle } from './helpers.ts'

const { test } = tap

function dir(): string {
  return path.join(os.tmpdir(), 'ekho-test-unread-' + Math.random().toString(16).slice(2))
}

function talking() {
  const stream = new FakeStream()
  const messenger = new Messenger({ mesh: true, ircChannel: '#mesh' })
  messenger.setIrc(new Irc(stream as never, { nick: 'kai' }))
  stream.serve(':irc.example.net 001 kai :Welcome\r\n')
  return { stream, messenger }
}

// A linked device, as linking leaves it with the phone.
function device(name: string, opts: Partial<Device> = {}): Device {
  const key = (n: string) => b4a.toString(b4a.alloc(32, n), 'hex')
  return {
    name,
    outbox: { key: key(name + 'o'), encryption: key(name + 'e') },
    swarm: key(name),
    done: 0,
    ...opts
  }
}

function link(phone: Linker, linked: Device): void {
  phone.devices.saved.devices.push(linked)
  phone.devices.emit('linked', linked)
}

async function until(check: () => boolean): Promise<boolean> {
  for (let i = 0; i < 100 && !check(); i++) await new Promise((resolve) => setTimeout(resolve, 50))
  return check()
}

function size(at: string): number {
  let bytes = 0
  for (const entry of fs.readdirSync(at, { withFileTypes: true }) as any[]) {
    const file = path.join(at, entry.name)
    bytes += entry.isDirectory() ? size(file) : fs.statSync(file).size
  }
  return bytes
}

test('with no device linked, nothing is written for one', async (t) => {
  const { stream, messenger } = talking()
  const phone = new Linker(messenger, dir(), null)
  t.teardown(() => phone.destroy())
  await phone.ready()

  stream.serve(':ana!u@h PRIVMSG kai :are you up?\r\n')
  await settle()
  await phone.hub!.flushed()
  t.equal(phone.devices.feed.length, 0)
  t.equal(phone.devices.history.length, 0)
})

test('one linked later has every message from before, then what comes', async (t) => {
  const { stream, messenger } = talking()
  const phone = new Linker(messenger, dir(), null)
  t.teardown(() => phone.destroy())
  await phone.ready()
  stream.serve(':ana!u@h PRIVMSG kai :are you up?\r\n')

  link(phone, device('mac'))
  t.ok(await until(() => phone.devices.feed.length > 0))
  const first: any = await phone.devices.feed.get(0)
  t.equal(first.type, 'state', 'the feed starts with everything')
  t.ok(JSON.stringify(first.state.threads).includes('are you up?'))

  const before = phone.devices.feed.length
  stream.serve(':ana!u@h PRIVMSG kai :the hut has power\r\n')
  t.ok(await until(() => phone.devices.feed.length > before))
})

test('once the last one is forgotten the feed goes, and the next starts a new one', async (t) => {
  const { stream, messenger } = talking()
  const phone = new Linker(messenger, dir(), null, { recover: async () => {} })
  t.teardown(() => phone.destroy())
  await phone.ready()
  phone.devices.need('linked')

  link(phone, device('mac'))
  t.ok(await until(() => phone.devices.feed.length > 0))
  const old = b4a.toString(phone.devices.feed.key, 'hex')

  phone.forget('mac')
  stream.serve(':ana!u@h PRIVMSG kai :are you up?\r\n')
  t.ok(phone.devices.saved.old, 'once what is worth keeping is out of it')
  t.ok(await until(() => phone.devices.saved.old === undefined))
  t.ok(await until(() => phone.devices.saved.gone === undefined), 'deleted')
  t.equal(phone.devices.feed.length, 0)

  link(phone, device('laptop'))
  t.ok(await until(() => phone.devices.feed.length > 0))
  t.notEqual(b4a.toString(phone.devices.feed.key, 'hex'), old, 'the one forgotten can’t read it')
  t.equal(((await phone.devices.feed.get(0)) as any).type, 'state')
})

test('a Mac linked later reads the new feed from its start', async (t) => {
  const { stream, messenger } = talking()
  const phone = new Linker(messenger, dir(), null)
  const store = new Corestore(dir())
  t.teardown(async () => {
    await store.close()
    await phone.destroy()
  })
  await phone.ready()
  phone.devices.need('linked')
  link(phone, device('old mac'))
  t.ok(await until(() => phone.devices.feed.length > 0))
  phone.forget('old mac')
  stream.serve(':ana!u@h PRIVMSG kai :are you up?\r\n')

  // What it's given when it uses a code.
  const given: any = await phone.devices._answer(device('mac'))
  link(phone, device('mac'))
  const encryption = { key: b4a.from(given.encryption, 'hex') }
  const feed = store.get({ key: b4a.from(given.key, 'hex'), valueEncoding: 'json', encryption })
  await feed.ready()
  const one = phone.devices.store.replicate(true)
  one.pipe(store.replicate(false)).pipe(one)
  feed.download({ start: 0, end: -1 })

  const mac = new Messenger({ mesh: true, ircChannel: '#mesh' })
  const mirror = new Mirror(mac, feed, new FakeLog() as never)
  await mirror.update()
  t.ok(await until(() => mac.contacts.byNick('ana') !== null), 'has what was said meanwhile')
})

test('a feed kept by another device that reads it isn’t touched', async (t) => {
  const phone = new Linker(talking().messenger, dir(), null)
  t.teardown(() => phone.destroy())
  await phone.ready()
  phone.devices.need('linked')

  link(phone, device('mac'))
  link(phone, device('laptop'))
  t.ok(await until(() => phone.devices.feed.length > 0))
  const { feed } = phone.devices
  phone.forget('mac')
  await settle()
  t.equal(phone.devices.feed, feed)
  t.equal(phone.devices.saved.gone, undefined)
})

test('nothing is deleted until it’s saved that it’s gone', async (t) => {
  const at = dir()
  const before = new Devices(at)
  await before.ready()
  await before.feed.append({ type: 'old' } as never)
  const { saved } = before
  await before.destroy()

  let saves = false
  const phone = new Devices(at, saved, { save: () => saves })
  t.teardown(() => phone.destroy())
  await phone.ready()
  const old = phone.feed
  phone.freshFeed()
  phone.leaveOld(phone.saved.old![0])
  await phone.sweep()
  t.equal(old.length, 1, 'still there')
  t.equal(phone.saved.gone!.length, 1, 'to be deleted later')

  saves = true
  await phone.sweep()
  t.equal(phone.saved.gone, undefined)
})

test('a feed that was deleted is never written again, even with the saved state lost', async (t) => {
  const at = dir()
  const { version, seed, outbox } = new Devices(dir()).saved
  const old = { version, seed, outbox, feed: 'ab'.repeat(32), devices: [], hub: null }
  const before = new Devices(at, old)
  await before.ready()
  await before.feed.append({ type: 'old' } as never)
  const key = b4a.toString(before.feed.key, 'hex')
  before.freshFeed()
  before.leaveOld(before.saved.old![0])
  await before.sweep()
  await before.destroy()

  const phone = new Devices(at)
  t.teardown(() => phone.destroy())
  await phone.ready()
  t.notEqual(b4a.toString(phone.feed.key, 'hex'), key)
})

test('a disk too full to give space back is tried again a day later, not at each start', async (t) => {
  const phone = new Devices(dir())
  t.teardown(() => phone.destroy())
  await phone.ready()
  const { storage } = phone.store
  const compact = storage.compact.bind(storage)
  let tries = 0
  storage.compact = () => {
    tries++
    return Promise.reject(new Error('No space left on device'))
  }
  phone.on('warning', () => {})
  phone.freshHistory()
  await phone.sweep()
  await phone.sweep()
  t.equal(tries, 1)
  t.equal(phone.saved.gone, undefined, 'deleted all the same')

  storage.compact = compact
  phone.saved.loose! -= 25 * 60 * 60 * 1000
  await phone.sweep()
  t.equal(phone.saved.loose, undefined)
})

test('it closes while asleep with something left to delete', async (t) => {
  const phone = new Devices(dir())
  phone.on('warning', () => {})
  await phone.ready()
  await phone.store.storage.suspend()
  phone.freshHistory()
  phone.sweep()
  await phone.destroy()
  t.pass('closed')
})

test('closing waits for the disk’s space to be given back, as RocksDB can’t be closed under that', async (t) => {
  const phone = new Devices(dir())
  await phone.ready()
  const { storage } = phone.store
  const compact = storage.compact.bind(storage)
  let done = false
  const started = new Promise<void>((resolve) => {
    storage.compact = async (opts: unknown) => {
      resolve()
      await new Promise((later) => setTimeout(later, 300))
      await compact(opts)
      done = true
    }
  })
  phone.freshFeed()
  phone.sweep()
  await started
  await phone.destroy()
  t.ok(done)
})

test('the last device forgotten leaves no old place to be found at', async (t) => {
  const phone = new Linker(talking().messenger, dir(), null)
  t.teardown(() => phone.destroy())
  await phone.ready()
  phone.devices.need('linked')
  link(phone, device('mac'))
  link(phone, device('pi', { keeps: ['irc'], asks: { name: 'a', encryption: 'ab'.repeat(32) } }))
  const topic = b4a.toString(phone.devices.feed.discoveryKey, 'hex')

  phone.forget('mac')
  t.equal(phone.devices.saved.topic, topic, 'the other still finds the phone')
  phone.forget('pi')
  t.equal(phone.devices.saved.topic, undefined)
})

test('what an ekho before wrote for nobody is deleted, and the disk has its space back', async (t) => {
  const at = dir()
  const before = new Devices(at)
  await before.ready()
  const blocks = Array.from({ length: 200 }, (_, i) => ({ i, text: String(i % 10).repeat(50_000) }))
  await before.feed.append(blocks[0] as never)
  for (const block of blocks) await before.history.append(block as never)
  const own = before.store.get({ name: 'previews' })
  await own.append(b4a.from('kept'))
  const topic = b4a.toString(before.feed.discoveryKey, 'hex')
  const { saved } = before
  // An always-on device, which finds the phone by the feed it was linked at.
  saved.devices.push(device('pi', { keeps: ['irc'], asks: { name: 'a', encryption: saved.feed } }))
  await before.destroy()
  t.ok(size(at) > 9_000_000, 'big')

  const phone = new Devices(at, JSON.parse(JSON.stringify(saved)))
  t.teardown(() => phone.destroy())
  await phone.ready()
  phone.freshFeed()
  phone.leaveOld(phone.saved.old![0])
  phone.freshHistory()
  await phone.sweep()

  t.equal(phone.feed.length, 0)
  t.equal(phone.history.length, 0)
  t.equal(phone.saved.topic, topic, 'found where it was')
  t.equal(phone.saved.gone, undefined, 'nothing left to delete')
  t.equal(phone.saved.loose, undefined)
  t.equal(b4a.toString((await phone.store.get({ name: 'previews' }).get(0)) as never), 'kept')
  await phone.store.close()
  t.ok(size(at) < 1_000_000, 'small: ' + size(at))
})
