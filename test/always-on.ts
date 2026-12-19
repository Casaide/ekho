import tap from 'bare-tap'
import os from 'bare-os'
import path from 'bare-path'
import createTestnet from 'hyperdht/testnet'
import Messenger from '../lib/messenger.ts'
import Linker from '../lib/linker.ts'
import AlwaysOn from '../lib/always-on.ts'
import { standIn, apply } from '../lib/keeping.ts'
import type { KeepSetup } from '../lib/keeping.ts'
import type Irc from '../lib/irc.ts'
import { parse } from '../lib/code.ts'
import { FakeStream } from './helpers.ts'

const { test } = tap

// The whole thing as it runs, with no devices: a phone and an always-on
// device on a local testnet, linked by code, their cores and swarm real,
// and the IRC server a fake stream on the always-on side.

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

async function until(check: () => boolean, ms = 30_000): Promise<boolean> {
  const end = Date.now() + ms
  while (!check()) {
    if (Date.now() > end) return false
    await new Promise((resolve) => setTimeout(resolve, 50))
  }
  return true
}

// An IRC server the always-on device dials: one fake stream per connection.
function server() {
  const streams: FakeStream[] = []
  const dial = () => {
    const stream = new FakeStream()
    streams.push(stream)
    return { stream, destroy: () => stream.emit('close') }
  }
  const last = () => streams.at(-1)!
  return { streams, dial, last }
}

// The phone, wired as app.ts wires it.
async function phone(bootstrap: unknown[], at = dir('phone')) {
  const messenger = new Messenger({ mesh: true, ircChannel: '#mesh' })
  messenger.addChannel('#mesh')
  const linker = new Linker(messenger, at, null, { name: 'phone', bootstrap })
  const irc: Irc = standIn((call) => linker.call(call))
  linker.on('kept', (entry: any) => apply(messenger, irc, entry))
  linker.on('keeper', () => linker.keep(SETUP))
  await linker.ready()
  return { messenger, linker, irc }
}

async function linked(t: any) {
  const testnet = await createTestnet(3)
  const { bootstrap } = testnet
  const p = await phone(bootstrap)
  const irc = server()
  const piDir = dir('pi')
  const pi = new AlwaysOn(piDir, irc.dial, { name: 'pi', bootstrap })
  t.teardown(async () => {
    await pi.destroy()
    await p.linker.destroy()
    await testnet.destroy()
  })

  p.linker.open()
  await p.linker.devices.announced()
  await pi.ready(parse(p.linker.code!))
  return { testnet, bootstrap, ...p, pi, piDir, irc }
}

function welcome(stream: FakeStream) {
  stream.serve(':irc.example.net 001 kai :Welcome\r\n')
}

test(
  'an always-on device links by code, and keeps IRC with the phone’s login',
  { timeout: 120_000 },
  async (t) => {
    const { linker, messenger, pi, irc } = await linked(t)

    t.equal(linker.keeper()?.name, 'pi', 'the phone knows it keeps IRC')
    t.ok(await until(() => irc.streams.length === 1), 'it dials the server the phone said')
    welcome(irc.last())

    t.ok(
      await until(() => messenger.irc !== null && messenger.irc.ready),
      'the phone is on IRC through it'
    )
    t.equal(pi.irc.state, 'on')
    t.equal(messenger.route(), 'irc')
  }
)

test(
  'lines said while the phone was away arrive, dated when they were said',
  { timeout: 120_000 },
  async (t) => {
    const { linker, messenger, irc } = await linked(t)
    t.ok(await until(() => irc.streams.length === 1))
    welcome(irc.last())
    t.ok(await until(() => messenger.irc !== null))

    // The phone sleeps, as Android pauses it with nothing keeping it running.
    await linker.suspend()
    const said = Date.now()
    irc.last().serve(':ana!u@h PRIVMSG #mesh :anyone on the ridge?\r\n')
    irc.last().serve(':bo!u@h PRIVMSG kai :call me when you are back\r\n')
    await new Promise((resolve) => setTimeout(resolve, 1000))
    t.equal(messenger.contacts.byNick('bo'), null, 'nothing reaches it asleep')

    await linker.resume()
    t.ok(await until(() => messenger.contacts.byNick('bo') !== null), 'back, it catches up')
    const bo = messenger.contacts.byNick('bo')!
    const [line] = messenger.thread(bo)
    t.equal(line.text, 'call me when you are back')
    t.ok(
      line.time >= said && line.time < said + 1000,
      'dated when it was said, not when it arrived'
    )
    t.equal(messenger.unread(bo), 1)
    t.deepStrictEqual(
      messenger.thread(messenger.contacts.byNick('#mesh')!).map((m) => m.text),
      ['anyone on the ridge?']
    )
  }
)

test(
  'what the phone sends goes out the always-on device’s connection',
  { timeout: 120_000 },
  async (t) => {
    const { messenger, irc } = await linked(t)
    t.ok(await until(() => irc.streams.length === 1))
    welcome(irc.last())
    t.ok(await until(() => messenger.irc !== null))
    irc.last().lines.length = 0

    const ana = messenger.addContact({ nick: 'ana' })
    const msg = messenger.send(ana, 'on my way')
    t.equal(msg.via, 'irc')
    t.ok(await until(() => irc.last().lines.includes('PRIVMSG ana :on my way')), 'sent by it')
  }
)

test(
  'restarted, the always-on device is still linked and reconnects by itself',
  { timeout: 120_000 },
  async (t) => {
    const { messenger, pi, piDir, irc, bootstrap } = await linked(t)
    t.ok(await until(() => irc.streams.length === 1))
    welcome(irc.last())
    t.ok(await until(() => messenger.irc !== null))

    await pi.destroy()
    const again = new AlwaysOn(piDir, irc.dial, { name: 'pi', bootstrap })
    t.teardown(() => again.destroy())
    await again.ready()

    t.ok(again.linked, 'no code needed')
    t.ok(await until(() => irc.streams.length === 2), 'it dials again with the login it kept')
    welcome(irc.last())
    irc.last().serve(':ana!u@h PRIVMSG kai :you there?\r\n')
    t.ok(
      await until(() => messenger.contacts.byNick('ana') !== null),
      'and the phone hears the new connection'
    )
  }
)

test(
  'logging out on the phone logs the always-on device out too',
  { timeout: 120_000 },
  async (t) => {
    const { linker, messenger, pi, irc } = await linked(t)
    t.ok(await until(() => irc.streams.length === 1))
    welcome(irc.last())
    t.ok(await until(() => messenger.irc !== null))

    linker.keep({ ...SETUP, on: false })
    t.ok(await until(() => pi.irc.state === 'off'), 'its IRC link is off')
    t.ok(await until(() => irc.last().lines.some((l) => l.startsWith('QUIT'))), 'it said goodbye')
  }
)

test('an always-on device with no code and no link says so', async (t) => {
  const testnet = await createTestnet(3)
  const pi = new AlwaysOn(dir('pi'), server().dial, { bootstrap: testnet.bootstrap })
  t.teardown(async () => {
    await pi.destroy()
    await testnet.destroy()
  })
  await t.rejects(pi.ready(), /not linked yet/)
})
