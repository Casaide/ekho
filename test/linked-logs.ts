import tap from 'bare-tap'
import os from 'bare-os'
import path from 'bare-path'
import fs from 'bare-fs'
import b4a from 'b4a'
import Irc from '../lib/irc.ts'
import Messenger from '../lib/messenger.ts'
import Hub from '../lib/hub.ts'
import type { Entry } from '../lib/hub.ts'
import Devices from '../lib/devices.ts'
import type { Device, Saved } from '../lib/devices.ts'
import AlwaysOn from '../lib/always-on.ts'
import Linker from '../lib/linker.ts'
import Mirror from '../lib/mirror.ts'
import type { Command } from '../lib/types.ts'
import { FakeLog, FakeStream, settle } from './helpers.ts'

const { test } = tap

function dir(): string {
  return path.join(os.tmpdir(), 'ekho-test-logs-' + Math.random().toString(16).slice(2))
}

function talking() {
  const stream = new FakeStream()
  const messenger = new Messenger({ mesh: true, ircChannel: '#mesh' })
  messenger.setIrc(new Irc(stream as never, { nick: 'kai' }))
  stream.serve(':irc.example.net 001 kai :Welcome\r\n')
  const say = (text: string) => stream.serve(`:ana!u@h PRIVMSG kai :${text}\r\n`)
  return { messenger, say }
}

async function until(check: () => boolean): Promise<boolean> {
  for (let i = 0; i < 200 && !check(); i++) await new Promise((resolve) => setTimeout(resolve, 50))
  return check()
}

function copy<T>(value: T): T {
  return JSON.parse(JSON.stringify(value))
}

function hex(key: Uint8Array): string {
  return b4a.toString(key, 'hex')
}

// Lines said at once are one message.
function heard(messenger: Messenger): string[] {
  const ana = messenger.contacts.byNick('ana')
  return ana === null ? [] : messenger.thread(ana).flatMap((m) => m.text.split('\n'))
}

// Between two devices, as their connection would: returns what cuts it.
function connect(a: Devices, b: Devices): () => void {
  const one = a.store.replicate(true) as any
  const other = b.store.replicate(false) as any
  one.on('error', () => {})
  other.on('error', () => {})
  one.pipe(other).pipe(one)
  return () => {
    one.destroy()
    other.destroy()
  }
}

// A phone that starts its feed anew every `most` bytes.
async function phoneOf(t: any, most: number) {
  const { messenger, say } = talking()
  const phone = new Linker(messenger, dir(), null, { most, settled: 0 })
  t.teardown(() => phone.destroy())
  await phone.ready()
  phone.devices.need('linked')
  return { phone, say }
}

// A Mac linked to it, as linking leaves both, not connected yet. `start` opens
// it, as it was last saved.
async function macOf(t: any, phone: Linker, name: string, opts: { old?: boolean } = {}) {
  const at = dir()
  const before = new Devices(at)
  await before.ready()
  const saved: Saved = before.saved
  const device: Device = {
    name,
    swarm: hex(before.keyPair.publicKey),
    outbox: { key: hex(before.outbox.key), encryption: saved.outbox },
    done: 0
  }
  if (opts.old !== true) device.starts = 0
  const given: any = await phone.devices._answer(device)
  phone.devices.saved.devices.push(device)
  phone.devices.emit('linked', device)
  saved.hub = { ...given, applied: 0, start: 0 }
  await before.destroy()

  let last = copy(saved)
  const running: Linker[] = []
  t.teardown(() => Promise.all(running.map((linker) => linker.destroy())))
  const start = async () => {
    const messenger = new Messenger({ mesh: true, ircChannel: '#mesh' })
    const linker = new Linker(messenger, at, copy(last))
    running.push(linker)
    linker.ready().catch(() => {})
    await until(() => linker.mirror !== null)
    const stop = async () => {
      last = copy(linker.devices.saved)
      running.splice(running.indexOf(linker), 1)
      await linker.destroy()
    }
    return { linker, messenger, stop }
  }
  return { device, start }
}

