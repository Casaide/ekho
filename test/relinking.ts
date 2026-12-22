import tap from 'bare-tap'
import fs from 'bare-fs'
import os from 'bare-os'
import path from 'bare-path'
import b4a from 'b4a'
import Messenger from '../lib/messenger.ts'
import Linker from '../lib/linker.ts'
import AlwaysOn from '../lib/always-on.ts'
import Irc from '../lib/irc.ts'
import { parse } from '../lib/code.ts'
import type { KeepSetup } from '../lib/keeping.ts'
import { FakePairing, FakeStream, connect } from './helpers.ts'

const { test } = tap

// Linking as it runs, with no network: the messages of pairing carried by
// hand (FakePairing), and the connection between two devices one Noise stream.

const SETUP: KeepSetup = {
  on: true,
  server: { host: 'irc.example.net', port: 6697, tls: true },
  nick: 'kai',
  password: 'secret',
  channels: ['#mesh']
}

function dir(name: string): string {
  return path.join(os.tmpdir(), 'ekho-test-' + name + '-' + Math.random().toString(16).slice(2))
}

async function until(check: () => unknown, ms = 10_000): Promise<boolean> {
  const end = Date.now() + ms
  while (!check()) {
    if (Date.now() > end) return false
    await new Promise((resolve) => setTimeout(resolve, 20))
  }
  return true
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

// A phone on IRC, and the lines it sends there.
async function onPhone(t: any) {
  const pairing = new FakePairing()
  const messenger = new Messenger({ mesh: true, ircChannel: '#mesh' })
  const linker = new Linker(messenger, dir('phone'), null, { name: 'phone' })
  linker.devices.pairing = pairing
  linker.on('runner', () => linker.keep(SETUP))
  const stream = new FakeStream()
  t.teardown(() => linker.destroy())
  await linker.ready()
  const online = () => {
    messenger.setIrc(new Irc(stream as never, { nick: 'kai' }))
    stream.serve(':irc.example.net 001 kai :Welcome\r\n')
  }
  const said = (text: string) => stream.lines.filter((l) => l === 'PRIVMSG ana :' + text).length
  return { pairing, messenger, linker, online, said }
}

type Phone = Awaited<ReturnType<typeof onPhone>>

async function onMac(t: any, phone: Phone) {
  const messenger = new Messenger({ mesh: true, ircChannel: '#mesh' })
  const linker = new Linker(messenger, dir('mac'), null, { name: 'mac' })
  linker.devices.pairing = phone.pairing
  t.teardown(() => linker.destroy())
  await linker.ready()
  const link = async () => {
    phone.linker.open()
    await linker.join(parse(phone.linker.code!)!)
    connect(phone.linker.devices, linker.devices)
  }
  const say = (text: string) =>
    messenger.send(messenger.contacts.byNick('ana') ?? messenger.addContact({ nick: 'ana' }), text)
  return { messenger, linker, link, say }
}

// `code`: link it; else start it again, linked.
async function onPi(t: any, phone: Phone, name: string, where = dir(name), code = true) {
  const streams: FakeStream[] = []
  const dial = () => {
    const stream = new FakeStream()
    streams.push(stream)
    return { stream, destroy: () => stream.emit('close') }
  }
  const pi = new AlwaysOn(where, dial, { name, grace: 50, again: 50 })
  pi.devices.pairing = phone.pairing
  t.teardown(() => pi.destroy())
  if (code) phone.linker.open({ keeper: true })
  await pi.ready(code ? parse(phone.linker.code!) : null)
  connect(phone.linker.devices, pi.devices)
  return { pi, streams, where }
}

test('a Mac linked again, forgotten first or not, sends each message once', async (t) => {
  const phone = await onPhone(t)
  phone.online()
  const mac = await onMac(t, phone)

  await mac.link()
  t.equal(mac.linker.error, null)
  mac.say('one')
  t.ok(await until(() => phone.said('one') === 1))

  await mac.linker.unlink()
  await mac.link()
  mac.say('two')
  t.ok(await until(() => phone.said('two') === 1))

  phone.linker.forget('mac')
  t.deepStrictEqual(phone.linker.state().devices, [])
  mac.say('while forgotten')
  await mac.linker.unlink()
  await mac.link()
  mac.say('three')
  t.ok(await until(() => phone.said('three') === 1))

  await wait(300)
  t.deepStrictEqual(['one', 'two', 'while forgotten', 'three'].map(phone.said), [1, 1, 0, 1])
})

test('a request to link that arrives twice links once', async (t) => {
  const phone = await onPhone(t)
  phone.online()
  const mac = await onMac(t, phone)
  let linked = 0
  phone.linker.devices.on('linked', () => linked++)

  await mac.link()
  const [{ hex, encoded }] = phone.pairing.requests
  t.ok(await phone.pairing.send(hex, encoded), 'answered again')
  mac.say('hi')
  t.ok(await until(() => phone.said('hi') === 1))
  await wait(300)
  t.equal(phone.said('hi'), 1)
  t.equal(linked, 1)
})

test('a code is for one device, and one for an always-on device for no other', async (t) => {
  const phone = await onPhone(t)
  const mac = await onMac(t, phone)
  const other = await onMac(t, phone)

  phone.linker.open({ keeper: true })
  await mac.linker.join(parse(phone.linker.code!)!)
  t.ok(mac.linker.error!.includes('always-on'), 'said at once')

  phone.linker.open()
  const code = parse(phone.linker.code!)!
  await mac.linker.join(code)
  await other.linker.join(code)
  t.ok(mac.linker.linked)
  t.notOk(other.linker.linked)
  t.deepStrictEqual(phone.linker.state().devices, ['mac'])

  await other.link()
  t.deepStrictEqual(phone.linker.state().devices, ['mac', 'mac 2'], 'told apart by name')
})

test('an always-on device gets the login and the phone goes through it', async (t) => {
  const phone = await onPhone(t)
  const { pi, streams } = await onPi(t, phone, 'pi')
  t.ok(await until(() => streams.length === 1), 'it dials with the login it was given')
  streams[0].serve(':irc.example.net 001 kai :Welcome\r\n')
  t.ok(await until(() => phone.messenger.ircUp()))

  const ana = phone.messenger.addContact({ nick: 'ana' })
  const msg = phone.messenger.send(ana, 'my secret')
  t.ok(await until(() => streams[0].lines.includes('PRIVMSG ana :my secret')))
  t.ok(await until(() => msg.state === 'sent'))

  // Nothing of the phone's own, and nothing it writes is done.
  const saved = JSON.stringify(pi.devices.saved)
  t.notOk(saved.includes(phone.linker.devices.saved.feed))
  t.notOk(saved.includes(phone.linker.devices.saved.history!))
  const contact = { type: 'contact', id: 'made-up', name: 'eve', nodes: [], nicks: ['eve'] }
  await pi.devices.outbox.append(contact as never)
  await wait(300)
  t.equal(phone.messenger.contacts.byNick('eve'), null)

  phone.linker.forget('pi')
  t.equal(phone.messenger.paths.get('irc via pi'), null)
  t.ok(await until(() => !pi.phoneUp()))
})

test('what was sent through one always-on device is nothing to the next', async (t) => {
  const phone = await onPhone(t)
  const first = await onPi(t, phone, 'pi')
  await until(() => first.streams.length === 1)
  first.streams[0].serve(':irc.example.net 001 kai :Welcome\r\n')
  await until(() => phone.messenger.ircUp())
  const ana = phone.messenger.addContact({ nick: 'ana' })
  phone.messenger.send(ana, 'my secret')
  await until(() => first.streams[0].lines.includes('PRIVMSG ana :my secret'))
  phone.linker.forget('pi')

  const second = await onPi(t, phone, 'pi')
  await until(() => second.streams.length === 1)
  second.streams[0].serve(':irc.example.net 001 kai :Welcome\r\n')
  t.ok(await until(() => phone.messenger.ircUp()), 'the phone goes through the new one')
  const asked = first.pi.devices.saved.hub!.asks!
  t.notEqual(second.pi.devices.saved.hub!.asks!.key, asked.key)
  t.notEqual(second.pi.devices.saved.hub!.asks!.encryption, asked.encryption)
  await wait(300)
  t.notOk(second.streams[0].lines.includes('PRIVMSG ana :my secret'))
})

test('an always-on device linked again by a new version starts afresh', async (t) => {
  const where = dir('pi')
  fs.mkdirSync(where, { recursive: true })
  const old = { version: 2, hub: { key: 'a'.repeat(64) }, devices: [] }
  const setup = { ...SETUP, nick: 'before' }
  fs.writeFileSync(
    path.join(where, 'keeper.json'),
    b4a.from(JSON.stringify({ link: old, applied: 500, setup, push: null, phone: true }))
  )

  const phone = await onPhone(t)
  const { pi } = await onPi(t, phone, 'pi', where)
  t.ok(await until(() => pi.keeping!.setup?.nick === 'kai'), 'the login the phone gives it now')
  t.equal(pi.keeping!.irc, false)
  phone.online()
  t.ok(await until(() => pi.phoneUp()), 'and it hears the phone take the nick')
})

test('an always-on device that lost the end of its history starts anew, heard by the phone', async (t) => {
  const phone = await onPhone(t)
  const { pi, streams, where } = await onPi(t, phone, 'pi')
  await until(() => streams.length === 1)
  streams[0].serve(':irc.example.net 001 kai :Welcome\r\n')
  streams[0].serve(':bo!u@h PRIVMSG kai :one\r\n')
  t.ok(await until(() => phone.messenger.contacts.byNick('bo') !== null))
  await pi.destroy()
  const before = phone.linker.devices.saved.devices[0].history!.key

  const file = path.join(where, 'keeper.json')
  const state = JSON.parse(b4a.toString(fs.readFileSync(file) as Uint8Array))
  state.written += 1
  fs.writeFileSync(file, b4a.from(JSON.stringify(state)))
  const cut = await onPi(t, phone, 'pi', where, false)
  t.ok(cut.pi.renewed)
  await cut.pi.destroy()

  const again = await onPi(t, phone, 'pi', where, false)
  t.ok(await until(() => phone.linker.devices.saved.devices[0].history!.key !== before))
  t.ok(await until(() => again.streams.length === 1), 'on IRC again')
  again.streams[0].serve(':irc.example.net 001 kai :Welcome\r\n')
  again.streams[0].serve(':ana!u@h PRIVMSG kai :two\r\n')
  t.ok(await until(() => phone.messenger.contacts.byNick('ana') !== null))
  t.equal(phone.linker.error, null)
})
