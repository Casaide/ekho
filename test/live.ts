import tap from 'bare-tap'
import os from 'bare-os'
import path from 'bare-path'
import b4a from 'b4a'
import Messenger from '../lib/messenger.ts'
import Linker from '../lib/linker.ts'
import Irc from '../lib/irc.ts'
import Trimmer, { MONTH } from '../lib/trimmer.ts'
import Profiles from '../lib/profiles.ts'
import Hub from '../lib/hub.ts'
import Mirror from '../lib/mirror.ts'
import { bytes } from '../lib/live.ts'
import type { Command } from '../lib/types.ts'
import { parse } from '../lib/code.ts'
import type { Saved } from '../lib/devices.ts'
import type { SavedState } from '../lib/messenger.ts'
import { jpegOf } from './crop.ts'
import { FakeLog, FakePairing, FakeStream, connect, typing } from './helpers.ts'

const { test } = tap

// A linked device told over its connection alone, as it runs, with no network:
// pairing carried by hand, and each connection one Noise stream.

function dir(name: string): string {
  return path.join(os.tmpdir(), 'ekho-test-' + name + '-' + Math.random().toString(16).slice(2))
}

async function until(check: () => unknown, ms = 10_000): Promise<boolean> {
  const end = Date.now() + ms
  while (!(await check())) {
    if (Date.now() > end) return false
    await wait(20)
  }
  return true
}

