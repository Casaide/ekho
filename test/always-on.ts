import tap from 'bare-tap'
import os from 'bare-os'
import path from 'bare-path'
import fs from 'bare-fs'
import b4a from 'b4a'
import createTestnet from 'hyperdht/testnet'
import Messenger from '../lib/messenger.ts'
import Linker from '../lib/linker.ts'
import AlwaysOn from '../lib/always-on.ts'
import type { KeepSetup } from '../lib/keeping.ts'
import Irc from '../lib/irc.ts'
import { parse } from '../lib/code.ts'
import { deviceKeys, vapidKeys } from 'anypath/push'
import { FakeStream } from './helpers.ts'

const { test } = tap

// The whole thing as it runs, with no devices: a phone and an always-on
// device on a local testnet, linked by code, their cores and swarm real,
// and the IRC server fake streams. Each records what its own IRC hears into
// its own history core, and reads the other's.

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

// The IRC server the always-on device dials: one fake stream per connection.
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

function welcome(stream: FakeStream) {
  stream.serve(':irc.example.net 001 kai :Welcome\r\n')
}

// `keep`: hand the always-on device the IRC login as soon as it links.
async function linked(t: any, keep = true) {
  const testnet = await createTestnet(3)
  const { bootstrap } = testnet
  const messenger = new Messenger({ mesh: true, ircChannel: '#mesh' })
  messenger.addChannel('#mesh')
  const linker = new Linker(messenger, dir('phone'), null, { name: 'phone', bootstrap })
  if (keep) linker.on('runner', () => linker.keep(SETUP))
  await linker.ready()

  const irc = server()
  const piDir = dir('pi')
  const pi = new AlwaysOn(piDir, irc.dial, { name: 'pi', bootstrap, grace: 200, again: 200 })
  t.teardown(async () => {
    await pi.destroy()
    await linker.destroy()
    await testnet.destroy()
  })

  linker.open({ keeper: true })
  await linker.devices.announced()
  await pi.ready(parse(linker.code!))
  return { bootstrap, messenger, linker, pi, piDir, irc }
}

// The always-on device holding the nick, the phone on IRC through it.
async function holding(t: any) {
  const s = await linked(t)
  t.ok(await until(() => s.irc.streams.length === 1), 'it dials the server the phone said')
  welcome(s.irc.last())
  t.ok(await until(() => s.messenger.ircUp()), 'the phone is on IRC through it')
  return s
}

test(
  'linked by code, an always-on device runs IRC with the phone’s login',
  { timeout: 120_000 },
  async (t) => {
    const { linker, messenger, pi } = await holding(t)
    t.ok(linker.runsIrc())
    t.equal(pi.irc.state, 'on')
    t.equal(messenger.status().irc, true)
  }
)

test(
  'channels are found, joined and left through it, on the connection it has',
  { timeout: 120_000 },
  async (t) => {
    const { linker, messenger, irc } = await holding(t)
    const pi: any = messenger.paths.carriers.find((c) => c.name === 'irc via pi')
    const said = () => irc.last().lines
    const answer = pi.query('list', '')
    t.ok(await until(() => said().includes('LIST')), 'it asks the server')
    irc.last().serve(':s 322 kai #hills 12 :Walks\r\n:s 322 kai #mesh 40 :\r\n:s 323 kai :End\r\n')
    t.deepStrictEqual(await answer, {
      ok: true,
      value: [
        { name: '#mesh', users: 40, topic: '' },
        { name: '#hills', users: 12, topic: 'Walks' }
      ]
    })

    linker.keep({ ...SETUP, channels: ['#mesh', '#hills'] })
    t.ok(await until(() => said().includes('JOIN #hills')))
    linker.keep({ ...SETUP, channels: ['#hills'] })
    t.ok(await until(() => said().includes('PART #mesh')))
    t.equal(irc.streams.length, 1, 'never connected again')

    linker.keep({ ...SETUP, nick: 'kai2', channels: ['#hills'] })
    t.ok(await until(() => irc.streams.length === 2), 'another nick does')
  }
)

test(
  'lines it heard while the phone slept arrive, dated when they were said',
  { timeout: 120_000 },
  async (t) => {
    const { linker, messenger, irc } = await holding(t)

    await linker.suspend()
    const said = Date.now()
    irc.last().serve(':bo!u@h PRIVMSG kai :call me when you are back\r\n')
    irc.last().serve(':ana!u@h PRIVMSG #mesh :anyone on the ridge?\r\n')
    await new Promise((resolve) => setTimeout(resolve, 1000))
    t.equal(messenger.contacts.byNick('bo'), null, 'nothing reaches it asleep')

    await linker.resume()
    t.ok(
      await until(() => messenger.contacts.byNick('bo') !== null),
      'back, replication fills the gap'
    )
    const bo = messenger.contacts.byNick('bo')!
    const [line] = messenger.thread(bo)
    t.equal(line.text, 'call me when you are back')
    t.ok(line.time >= said && line.time < said + 1000, 'dated when it was said')
    t.equal(messenger.unread(bo), 1)
    t.ok(
      await until(() => messenger.thread(messenger.contacts.byNick('#mesh')!).length === 1),
      'channel lines too'
    )
  }
)