test('a feed a Mac keeps up with is cleared on both, and nothing is missed', async (t) => {
  const { phone, say } = await phoneOf(t, 20_000)
  const { start } = await macOf(t, phone, 'mac')
  const mac = await start()
  t.teardown(connect(phone.devices, mac.linker.devices))
  const said: string[] = []
  for (let i = 0; i < 60; i++) {
    said.push('line ' + i + ' ' + 'x'.repeat(300))
    say(said[i])
    if (i % 10 === 9) t.ok(await until(() => heard(mac.messenger).length === i + 1))
  }
  t.deepStrictEqual(heard(mac.messenger), said)

  t.ok(await until(() => (phone.devices.saved.feedFrom?.cleared ?? 0) > 0), 'cleared on the phone')
  t.ok(await until(() => (mac.linker.devices.saved.hub!.from ?? 0) > 0), 'and on the Mac')
  await settle()
  t.equal(await (phone.devices.feed as any).has(0), false)
  const held = phone.held()
  t.ok(held.bytes > 0 && held.bytes < (phone.devices.feed as any).byteLength)
  t.equal(held.old, null)
  t.equal(await mac.linker.devices.hubFeed.has(0), false, 'not fetched again')
})

test('a Mac away for long has everything once it’s back, and the feed is cleared only then', async (t) => {
  const { phone, say } = await phoneOf(t, 5_000)
  const { start } = await macOf(t, phone, 'mac')
  const first = await start()
  const cut = connect(phone.devices, first.linker.devices)
  say('before')
  t.ok(await until(() => heard(first.messenger).length === 1))
  cut()
  await first.stop()

  const said = ['before']
  for (let i = 0; i < 60; i++) {
    said.push('away ' + i + ' ' + 'x'.repeat(300))
    say(said[said.length - 1])
    await settle()
  }
  t.equal(phone.devices.saved.feedFrom!.cleared, 0, 'kept for it')

  const back = await start()
  t.teardown(connect(phone.devices, back.linker.devices))
  t.ok(await until(() => heard(back.messenger).length === said.length))
  t.deepStrictEqual(heard(back.messenger), said)
  t.ok(await until(() => phone.devices.saved.devices[0].starts! > 0))
  for (let i = 0; phone.devices.saved.feedFrom!.cleared === 0 && i < 300; i++) {
    said.push('back ' + i + ' ' + 'x'.repeat(300))
    say(said[said.length - 1])
    await settle()
  }
  t.ok(phone.devices.saved.feedFrom!.cleared > 0, 'then cleared')
  t.ok(await until(() => heard(back.messenger).length === said.length), 'and it goes on')
})

test('a Mac linked after the feed was cleared has every message', async (t) => {
  const { phone, say } = await phoneOf(t, 5_000)
  const other = await macOf(t, phone, 'mac')
  const mac = await other.start()
  t.teardown(connect(phone.devices, mac.linker.devices))
  let said = 0
  while ((phone.devices.saved.feedFrom?.cleared ?? 0) === 0 && said < 300) {
    say('line ' + said++ + ' ' + 'x'.repeat(300))
    await settle()
  }
  t.ok(phone.devices.saved.feedFrom!.cleared > 0)

  const { start } = await macOf(t, phone, 'laptop')
  const laptop = await start()
  t.teardown(connect(phone.devices, laptop.linker.devices))
  t.ok(await until(() => heard(laptop.messenger).length === said))
})

test('with a Mac on an older ekho linked, nothing is cleared', async (t) => {
  const { phone, say } = await phoneOf(t, 2_000)
  await macOf(t, phone, 'mac', { old: true })
  t.ok(await until(() => phone.devices.feed.length > 0))
  for (let i = 0; i < 30; i++) say('line ' + i + ' ' + 'x'.repeat(300))
  await settle()
  await phone.hub!.flushed()
  t.equal(phone.devices.saved.feedFrom, undefined)
  t.equal(phone.held().old, 'mac', 'and which one it is can be said')
  t.equal(await (phone.devices.feed as any).has(0), true)
})