// Whether anything is left in an outbox.
async function some(outbox: any): Promise<boolean> {
  for (let i = 0; i < outbox.length; i++) if (await outbox.has(i)) return true
  return false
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
    ircChannels: opts.channels,
    // Slowly enough that no two lines are one paste.
    now: typing(),
    state: from?.messenger ?? null,
    linked: from !== null && from.link.hub !== null
  })
  const linker = new Linker(messenger, where, from?.link ?? null, {
    name,
    bootstrap: [],
    save: () => {
      if (opts.full?.() === true) return false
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

test('what the phone did leaves the outbox on both ends', lots, async (t) => {
  let { phone, mac, stream, conn } = await linked(t)
  const ana = mac.messenger.contacts.byNick('ana')!
  const said = (text: string) => stream.lines.filter((l) => l === 'PRIVMSG ana :' + text).length
  const theirs = await phone.linker.devices.outboxOf(phone.linker.devices.saved.devices[0])
  const mine = mac.linker.devices.outbox
  mac.messenger.send(ana, 'done')
  t.ok(await until(() => said('done') === 1))
  t.ok(await until(async () => !(await some(mine))), 'none left on the Mac, still connected')
  t.notOk(await some(theirs), 'nor on the phone')

  const { devices } = phone.linker
  const { stored } = devices
  let store = () => {}
  devices.stored = async () => {
    await new Promise<void>((resolve) => (store = resolve))
    const synced = devices.store.storage.fsyncs.completed
    await stored.call(devices)
    t.ok(devices.store.storage.fsyncs.completed > synced, 'on the disk')
  }
  mac.messenger.send(ana, 'kept')
  t.ok(await until(() => said('kept') === 1))
  await wait(100)
  t.ok((await some(mine)) && (await some(theirs)), 'neither goes before the phone has it on disk')
  devices.stored = stored
  store()
  t.ok(await until(async () => !(await some(mine))))

  await apart(conn, mac)
  mac.messenger.send(ana, 'waits')
  await mac.linker.mirror!.flushed()
  t.ok(await some(mine), 'what the phone has not done stays')
  mac.save()
  mac = await mac.again()
  connect(phone.linker.devices, mac.linker.devices)
  t.ok(await until(() => said('waits') === 1))
  t.ok(await until(async () => !(await some(mac.linker.devices.outbox))))
  mac.messenger.send(mac.messenger.contacts.byNick('ana')!, 'after')
  t.ok(await until(() => said('after') === 1), 'and what comes after goes')
  t.deepStrictEqual(['done', 'waits', 'after'].map(said), [1, 1, 1])
  t.ok(await until(() => lines(mac).length === 5))
})

test('what the phone cleared is not asked for again', lots, async (t) => {
  let { phone, mac, stream, conn } = await linked(t)
  // Still there on the Mac.
  mac.linker.devices.outbox.clear = async () => {}
  mac.messenger.send(mac.messenger.contacts.byNick('ana')!, 'done')
  t.ok(await until(() => stream.lines.includes('PRIVMSG ana :done')))
  const outbox = () => phone.linker.devices.outboxOf(phone.linker.devices.saved.devices[0])
  const theirs = await outbox()
  t.ok(await until(async () => !(await some(theirs))))
  await wait(300)
  t.notOk(await some(theirs))
  await apart(conn, mac)
  phone = await phone.again()
  stream = online(phone)
  connect(phone.linker.devices, mac.linker.devices)
  t.ok(await until(() => mac.linker.online))
  await wait(300)
  t.ok(await some(mac.linker.devices.outbox))
  t.notOk(await some(await outbox()))
  t.notOk(stream.lines.includes('PRIVMSG ana :done'), 'nor sent again')
})

// Four messages asked for by a linked device, for a phone to read.
async function asked(
  opts: { save?: (lasting: boolean) => boolean; stored?: () => Promise<void> } = {}
) {
  const outbox = new FakeLog<Command>()
  outbox.key = b4a.alloc(32, 7)
  const messenger = new Messenger({ mesh: true, ircChannel: '#mesh' })
  const ana = messenger.addContact({ nick: 'ana' })
  for (let local = 1; local <= 4; local++) {
    await outbox.append({ type: 'send', local, contact: ana.id, text: 'n' + local, via: null })
  }
  const hub = new Hub(messenger, null, opts)
  const told: any[] = []
  const live = {
    entry: (data: Uint8Array) => told.push(JSON.parse(b4a.toString(data))),
    state: () => true,
    close: () => {}
  }
  const hello = (key: string, start: number) =>
    hub.hello('mac', live as never, { outbox: 4, start, key, profiles: {} })
  const left = async () => {
    const has = await Promise.all([0, 1, 2, 3].map((i) => outbox.has(i)))
    return has.filter(Boolean).length
  }
  const sent = () => messenger.thread(ana).map((msg) => msg.text)
  return { outbox, hub, told, hello, left, sent, key: b4a.toString(outbox.key, 'hex') }
}

test('only what is saved as done for good is cleared', async (t) => {
  let room = 2
  let store = () => {}
  const stored = new Promise<void>((resolve) => (store = resolve))
  const { hub, outbox, left, sent } = await asked({
    save: (lasting) => !lasting || room-- > 0,
    stored: () => stored
  })
  const stop = hub.follow(outbox, 'mac')
  await wait(50)
  t.deepStrictEqual(sent(), ['n1', 'n2'])
  t.equal(await left(), 4, 'our copy is not on the disk yet')
  store()
  await wait(50)
  t.equal(await left(), 2, 'nor what is not done')
  stop()
  hub.close()
})

test('where an outbox starts counts for that one alone', async (t) => {
  const before = await asked()
  before.hello('ab'.repeat(32), 3)
  before.hub.follow(before.outbox, 'mac')
  await wait(50)
  t.deepStrictEqual(before.sent(), ['n1', 'n2', 'n3', 'n4'])
  const { outbox, upTo } = before.told.findLast((entry) => entry.type === 'clear')
  t.deepStrictEqual([outbox, upTo], [before.key, 4])
  before.hub.close()

  const now = await asked()
  now.hello(now.key, 3)
  now.hub.follow(now.outbox, 'mac')
  await wait(50)
  t.deepStrictEqual(now.sent(), ['n4'])
  now.hub.close()
})

test('a linked device clears as far as it is told, in this outbox', async (t) => {
  const { outbox, left, key } = await asked()
  const mirror = new Mirror(new Messenger(), null, outbox)
  mirror.listen('phone')
  mirror.hear('phone', { next: 1, type: 'clear', outbox: 'ab'.repeat(32), upTo: 4 })
  await wait(20)
  t.equal(await left(), 4)
  mirror.hear('phone', { next: 1, type: 'clear', outbox: key, upTo: 3 })
  await wait(20)
  t.equal(await left(), 1)
  t.deepStrictEqual(await Promise.all([mirror.start(), mirror.start()]), [3, 3])
  mirror.close()
})

test('a phone put back to before what it did passes over what is gone', lots, async (t) => {
  let { phone, mac, stream, conn } = await linked(t)
  const ana = mac.messenger.contacts.byNick('ana')!
  await wait(200)
  phone.save()
  const old = copy({ messenger: phone.messenger.toJSON(), link: phone.linker.devices.saved })
  for (const text of ['one more', 'two more']) mac.messenger.send(ana, text)
  t.ok(await until(() => stream.lines.includes('PRIVMSG ana :two more')))
  await apart(conn, mac)
  conn = connect(phone.linker.devices, mac.linker.devices)
  t.ok(await until(async () => !(await some(mac.linker.devices.outbox))))
  await apart(conn, mac)

  phone = await phone.again({ from: old })
  stream = online(phone)
  connect(phone.linker.devices, mac.linker.devices)
  mac.messenger.send(ana, 'after')
  t.ok(await until(() => stream.lines.includes('PRIVMSG ana :after')), 'not held up')
  t.notOk(
    stream.lines.some((l) => l.includes('more')),
    'and nothing goes twice'
  )
})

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

test(
  'older messages the phone removed go there too, at once or once connected',
  lots,
  async (t) => {
    const { phone, mac, say, conn } = await linked(t)
    say('two')
    await until(() => lines(mac).length === 2)
    const ana = phone.messenger.contacts.byNick('ana')!
    // Read on both, and a month ago to both.
    for (const on of [phone, mac]) {
      const theirs = on.messenger.contacts.byNick('ana')!
      on.messenger.markRead(theirs)
      on.messenger.thread(theirs)[0].time = 1
    }
    const month = () => new Trimmer(phone.messenger, { now: () => MONTH + 2 }).choose('month')
    month()
    t.deepStrictEqual(lines(phone), ['two'])
    t.ok(await until(() => lines(mac).length === 1), 'at once')
    t.deepStrictEqual(lines(mac), ['two'])

    await apart(conn, mac)
    for (const on of [phone, mac]) {
      on.messenger.thread(on.messenger.contacts.byNick('ana')!)[0].time = 1
    }
    month()
    t.equal(phone.messenger.thread(ana).length, 0)
    t.deepStrictEqual(lines(mac), ['two'], 'not told yet')
    connect(phone.linker.devices, mac.linker.devices)
    t.ok(await until(() => lines(mac).length === 0), 'and what went while apart')
  }
)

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
    const { phone, mac, say, conn } = await linked(t, { phone: { keep: 5 }, mac: { keep: 5 } })
    // As the older ones left it: a feed, read on the other end, and only the
    // newest of the chat.
    const [device] = phone.linker.devices.saved.devices
    const { hub } = mac.linker.devices.saved
    phone.messenger.save(phone.messenger.contacts.byNick('ana')!, true)
    await apart(conn, mac)
    delete device.live
    await (phone.linker as any)._open(phone.linker.hub)
    for (let i = 0; i < 8; i++) say('line ' + i)
    await phone.linker.hub!.flushed()
    const feed: any = phone.linker.devices.feed
    const copy: any = mac.linker.devices.store.get({
      key: feed.key,
      valueEncoding: 'json',
      encryption: { key: b4a.from(phone.linker.devices.saved.feed, 'hex') }
    })
    await copy.ready()
    const all = copy.download({ start: 0, end: feed.length })
    const one = phone.linker.devices.store.replicate(true)
    one.pipe(mac.linker.devices.store.replicate(false)).pipe(one)
    await all.done()
    one.destroy()
    Object.assign(hub!, { key: b4a.toString(feed.key, 'hex'), applied: feed.length })
    hub!.encryption = phone.linker.devices.saved.feed
    await mac.stop()
    delete hub!.live
    delete mac.linker.devices.saved.copies
    delete mac.linker.devices.saved.goneKeys
    const cut = (on: Running) => {
      const state = JSON.parse(JSON.stringify(on.messenger.toJSON()))
      delete state.cut
      for (const id in state.threads) state.threads[id] = state.threads[id].slice(-5)
      return { messenger: state, link: JSON.parse(JSON.stringify(on.linker.devices.saved)) }
    }
    const newer = await phone.again({ from: cut(phone) })
    t.ok(newer.feed() > 0)
    const upgraded = await mac.again({ from: { ...cut(newer), link: cut(mac).link } })
    t.equal(lines(upgraded).length, 5)

    connect(newer.linker.devices, upgraded.linker.devices)
    t.ok(await until(() => newer.linker.devices.saved.devices[0].live))
    t.ok(await until(() => newer.feed() === 0))
    t.ok(await until(() => newer.linker.devices.saved.gone === undefined), 'deleted')
    t.ok(await until(() => lines(upgraded).length === 9), 'and all of it back')
    t.deepStrictEqual(lines(upgraded).slice(0, 2), ['one', 'line 0'])
    t.ok(await until(() => upgraded.linker.devices.saved.copies === undefined))
    t.ok(await until(() => upgraded.linker.devices.saved.goneKeys === undefined))
  }
)

test('a log not read for lost messages yet is kept', lots, async (t) => {
  const { phone } = await linked(t)
  await (phone.linker as any)._open(phone.linker.hub)
  t.ok(phone.feed() > 0)
  delete phone.linker.devices.saved.recovered
  phone.linker.forget('mac')
  await wait(500)
  t.equal(phone.feed(), 0, 'a new one for the next')
  t.ok(phone.linker.devices.saved.unread)
  t.equal(phone.linker.devices.saved.gone, undefined)
})

test('told over the very connection it was linked on', lots, async (t) => {
  const pairing = new FakePairing()
  const phone = await device(t, 'phone', pairing)
  const stream = online(phone)
  stream.serve(':ana!u@h PRIVMSG kai :one\r\n')
  const mac = await device(t, 'mac', pairing)
  phone.linker.open()
  mac.linker.devices.need('join')
  connect(phone.linker.devices, mac.linker.devices)
  await until(() => mac.linker.devices.swarm.connections.size === 1)
  await mac.linker.join(parse(phone.linker.code!)!)
  t.ok(await until(() => lines(mac).length === 1, 3000))
  t.ok(mac.linker.online)
})

test('someone deleted, with a message to them that never went', lots, async (t) => {
  const { phone, mac, say } = await linked(t)
  const to = mac.messenger.contacts.byNick('ana')!
  const long = mac.messenger.send(to, 'x'.repeat(1001))
  t.ok(await until(() => long.state === 'failed'), 'refused, and said while connected')
  t.equal(long.reason, 'REFUSED')
  phone.messenger.forget(phone.messenger.contacts.byNick('ana')!)
  t.ok(await until(() => mac.messenger.contacts.byNick('ana') === null))
  phone.linker.hub!.snapshot()
  say('hi', 'bob')
  t.ok(await until(() => lines(mac, 'bob').length === 1))
  t.equal(mac.messenger.contacts.byNick('ana'), null)
})

test('what never went stays where it was written', lots, async (t) => {
  const { phone, mac, say } = await linked(t)
  const long = mac.messenger.send(mac.messenger.contacts.byNick('ana')!, 'x'.repeat(1001))
  await until(() => long.state === 'failed')
  long.time = phone.messenger.thread(phone.messenger.contacts.byNick('ana')!)[0].time + 1
  say('two')
  await until(() => lines(mac).length === 3)
  phone.linker.hub!.snapshot()
  await wait(1500)
  t.deepStrictEqual(
    lines(mac).map((l) => l.slice(0, 3)),
    ['one', 'xxx', 'two']
  )
})

test('a phone that can save nothing sends nothing and tells nothing', lots, async (t) => {
  let full = false
  const { phone, mac, stream, say } = await linked(t, { phone: { full: () => full } })
  await wait(1200)
  full = true
  const msg = mac.messenger.send(mac.messenger.contacts.byNick('ana')!, 'hello')
  say('two')
  await wait(1500)
  t.equal(stream.lines.filter((l) => l.includes('hello')).length, 0)
  t.deepStrictEqual(lines(mac), ['one', 'hello'])
  t.equal(msg.state, 'sending')
  full = false
  t.ok(await until(() => lines(mac).includes('two'), 15_000))
  t.ok(await until(() => msg.state === 'sent', 15_000))
  t.equal(stream.lines.filter((l) => l.includes('hello')).length, 1)
  t.equal(phone.linker.devices.saved.devices[0].done, 1)
})

test('two people joined on the phone while connected keep all they said', lots, async (t) => {
  const { phone, mac, say } = await linked(t, { phone: { keep: 5 } })
  for (let i = 0; i < 6; i++) say('ana ' + i)
  for (let i = 0; i < 2; i++) say('bob ' + i, 'bob')
  t.ok(await until(() => lines(mac).length === 7 && lines(mac, 'bob').length === 2))
  const { contacts } = phone.messenger
  phone.messenger.join(contacts.byNick('bob')!, contacts.byNick('ana')!)
  t.ok(await until(() => lines(mac, 'bob').length === 9))
})

test('someone muted on the phone takes only their lines', lots, async (t) => {
  const { phone, mac, stream } = await linked(t, { phone: { keep: 5 } })
  const room = phone.messenger.addChannel('#x')
  const say = (who: string, text: string) => stream.serve(`:${who}!u@h PRIVMSG #x :${text}\r\n`)
  for (let i = 0; i < 6; i++) say('ana' + i, 'line ' + i)
  say('spam', 'buy now')
  const there = () => {
    const contact = mac.messenger.contacts.get(room.id)
    return contact === null ? 0 : mac.messenger.thread(contact).length
  }
  t.ok(await until(() => there() === 7))
  const newer = await phone.again({ channels: ['#x'] })
  online(newer)
  connect(newer.linker.devices, mac.linker.devices)
  await until(() => mac.linker.online)
  newer.messenger.muteSender('irc:spam', 'spam')
  t.ok(await until(() => there() === 6))
  await wait(300)
  t.equal(there(), 6)
})

test('linked to the same phone again, the older messages stay', lots, async (t) => {
  const { phone, mac, stream } = await linked(t, { phone: { keep: 5 } })
  const room = phone.messenger.addChannel('#x')
  for (let i = 0; i < 9; i++) stream.serve(`:a${i}!u@h PRIVMSG #x :line ${i}\r\n`)
  const there = () => {
    const contact = mac.messenger.contacts.get(room.id)
    return contact === null ? 0 : mac.messenger.thread(contact).length
  }
  t.ok(await until(() => there() === 9))
  await mac.linker.unlink()
  phone.linker.forget('mac')
  phone.linker.open()
  await mac.linker.join(parse(phone.linker.code!)!)
  connect(phone.linker.devices, mac.linker.devices)
  t.ok(await until(() => mac.linker.devices.saved.hub!.live))
  t.equal(there(), 9)
})

test('away for longer than the phone sends of a chat, nothing is missing', lots, async (t) => {
  const { phone, mac, say, conn } = await linked(t, { phone: { keep: 5 } })
  phone.messenger.save(phone.messenger.contacts.byNick('ana')!, true)
  await wait(1200)
  await apart(conn, mac)
  for (let i = 0; i < 12; i++) say('line ' + i)
  connect(phone.linker.devices, mac.linker.devices)
  t.ok(await until(() => lines(mac).length === 13))
})

test('linked to the same phone again after a long time, nothing is missing', lots, async (t) => {
  const { phone, mac, say } = await linked(t, { phone: { keep: 3 } })
  phone.messenger.save(phone.messenger.contacts.byNick('ana')!, true)
  await wait(1200)
  await mac.linker.unlink()
  phone.linker.forget('mac')
  // Something of its own meanwhile, with a later number.
  const own = online(mac)
  own.serve(':ana!u@h PRIVMSG kai :to the mac\r\n')
  await wait(50)
  for (let i = 0; i < 9; i++) say('line ' + i)
  phone.linker.open()
  await mac.linker.join(parse(phone.linker.code!)!)
  const conn = connect(phone.linker.devices, mac.linker.devices)
  const all = () => lines(mac).filter((l) => l !== 'to the mac').length
  t.ok(await until(() => all() === 10))
  await apart(conn, mac)
  for (let i = 0; i < 9; i++) say('more ' + i)
  connect(phone.linker.devices, mac.linker.devices)
  t.ok(await until(() => all() === 19))
})

test('someone muted in a channel keeps all they said to you', lots, async (t) => {
  const { phone, mac, say } = await linked(t, { phone: { keep: 3 } })
  phone.messenger.save(phone.messenger.contacts.byNick('ana')!, true)
  for (let i = 0; i < 8; i++) say('line ' + i)
  t.ok(await until(() => lines(mac).length === 9))
  phone.messenger.muteSender('irc:ana', 'ana')
  await wait(1500)
  t.equal(lines(mac).length, 9)
})

test('a message from before an update waits, and goes once', lots, async (t) => {
  const { phone, mac, stream, conn } = await linked(t)
  await wait(1200)
  await apart(conn, mac)
  const msg = mac.messenger.send(mac.messenger.contacts.byNick('ana')!, 'hello')
  await mac.linker.mirror!.flushed()
  // As an older ekho saves it when it starts again.
  msg.state = 'failed'
  msg.reason = 'INTERRUPTED'
  mac.save()
  const newer = await mac.again()
  const again = newer.messenger.thread(newer.messenger.contacts.byNick('ana')!).at(-1)!
  t.equal(again.state, 'sending')
  connect(phone.linker.devices, newer.linker.devices)
  t.ok(await until(() => again.state === 'sent'))
  t.equal(stream.lines.filter((l) => l.includes('hello')).length, 1)
})

test('unlinked while all of it is being taken', lots, async (t) => {
  const { phone, mac } = await linked(t)
  const mirror: any = mac.linker.mirror
  const unread = mirror._unread.bind(mirror)
  let asked = false
  mirror._unread = async (done: number) => {
    asked = true
    await wait(300)
    return unread(done)
  }
  phone.linker.hub!.snapshot()
  await until(() => asked)
  await mac.linker.unlink()
  await wait(500)
  t.equal(mac.messenger.remote, null)
  t.equal(mac.messenger.mirrored, false)
})

test('a late line read on the Mac stays read', lots, async (t) => {
  const { phone, mac, say, conn } = await linked(t)
  say('two')
  await until(() => lines(mac).length === 2)
  const ana = phone.messenger.contacts.byNick('ana')!
  phone.messenger.markRead(ana)
  phone.messenger.thread(ana)[0].unseen = true
  mac.messenger.markRead(mac.messenger.contacts.byNick('ana')!)
  await wait(1200)
  await apart(conn, mac)
  phone.messenger.thread(ana)[0].unseen = true
  connect(phone.linker.devices, mac.linker.devices)
  await until(() => mac.linker.online)
  await wait(500)
  t.equal(mac.messenger.unread(mac.messenger.contacts.byNick('ana')!), 0)
})

test('what is not a state changes nothing', lots, async (t) => {
  const { phone, mac, say } = await linked(t)
  const [{ live }] = [...phone.linker.hub!.lives.values()]
  for (const bad of [{ type: 'state' }, { type: 'state', state: { contacts: 1 } }, {}]) {
    live.state(bad)
    live.entry(bytes(bad))
  }
  say('two')
  t.ok(await until(() => lines(mac).length === 2))
})

test('a busy chat is not saved for each line', lots, async (t) => {
  let saves = 0
  const { say, mac } = await linked(t, { phone: { full: () => (saves++, false) } })
  await wait(1200)
  saves = 0
  for (let i = 0; i < 20; i++) {
    say('line ' + i)
    await wait(100)
  }
  t.ok(saves <= 4, saves + ' saves in two seconds')
  t.ok(await until(() => lines(mac).length === 21))
})

test(
  'each connection is offered for photos, but never to a device that keeps irc',
  lots,
  async (t) => {
    const { phone, mac } = await linked(t)
    const ends: string[] = []
    phone.linker.on('connected', (_conn: any, key: any) =>
      ends.push('phone ' + phone.linker.shows(key))
    )
    mac.linker.on('connected', () => ends.push('mac'))
    connect(phone.linker.devices, mac.linker.devices)
    t.ok(await until(() => ends.length === 2))
    phone.linker.emit('link', '#bansko', 'sx8', true)
    t.deepStrictEqual(ends.sort(), ['mac', 'phone true'], 'a place linked is not a connection')
    const [device] = phone.linker.devices.saved.devices
    phone.linker.forget(device.name)
    t.notOk(phone.linker.shows(device.swarm))
  }
)
