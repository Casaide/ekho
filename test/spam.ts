import tap from 'bare-tap'
import Irc from '../lib/irc.ts'
import Heard from '../lib/heard.ts'
import Messenger from '../lib/messenger.ts'
import Notifier from '../lib/notifier.ts'
import Shield, { foldable, skeleton } from '../lib/spam.ts'
import { FakeGeo, FakeStream, clock } from './helpers.ts'

const { test } = tap

const SOFIA = 'sx8dc'
const MINUTE = 60_000

// A key of 64 hex characters, different for each number.
function key(n: number): string {
  return n.toString(16).padStart(64, '0')
}

function setup() {
  const c = clock(1_000_000)
  const geo = new FakeGeo()
  const stream = new FakeStream()
  const irc = new Irc(stream as never, { nick: 'dom' })
  const messenger = new Messenger({
    heard: new Heard({ window: 60_000, now: c.now }),
    now: c.now,
    geo: geo as never,
    places: [SOFIA],
    ircChannels: ['#hills'],
    ircServer: 'irc.example.net'
  })
  messenger.setIrc(irc)
  irc.connect()
  stream.serve(':irc.example.net CAP * LS :account-tag\r\n')
  stream.serve(':irc.example.net CAP * ACK :account-tag\r\n')
  stream.serve(':irc.example.net 001 dom :Welcome\r\n')
  const place = messenger.contacts.get('geo:' + SOFIA)!
  const hills = messenger.contacts.get('#hills')!
  const shown = () => messenger.thread(place).map((m) => m.text)
  const hidden = () => messenger.hidden(place).map((m) => m.text + ' · ' + m.hidden)
  return { c, geo, stream, messenger, place, hills, shown, hidden }
}

function irc(stream: FakeStream, nick: string, text: string, account?: string) {
  const tag = account === undefined ? '' : '@account=' + account + ' '
  stream.serve(tag + ':' + nick + '!u@h PRIVMSG #hills :' + text + '\r\n')
}

test('spam: a stranger gets five lines a minute; the rest are hidden as too fast', (t) => {
  const { c, geo, shown, hidden } = setup()
  for (let i = 0; i < 7; i++) geo.say(SOFIA, key(1), 'line ' + i, 'kuku')
  geo.say(SOFIA, key(2), 'hello', 'maria')

  t.deepStrictEqual(shown(), ['line 0', 'line 1', 'line 2', 'line 3', 'line 4', 'hello'])
  t.deepStrictEqual(hidden(), ['line 5 · fast', 'line 6 · fast'])

  c.tick(MINUTE)
  geo.say(SOFIA, key(1), 'later', 'kuku')
  t.equal(shown().at(-1), 'later', 'a minute on, they talk again')
})

test('spam: a flood hides strangers new to the chat; those here before slow down', (t) => {
  const { c, geo, shown, hidden, messenger, place } = setup()
  geo.say(SOFIA, key(1), 'morning all', 'maria')
  c.tick(11 * MINUTE)

  // 25 new keys in a minute: a flood.
  for (let i = 0; i < 25; i++) geo.say(SOFIA, key(100 + i), 'buy now ' + i)
  t.ok(messenger.shield.flooded(place.id))
  t.ok(hidden().length >= 5, 'the newest hidden')
  t.ok(
    hidden().every((line) => line.endsWith('flood')),
    'as a flood'
  )

  geo.say(SOFIA, key(1), 'what is this', 'maria')
  geo.say(SOFIA, key(1), 'ugh', 'maria')
  geo.say(SOFIA, key(1), 'third', 'maria')
  t.deepStrictEqual(shown().slice(-2), ['what is this', 'ugh'], 'someone from before still talks')
  t.equal(hidden().at(-1), 'third · fast', 'two lines a minute during a flood')

  // Ten quiet minutes after, it's over, and the new keys are new no more.
  c.tick(11 * MINUTE)
  t.notOk(messenger.shield.flooded(place.id))
  geo.say(SOFIA, key(100), 'still here')
  t.equal(shown().at(-1), 'still here')
})

test('spam: keys warmed up before a flood are still held to two a minute in it', (t) => {
  const { c, geo, hidden } = setup()
  for (let i = 0; i < 10; i++) geo.say(SOFIA, key(200 + i), 'hi ' + i)
  c.tick(11 * MINUTE)
  for (let round = 0; round < 3; round++) {
    for (let i = 0; i < 10; i++) geo.say(SOFIA, key(200 + i), 'spam ' + round + ' ' + i)
  }
  t.equal(hidden().filter((l) => l.endsWith('fast')).length, 10, 'the third round of each')
})

