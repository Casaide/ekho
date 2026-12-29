import tap from 'bare-tap'
import Irc from '../lib/irc.ts'
import Heard from '../lib/heard.ts'
import Messenger from '../lib/messenger.ts'
import Notifier from '../lib/notifier.ts'
import { isPacketText } from '../lib/packet-text.ts'
import Shield, { foldable, skeleton } from '../lib/spam.ts'
import { FakeGeo, FakeRadio, FakeStream, clock } from './helpers.ts'

const { test } = tap

const SOFIA = 'sx8dc'
const MINUTE = 60_000

// A key of 64 hex characters, different for each number.
function key(n: number): string {
  return n.toString(16).padStart(64, '0')
}

// Words that differ from line to line, as people's do.
function words100(n: number): string {
  const word = (i: number) => 'aeiou'[i % 5] + 'bdklmnrst'[i % 9] + 'oeiau'[(i >> 2) % 5]
  return [word(n), word(n * 7 + 3), word(n >> 3), word(n * 3 + 1), word(n >> 5)].join(' ')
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

test('spam: a stranger gets fifteen lines a minute; the rest are hidden as too fast', (t) => {
  const { c, geo, shown, hidden } = setup()
  for (let i = 0; i < 17; i++) geo.say(SOFIA, key(1), 'line ' + i, 'kuku')
  geo.say(SOFIA, key(2), 'hello', 'maria')

  t.equal(shown().length, 16)
  t.equal(shown().at(-1), 'hello', 'nobody else is held up')
  t.deepStrictEqual(hidden(), ['line 15 · fast', 'line 16 · fast'])

  c.tick(MINUTE)
  geo.say(SOFIA, key(1), 'later', 'kuku')
  t.equal(shown().at(-1), 'later', 'a minute on, they talk again')
})

test('spam: a normal busy evening hides nobody, newcomers least of all', (t) => {
  const { c, geo, hidden, shown } = setup()
  const says = ['hello all', 'добър вечер', 'anyone on the hill?', 'yes, 3 hops', '73', '👍']
  let said = 0
  // Half an hour at 40 lines a minute: two chatty people at ten each, and a
  // dozen others, someone new among them every minute.
  for (let minute = 0; minute < 30; minute++) {
    for (let i = 0; i < 40; i++) {
      const who = i % 4 === 0 ? 1 : i % 4 === 1 ? 2 : i === 2 ? 1000 + minute : 3 + (i % 12)
      const words = i % 5 === 0 ? says[(i / 5) % says.length] : 'line ' + words100(minute * 40 + i)
      geo.say(SOFIA, key(who), words, 'p' + who)
      said++
      c.tick(MINUTE / 40)
    }
  }
  t.deepStrictEqual(hidden(), [])
  t.equal(shown().length, said)
})

test('spam: a busy chat hides copies, whichever keys they come from', (t) => {
  const { geo, shown, hidden } = setup()
  geo.say(SOFIA, key(1), 'morning all', 'maria')
  for (let i = 0; i < 40; i++) geo.say(SOFIA, key(100 + i), 'BUY now: ' + i)
  t.ok(shown().length <= 21, 'the first few, before it was plain')
  t.ok(
    hidden().every((line) => line.endsWith('flood')),
    'the rest as part of a flood'
  )
  geo.say(SOFIA, key(2), 'what is this?', 'someone new')
  geo.say(SOFIA, key(1), 'spam, ignore it', 'maria')
  t.deepStrictEqual(shown().slice(-2), ['what is this?', 'spam, ignore it'], 'new or not')
})

test('spam: in a flood nobody could read, those who came with it are hidden, and it ends as it calms', (t) => {
  const { c, geo, shown, hidden, messenger, place } = setup()
  geo.say(SOFIA, key(1), 'morning all', 'maria')
  c.tick(2 * MINUTE)
  // All different, from a new key each.
  for (let i = 0; i < 100; i++) geo.say(SOFIA, key(100 + i), words100(i))
  t.ok(messenger.shield.flooded(place.id))
  t.equal(hidden().length, 40)
  for (let i = 0; i < 5; i++) geo.say(SOFIA, key(1), words100(200 + i), 'maria')
  t.equal(hidden().at(-1), words100(204) + ' · fast', 'four a minute for someone here before')
  t.equal(shown().at(-1), words100(203))

  c.tick(MINUTE)
  t.notOk(messenger.shield.flooded(place.id), 'over within a minute')
  geo.say(SOFIA, key(500), 'did I miss something?', 'someone new')
  t.equal(shown().at(-1), 'did I miss something?')
})

test('spam: what waited while the phone slept or the radio was off is nobody writing fast', (t) => {
  const { geo, shown, hidden, messenger } = setup()
  messenger.shield.catchUp()
  for (let i = 0; i < 80; i++) geo.say(SOFIA, key(i % 3), 'while you slept ' + i, 'p')
  t.equal(shown().length, 80)
  t.deepStrictEqual(hidden(), [])

  const radio = new FakeRadio()
  const mesh = new Messenger({ mesh: true })
  mesh.setRadio(radio as never)
  for (let i = 0; i < 30; i++) {
    radio.emit('message', {
      from: '!0000aaaa',
      name: 'Ivan',
      text: 'kept ' + i,
      snr: 1,
      rssi: -90,
      hops: 0,
      direct: false
    })
  }
  t.equal(mesh.thread(mesh.channel!).length, 30)
})

test("spam: one person writing without pause can't make a flood that hides everyone else", (t) => {
  const c = clock(0)
  const shield = new Shield({ now: c.now })
  for (let i = 0; i < 100; i++) shield.judge('x', 'loud', 'stranger', { text: 'line ' + i })
  t.equal(shield.flooded('x'), false)
  t.equal(shield.judge('x', 'new', 'stranger', { text: 'good evening' }), null)
})

test('spam: the first line after a sleep already counts as catching up', (t) => {
  const c = clock(0)
  const shield = new Shield({ now: c.now })
  shield.tick()
  c.tick(5_000)
  shield.tick()
  c.tick(60_000)
  for (let i = 0; i < 30; i++) t.equal(shield.judge('x', 'a', 'stranger'), null)
})

test("spam: what a place replays from before we followed isn't a flood", (t) => {
  const { geo, shown, messenger, place } = setup()
  for (let i = 0; i < 80; i++) {
    geo.emit('message', { via: 'geo', from: key(300 + i), to: SOFIA, text: 'then ' + i, old: true })
  }
  t.equal(shown().length, 80)
  t.notOk(messenger.shield.flooded(place.id))
})

test('spam: a saved contact proven by the server is never hidden', (t) => {
  const { c, stream, messenger, hills } = setup()
  const maya = messenger.addContact({ name: 'Maya', nicks: ['maya'], saved: true })
  messenger.met(maya, { irc: { server: 'irc.example.net', account: 'maya' } })

  for (let i = 0; i < 70; i++) irc(stream, 'bot' + i, 'buy now ' + i)
  for (let i = 0; i < 18; i++) {
    c.tick(600)
    irc(stream, 'maya', 'still here ' + i, 'maya')
  }

  const shown = messenger.thread(hills).filter((m) => m.from === 'maya')
  t.equal(shown.length, 18, 'every line, in a flood, however fast')
})

test("spam: a stranger using a saved contact's nick skips the flood rule but not the limit", (t) => {
  const { c, stream, messenger, hills } = setup()
  messenger.addContact({ name: 'Maya', nicks: ['maya'], saved: true })

  for (let i = 0; i < 70; i++) irc(stream, 'bot' + i, 'buy now ' + i)
  for (let i = 0; i < 18; i++) {
    c.tick(600)
    irc(stream, 'maya', 'line ' + i)
  }

  t.equal(messenger.thread(hills).filter((m) => m.from === 'maya').length, 15)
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
  for (let i = 0; i < 18; i++) geo.say(SOFIA, key(1), 'line ' + i, 'maya')
  t.equal(shown().length, 19)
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

  for (let i = 0; i < 17; i++) geo.say(SOFIA, key(1), 'dom look ' + i, 'kuku')
  t.equal(shown.length, 15)
  t.equal(messenger.unread(place), 15)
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
  for (let i = 0; i < 15; i++) t.equal(shield.judge('x', 'a', 'stranger'), null)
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

test('spam: muting the last line read keeps what was read', (t) => {
  const { geo, messenger, place } = setup()
  geo.say(SOFIA, key(2), 'hello', 'maria')
  geo.say(SOFIA, key(1), 'buy now', 'kuku')
  messenger.markRead(place)
  messenger.mute(messenger.thread(place)[1])
  t.equal(messenger.unread(place), 0)
  geo.say(SOFIA, key(2), 'new', 'maria')
  t.equal(messenger.unread(place), 1)
})

test('spam: muting an impersonator keeps the proven lines of the contact whose nick they used', (t) => {
  const { stream, messenger, hills } = setup()
  const maya = messenger.addContact({ name: 'Maya', nicks: ['maya'], saved: true })
  messenger.met(maya, { irc: { server: 'irc.example.net', account: 'maya' } })
  irc(stream, 'maya', 'real', 'maya')
  irc(stream, 'maya', 'fake')
  messenger.mute(messenger.thread(hills)[1])
  t.deepStrictEqual(
    messenger.thread(hills).map((m) => m.text),
    ['real']
  )
  irc(stream, 'maya', 'real again', 'maya')
  t.equal(messenger.thread(hills).at(-1)!.text, 'real again')
})

test('spam: unmuting puts their lines back where they were, and linked devices are told', (t) => {
  const { geo, messenger, place, shown } = setup()
  let linked = 0
  messenger.on('linked', () => linked++)
  geo.say(SOFIA, key(1), 'one', 'kuku')
  geo.say(SOFIA, key(2), 'two', 'maria')
  geo.say(SOFIA, key(1), 'three', 'kuku')
  messenger.mute(messenger.thread(place)[0])
  t.deepStrictEqual(shown(), ['two'])
  messenger.unmute(messenger.muted()[0].key)
  t.deepStrictEqual(shown(), ['one', 'two', 'three'])
  t.equal(messenger.hidden(place).length, 0)
  t.equal(linked, 2)
})

test('spam: IRC nicks compare as IRC does', (t) => {
  const { stream, messenger, hills } = setup()
  messenger.addChannel('#vale')
  irc(stream, 'kuku[x]', 'hello')
  messenger.mute(messenger.thread(hills)[0])
  stream.serve(':KUKU{X}!u@h PRIVMSG #vale :again\r\n')
  t.equal(messenger.thread(messenger.contacts.get('#vale')!).length, 0)
})

test("spam: the bridge's radio speaks for everyone on IRC, and is never limited", (t) => {
  const radio = new FakeRadio()
  const messenger = new Messenger({ mesh: true })
  messenger.setRadio(radio as never)
  messenger.shield._catching = 0
  for (let i = 0; i < 18; i++) {
    radio.emit('message', {
      from: '!0000beef',
      name: 'irc',
      text: 'someone: line ' + i,
      snr: 1,
      rssi: -90,
      hops: 0,
      direct: false
    })
  }
  t.equal(messenger.thread(messenger.channel!).length, 18)
  t.notOk(messenger.judged(messenger.channel!, messenger.thread(messenger.channel!)[0]))
})

test('spam: a contact joined across paths saying it twice is one message, not a repeat', (t) => {
  const radio = new FakeRadio()
  const stream = new FakeStream()
  const c = clock(1_000_000)
  const messenger = new Messenger({
    heard: new Heard({ window: 60_000, now: c.now }),
    now: c.now,
    mesh: true,
    ircChannel: '#hills'
  })
  messenger.setRadio(radio as never)
  messenger.setRadioChannels([{ index: 0, name: '', role: 1, private: false }])
  const ircClient = new Irc(stream as never, { nick: 'dom' })
  messenger.setIrc(ircClient)
  ircClient.connect()
  stream.serve(':irc.example.net 001 dom :Welcome\r\n')
  messenger.addContact({ name: 'Ivan', node: '!0000aaaa', nick: 'ivanp', saved: true })
  radio.emit('message', {
    from: '!0000aaaa',
    name: 'Ivan',
    text: 'anyone at the fountain today?',
    snr: 1,
    rssi: -90,
    hops: 0,
    direct: false
  })
  stream.serve(':ivanp!u@h PRIVMSG #hills :anyone at the fountain today?\r\n')
  const thread = messenger.thread(messenger.channel!)
  t.equal(thread.length, 1)
  t.equal(thread[0].also, 'irc')
  t.equal(thread[0].repeats, undefined)
})

test('spam: in a place linked into a channel, the copy of a hidden line stays hidden', (t) => {
  const { geo, stream, messenger, hills } = setup()
  messenger.linkPlace(hills, SOFIA)
  geo.say(SOFIA, key(1), 'first line', 'kuku')
  messenger.mute(messenger.thread(hills)[0])
  geo.say(SOFIA, key(1), 'buy my thing today', 'kuku')
  irc(stream, 'kuku|ns', 'buy my thing today')
  t.equal(messenger.thread(hills).length, 0)
})

test('spam: unmuting after the chat is gone, or when it was all hidden, loses nothing', (t) => {
  const { geo, messenger, place, shown } = setup()
  geo.say(SOFIA, key(1), 'one', 'kuku')
  messenger.mute(messenger.thread(place)[0])
  geo.say(SOFIA, key(1), 'two', 'kuku')
  messenger.unmute(messenger.muted()[0].key)
  t.deepStrictEqual(shown(), ['one', 'two'])

  messenger.mute(messenger.thread(place)[0])
  messenger.unfollowPlace(SOFIA)
  messenger.unmute(messenger.muted()[0].key)
  t.equal(messenger.contacts.get('geo:' + SOFIA), null)
})

// A radio packet as text, from a sender made up for it, as seen in a channel.
function packet(n: number): string {
  const node = (0x7b53a9d3 + n * 7919).toString(16)
  return 'Echo !' + node + '>!ffffffff p67: 0dcf02f46a1216085815105881401d97f' + n.toString(16)
}

test('spam: radio packets posted as text are hidden, whoever they say they are', (t) => {
  const { c, stream, messenger, hills } = setup()
  const said: string[] = []
  messenger.on('message', (m: any) => said.push(m.text))

  irc(stream, '_7d1550cd|mt', "Now tell me who's doing the bridges")
  // Enough of them to be a flood, were they counted.
  for (let i = 0; i < 80; i++) {
    c.tick(500)
    irc(stream, '_' + (0x07c091a5 + i).toString(16) + '|mt', packet(i))
  }
  irc(stream, 'maria', 'what is all this?')

  const shown = messenger.thread(hills).map((m) => m.text)
  t.deepStrictEqual(shown, ["Now tell me who's doing the bridges", 'what is all this?'])
  t.deepStrictEqual(said, shown, 'nothing told of them')
  t.equal(messenger.unread(hills), 2)
  t.equal(messenger.hidden(hills).length, 80, 'kept behind a count')
  t.ok(messenger.hidden(hills).every((m) => m.hidden === 'packet'))
})

test('spam: radio packets already in a chat are hidden at the next start', (t) => {
  const { stream, messenger, hills } = setup()
  irc(stream, 'maria', 'anyone up the hill?')
  irc(stream, '_07c091a5|mt', 'to be a packet')
  irc(stream, 'ivan', 'me, at noon')
  irc(stream, '_6dacbd7a|mt', 'to be another')
  messenger.markRead(hills)
  const state = JSON.parse(JSON.stringify(messenger.toJSON()))
  // As one saved before ekho knew them.
  state.threads['#hills'][1].text = packet(1)
  state.threads['#hills'][3].text = packet(2)

  const again = new Messenger({ ircChannels: ['#hills'], ircServer: 'irc.example.net', state })
  const there = again.contacts.get('#hills')!
  const lines = again.thread(there)
  t.deepStrictEqual(
    lines.map((m) => m.text),
    ['anyone up the hill?', 'me, at noon']
  )
  t.deepStrictEqual(
    again.hidden(there).map((m) => [m.hidden, m.after]),
    [
      ['packet', lines[0].id],
      ['packet', lines[1].id]
    ],
    'each where it was'
  )
  t.equal(again.unread(there), 0, 'still read')
})

test('spam: only a line that is nothing but a packet is one', (t) => {
  for (const text of [
    'Echo !7b53a9d3>!ffffffff p67: 0dcf02f46a1216085815105881401d97fcda40250fe6093f2898dbd103',
    'Echo !abcd700f>!7d1550cd p4: 0a092161626364373030',
    '!abcd700f -> !7d1550cd p4: 0a0921…',
    'Echo !abcd700f>!7d1550cd p3:',
    'Echo !abcd700f>!7d1550cd p4: 0a\n',
    'Echo !abcd700f>!7d1550cd p4: 0a\nEcho !abcd700f>!1543e33d p4: 0b'
  ]) {
    t.ok(isPacketText(text), text)
  }
  for (const text of [
    '',
    'Echo',
    'is !7b53a9d3 anyone here?',
    'Why !7b53a9d3>!ffffffff p67: 0dcf02',
    'See: !7b53a9d3>!ffffffff p67: 0dcf02',
    '!7b53a9d3 > !ffffffff',
    'why does Echo !abcd700f>!7d1550cd p4: 0a0921 keep coming?',
    'Echo !abcd700f>!7d1550cd p4: 0a0921 what is this',
    'my key: 0dcf02f46a1216085815105881401d97fcda40250fe6093f2898dbd1030dcf02',
    'Echo !abcd700f>!7d1550cd p4: 0a\nwhat is this?'
  ]) {
    t.notOk(isPacketText(text), text)
  }
  const from = Date.now()
  t.notOk(isPacketText('x' + ' '.repeat(60_000) + 'x'), 'a long run of spaces')
  t.ok(Date.now() - from < 200, 'read at once')
})

test('spam: a packet inside something someone pasted shows with the rest', (t) => {
  const { c, stream, messenger, hills } = setup()
  for (const line of ['what is this log?', packet(1), packet(2), 'it came from my radio']) {
    irc(stream, 'maria', line)
    c.tick(50)
  }
  const [msg] = messenger.thread(hills)
  t.equal(msg.text, ['what is this log?', packet(1), packet(2), 'it came from my radio'].join('\n'))
  t.equal(messenger.hidden(hills).length, 0)
})

test("spam: unmuting someone doesn't bring radio packets back", (t) => {
  const { stream, messenger, hills } = setup()
  irc(stream, 'maria', 'hello')
  messenger.mute(messenger.thread(hills)[0])
  irc(stream, 'maria', packet(1))
  messenger.unmute(messenger.muted()[0].key)
  t.deepStrictEqual(
    messenger.thread(hills).map((m) => m.text),
    ['hello']
  )
})
