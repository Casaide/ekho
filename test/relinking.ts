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
  const linker = new Linker(messenger, dir('phone'), null, { name: 'phone', bootstrap: [] })
  linker.devices.pairing = pairing
  // The last code shown, also once it's used.
  let shown = ''
  linker.on('change', () => (shown = linker.code ?? shown))
  linker.on('runner', () => linker.keep(SETUP))
  const stream = new FakeStream()
  t.teardown(() => linker.destroy())
  await linker.ready()
  const online = () => {
    messenger.setIrc(new Irc(stream as never, { nick: 'kai' }))
    stream.serve(':irc.example.net 001 kai :Welcome\r\n')
  }
  const said = (text: string) => stream.lines.filter((l) => l === 'PRIVMSG ana :' + text).length
  return { pairing, messenger, linker, online, said, code: () => shown }
}

type Phone = Awaited<ReturnType<typeof onPhone>>

async function onMac(t: any, phone: Phone) {
  const messenger = new Messenger({ mesh: true, ircChannel: '#mesh' })
  const linker = new Linker(messenger, dir('mac'), null, { name: 'mac', bootstrap: [] })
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

// `code`: link it; else start it again, linked. `meet`: the phone is there.
async function onPi(
  t: any,
  phone: Phone,
  name: string,
  where = dir(name),
  code = true,
  meet = true
) {
  const streams: FakeStream[] = []
  const dial = () => {
    const stream = new FakeStream()
    streams.push(stream)
    return { stream, destroy: () => stream.emit('close') }
  }
  const pi = new AlwaysOn(where, dial, { name, grace: 50, again: 50, bootstrap: [] })
  pi.devices.pairing = phone.pairing
  t.teardown(() => pi.destroy())
  if (code) phone.linker.open({ keeper: true })
  await pi.ready(code ? parse(phone.linker.code!) : null)
  if (meet) connect(phone.linker.devices, pi.devices)
  return { pi, streams, where }
}

test(
  'a Mac linked again, forgotten first or not, sends each message once',
  { timeout: 60_000 },
  async (t) => {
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
  }
)

test('what is left to delete waits while a connection is new', { timeout: 60_000 }, async (t) => {
  const phone = await onPhone(t)
  phone.online()
  const mac = await onMac(t, phone)
  await mac.link()
  await mac.linker.unlink()
  await mac.link()
  await wait(500)
  t.ok(mac.linker.devices.saved.gone, 'not deleted under it')
  t.ok(await until(() => mac.linker.devices.saved.gone === undefined))
})

test('a request to link that arrives twice links once', { timeout: 60_000 }, async (t) => {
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

test(
  'a code is for one device, and one for an always-on device for no other',
  { timeout: 60_000 },
  async (t) => {
    const phone = await onPhone(t)
    const mac = await onMac(t, phone)
    const other = await onMac(t, phone)

    phone.linker.open({ keeper: true })
    await mac.linker.join(parse(phone.linker.code!)!)
    t.ok(mac.linker.error!.includes('always-on'), 'said at once')

    phone.linker.open()
    const code = parse(phone.linker.code!)!
    await mac.linker.join(code)
    t.equal(phone.linker.code, null, 'used up')
    await other.linker.join(code)
    t.ok(mac.linker.linked)
    t.notOk(other.linker.linked)
    t.deepStrictEqual(phone.linker.state().devices, ['mac'])

    await other.link()
    t.deepStrictEqual(phone.linker.state().devices, ['mac', 'mac 2'], 'told apart by name')
  }
)

test(
  'an always-on device gets the login and the phone goes through it',
  { timeout: 60_000 },
  async (t) => {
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
  }
)

test(
  'what was sent through one always-on device is nothing to the next',
  { timeout: 60_000 },
  async (t) => {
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
  }
)

test(
  'an always-on device linked again by a new version starts afresh',
  { timeout: 60_000 },
  async (t) => {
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
  }
)

test(
  'an always-on device that lost the end of its history starts anew, with nothing missed',
  { timeout: 60_000 },
  async (t) => {
    const phone = await onPhone(t)
    const { pi, streams, where } = await onPi(t, phone, 'pi')
    await until(() => streams.length === 1)
    streams[0].serve(':irc.example.net 001 kai :Welcome\r\n')
    streams[0].serve(':bo!u@h PRIVMSG kai :one\r\n')
    t.ok(await until(() => phone.messenger.contacts.byNick('bo') !== null))
    const bo = phone.messenger.contacts.byNick('bo')!
    const before = phone.linker.devices.saved.devices[0].history!.key

    // The phone is away while it hears more, then loses power twice.
    for (const conn of phone.linker.devices.swarm.connections) conn.destroy()
    for (let n = 0; n < 20; n++) streams[0].serve(':bo!u@h PRIVMSG kai :missed ' + n + '\r\n')
    await pi.recorder!.flushed()
    await pi.destroy()
    for (let cuts = 0; cuts < 2; cuts++) {
      const file = path.join(where, 'keeper.json')
      const state = JSON.parse(b4a.toString(fs.readFileSync(file) as Uint8Array))
      state.written = 1000
      fs.writeFileSync(file, b4a.from(JSON.stringify(state)))
      const cut = await onPi(t, phone, 'pi', where, false, false)
      t.ok(cut.pi.renewed)
      await cut.pi.destroy()
    }

    const again = await onPi(t, phone, 'pi', where, false)
    t.ok(await until(() => phone.linker.devices.saved.devices[0].history!.key !== before))
    t.ok(await until(() => again.streams.length === 1), 'on IRC again')
    again.streams[0].serve(':irc.example.net 001 kai :Welcome\r\n')
    again.streams[0].serve(':ana!u@h PRIVMSG kai :two\r\n')
    t.ok(await until(() => phone.messenger.contacts.byNick('ana') !== null))
    // Said all at once, so shown as pasted (lib/pasted.ts).
    const lines = phone.messenger.thread(bo).flatMap((m) => m.text.split('\n'))
    t.equal(lines.length, 21, 'each line once')
    t.equal(new Set(lines).size, 21)
    t.equal(phone.linker.error, null)
    t.deepStrictEqual(phone.linker.devices.saved.devices[0].past, [])
    t.ok(await until(() => phone.messenger.ircUp()), 'and the phone is on IRC through it')
  }
)

test(
  'a code that’s refused leaves an always-on device linked as it was',
  { timeout: 60_000 },
  async (t) => {
    const phone = await onPhone(t)
    const { pi, where } = await onPi(t, phone, 'pi')
    await pi.destroy()

    const mac = await onMac(t, phone)
    await mac.link()
    const again = new AlwaysOn(where, () => ({ stream: new FakeStream(), destroy() {} }), {
      bootstrap: []
    })
    t.teardown(() => again.destroy())
    again.devices.pairing = phone.pairing
    const { hub } = again.devices.saved
    await t.rejects(again.ready(parse(phone.code())), /that code was used/)
    t.deepStrictEqual(again.devices.saved.hub, hub)
  }
)

test(
  'linked to another phone, an always-on device hands over nothing from the first',
  { timeout: 60_000 },
  async (t) => {
    const first = await onPhone(t)
    const { pi, streams, where } = await onPi(t, first, 'pi')
    await until(() => streams.length === 1)
    streams[0].serve(':irc.example.net 001 kai :Welcome\r\n')
    await until(() => first.messenger.ircUp())
    const { key, encryption } = first.linker.devices.saved.devices[0].history!
    await pi.destroy()

    const second = await onPhone(t)
    await onPi(t, second, 'pi', where)
    const given = JSON.stringify(second.linker.devices.saved)
    t.notOk(given.includes(key))
    t.notOk(given.includes(encryption))
  }
)

test('a request that isn’t one stops nothing after it', { timeout: 60_000 }, async (t) => {
  const phone = await onPhone(t)
  phone.online()
  const mac = await onMac(t, phone)
  await mac.link()
  await mac.linker.devices.outbox.session({ valueEncoding: 'binary' }).append(b4a.from('{no'))
  mac.say('hi')
  t.ok(await until(() => phone.said('hi') === 1))
})

test(
  'a code used once links nothing more, not even the same device again',
  { timeout: 60_000 },
  async (t) => {
    const phone = await onPhone(t)
    phone.online()
    const mac = await onMac(t, phone)
    await mac.link()
    await mac.linker.unlink()
    await mac.linker.join(parse(phone.code())!)
    t.notOk(mac.linker.linked)
    t.ok(mac.linker.error!.includes('that code was used'))

    await mac.link()
    phone.linker.forget('mac')
    const { hex, encoded } = phone.pairing.requests.at(-1)!
    await phone.pairing.send(hex, encoded)
    t.deepStrictEqual(phone.linker.state().devices, [], 'forgotten stays forgotten')
  }
)

test(
  'a phone starts with an always-on device off that has lines left to read',
  { timeout: 60_000 },
  async (t) => {
    const phone = await onPhone(t)
    await onPi(t, phone, 'pi')
    const { saved } = phone.linker.devices
    const [pi] = saved.devices
    pi.past = [{ ...pi.history!, read: 0, length: 5 }]
    const again = new Linker(new Messenger(), dir('phone'), saved, { name: 'phone', bootstrap: [] })
    t.teardown(() => again.destroy())
    await again.ready()
    t.equal(again.runsIrc(), true)
  }
)

test('what is kept for linked devices is counted, on both ends', { timeout: 60_000 }, async (t) => {
  const phone = await onPhone(t)
  const mac = await onMac(t, phone)
  t.equal(phone.linker.held(), 0)
  t.equal(mac.linker.held(), 0)

  await mac.link()
  t.ok(await until(() => mac.linker.devices.saved.hub!.live))
  t.equal(mac.linker.held(), 0, 'told live, so nothing is kept for it')
  t.equal(phone.linker.held(), 0)
  // One whose ekho is too old for that.
  await mac.linker.unlink()
  delete phone.linker.devices.saved.devices[0].live
  await phone.linker.hub!.open(phone.linker.devices.feed, '')
  t.ok(phone.linker.held() > 0)
  phone.linker.forget('mac')
  t.equal(phone.linker.held(), 0, 'nobody reads it any more')
  await onPi(t, phone, 'pi')
  t.ok(await until(() => phone.linker.held() > 0), 'its history')
  phone.linker.forget('pi')
  t.ok(await until(() => phone.linker.held() === 0))
})