test('the phone sends through it while it holds the nick', { timeout: 120_000 }, async (t) => {
  const { messenger, irc } = await holding(t)
  irc.last().lines.length = 0

  const msg = messenger.send(messenger.addContact({ nick: 'ana' }), 'on my way')
  t.equal(msg.via, 'irc')
  t.ok(await until(() => irc.last().lines.includes('PRIVMSG ana :on my way')), 'sent by it')
  t.ok(await until(() => msg.state === 'sent'), 'and the phone hears how it went')
})

test('the phone asks whois through it while it holds the nick', { timeout: 120_000 }, async (t) => {
  const { messenger, irc } = await holding(t)
  const pi: any = messenger.paths.carriers.find((c) => c.name === 'irc via pi')
  const answer = pi.query('whois', 'ana')
  t.ok(await until(() => irc.last().lines.includes('WHOIS ana')), 'asked by it')
  irc.last().serve(':srv 311 kai ana u x.irc * :Ana\r\n:srv 318 kai ana :End\r\n')
  const got = await answer
  t.equal(got.ok, true)
  t.equal(got.value.host, 'x.irc', 'and the phone hears the answer')
})

test(
  'while the phone holds the nick, the always-on device waits its turn',
  { timeout: 120_000 },
  async (t) => {
    const { messenger, linker, pi, irc } = await linked(t, false)

    // The phone on IRC itself before the always-on device has the login.
    const own = new FakeStream()
    messenger.setIrc(new Irc(own as never, { nick: 'kai' }))
    own.serve(':irc.example.net 001 kai :Welcome\r\n')
    t.ok(await until(() => pi.phoneUp()), 'it sees the phone’s IRC is up')

    linker.keep(SETUP)
    await new Promise((resolve) => setTimeout(resolve, 1500))
    t.equal(irc.streams.length, 0, 'so it doesn’t dial')

    // The phone's connection goes; the always-on device takes over.
    own.emit('close')
    t.ok(await until(() => irc.streams.length === 1), 'until the phone’s IRC is down')
  }
)

test(
  'restarted, it’s still linked and connects again by itself',
  { timeout: 120_000 },
  async (t) => {
    const { messenger, pi, piDir, irc, bootstrap } = await holding(t)

    await pi.destroy()
    const again = new AlwaysOn(piDir, irc.dial, { name: 'pi', bootstrap, grace: 200, again: 200 })
    t.teardown(() => again.destroy())
    await again.ready()

    t.ok(again.linked, 'no code needed')
    t.ok(await until(() => irc.streams.length === 2), 'it dials again with the login it kept')
    welcome(irc.last())
    irc.last().serve(':ana!u@h PRIVMSG kai :you there?\r\n')
    t.ok(await until(() => messenger.contacts.byNick('ana') !== null), 'and the phone hears it')
  }
)

test(
  'it is given nothing said on the phone, and can’t have it do things',
  { timeout: 120_000 },
  async (t) => {
    const { messenger, linker, pi } = await linked(t)
    const { key } = pi.devices.saved.hub!
    t.equal(key, b4a.toString(linker.devices.keep.key, 'hex'), 'a core of its own')

    const before = messenger.contacts.all().length
    await pi.devices.outbox.append({
      type: 'contact',
      id: 'made-up',
      name: 'eve',
      nodes: [],
      nicks: ['eve']
    } as never)
    await new Promise((resolve) => setTimeout(resolve, 1000))
    t.equal(messenger.contacts.all().length, before, 'nothing it writes is done')
  }
)

// A copy of the always-on device's data from before its last lines, as a
// power cut on an SD card can leave it. The store's own guard against a
// copied folder is taken away, as a real cut leaves it in place.
// `knows`: its own record of how far it wrote survived the cut.
async function rolledBack(t: any, s: any, knows: boolean) {
  const { messenger, pi, piDir, irc, bootstrap } = s
  irc.last().serve(':ana!u@h PRIVMSG kai :one\r\n')
  t.ok(await until(() => messenger.contacts.byNick('ana') !== null), 'the phone has it')

  await pi.destroy()
  const before = piDir + '-before'
  fs.cpSync(piDir, before, { recursive: true })
  fs.rmSync(path.join(before, 'p2p', 'CORESTORE'))

  const again = new AlwaysOn(piDir, irc.dial, { name: 'pi', bootstrap, grace: 200, again: 200 })
  t.teardown(() => again.destroy())
  await again.ready()
  t.ok(await until(() => irc.streams.length === 2))
  welcome(irc.last())
  irc.last().serve(':bo!u@h PRIVMSG kai :two\r\n')
  t.ok(await until(() => messenger.contacts.byNick('bo') !== null), 'and the next')
  await again.destroy()
  if (knows) {
    fs.copyFileSync(path.join(piDir, 'keeper.json'), path.join(before, 'keeper.json'))
  }

  const older = new AlwaysOn(before, irc.dial, { name: 'pi', bootstrap, grace: 200, again: 200 })
  t.teardown(() => older.destroy())
  return older
}

