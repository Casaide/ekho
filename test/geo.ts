import tap from 'bare-tap'
import Irc from '../lib/irc.ts'
import Messenger from '../lib/messenger.ts'
import { isPassing, onlyInPlaces } from '../lib/contacts.ts'
import Notifier from '../lib/notifier.ts'
import { place } from '../lib/setup.ts'
import { FakeGeo, FakeStream, clock } from './helpers.ts'

const { test } = tap

const SOFIA = 'sx8dc'
const IVAN = 'a'.repeat(60) + 'beef'

function setup(places: string[] = [SOFIA]) {
  const geo = new FakeGeo()
  const messenger = new Messenger({ geo: geo as never, places })
  return { geo, messenger }
}

test('a followed place is a channel conversation, named as Bitchat names it', (t) => {
  const { geo, messenger } = setup()
  const sofia = messenger.contacts.get('geo:' + SOFIA)!

  t.ok(sofia.channel)
  t.equal(sofia.name, '#' + SOFIA)
  t.deepStrictEqual(geo.cells, [SOFIA], 'and the carrier follows it')
})

test('places followed and unfollowed while running', (t) => {
  const { geo, messenger } = setup([])

  messenger.followPlace('sx8d')
  t.ok(messenger.contacts.get('geo:sx8d'))
  t.deepStrictEqual(geo.cells, ['sx8d'])

  messenger.unfollowPlace('sx8d')
  t.equal(messenger.contacts.get('geo:sx8d'), null)
  t.deepStrictEqual(geo.cells, [])
})

test('a place saved last run stays, and is followed again', (t) => {
  const state = setup().messenger.toJSON()
  const geo = new FakeGeo()
  const again = new Messenger({ geo: geo as never, places: [SOFIA], state })
  t.ok(again.contacts.get('geo:' + SOFIA))
  t.deepStrictEqual(geo.cells, [SOFIA])
})

test('a message in a place lands in its conversation, from nick#last four of their key', (t) => {
  const { geo, messenger } = setup()
  geo.say(SOFIA, IVAN, 'at the fountain', 'ivan')
  geo.say(SOFIA, IVAN, 'still here')

  const [first, second] = messenger.thread(messenger.contacts.get('geo:' + SOFIA)!)
  t.equal(first.text, 'at the fountain')
  t.equal(first.via, 'geo')
  t.equal(first.from, 'ivan#beef')
  t.equal(second.from, 'anon#beef', 'no nickname, as Bitchat shows it')
})

test('a message in a place not followed is dropped', (t) => {
  const { geo, messenger } = setup()
  geo.say('u33d', IVAN, 'far away')
  t.equal(messenger.contacts.get('geo:u33d'), null)
})

test('writing in a place sends to it, and never over IRC', (t) => {
  const { geo, messenger } = setup()
  const stream = new FakeStream()
  const irc = new Irc(stream as never, { nick: 'dom' })
  messenger.setIrc(irc)
  irc.connect()
  stream.serve(':irc.example.net 001 dom :Welcome\r\n')
  stream.lines.length = 0

  const sofia = messenger.contacts.get('geo:' + SOFIA)!
  t.equal(messenger.routeFor(sofia), 'geo')
  const msg = messenger.send(sofia, 'anyone at the market?')
  t.equal(msg.via, 'geo')
  t.deepStrictEqual(geo.sends[0].peer.addresses.geo, [SOFIA])
  t.equal(stream.lines.length, 0)
})

test('off screen, a place is a busy channel: only lines naming you notify', (t) => {
  const { geo, messenger } = setup()
  const shown: { title: string; body: string }[] = []
  const notifier = new Notifier(
    messenger,
    { show: (id, opts) => shown.push(opts), cancel() {} },
    { names: () => ['dom'] }
  )
  notifier.foreground = false

  geo.say(SOFIA, IVAN, 'nice weather', 'ivan')
  geo.say(SOFIA, IVAN, 'dom, you there?', 'ivan')
  t.equal(shown.length, 1)
})