test("spam: what a place replays from before we followed isn't a flood", (t) => {
  const { geo, shown, messenger, place } = setup()
  for (let i = 0; i < 40; i++) {
    geo.emit('message', { via: 'geo', from: key(300 + i), to: SOFIA, text: 'then ' + i, old: true })
  }
  t.equal(shown().length, 40)
  t.notOk(messenger.shield.flooded(place.id))
})

test('spam: a saved contact proven by the server is never hidden', (t) => {
  const { stream, messenger, hills } = setup()
  const maya = messenger.addContact({ name: 'Maya', nicks: ['maya'], saved: true })
  messenger.met(maya, { irc: { server: 'irc.example.net', account: 'maya' } })

  for (let i = 0; i < 25; i++) irc(stream, 'bot' + i, 'buy now ' + i)
  for (let i = 0; i < 8; i++) irc(stream, 'maya', 'still here ' + i, 'maya')

  const shown = messenger.thread(hills).filter((m) => m.from === 'maya')
  t.equal(shown.length, 8, 'every line, in a flood, however fast')
})

test("spam: a stranger using a saved contact's nick skips the flood rule but not the limit", (t) => {
  const { stream, messenger, hills } = setup()
  messenger.addContact({ name: 'Maya', nicks: ['maya'], saved: true })

  for (let i = 0; i < 25; i++) irc(stream, 'bot' + i, 'buy now ' + i)
  for (let i = 0; i < 8; i++) irc(stream, 'maya', 'line ' + i)

  t.equal(messenger.thread(hills).filter((m) => m.from === 'maya').length, 5)
  t.equal(messenger.hidden(hills).filter((m) => m.from === 'maya').length, 3)
})

test('spam: a muted sender is hidden, now and later, and stays muted after a restart', (t) => {
  const { c, geo, messenger, place, shown, hidden } = setup()
  geo.say(SOFIA, key(1), 'first', 'kuku')
  geo.say(SOFIA, key(2), 'between', 'maria')
  geo.say(SOFIA, key(1), 'second', 'kuku')

  messenger.mute(messenger.thread(place)[0])
  t.deepStrictEqual(shown(), ['between'])
  t.deepStrictEqual(hidden(), ['first · muted', 'second · muted'])
  t.equal(messenger.hidden(place)[1].after, messenger.thread(place)[0].id, 'shown where it was')

  c.tick(MINUTE)
  geo.say(SOFIA, key(1), 'third', 'kuku')
  t.equal(hidden().at(-1), 'third · muted')
  t.deepStrictEqual(
    messenger.muted().map((s) => s.name),
    ['kuku#0001']
  )

  const again = new Messenger({ geo: geo as never, places: [SOFIA], state: messenger.toJSON() })
  geo.say(SOFIA, key(1), 'fourth', 'kuku')
  const there = again.contacts.get('geo:' + SOFIA)!
  t.equal(again.hidden(there).at(-1)!.hidden, 'muted')
  t.equal(again.thread(there).length, 1, 'hidden lines are never saved')

  again.unmute(again.muted()[0].key)
  geo.say(SOFIA, key(1), 'fifth', 'kuku')
  t.equal(again.thread(there).at(-1)!.text, 'fifth')
})

test('spam: a muted nick is hidden in every channel on that path, any case', (t) => {
  const { stream, messenger, hills } = setup()
  messenger.addChannel('#vale')
  irc(stream, 'Spammer', 'hello')
  messenger.mute(messenger.thread(hills)[0])
  stream.serve(':SPAMMER!u@h PRIVMSG #vale :again\r\n')
  t.equal(messenger.thread(messenger.contacts.get('#vale')!).length, 0)
})

test('spam: a place sender shown always is never hidden', (t) => {
  const { geo, messenger, place, shown } = setup()
  geo.say(SOFIA, key(1), 'it is me, maya', 'maya')
  messenger.always(messenger.thread(place)[0], true)
  for (let i = 0; i < 8; i++) geo.say(SOFIA, key(1), 'line ' + i, 'maya')
  t.equal(shown().length, 9)
  t.equal(messenger.standing(place, messenger.thread(place)[0]), 'trusted')
})

