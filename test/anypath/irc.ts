import test from 'brittle'
import Irc from '../../lib/irc.ts'
import IrcCarrier from '../../lib/anypath/irc.ts'
import { FakeStream, clock } from '../helpers.ts'
import { peer } from './fake.ts'

function setup() {
  const c = clock()
  const carrier = new IrcCarrier({ now: c.now })
  const stream = new FakeStream()
  const irc = new Irc(stream as never, { nick: 'dom' })
  return { c, carrier, stream, irc }
}

function on() {
  const s = setup()
  s.carrier.attach(s.irc)
  s.irc.connect()
  s.stream.serve(':irc.motaba.net 001 dom :Welcome\r\n')
  s.stream.lines.length = 0
  return s
}

function names(stream: FakeStream, channel: string, nicks: string) {
  stream.serve(':irc.motaba.net 353 dom = ' + channel + ' :' + nicks + '\r\n')
  stream.serve(':irc.motaba.net 366 dom ' + channel + ' :End of /NAMES list.\r\n')
}

test('off, then connecting, then on once the server accepts the nick', (t) => {
  const { carrier, stream, irc } = setup()

  t.is(carrier.name, 'irc')
  t.is(carrier.state, 'off')
  carrier.attach(irc)
  t.is(carrier.state, 'connecting')
  t.is(carrier.live(), false)

  irc.connect()
  stream.serve(':irc.motaba.net 001 dom :Welcome\r\n')
  t.is(carrier.state, 'on')
  t.is(carrier.live(), true)
})

test('can be given another name', (t) => {
  t.is(new IrcCarrier({ name: 'libera' }).name, 'libera')
})

test('caps: reactions and replies as text, no receipts', (t) => {
  const { carrier } = setup()

  t.is(carrier.caps.reactions, 'text')
  t.is(carrier.caps.replies, 'text')
  t.is(carrier.caps.receipts, null)
  t.is(carrier.caps.range, 'internet')
})

test('the server accepting us, and the connection closing, are updates', (t) => {
  t.plan(3)
  const { carrier, stream, irc } = setup()
  carrier.attach(irc)
  irc.connect()

  carrier.on('update', () => t.pass())
  stream.serve(':irc.motaba.net 001 dom :Welcome\r\n')
  stream.emit('close')
  t.is(carrier.state, 'off')
})

test('a client replaced on reconnect is let go', (t) => {
  const { carrier, irc } = on()
  const stream = new FakeStream()
  const next = new Irc(stream as never, { nick: 'dom' })

  carrier.attach(next)
  ;(irc.stream as unknown as FakeStream).emit('close')

  t.is(carrier.irc, next, 'the old one closing changes nothing')
})

test('reaches anyone with a nick: now when logged in, maybe before', (t) => {
  const { carrier, stream, irc } = setup()
  const ivan = peer({ irc: ['ivanp'] })

  t.is(carrier.reaches(ivan), 'maybe', 'not connected yet')
  carrier.attach(irc)
  irc.connect()
  stream.serve(':irc.motaba.net 001 dom :Welcome\r\n')
  t.is(carrier.reaches(ivan), 'now')
  t.is(carrier.reaches(peer({ lora: ['!a7c3e91f'] })), 'no', 'no nick')
})

test('sends a message to their first nick, sent at once', (t) => {
  const { carrier, stream } = on()

  const sent = carrier.send(peer({ irc: ['ivanp', 'ivan_'] }), { text: 'on the ridge' })

  t.is(sent.via, 'irc')
  t.is(sent.state, 'sent')
  t.is(sent.address, 'ivanp')
  t.is(sent.id, 0)
  t.alike(stream.lines, ['PRIVMSG ivanp :on the ridge'])
})

test('sends to a channel the same way', (t) => {
  const { carrier, stream } = on()

  carrier.send(peer({ irc: ['#bulgaria'] }, true), { text: 'all well' })

  t.alike(stream.lines, ['PRIVMSG #bulgaria :all well'])
})

test('sends an action as /me does', (t) => {
  const { carrier, stream } = on()

  carrier.send(peer({ irc: ['ivanp'] }), { text: '* dom waves', action: 'waves' })

  t.alike(stream.lines, ['PRIVMSG ivanp :\x01ACTION waves\x01'])
})

test('fails at once while not logged in, or with no nick', (t) => {
  const { carrier } = setup()

  const offline = carrier.send(peer({ irc: ['ivanp'] }), { text: 'hi' })
  t.is(offline.state, 'failed')
  t.is(offline.reason, 'IRC_OFFLINE')

  const s = on()
  t.is(s.carrier.send(peer({}), { text: 'hi' }).reason, 'NO_NICK')
  t.alike(s.stream.lines, [])
})

test('peers: everyone in our channels, without us, with their network', (t) => {
  const { carrier, stream } = on()

  names(stream, '#bulgaria', 'dom @ivanp Dom|mt')
  names(stream, '#sofia', 'ivanp')

  const peers = carrier.peers()
  t.alike(
    peers.map((p) => p.address),
    ['ivanp', 'Dom|mt']
  )
  t.alike(peers[0], {
    carrier: 'irc',
    address: 'ivanp',
    name: 'ivanp',
    since: 0,
    reach: 'now',
    detail: { channels: ['#bulgaria', '#sofia'], network: 'irc' }
  })
  t.is(peers[1].detail.network, 'meshtastic')
})

test('peers: joins and parts move people in and out of channels', (t) => {
  const { carrier, stream } = on()

  stream.serve(':mira!m@h JOIN #bulgaria\r\n')
  t.alike(carrier.peers()[0].detail.channels, ['#bulgaria'])

  stream.serve(':mira!m@h PART #bulgaria\r\n')
  t.alike(carrier.peers()[0].detail.channels, [], 'still listed, as spoken to before')
})

test('peers: someone who spoke to us is listed with when', (t) => {
  const { c, carrier, stream } = on()

  stream.serve(':petko!p@h PRIVMSG dom :are you there\r\n')
  c.tick(5000)

  const [petko] = carrier.peers()
  t.is(petko.address, 'petko')
  t.is(petko.since, 5000)
  t.alike(petko.detail.channels, [])
})

test('peers: quits leave, renames follow', (t) => {
  const { carrier, stream } = on()
  names(stream, '#bulgaria', 'mira petko')

  stream.serve(':mira!m@h NICK :mira_away\r\n')
  stream.serve(':petko!p@h QUIT :bye\r\n')

  const peers = carrier.peers()
  t.alike(
    peers.map((p) => p.address),
    ['mira_away']
  )
  t.alike(peers[0].detail.channels, ['#bulgaria'])
})

test('peers: nicks match whatever their case', (t) => {
  const { carrier, stream } = on()
  names(stream, '#bulgaria', 'Mira')

  stream.serve(':mira!m@h PART #bulgaria\r\n')

  t.alike(carrier.peers()[0].detail.channels, [])
})

test('peers: reach no one, and are forgotten, once the connection closes', (t) => {
  const { carrier, stream } = on()
  names(stream, '#bulgaria', 'mira')

  stream.emit('close')

  t.alike(carrier.peers(), [])
})

test('who is where is an update', (t) => {
  t.plan(4)
  const { carrier, stream } = on()

  carrier.on('update', () => t.pass())
  names(stream, '#bulgaria', 'mira')
  stream.serve(':petko!p@h JOIN #bulgaria\r\n')
  stream.serve(':petko!p@h PART #bulgaria\r\n')
  stream.serve(':petko!p@h PRIVMSG dom :hi\r\n')
})
