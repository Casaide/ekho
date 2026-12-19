import tap from 'bare-tap'
import AnyPath from 'anypath'
import IrcCarrier from 'anypath/irc'
import { Recorder, RemoteCarrier } from 'anypath/history'
import type { Ask, Record } from 'anypath/history'
import Irc from '../lib/irc.ts'
import Messenger from '../lib/messenger.ts'
import { FakeLog, FakeStream, clock, settle } from './helpers.ts'

const { test } = tap

// The phone's Messenger with a linked device's IRC as a path of its own,
// as lib/linker.ts adds it: that device's IRC client on a fake stream, its
// paths recorded into its history core, the phone's asks done there.
async function linked() {
  const c = clock()
  const piStream = new FakeStream()
  const piIrc = new Irc(piStream as never, { nick: 'kai' })
  const piCarrier = new IrcCarrier({ now: c.now })
  piCarrier.attach(piIrc)
  const piPaths = new AnyPath([piCarrier])
  const piHistory = new FakeLog<Record>()
  const piRecorder = new Recorder(piPaths, piHistory, { now: c.now, every: 0 })
  const phoneAsks = new FakeLog<Ask>()
  piRecorder.follow(phoneAsks, 'phone')

  const phone = new Messenger({ mesh: true, ircChannel: '#mesh', now: c.now })
  phone.addChannel('#mesh')
  const remote = new RemoteCarrier('irc via pi', 'irc', piHistory, phoneAsks, {
    self: 'phone',
    caps: phone.ircCarrier.caps,
    now: c.now
  })
  phone.paths.add(remote)

  const sync = async () => {
    await piRecorder.flushed()
    await remote.flushed()
    await settle()
    await piRecorder.flushed()
    await remote.update()
  }
  return { c, piStream, piIrc, piRecorder, phone, remote, sync }
}

function welcome(stream: FakeStream) {
  stream.serve(':irc.example.net 001 kai :Welcome\r\n')
}

test('lines a linked device heard while the phone was off arrive, dated and unread', async (t) => {
  const { c, piStream, phone, sync } = await linked()
  welcome(piStream)
  c.tick(10 * 60_000)
  piStream.serve(':bo!u@h PRIVMSG kai :call me when you are back\r\n')
  piStream.serve(':ana!u@h PRIVMSG #mesh :anyone on the ridge?\r\n')
  c.tick(60 * 60_000)
  await sync()

  const bo = phone.contacts.byNick('bo')!
  t.deepStrictEqual(
    phone.thread(bo).map((m) => [m.text, m.time, m.via]),
    [['call me when you are back', 601_000, 'irc']]
  )
  t.equal(phone.unread(bo), 1)
  t.deepStrictEqual(
    phone.thread(phone.contacts.byNick('#mesh')!).map((m) => [m.from, m.text]),
    [['ana', 'anyone on the ridge?']]
  )
})

test('with only a linked device on IRC, the phone is on IRC through it', async (t) => {
  const { piStream, phone, sync } = await linked()
  t.equal(phone.status().irc, false)
  welcome(piStream)
  await sync()

  t.equal(phone.status().irc, true)
  t.equal(phone.route(), 'irc', 'the route says the network, not which device')
})

test('a message sent with the phone’s own IRC down goes out through the linked device', async (t) => {
  const { piStream, phone, sync } = await linked()
  welcome(piStream)
  await sync()
  piStream.lines.length = 0

  const ana = phone.addContact({ nick: 'ana' })
  const msg = phone.send(ana, 'on my way')
  t.equal(msg.via, 'irc')
  t.equal(msg.state, 'sending', 'until the other device says')
  await sync()

  t.deepStrictEqual(piStream.lines, ['PRIVMSG ana :on my way'])
  t.equal(msg.state, 'sent')
})

test('with its own IRC up, the phone uses it', async (t) => {
  const { piStream, phone, sync } = await linked()
  welcome(piStream)
  await sync()
  piStream.lines.length = 0

  const own = new FakeStream()
  phone.setIrc(new Irc(own as never, { nick: 'kai' }))
  own.serve(':irc.example.net 001 kai :Welcome\r\n')
  own.lines.length = 0

  const msg = phone.send(phone.addContact({ nick: 'ana' }), 'hi')
  t.equal(msg.state, 'sent')
  t.deepStrictEqual(own.lines, ['PRIVMSG ana :hi'])
  await sync()
  t.deepStrictEqual(piStream.lines, [], 'not both ways')
})

test('a line heard on the phone and in the linked device’s history shows once', async (t) => {
  const { piStream, phone, sync } = await linked()
  const own = new FakeStream()
  phone.setIrc(new Irc(own as never, { nick: 'kai' }))
  own.serve(':irc.example.net 001 kai :Welcome\r\n')
  welcome(piStream)

  own.serve(':ana!u@h PRIVMSG #mesh :same line\r\n')
  piStream.serve(':ana!u@h PRIVMSG #mesh :same line\r\n')
  await sync()

  t.deepStrictEqual(
    phone.thread(phone.contacts.byNick('#mesh')!).map((m) => m.text),
    ['same line']
  )
})

test('a linked device that can’t be reached isn’t the way onto IRC', async (t) => {
  const { piStream, phone, remote, sync } = await linked()
  welcome(piStream)
  await sync()
  t.equal(phone.status().irc, true)

  remote.reachable = () => false
  t.equal(phone.status().irc, false, 'whatever it last said')
  const msg = phone.send(phone.addContact({ nick: 'ana' }), 'hi')
  t.equal(msg.state, 'failed')
})