test('a Mac unlinked deletes its copy of the feed', async (t) => {
  const { phone, say } = await phoneOf(t, 1_000_000)
  const { start } = await macOf(t, phone, 'mac')
  const mac = await start()
  t.teardown(connect(phone.devices, mac.linker.devices))
  say('hello')
  t.ok(await until(() => heard(mac.messenger).length === 1))
  const key = b4a.from(mac.linker.devices.saved.hub!.key, 'hex')

  await mac.linker.unlink()
  t.ok(await until(() => mac.linker.devices.saved.goneKeys === undefined))
  const left = mac.linker.devices.store.get({ key })
  await left.ready()
  t.equal(left.length, 0)
  await left.close()
})

test('a Mac linked again, with a copy too old to go on from, has every message', async (t) => {
  const { phone, say } = await phoneOf(t, 5_000)
  const other = await macOf(t, phone, 'laptop')
  const laptop = await other.start()
  t.teardown(connect(phone.devices, laptop.linker.devices))

  // As an ekho before left it on unlinking: a copy it says nothing of.
  const at = dir()
  const mac = new Devices(at)
  await mac.ready()
  t.teardown(() => mac.destroy())
  t.teardown(connect(phone.devices, mac))
  say('line 0')
  t.ok(await until(() => heard(laptop.messenger).length === 1))
  const given: any = await phone.devices._answer({ swarm: hex(mac.keyPair.publicKey) } as never)
  const copied = (await mac.remoteLog(given)) as any
  t.ok(await until(() => copied.length > 0 && copied.contiguousLength === copied.length))
  const { length } = copied
  await copied.close()
  await mac.destroy()

  for (let i = 1; (phone.devices.saved.feedFrom?.cleared ?? 0) <= length && i < 300; i++) {
    say('line ' + i + ' ' + 'x'.repeat(300))
    await settle()
  }
  t.ok(phone.devices.saved.feedFrom!.cleared > length)

  // What linking does before it follows the feed.
  const again = new Devices(at, mac.saved)
  await again.ready()
  t.teardown(() => again.destroy())
  t.teardown(connect(phone.devices, again))
  await again.forgetCopy(given.key)
  const feed = (await again.remoteLog(given)) as any
  t.ok(await until(() => feed.length === phone.devices.feed.length))
})

test('a Mac just past a start has a while before what’s before it goes', async (t) => {
  const { phone, say } = await phoneOf(t, 5_000)
  phone.settled = 60_000
  const { start, device } = await macOf(t, phone, 'mac')
  const mac = await start()
  t.teardown(connect(phone.devices, mac.linker.devices))
  const on = async (done: () => boolean) => {
    for (let i = 0; !done() && i < 200; i++) {
      say('line ' + i + ' ' + 'x'.repeat(300))
      await settle()
    }
  }
  await on(() => device.starts! > 0)
  t.ok(device.starts! > 0)
  for (let i = 0; i < 40; i++) say('more ' + i + ' ' + 'x'.repeat(300))
  await phone.hub!.flushed()
  await settle()
  t.equal(phone.devices.saved.feedFrom!.cleared, 0)
  device.startsAt! -= 60_000
  await on(() => phone.devices.saved.feedFrom!.cleared > 0)
  t.ok(phone.devices.saved.feedFrom!.cleared > 0)
})