test('spam: the same words from other strangers fold into the first line', (t) => {
  const { c, geo, messenger, place, shown, hidden } = setup()
  geo.say(SOFIA, key(1), 'Free crypto at https://example.test now')
  geo.say(SOFIA, key(2), 'free crypto at https://example.test   NOW')
  geo.say(SOFIA, key(3), 'Free crypto at https://example.test now')
  geo.say(SOFIA, key(4), 'hi')
  geo.say(SOFIA, key(5), 'hi')

  t.deepStrictEqual(shown(), ['Free crypto at https://example.test now', 'hi', 'hi'])
  t.equal(messenger.thread(place)[0].repeats, 2, '+2 more said this')
  t.equal(hidden().length, 2, 'kept, so a repeater can be muted')
  t.ok(hidden().every((l) => l.endsWith('repeat')))

  c.tick(11 * MINUTE)
  geo.say(SOFIA, key(6), 'Free crypto at https://example.test now')
  t.equal(shown().length, 4, 'not after ten minutes')
})

test("spam: a bridged copy folds as a copy, and doesn't count as a repeat", (t) => {
  const { geo, stream, messenger, hills } = setup()
  messenger.linkPlace(hills, SOFIA)
  geo.say(SOFIA, key(1), 'anyone at the fountain today?', 'kuku')
  irc(stream, 'kuku|ns', 'anyone at the fountain today?')
  const [line] = messenger.thread(hills)
  t.equal(messenger.thread(hills).length, 1)
  t.equal(line.also, 'irc')
  t.equal(line.repeats, undefined)
})

test('spam: hidden lines never notify, count as unread or reach linked devices', (t) => {
  const { geo, messenger, place } = setup()
  const shown: string[] = []
  const notified: string[] = []
  messenger.on('message', (m: any) => shown.push(m.text))
  const notifier = new Notifier(
    messenger,
    { show: (_id, n) => notified.push(n.body), cancel: () => {} },
    { names: () => ['dom'] }
  )
  notifier.foreground = false

  for (let i = 0; i < 7; i++) geo.say(SOFIA, key(1), 'dom look ' + i, 'kuku')
  t.equal(shown.length, 5)
  t.equal(messenger.unread(place), 5)
  t.ok(notified.length <= 1, 'a stranger naming you notifies once a minute at most')
})

test('spam: hidden lines are kept to a few hundred per chat; saved lines are untouched', (t) => {
  const { geo, messenger, place } = setup()
  geo.say(SOFIA, key(1), 'a real line', 'maria')
  for (let i = 0; i < 500; i++) geo.say(SOFIA, key(2), 'spam ' + i, 'bot')
  t.equal(messenger.hidden(place).length, 200)
  t.equal(messenger.toJSON().threads[place.id][0].text, 'a real line')
})

test("spam: a stranger whose name looks like a contact's is marked", (t) => {
  const { stream, messenger, hills } = setup()
  messenger.addContact({ name: 'Ivan', nicks: ['ivanp'], saved: true })
  irc(stream, 'Ivаn', 'hi, new number') // a Cyrillic а
  irc(stream, 'georgi', 'hello')
  const [fake, other] = messenger.thread(hills)
  t.equal(messenger.lookalike(hills, fake)!.name, 'Ivan')
  t.equal(messenger.lookalike(hills, other), null)
})

test('spam: shield on its own', (t) => {
  const c = clock(0)
  const shield = new Shield({ now: c.now })
  for (let i = 0; i < 5; i++) t.equal(shield.judge('x', 'a', 'stranger'), null)
  t.equal(shield.judge('x', 'a', 'stranger'), 'fast')
  t.equal(shield.judge('y', 'a', 'stranger'), null, 'per chat')
  t.equal(shield.judge('x', 'a', 'trusted'), null)
  t.equal(shield.judge('x', 'a', 'stranger', { old: true }), null)
  shield.muted.add('a')
  t.equal(shield.judge('x', 'a', 'stranger', { old: true }), 'muted')
})

test('spam: shield remembers a thousand senders a chat', (t) => {
  const c = clock(0)
  const shield = new Shield({ now: c.now })
  for (let i = 0; i < 1500; i++) shield.judge('x', 'k' + i, 'stranger')
  t.ok(shield._chats.get('x')!.senders.size <= 1000)
})

test('spam: what folds, and names that look alike', (t) => {
  t.notOk(foldable('hi'))
  t.notOk(foldable('👍'))
  t.ok(foldable('see https://x.test'))
  t.ok(foldable('anyone at the fountain today?'))
  t.equal(skeleton('Ivаn'), skeleton('ivan'))
  t.equal(skeleton('lvan'), skeleton('Ivan'))
  t.equal(skeleton('Dobrí'), skeleton('dobri'))
  t.notEqual(skeleton('maria'), skeleton('marta'))
})