test('places are typed as geohashes, any case, or pasted as a geohash link', (t) => {
  t.equal(place('sx8dc'), SOFIA)
  t.equal(place(' SX8DC '), SOFIA)
  t.equal(place('#sx8dc'), SOFIA)
  t.equal(place('https://geohash.org/sx8dc'), SOFIA)
  t.equal(place('sofia'), null, 'not a geohash: o is not one of its letters')
  t.equal(place(''), null)
  t.equal(place('sx8dcmpq1'), null, 'smaller than a building: says exactly where you are')
})

// A place and an IRC channel a bridge copies between, as one community's
// does: Bitchat users show on IRC as `name|ns`, IRC users in the place.
const TOWN = 'sx2ty'
const KUKU = 'b'.repeat(60) + 'cc3e'

function bridged(opts: { linked?: boolean; now?: () => number } = {}) {
  const geo = new FakeGeo()
  geo.nick = 'dom'
  const stream = new FakeStream()
  const irc = new Irc(stream as never, { nick: 'Dom' })
  const messenger = new Messenger({
    geo: geo as never,
    places: [TOWN],
    ircChannels: ['#town'],
    ...(opts.now ? { now: opts.now } : {})
  })
  messenger.setIrc(irc)
  irc.connect()
  stream.serve(':irc.example.net 001 Dom :Welcome\r\n')
  stream.lines.length = 0
  const channel = messenger.contacts.get('#town')!
  if (opts.linked) messenger.linkPlace(channel, TOWN)
  const place = () => messenger.contacts.get('geo:' + TOWN)
  return { geo, stream, messenger, channel, place }
}

test('a place seen copied onto a channel is offered as bridged, never linked by itself', (t) => {
  const { geo, stream, messenger, place } = bridged()

  geo.say(TOWN, KUKU, 'check one', 'kuku')
  stream.serve(':kuku|ns!u@h PRIVMSG #town :check one\r\n')

  t.equal(messenger.bridgedTo(TOWN), '#town')
  t.ok(place(), 'still its own conversation')
  t.equal(messenger.thread(place()!).length, 1)
  t.deepStrictEqual(messenger.contacts.get('#town')!.places, [])
})

test('the same words from different people are no sign of a bridge', (t) => {
  const { geo, stream, messenger } = bridged()
  geo.say(TOWN, KUKU, 'ok', 'kuku')
  stream.serve(':georgi!u@h PRIVMSG #town :ok\r\n')
  t.equal(messenger.bridgedTo(TOWN), null)
})

test('your own message coming back over the bridge is yours', (t) => {
  const { stream, messenger, channel, place } = bridged()

  const sent = messenger.send(place()!, 'Works!')
  stream.serve(':dom|ns!u@h PRIVMSG #town :Works!\r\n')

  const [echo] = messenger.thread(channel)
  t.equal(echo.state, 'sent', 'shown as ours, not someone else’s')
  t.equal(echo.from, null)
  t.equal(echo.address, 'dom|ns')
  t.equal(messenger.bridgedTo(TOWN), '#town')
  t.equal(sent.also, undefined, 'in another conversation: nothing folded')
})

test('your own echo saved by an older ekho is yours once ekho starts again', (t) => {
  // Before ekho knew bridges, the echo was kept as someone else's line.
  const geo = new FakeGeo()
  const stream = new FakeStream()
  const irc = new Irc(stream as never, { nick: 'Other' })
  const messenger = new Messenger({ geo: geo as never, places: [TOWN], ircChannels: ['#town'] })
  messenger.setIrc(irc)
  irc.connect()
  stream.serve(':irc.example.net 001 Other :Welcome\r\n')
  const channel = messenger.contacts.get('#town')!
  const place = () => messenger.contacts.get('geo:' + TOWN)
  messenger.send(place()!, 'Works!')
  stream.serve(':dom|ns!u@h PRIVMSG #town :Works!\r\n')
  t.equal(messenger.thread(channel)[0].state, 'received', 'not ours to an ekho that can’t tell')

  const again = new FakeGeo()
  again.nick = 'dom'
  const restarted = new Messenger({
    geo: again as never,
    places: [TOWN],
    ircChannels: ['#town'],
    state: JSON.parse(JSON.stringify(messenger.toJSON()))
  })
  const [echo] = restarted.thread(restarted.contacts.get('#town')!)
  t.equal(echo.state, 'sent', 'ours now')
  t.equal(echo.from, null)
  t.equal(echo.bridged, 'bitchat #' + TOWN)
  t.equal(restarted.bridgedTo(TOWN), '#town', 'and the bridge is offered')
})