test('an always-on device’s history is cleared on both once read, and how it is stays known', async (t) => {
  const { phone } = await phoneOf(t, 1_000_000)
  const at = dir()
  const before = new Devices(path.join(at, 'p2p'))
  await before.ready()
  const { saved } = before
  const device: Device = {
    name: 'pi',
    swarm: hex(before.keyPair.publicKey),
    outbox: { key: hex(before.outbox.key), encryption: saved.outbox },
    done: 0,
    keeps: ['irc'],
    history: { key: hex(before.history.key), encryption: saved.history!, read: 0 },
    asks: { name: 'ab', encryption: 'ab'.repeat(32) }
  }
  const { asks, ...given }: any = await phone.devices._answer(device)
  saved.hub = { ...given, applied: 0, asks: { ...asks, done: 0 } }
  await before.destroy()
  fs.writeFileSync(
    path.join(at, 'keeper.json'),
    JSON.stringify({ link: saved, applied: 0, setup: null })
  )

  const pi = new AlwaysOn(at, () => {
    throw new Error('no IRC here')
  })
  t.teardown(() => pi.destroy())
  await pi.ready()
  phone.devices.saved.devices.push(device)
  phone.devices.emit('linked', device)
  t.teardown(connect(phone.devices, pi.devices))

  const history = pi.devices.history as any
  const line = { type: 'sent', at: 1, sent: { id: 1 }, ask: null }
  const lines = async () => {
    await history.append(Array.from({ length: 1500 }, () => line))
    // What it says of its push comes on its own time.
    await new Promise((resolve) => setTimeout(resolve, 200))
    const { length } = history
    t.ok(await until(() => device.history!.read === length))
    t.ok(await until(() => phone.pushes.get('pi')?.read === length))
    await phone.trim()
    t.equal(device.history!.from, length - 1, 'gone from the phone, but the last')
    t.ok(phone.held().bytes < history.byteLength / 10, 'and not counted')
    return length - 1
  }
  const first = await lines()
  const push = phone.pushes.get('pi')!
  const { state } = push
  t.ok(state === 'off' || device.history!.said!.push !== undefined)
  t.equal(await history.has(10), true, 'not from the device yet')
  await lines()
  t.ok(await until(() => history.contiguousLength === 0), 'and now from there')
  t.equal(await history.has(first - 1), false)
  t.equal(await history.has(first), true)

  const [{ core }] = [...phone._histories.values()]
  t.equal(await core.has(first - 5), false, 'not fetched again')
  const { said } = device.history!
  t.ok(said!.irc !== undefined && said!.push !== undefined)
  t.equal(await core.has(said!.irc), true)

  // Followed again, as after a restart.
  phone.devices.emit('renewed', device)
  t.ok(await until(() => phone.pushes.get('pi') !== undefined && phone.pushes.get('pi') !== push))
  t.ok(await until(() => (phone.pushes.get('pi') as any)._resumed))
  t.equal(phone.pushes.get('pi')!.state, state)
  await history.append(line)
  t.ok(await until(() => device.history!.read === history.length), 'and goes on')

  // It starts another: the one before is read, so it goes.
  const old = device.history!.key
  phone.devices._renewed(device.swarm, {
    fresh: 1,
    history: { key: 'cd'.repeat(32), encryption: 'cd'.repeat(32) },
    past: [{ key: old, encryption: device.history!.encryption, length: history.length }]
  })
  t.ok(await until(() => phone.devices.saved.goneKeys === undefined))
  const left = phone.devices.store.get({ key: b4a.from(old, 'hex') })
  await left.ready()
  t.equal(await (left as any).has(said!.irc), false)
  await left.close()
})

test('a start a Mac never sent, or an odd one, changes nothing', async (t) => {
  const hub = new Hub(talking().messenger, new FakeLog<Entry>())
  await hub.ready()
  const outbox = new FakeLog<Command>()
  const starts: unknown[] = []
  hub.on('start', (key: unknown, at: unknown) => starts.push([key, at]))
  hub.follow(outbox, 'mac')
  await outbox.append({ type: 'start', at: 'x' } as never)
  await outbox.append({ type: 'start', at: -1 })
  await outbox.append({ type: 'start', at: 3 })
  await settle()
  t.deepStrictEqual(starts, [['mac', 3]])
})

test('a Mac doesn’t offer to delete at once until its phone says it can', (t) => {
  const mac = new Messenger({ mesh: true, ircChannel: '#mesh' })
  const mirror = new Mirror(mac, new FakeLog() as never, new FakeLog() as never)
  t.equal(mac.drops, false)
  mirror.close()
  t.equal(mac.drops, true)
})
