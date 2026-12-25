import tap from 'bare-tap'
import os from 'bare-os'
import path from 'bare-path'
import b4a from 'b4a'
import Irc from '../lib/irc.ts'
import Messenger from '../lib/messenger.ts'
import Hub from '../lib/hub.ts'
import type { Entry } from '../lib/hub.ts'
import Devices from '../lib/devices.ts'
import type { Device, Saved } from '../lib/devices.ts'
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
  const phone = new Linker(messenger, dir(), null, { most })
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

test('the history an always-on device keeps is cleared on both once read, but for its last word', async (t) => {
  const { phone } = await phoneOf(t, 1_000_000)
  const pi = new Devices(dir())
  await pi.ready()
  t.teardown(() => pi.destroy())
  const history = pi.history as any
  const state = (via: string) => ({
    type: 'carrier',
    at: 1,
    via,
    state: 'on',
    caps: phone.messenger.ircCarrier.caps,
    peers: []
  })
  const line = { type: 'sent', at: 1, sent: { id: 1 }, ask: null }
  await history.append([state('irc'), state('push')])
  await history.append(Array.from({ length: 1500 }, () => line))
  await history.append([state('irc'), state('push'), line])
  const last = 1502

  const device: Device = {
    name: 'pi',
    swarm: hex(pi.keyPair.publicKey),
    outbox: { key: hex(pi.outbox.key), encryption: pi.saved.outbox },
    done: 0,
    keeps: ['irc'],
    history: { key: hex(history.key), encryption: pi.saved.history!, read: 0 },
    asks: { name: 'ab', encryption: 'ab'.repeat(32) }
  }
  phone.devices.saved.devices.push(device)
  phone.devices.emit('linked', device)
  t.teardown(connect(phone.devices, pi))
  t.ok(await until(() => device.history!.read === 1505))
  t.ok(await until(() => phone.pushes.get('pi')!.read === 1505))

  await phone.trim()
  t.equal(device.history!.from, last)
  await phone.kept.flushed()
  const keep = phone.devices.keep as any
  const quiet = keep.length
  const more = Array.from({ length: 1500 }, () => line)
  await history.append([...more, state('irc'), state('push')])
  t.ok(await until(() => device.history!.read === 3007))
  t.ok(await until(() => phone.pushes.get('pi')!.read === 3007))
  await phone.trim()
  t.equal(device.history!.from, 3005)
  await phone.kept.flushed()
  t.equal(keep.length, quiet + 1, 'the always-on device is told the time after')
  const told = await keep.get(keep.length - 1)
  t.deepStrictEqual(told, { type: 'read', to: device.swarm, core: hex(history.key), at: last })

  await settle()
  const [ref] = [...phone._histories.values()]
  t.equal(await ref.core.has(3004), false, 'not fetched again')
  t.equal(await ref.core.has(3005), true)

  // Followed again, as after a restart: how its IRC is, is still known.
  phone.devices.emit('renewed', device)
  t.ok(await until(() => phone.pushes.get('pi')?.state === 'on'))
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