test('a stranger with our name, saved before we said the same, stays theirs after a restart', (t) => {
  const now = clock()
  const geo = new FakeGeo()
  const stream = new FakeStream()
  const irc = new Irc(stream as never, { nick: 'Other' })
  const messenger = new Messenger({
    geo: geo as never,
    places: [TOWN],
    ircChannels: ['#town'],
    now: now.now
  })
  messenger.setIrc(irc)
  irc.connect()
  stream.serve(':irc.example.net 001 Other :Welcome\r\n')
  stream.serve(':dom|ns!u@h PRIVMSG #town :ok\r\n')
  now.tick(60_000)
  messenger.send(messenger.contacts.get('geo:' + TOWN)!, 'ok')

  const again = new FakeGeo()
  again.nick = 'dom'
  const restarted = new Messenger({
    geo: again as never,
    places: [TOWN],
    ircChannels: ['#town'],
    state: JSON.parse(JSON.stringify(messenger.toJSON()))
  })
  const [line] = restarted.thread(restarted.contacts.get('#town')!)
  t.equal(line.state, 'received', 'said before ours, so not an echo of it')
  t.equal(restarted.rechecked, 0)
})

test('linking moves the place into the channel, and its lines land there', (t) => {
  const { geo, messenger, channel, place } = bridged()
  geo.say(TOWN, KUKU, 'before', 'kuku')

  messenger.linkPlace(channel, TOWN)
  t.deepStrictEqual(channel.places, [TOWN])
  t.equal(place(), null, 'no separate conversation')
  t.deepStrictEqual(geo.cells, [TOWN], 'still followed')
  t.equal(messenger.bridgedTo(TOWN), null, 'linked, so no longer offered')

  geo.say(TOWN, KUKU, 'after', 'kuku')
  t.deepStrictEqual(
    messenger.thread(channel).map((m) => m.text + ':' + m.via),
    ['before:geo', 'after:geo']
  )
})

test('a linked room sends once, through the channel', (t) => {
  const { geo, stream, messenger, channel } = bridged({ linked: true })

  const msg = messenger.send(channel, 'heading up')
  t.equal(msg.via, 'irc')
  t.equal(geo.sends.length, 0, 'the bridge copies it into the place')
  t.ok(stream.lines.some((l) => l === 'PRIVMSG #town :heading up'))
})

test('in a linked room, a bridged copy folds into one line, marked with both paths', (t) => {
  const c = clock(1_000_000)
  const { geo, stream, messenger, channel } = bridged({ linked: true, now: c.now })

  geo.say(TOWN, KUKU, 'check one', 'kuku')
  c.tick(2000)
  stream.serve(':kuku|ns!u@h PRIVMSG #town :check one\r\n')
  stream.serve(':eclipse!u@h PRIVMSG #town :yep :)\r\n')
  geo.say(TOWN, 'c'.repeat(60) + '5052', 'yep :)', 'eclipse')

  const thread = messenger.thread(channel)
  t.deepStrictEqual(
    thread.map((m) => m.text + ':' + m.via + '+' + m.also),
    ['check one:geo+irc', 'yep :):irc+geo']
  )
})

test('your own message folds with its bridged copy in a linked room', (t) => {
  const { geo, messenger, channel } = bridged({ linked: true })
  const sent = messenger.send(channel, 'Works!')
  // The bridge says it in the place under your nick, with a key of its own.
  geo.say(TOWN, 'd'.repeat(64), 'Works!', 'Dom')

  t.equal(messenger.thread(channel).length, 1)
  t.equal(sent.also, 'geo', 'it reached the place too')
})

test('copies too far apart in time stay two lines', (t) => {
  const c = clock(1_000_000)
  const { geo, stream, messenger, channel } = bridged({ linked: true, now: c.now })
  geo.say(TOWN, KUKU, 'again', 'kuku')
  c.tick(3 * 60_000)
  stream.serve(':kuku|ns!u@h PRIVMSG #town :again\r\n')
  t.equal(messenger.thread(channel).length, 2)
})

