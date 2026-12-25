import tap from 'bare-tap'
import os from 'bare-os'
import path from 'bare-path'
import Messenger from '../lib/messenger.ts'
import Linker from '../lib/linker.ts'
import Irc from '../lib/irc.ts'
import Profiles from '../lib/profiles.ts'
import { bytes } from '../lib/live.ts'
import { parse } from '../lib/code.ts'
import type { Saved } from '../lib/devices.ts'
import type { SavedState } from '../lib/messenger.ts'
import { jpegOf } from './crop.ts'
import { FakePairing, FakeStream, connect, typing } from './helpers.ts'

const { test } = tap

// A linked device told over its connection alone, as it runs, with no network:
// pairing carried by hand, and each connection one Noise stream.

function dir(name: string): string {
  return path.join(os.tmpdir(), 'ekho-test-' + name + '-' + Math.random().toString(16).slice(2))
}

async function until(check: () => unknown, ms = 10_000): Promise<boolean> {
  const end = Date.now() + ms
  while (!check()) {
    if (Date.now() > end) return false
    await wait(20)
  }
  return true
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
const copy = <T>(value: T): T => JSON.parse(JSON.stringify(value))

type Kept = { messenger: SavedState; link: Saved }

// A device of either kind, which can be stopped and started again from what it
// last saved.
async function device(t: any, name: string, pairing: any, opts: any = {}) {
  const where = opts.where ?? dir(name)
  const from: Kept | null = opts.from ?? null
  let disk: Kept | null = from
  const messenger = new Messenger({
    mesh: true,
    ircChannel: '#mesh',
    keep: opts.keep,
    // Slowly enough that no two lines are one paste.
    now: typing(),
    state: from?.messenger ?? null,
    linked: from !== null && from.link.hub !== null
  })
  const linker = new Linker(messenger, where, from?.link ?? null, {
    name,
    bootstrap: [],
    recover: opts.recover ?? (async () => {}),
    save: () => {
      disk = copy({ messenger: messenger.toJSON(), link: linker.devices.saved })
      return true
    }
  })
  linker.devices.pairing = pairing
  linker.profiles = opts.profiles ?? null
  let over = false
  const stop = async () => {
    if (over) return
    over = true
    await linker.destroy()
  }
  t.teardown(stop)
  await linker.ready()
  return {
    messenger,
    linker,
    stop,
    save: () => (linker as any)._save(true),
    // Started again: from what was last saved, or `saved`.
    again: async (more: any = {}) => {
      await stop()
      return device(t, name, pairing, { ...opts, where, from: copy(disk), ...more })
    },
    feed: () => (linker.devices.feed as any).length
  }
}

type Running = Awaited<ReturnType<typeof device>>

function online(phone: Running): FakeStream {
  const stream = new FakeStream()
  phone.messenger.setIrc(new Irc(stream as never, { nick: 'kai' }))
  stream.serve(':irc.example.net 001 kai :Welcome\r\n')
  return stream
}

async function linked(t: any, opts: { phone?: any; mac?: any } = {}) {
  const pairing = new FakePairing()
  const phone = await device(t, 'phone', pairing, opts.phone)
  const stream = online(phone)
  const say = (text: string, who = 'ana') => stream.serve(`:${who}!u@h PRIVMSG kai :${text}\r\n`)
  say('one')
  const mac = await device(t, 'mac', pairing, opts.mac)
  phone.linker.open()
  await mac.linker.join(parse(phone.linker.code!)!)
  const conn = connect(phone.linker.devices, mac.linker.devices)
  t.ok(await until(() => mac.linker.devices.saved.hub!.live), 'told live')
  return { phone, mac, stream, say, conn }
}

function lines(on: Running, who = 'ana'): string[] {
  const contact = on.messenger.contacts.byNick(who)
  return contact === null ? [] : on.messenger.thread(contact).map((m) => m.text)
}

const lots = { timeout: 60_000 }

async function apart(conn: any, mac: Running) {
  conn.a.destroy()
  await until(() => !mac.linker.online)
}

test('a linked device has every chat and each change, and no feed is written', lots, async (t) => {
  const { phone, mac, say } = await linked(t)
  t.deepStrictEqual(lines(mac), ['one'])
  t.equal(mac.linker.online, true)

  say('two')
  t.ok(await until(() => lines(mac).length === 2))
  const ana = mac.messenger.contacts.byNick('ana')!
  const sent = mac.messenger.send(ana, 'from the mac')
  t.ok(await until(() => sent.state === 'sent'))
  t.deepStrictEqual(lines(phone), ['one', 'two', 'from the mac'])
  t.deepStrictEqual(lines(mac), lines(phone), 'one of each')

  phone.messenger.rename(phone.messenger.contacts.byNick('ana')!, 'Ana B')
  t.ok(await until(() => mac.messenger.contacts.byNick('ana')!.alias === 'Ana B'))
  t.equal(phone.feed(), 0)
  t.equal(mac.linker.held(), 0)
})

test('what happened while apart is there once connected, told as news once', lots, async (t) => {
  const { phone, mac, say, conn } = await linked(t)
  const news: string[] = []
  mac.messenger.on('message', (m: any) => news.push(m.text))
  const shown = mac.messenger.thread(mac.messenger.contacts.byNick('ana')!)[0]
  await apart(conn, mac)
  t.equal(mac.linker.online, false)

  say('while apart')
  say('someone new', 'marko')
  connect(phone.linker.devices, mac.linker.devices)
  t.ok(await until(() => lines(mac, 'marko').length === 1))
  t.deepStrictEqual(lines(mac), ['one', 'while apart'])
  t.deepStrictEqual(news.sort(), ['someone new', 'while apart'])
  t.equal(mac.messenger.thread(mac.messenger.contacts.byNick('ana')!)[0], shown, 'the same line')

  // Read there, so no news.
  connect(phone.linker.devices, mac.linker.devices)
  await wait(500)
  t.equal(news.length, 2)
})

test('sent while apart, it stays on screen, goes once, and through a restart', lots, async (t) => {
  let { phone, mac, stream, conn } = await linked(t)
  await apart(conn, mac)
  const ana = mac.messenger.contacts.byNick('ana')!
  mac.messenger.send(ana, 'later')
  await mac.linker.mirror!.flushed()
  mac.save()
  mac = await mac.again()
  const waiting = mac.messenger.thread(mac.messenger.contacts.byNick('ana')!).at(-1)!
  t.equal(waiting.text, 'later')
  t.equal(waiting.state, 'sending', 'not failed: the phone may have it still to read')

  connect(phone.linker.devices, mac.linker.devices)
  t.ok(await until(() => waiting.state === 'sent'))
  t.deepStrictEqual(lines(mac), ['one', 'later'])
  t.equal(stream.lines.filter((l) => l === 'PRIVMSG ana :later').length, 1)
})

test(
  'a phone that stops while sending never sends it twice, and it says failed',
  lots,
  async (t) => {
    let { phone, mac, stream, conn } = await linked(t)
    await wait(200)
    phone.save()
    // Its last save is from before it went out.
    let stopped = false
    const { send } = phone.messenger
    phone.messenger.send = () => {
      stopped = true
      throw new Error('stopped')
    }
    const msg = mac.messenger.send(mac.messenger.contacts.byNick('ana')!, 'lost')
    t.ok(await until(() => stopped))
    phone.messenger.send = send
    conn.a.destroy()
    phone = await phone.again()
    stream = online(phone)

    connect(phone.linker.devices, mac.linker.devices)
    t.ok(await until(() => msg.state === 'failed'))
    t.equal(stream.lines.filter((l) => l.includes('lost')).length, 0)
    t.deepStrictEqual(lines(mac), ['one', 'lost'], 'still there, to try again')

    mac.messenger.sendViaIrc(msg)
    t.ok(await until(() => msg.state === 'sent'))
    t.equal(stream.lines.filter((l) => l === 'PRIVMSG ana :lost').length, 1)
    t.deepStrictEqual(lines(mac), ['one', 'lost'])
  }
)

test('the phone saves what came before a linked device is told of it', lots, async (t) => {
  const { phone, mac, say, conn } = await linked(t)
  say('just now')
  t.ok(await until(() => lines(mac).length === 2))
  conn.a.destroy()
  const again = await phone.again()
  t.deepStrictEqual(lines(again), ['one', 'just now'])
})

test('older messages than the phone sends stay, and what it deleted goes', lots, async (t) => {
  const { phone, mac, say, conn } = await linked(t, { phone: { keep: 3 } })
  for (const text of ['two', 'three', 'four']) say(text)
  say('hi', 'marko')
  t.ok(await until(() => lines(mac, 'marko').length === 1))
  await apart(conn, mac)

  for (const text of ['five', 'six']) say(text)
  phone.messenger.forget(phone.messenger.contacts.byNick('marko')!)
  connect(phone.linker.devices, mac.linker.devices)
  t.ok(await until(() => lines(mac).includes('six')))
  t.deepStrictEqual(lines(mac), ['one', 'two', 'three', 'four', 'five', 'six'])
  t.equal(mac.messenger.contacts.byNick('marko'), null)
  t.deepStrictEqual(mac.messenger.toJSON().threads['irc:marko'], undefined)
})

test('two people joined as one keep the older messages of both', lots, async (t) => {
  const { phone, mac, say, conn } = await linked(t, { phone: { keep: 3 } })
  say('two', 'marko')
  for (const text of ['three', 'four', 'five']) say(text)
  say('six', 'marko')
  t.ok(await until(() => lines(mac, 'marko').length === 2))
  await apart(conn, mac)

  const { contacts } = phone.messenger
  phone.messenger.join(contacts.byNick('ana')!, contacts.byNick('marko')!)
  connect(phone.linker.devices, mac.linker.devices)
  t.ok(await until(() => mac.messenger.contacts.byNick('marko')!.nicks.includes('ana')))
  t.deepStrictEqual(lines(mac), ['one', 'two', 'three', 'four', 'five', 'six'])
})

test('a slow connection is told everything again once it catches up', lots, async (t) => {
  const { phone, mac, say } = await linked(t)
  const live: any = [...phone.linker.hub!.lives.values()][0].live
  const { _entry } = live
  live._entry = { send: () => false }
  const change = bytes({ type: 'nothing', text: 'x'.repeat(1_000_000) })
  for (let i = 0; i < 8; i++) live.entry(change)
  live._entry = _entry
  say('two')
  await wait(300)
  t.deepStrictEqual(lines(mac), ['one'], 'let go of')
  live._ondrain()
  t.ok(await until(() => lines(mac).length === 2))
})

test('a connection lost halfway through leaves the chats as they were', lots, async (t) => {
  const { phone, mac, say, conn } = await linked(t)
  await apart(conn, mac)
  const before = JSON.stringify(mac.messenger.toJSON().threads)
  say('two')

  const { a } = connect(phone.linker.devices, mac.linker.devices)
  const hub = phone.linker.hub as any
  const { hello } = hub
  hub.hello = (_key: string, live: any) => {
    const state = bytes(hub._state())
    live._size.send(state.byteLength)
    live._piece.send(state.subarray(0, state.byteLength - 1))
    setTimeout(() => a.destroy(), 200)
  }
  t.ok(await until(() => mac.linker.online))
  t.ok(await until(() => !mac.linker.online))
  t.equal(JSON.stringify(mac.messenger.toJSON().threads), before)

  hub.hello = hello
  connect(phone.linker.devices, mac.linker.devices)
  t.ok(await until(() => lines(mac).length === 2), 'and all of it the next time')
})

test('over two connections it follows the last, and the other when that goes', lots, async (t) => {
  const { phone, mac, say } = await linked(t)
  const second = connect(phone.linker.devices, mac.linker.devices)
  await wait(300)
  say('two')
  t.ok(await until(() => lines(mac).length === 2))
  second.b.destroy()
  await wait(300)
  t.equal(mac.linker.online, true)
  say('three')
  t.ok(await until(() => lines(mac).length === 3))
  t.deepStrictEqual(lines(mac), ['one', 'two', 'three'])
})

test('a phone whose chats were lost leaves the linked device’s as they are', lots, async (t) => {
  let { phone, mac, conn } = await linked(t)
  phone.save()
  await apart(conn, mac)
  const { link } = (await kept(phone)) as Kept
  phone = await phone.again({ from: { messenger: { contacts: [], threads: {} }, link } })
  online(phone).serve(':marko!u@h PRIVMSG kai :new\r\n')

  connect(phone.linker.devices, mac.linker.devices)
  t.ok(await until(() => /lost its chats/.test(mac.linker.error ?? '')))
  t.deepStrictEqual(lines(mac), ['one'])
  await wait(300)
  t.equal(mac.messenger.contacts.byNick('marko'), null)
})

function kept(on: Running): unknown {
  return copy({ messenger: on.messenger.toJSON(), link: on.linker.devices.saved })
}

test('an always-on device never gets the chats', lots, async (t) => {
  const { phone, mac } = await linked(t)
  const { devices } = phone.linker.devices.saved
  devices[0].keeps = ['irc']
  const before = phone.linker.hub!.lives.size
  connect(phone.linker.devices, mac.linker.devices)
  await wait(500)
  t.equal(before, 1)
  t.equal((phone.linker as any)._lives.size, 1, 'no other')
})

test('profiles come over it once, and again only when they change', lots, async (t) => {
  const mine = new Profiles()
  mine.set({ name: 'kai', about: '', picture: jpegOf(8, 8) })
  const theirs = new Profiles()
  const { phone, mac, conn } = await linked(t, {
    phone: { profiles: mine },
    mac: { profiles: theirs }
  })
  t.ok(await until(() => theirs.mine?.name === 'kai'))
  await apart(conn, mac)
  let came = 0
  mac.linker.mirror!.on('profile', () => came++)
  connect(phone.linker.devices, mac.linker.devices)
  await wait(500)
  t.equal(came, 0)
  mine.set({ name: 'kai b', about: '', picture: null })
  t.ok(await until(() => theirs.mine?.name === 'kai b'))
  t.equal(came, 1)
})

test(
  'linked by an older ekho, the logs go once told live, and once taken out of',
  lots,
  async (t) => {
    const taken: string[] = []
    const recover = (name: string) => async (feed: any) => {
      for (let i = 0; i < feed.length; i++) taken.push(name + ' ' + (await feed.get(i)).type)
    }
    const { phone, mac, say, conn } = await linked(t, {
      phone: { recover: recover('phone') },
      mac: { recover: recover('mac') }
    })
    // As the older ones left it: a feed, read on the other end.
    const [device] = phone.linker.devices.saved.devices
    const { hub } = mac.linker.devices.saved
    await apart(conn, mac)
    delete device.live
    delete hub!.live
    delete mac.linker.devices.saved.old
    delete mac.linker.devices.saved.goneKeys
    await (phone.linker as any)._open(phone.linker.hub)
    say('two')
    phone.save()
    mac.save()
    const newer = await phone.again()
    online(newer)
    t.ok(newer.feed() > 0)
    const upgraded = await mac.again()

    connect(newer.linker.devices, upgraded.linker.devices)
    t.ok(await until(() => newer.linker.devices.saved.devices[0].live))
    t.ok(await until(() => newer.feed() === 0))
    t.deepStrictEqual(lines(upgraded), ['one', 'two'])
    t.ok(await until(() => taken.includes('phone state')))
    t.ok(await until(() => newer.linker.devices.saved.old === undefined))
    t.ok(await until(() => newer.linker.devices.saved.gone === undefined), 'deleted')
    t.ok(await until(() => upgraded.linker.devices.saved.goneKeys === undefined))
  }
)

test('a log nothing was taken out of is kept', lots, async (t) => {
  const { phone } = await linked(t, {
    phone: {
      recover: async () => {
        throw new Error('no')
      }
    }
  })
  await (phone.linker as any)._open(phone.linker.hub)
  t.ok(phone.feed() > 0)
  phone.linker.forget('mac')
  await wait(500)
  t.equal(phone.feed(), 0, 'a new one for the next')
  t.equal(phone.linker.devices.saved.old!.length, 1)
  t.equal(phone.linker.devices.saved.gone, undefined)
})