// Started again as its service does, on the new cores it made: the phone
// hears of them as they connect and reads them from the start, with nobody
// linking anything.
async function startedAgain(t: any, s: any, older: AlwaysOn) {
  const { messenger, linker, irc, bootstrap } = s
  const before = linker.devices.saved.devices[0].history.key
  const told = new Promise((resolve) => linker.once('renewed', resolve))
  await older.destroy()
  const dials = irc.streams.length
  const newest = new AlwaysOn(older.dir, irc.dial, {
    name: 'pi',
    bootstrap,
    grace: 200,
    again: 200
  })
  // Its folder goes only once it's closed.
  t.teardown(async () => {
    await newest.destroy()
    fs.rmSync(older.dir, { recursive: true, force: true })
  })
  await newest.ready()
  t.ok(newest.linked, 'still linked')
  await told
  t.notEqual(linker.devices.saved.devices[0].history.key, before, 'which reads its new history')
  t.ok(await until(() => irc.streams.length > dials), 'on IRC again')
  welcome(irc.last())
  irc.last().serve(':dee!u@h PRIVMSG kai :back?\r\n')
  t.ok(
    await until(() => messenger.contacts.byNick('dee') !== null),
    'what it hears reaches the phone'
  )
  t.equal(linker.error, null, 'with nothing to say')
  const { read } = linker.devices.saved.devices[0].history
  t.ok(
    read > 0 && read <= newest.devices.history.length,
    'read so far in the new cores, not the old'
  )
}

// Writing on from there forks its history from the phone's copy. The phone
// stops taking it as holding IRC; it lets go of IRC and makes new cores.
test(
  'an always-on device whose history forked starts new cores by itself',
  { timeout: 120_000 },
  async (t) => {
    const s = await holding(t)
    const { messenger, linker } = s
    const older = await rolledBack(t, s, false)
    const unreadable = new Promise((resolve) => linker.once('unreadable', resolve))
    const renewed = new Promise((resolve) => older.once('renewed', resolve))
    await older.ready()

    await unreadable
    t.equal(messenger.paths.get('irc via pi'), null, 'the phone no longer goes through it')
    t.ok(linker.error!.startsWith("pi's history was damaged"), linker.error!)
    await renewed
    t.equal(older.irc.state, 'off', 'it let go of IRC, as it can record none of it')
    t.ok(older.devices.saved.fresh! > 0, 'new cores, to open next run')
    await startedAgain(t, s, older)
  }
)

// Knowing how far it wrote, it sees the end is missing before writing.
test(
  'an always-on device that lost the end of its history starts new cores, not a fork',
  { timeout: 120_000 },
  async (t) => {
    const s = await holding(t)
    const older = await rolledBack(t, s, true)
    await older.ready()

    t.ok(older.renewed, 'new cores, to open next run')
    t.equal(older.irc.state, 'off', 'and it never took the nick')
    await startedAgain(t, s, older)
  }
)

test(
  'it says how waking the phone goes, and forgetting it is said',
  { timeout: 120_000 },
  async (t) => {
    const { linker, pi } = await linked(t)
    const keys = deviceKeys()
    linker.push({
      endpoint: 'https://push.example.net/up/phone',
      p256dh: keys.publicKey,
      auth: keys.auth,
      vapid: vapidKeys(),
      names: ['kai'],
      saved: []
    })
    t.ok(await until(() => pi.wakes?.setups.has('phone') === true), 'it hears how to')
    t.ok(await until(() => linker.pushState() === 'waiting'), 'and the phone that it did')

    const forgot: string[] = []
    linker.on('forgot', (device: any) => forgot.push(device.name))
    linker.forget('pi')
    t.deepStrictEqual(forgot, ['pi'])
    t.equal(linker.pushState(), null)
  }
)

test('logging out on the phone logs it out too', { timeout: 120_000 }, async (t) => {
  const { linker, pi, irc } = await holding(t)

  linker.keep({ ...SETUP, on: false })
  t.ok(await until(() => pi.irc.state === 'off'), 'its IRC link is off')
  t.ok(await until(() => irc.last().lines.some((l) => l.startsWith('QUIT'))), 'it said goodbye')
})

test('with no code and no link, it says so', async (t) => {
  const testnet = await createTestnet(3)
  const pi = new AlwaysOn(dir('pi'), server().dial, { bootstrap: testnet.bootstrap })
  t.teardown(async () => {
    await pi.destroy()
    await testnet.destroy()
  })
  await t.rejects(pi.ready(), /not linked yet/)
})