test('unlinking gives the place its own conversation back; links are saved', (t) => {
  const { geo, messenger, channel, place } = bridged({ linked: true })

  const again = new Messenger({
    geo: new FakeGeo() as never,
    places: [TOWN],
    ircChannels: ['#town'],
    state: messenger.toJSON()
  })
  t.deepStrictEqual(again.contacts.get('#town')!.places, [TOWN])
  t.equal(again.contacts.get('geo:' + TOWN), null, 'linked last run: stays in the channel')

  messenger.unlinkPlace(channel, TOWN)
  t.deepStrictEqual(channel.places, [])
  t.ok(place())
  geo.say(TOWN, KUKU, 'apart again', 'kuku')
  t.equal(messenger.thread(place()!).length, 1)
})

test('unfollowing a linked place takes it out of the channel', (t) => {
  const { geo, messenger, channel } = bridged({ linked: true })
  messenger.unfollowPlace(TOWN)
  t.deepStrictEqual(channel.places, [])
  t.deepStrictEqual(geo.cells, [])
})

test('a stranger with your nick is not you', (t) => {
  const { geo, stream, messenger, channel } = bridged()
  geo.say(TOWN, KUKU, 'hello all', 'Dom')
  stream.serve(':Dom|ns!u@h PRIVMSG #town :hello all\r\n')

  const [line] = messenger.thread(channel)
  t.equal(line.state, 'received', 'theirs, though it has our name')
  t.equal(line.bridged, undefined)
  t.equal(messenger.bridgedTo(TOWN), '#town', 'still a sign of the bridge')
})

test('no name, another network’s mark, or no mark at all is no sign of a bridge', (t) => {
  const { geo, stream, messenger } = bridged()
  geo.say(TOWN, KUKU, 'hi')
  stream.serve(':Anon|mt!u@h PRIVMSG #town :hi\r\n')
  stream.serve(':anon!u@h PRIVMSG #town :hi\r\n')
  geo.say(TOWN, KUKU, 'morning', 'ivan')
  stream.serve(':ivan|mt!u@h PRIVMSG #town :morning\r\n')
  stream.serve(':ivan!u@h PRIVMSG #town :morning\r\n')
  t.equal(messenger.bridgedTo(TOWN), null)
})

test('kept apart, a place is not offered again', (t) => {
  const { geo, stream, messenger } = bridged()
  geo.say(TOWN, KUKU, 'check one', 'kuku')
  stream.serve(':kuku|ns!u@h PRIVMSG #town :check one\r\n')
  messenger.keepApart(TOWN)
  t.equal(messenger.bridgedTo(TOWN), null)
  geo.say(TOWN, KUKU, 'check two', 'kuku')
  stream.serve(':kuku|ns!u@h PRIVMSG #town :check two\r\n')
  t.equal(messenger.bridgedTo(TOWN), null)
})

test('your IRC line copied into the place is yours there, saying where you wrote it', (t) => {
  const { geo, messenger, channel, place } = bridged()
  messenger.send(channel, 'see you up top')
  geo.say(TOWN, 'd'.repeat(64), 'see you up top', 'Dom')
  const [echo] = messenger.thread(place()!)
  t.equal(echo.state, 'sent')
  t.equal(echo.bridged, '#town')
})

test('leaving a linked channel gives its places their own chats back', (t) => {
  const { geo, messenger, channel, place } = bridged({ linked: true })
  messenger.removeChannel(channel.id)
  t.ok(place(), 'a chat of its own again')
  geo.say(TOWN, KUKU, 'still here', 'kuku')
  t.equal(messenger.thread(place()!).length, 1, 'and its lines land there')
})

test('a place keeps its name through linking and splitting off', (t) => {
  const { messenger, channel, place } = bridged()
  messenger.followPlace(TOWN, 'Bansko')
  messenger.linkPlace(channel, TOWN)
  t.equal(messenger.placeName(TOWN), 'Bansko')
  t.equal(channel.alias, null, 'the channel keeps its own name')
  messenger.followPlace(TOWN, 'Bansko south')
  t.equal(messenger.placeName(TOWN), 'Bansko south', 'renamed while linked')
  t.equal(channel.alias, null)
  messenger.unlinkPlace(channel, TOWN)
  t.equal(place()!.alias, 'Bansko south')
})

