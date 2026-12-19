import tap from 'bare-tap'
import Irc from '../lib/irc.ts'
import Messenger from '../lib/messenger.ts'
import Notifier from '../lib/notifier.ts'
import { place } from '../lib/setup.ts'
import { FakeGeo, FakeStream } from './helpers.ts'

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