test('what a linked place said stays in the channel after a restart', (t) => {
  const { geo, messenger, channel } = bridged()
  geo.say(TOWN, KUKU, 'before', 'kuku')
  messenger.linkPlace(channel, TOWN)
  const again = new Messenger({
    geo: new FakeGeo() as never,
    places: [TOWN],
    ircChannels: ['#town'],
    state: messenger.toJSON()
  })
  t.deepStrictEqual(
    again.thread(again.contacts.get('#town')!).map((m) => m.text),
    ['before']
  )
})

test('linking keeps what was read as read', (t) => {
  const c = clock(1_000_000)
  const { geo, stream, messenger, channel, place } = bridged({ now: c.now })
  geo.say(TOWN, KUKU, 'old', 'kuku')
  c.tick(1000)
  messenger.markRead(place()!)
  c.tick(1000)
  stream.serve(':georgi!u@h PRIVMSG #town :new\r\n')
  messenger.markRead(channel)
  c.tick(1000)
  geo.say(TOWN, KUKU, 'unread', 'kuku')
  messenger.linkPlace(channel, TOWN)
  t.equal(messenger.unread(channel), 1)
})

test('what notifies in a place goes with it into the channel it is linked to, and out again', (t) => {
  const messenger = new Messenger({
    geo: new FakeGeo() as never,
    places: ['sx8dc'],
    ircChannels: ['#sofia']
  })
  const sofia = messenger.contacts.get('#sofia')!
  messenger.setNotify(messenger.contacts.get('geo:sx8dc')!, 'none')
  messenger.linkPlace(sofia, 'sx8dc')
  t.equal(messenger.notifies(sofia), 'none')
  messenger.unlinkPlace(sofia, 'sx8dc')
  t.equal(messenger.notifies(messenger.contacts.get('geo:sx8dc')!), 'none')
})

// Someone in a place, by their first line there.
function met(messenger: Messenger, cell: string, key: string) {
  const line = messenger.wrote(messenger.placeChat(cell)).find((w) => w.who.key === key)!.msg
  return messenger.placePerson(line)
}

test('someone in a place is known by their key there, not their name', (t) => {
  const { geo, messenger, place } = bridged()
  geo.say(TOWN, KUKU, 'hello', 'kuku')
  const kuku = met(messenger, TOWN, KUKU)
  t.deepStrictEqual(kuku.geo, [{ cell: TOWN, key: KUKU, name: 'kuku#cc3e' }])
  t.equal(met(messenger, TOWN, KUKU), kuku, 'one contact, however often they are opened')
  t.ok(onlyInPlaces(kuku), 'with no way to write to them alone')

  // The same name, and the same end of the key, from someone else.
  geo.say(TOWN, 'e'.repeat(60) + 'cc3e', 'me too', 'kuku')
  geo.say(TOWN, KUKU, 'new name', 'renamed')
  t.deepStrictEqual(
    messenger.thread(place()!).map((m) => messenger.sender(m) === kuku),
    [true, false, true]
  )
})

test('someone in a place joined with their nick goes by one name, never proven', (t) => {
  const { geo, stream, messenger, channel } = bridged({ linked: true })
  geo.say(TOWN, KUKU, 'from bitchat', 'kuku')
  stream.serve(':georgi!u@h PRIVMSG #town :from irc\r\n')
  const georgi = messenger.addContact({ nicks: ['georgi'], saved: true })
  georgi.verified = 1

  const joined = messenger.join(met(messenger, TOWN, KUKU), georgi)
  t.equal(joined.name, 'georgi', 'not the name only the place gave')
  t.notOk(onlyInPlaces(joined))
  const [bitchat, irc] = messenger.thread(channel)
  t.equal(messenger.sender(bitchat), joined)
  t.equal(messenger.sender(irc), joined)
  t.equal(messenger.trust(bitchat), 'unproven')
  t.equal(messenger.standing(channel, bitchat), 'claimed')

  const again = new Messenger({
    geo: new FakeGeo() as never,
    places: [TOWN],
    ircChannels: ['#town'],
    state: JSON.parse(JSON.stringify(messenger.toJSON()))
  })
  t.equal(again.contacts.byGeo(KUKU)?.name, 'georgi', 'kept over a restart')

  messenger.notThem(joined, KUKU)
  t.equal(messenger.sender(bitchat), null, 'a stranger again')
  t.equal(messenger.sender(irc), joined)
})

test('two people from different places can be joined, each key in its own place', (t) => {
  const geo = new FakeGeo()
  const messenger = new Messenger({ geo: geo as never, places: [TOWN, SOFIA] })
  geo.say(TOWN, KUKU, 'here', 'kuku')
  geo.say(SOFIA, IVAN, 'and here', 'kuku')
  const joined = messenger.join(met(messenger, TOWN, KUKU), met(messenger, SOFIA, IVAN))
  t.deepStrictEqual(
    joined.geo.map((g) => g.cell),
    [TOWN, SOFIA]
  )
  t.equal(messenger.contacts.byGeo(IVAN), joined)
  t.equal(joined.name, 'kuku#cc3e', 'the one the other was joined to')
  t.notOk(isPassing(joined), 'one name for both')

  messenger.notThem(joined, KUKU)
  t.equal(joined.name, 'kuku#beef', 'named for the one left')
  t.equal(messenger.contacts.byGeo(KUKU), null)
})

test('a line saved before ekho kept its place, in a room with two, opens nobody', (t) => {
  const { geo, messenger, channel } = bridged({ linked: true })
  geo.say(TOWN, KUKU, 'old', 'kuku')
  const [line] = messenger.thread(channel)
  delete line.cell
  t.ok(messenger.canOpen(line), 'one place: it can only be there')
  messenger.linkPlace(channel, SOFIA)
  t.notOk(messenger.canOpen(line))
})

test('someone joined shows as themselves when the bridge says it on IRC first', (t) => {
  const { geo, stream, messenger, channel } = bridged({ linked: true })
  geo.say(TOWN, KUKU, 'hello', 'kuku')
  const georgi = messenger.addContact({ nicks: ['georgi'], saved: true })
  messenger.join(georgi, met(messenger, TOWN, KUKU))

  stream.serve(':kuku|ns!u@h PRIVMSG #town :check one\r\n')
  geo.say(TOWN, KUKU, 'check one', 'kuku')
  const line = messenger.thread(channel).at(-1)!
  t.equal(line.also, 'geo')
  t.equal(messenger.sender(line), georgi)

  // Someone on IRC, whom the bridge says in the place with a key of its own.
  stream.serve(':teo!u@h PRIVMSG #town :check two\r\n')
  geo.say(TOWN, 'c'.repeat(64), 'check two', 'teo')
  t.equal(messenger.thread(channel).at(-1)!.place, undefined)
})

test('someone opened again after renaming goes by the new name, cut to a sane length', (t) => {
  const { geo, messenger, place } = bridged()
  geo.say(TOWN, KUKU, 'hello', 'kuku')
  const kuku = met(messenger, TOWN, KUKU)
  geo.say(TOWN, KUKU, 'hello', 'x'.repeat(5000))
  t.equal(messenger.placePerson(messenger.thread(place()!).at(-1)!), kuku)
  t.equal(kuku.name, 'x'.repeat(60) + '#cc3e')
  messenger.save(kuku, true)
  geo.say(TOWN, KUKU, 'hello', 'other')
  met(messenger, TOWN, KUKU)
  t.equal(kuku.name, 'x'.repeat(60) + '#cc3e', 'one you saved keeps the name you know')
})

test('one that failed in a place is tried there again, never by radio', (t) => {
  const { geo, messenger } = setup()
  const msg = messenger.send(messenger.contacts.get('geo:' + SOFIA)!, 'at the fountain')
  Object.assign(msg, { state: 'failed', reason: 'GEO_OFFLINE' })
  messenger.retry(msg)
  t.equal(msg.via, 'geo')
  t.equal(msg.state, 'sent')
  t.equal(geo.sends.length, 2)
})
