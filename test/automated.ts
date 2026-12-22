import tap from 'bare-tap'
import Tells, { why } from '../lib/automated.ts'
import type { Tell } from '../lib/automated.ts'
import Irc from '../lib/irc.ts'
import Heard from '../lib/heard.ts'
import Messenger from '../lib/messenger.ts'
import { FakeStream, clock } from './helpers.ts'

const { test } = tap

const MINUTE = 60_000
const SECOND = 1000

// Canned replies, made up for the test: a phrase said again and again, one
// line twice half an hour apart, and pairs of answers 3 s apart.
const CANNED: [string, string][] = [
  ['18:43:10', 'Чудесно! Градината ти ще стане много хубава.'],
  ['18:47:20', 'Да, карам колело. Ти какво караш?'],
  ['19:03:05', 'Благодаря, вече имам достатъчно домати за зимата. Как върви денят ти?'],
  ['19:05:30', 'Ясно. Разкажи ми още малко за рецептата и ще ти предложа няколко подправки.'],
  ['19:05:33', 'О, това звучи като вкусна рецепта! Често ли готвиш вкъщи или само в събота?'],
  ['19:06:40', 'Вкусна рецепта! Имаш ли нужда от тенджера?'],
  ['19:07:10', 'Чудесно! Звучи като вечеря за много гости. Какво ще сготвиш след това?'],
  ['19:07:50', 'Хубаво! Есенни дъждове над полето. Как върви денят ти?'],
  ['19:08:30', 'Страхотно! Нова фурна. Как се пече хлябът в нея и колко време отнема?'],
  ['19:09:15', 'Звучи вкусно! Ще опитам и ще ти кажа как е станало. Как е времето при теб?'],
  ['19:10:40', 'този хляб е от магазина, не е домашен :)'],
  ['19:13:20', 'Разбира се, ще дойда да опитам. Какви са плановете ти за голямата вечеря?'],
  ['19:14:10', 'Чудесно! Вкусна рецепта. Какво друго искаш да сготвиш?'],
  ['19:15:01', 'Прекрасно! Как върви денят ти? Хубаво! Как върви денят ти?'],
  ['19:15:04', 'Радвам се, че супата стана добре! Дъждът тук не спира.'],
  ['19:15:07', 'Радвам се за нея! Дано да остане и за утре.'],
  ['19:17:30', 'Да, карам колело. Ти какво караш?'],
  ['19:18:40', 'Не помня точно колко сол сложих, но беше малко. Как е при теб?'],
  ['19:19:10', 'Ясно. Вкусна рецепта. Какви подправки има в нея и какво още ще добавиш?'],
  ['19:19:50', 'Ясно. Как върви денят ти? Дъждът тук не спира. Как върви денят ти?']
]

// An ordinary chat: short lines, the same greeting on two days' worth of
// mornings, a long line split by the client, one quick paste.
const HUMAN: [string, string][] = [
  ['08:00:00', 'добро утро на всички'],
  ['08:00:40', 'някой чу ли възела на Витоша снощи?'],
  ['08:02:10', 'да'],
  ['08:02:30', 'да'],
  ['08:05:00', 'аз го чух около десет, после изчезна, май батерията му свърши'],
  ['08:05:01', 'ето и данните: snr -7, rssi -110, два скока, канал LongFast'],
  ['08:20:00', 'ок благодаря'],
  ['08:40:00', 'ок благодаря'],
  ['09:10:00', 'някой ще ходи ли на срещата в събота в София?'],
  ['09:12:00', 'ще донеса резервна антена ако някой има нужда от такава'],
  ['11:00:00', 'добро утро на всички']
]

function at(clock: string): number {
  const [h, m, s] = clock.split(':').map(Number)
  return ((h * 60 + m) * 60 + s) * SECOND
}

function run(lines: [string, string][]): (Tell | null)[] {
  const tells = new Tells()
  return lines.map(([clock, text]) => tells.note('#chat', 'irc:them', text, at(clock)))
}

test('canned replies: the phrase, the line again, and the quick answers', (t) => {
  const tells = run(CANNED)
  const said = (clock: string) => {
    const tell = tells[CANNED.findIndex(([c]) => c === clock)]
    return tell === null ? null : why(tell)
  }

  t.equal(said('19:03:05'), null, 'a phrase twice is nothing yet')
  t.equal(said('19:15:01'), 'said "как върви денят ти" 3 times in their last 20 lines')
  t.equal(said('19:17:30'), 'said this word for word 30 minutes ago')
  t.equal(said('19:15:04'), 'answered in 3 s, again', 'a second burst of quick answers')
  t.equal(said('19:05:33'), null, 'one quick answer may be a paste')
  t.equal(said('19:10:40'), null, 'their own words look normal')
  t.equal(said('19:19:50'), 'said "как върви денят ти" 4 times in their last 20 lines')
  t.ok(tells.filter((x) => x !== null).length >= 5, 'the stretch stands out')
})

test('a phrase said over and over in one line is said once', (t) => {
  const tells = new Tells()
  t.equal(tells.note('#a', 'irc:one', 'ха ха ха! ха ха ха! ха ха ха!', 0), null)
})

test('an ordinary chat is never marked', (t) => {
  t.deepStrictEqual(
    run(HUMAN).map((tell) => (tell === null ? null : why(tell))),
    HUMAN.map(() => null)
  )
})

test('only their own lines count, per chat', (t) => {
  const tells = new Tells()
  const line = 'Как върви денят ти приятелю?'
  t.equal(tells.note('#a', 'irc:one', line, 0), null)
  t.equal(tells.note('#a', 'irc:two', line, MINUTE), null, 'someone else saying it')
  t.equal(tells.note('#b', 'irc:one', line + ' Здрасти.', 2 * MINUTE), null, 'another chat')
  t.equal(tells.note('#a', 'irc:one', line + ' Здрасти.', 3 * MINUTE), null, 'twice of theirs')
  t.equal(tells.note('#a', 'irc:one', line + ' Ей.', 4 * MINUTE)!.kind, 'phrase')
})

test('a phrase said long ago is forgotten', (t) => {
  const tells = new Tells()
  const line = 'Как върви денят ти?'
  tells.note('#a', 'irc:one', line, 0)
  tells.note('#a', 'irc:one', line + ' Хм.', 60 * MINUTE)
  t.equal(tells.note('#a', 'irc:one', line + ' Ок.', 3 * 60 * MINUTE), null)
})

test('speed says nothing for old lines or a paced path', (t) => {
  const long = 'Това е достатъчно дълъг ред, за да се брои като бърз отговор.'
  for (const opts of [{ old: true }, { paced: true }]) {
    const tells = new Tells()
    tells.note('#a', 'irc:one', long + ' 1', SECOND, { ours: 0, ...opts })
    const ours = 2 * MINUTE
    t.equal(tells.note('#a', 'irc:one', long + ' 2', ours + SECOND, { ours, ...opts }), null)
  }
})

test('a line split by its client is no quick answer, counted in bytes', (t) => {
  const tells = new Tells()
  // 230 Cyrillic letters: 460 bytes, past what one IRC line holds.
  const split = 'а'.repeat(230)
  const next = 'и още малко текст, който идва веднага след него, разделен.'
  tells.note('#a', 'irc:one', split, 0)
  tells.note('#a', 'irc:one', next, 100)
  tells.note('#a', 'irc:one', split + ' б', 2 * MINUTE)
  t.equal(tells.note('#a', 'irc:one', next + ' 2', 2 * MINUTE + 100), null)
})

test("someone else's line just before is no answer to time", (t) => {
  const tells = new Tells()
  const long = (n: number) => 'Супата за ' + n + ' души стана добре, но сложих малко сол.'
  // Each a few seconds after someone else's line, but minutes after their
  // own and ours: timed only from those.
  tells.note('#a', 'irc:one', long(1), 0)
  tells.note('#a', 'irc:one', long(2), 2 * MINUTE)
  t.equal(tells.note('#a', 'irc:one', long(3), 4 * MINUTE), null)
})

test('steady quick answers to us are many bursts, not one', (t) => {
  const tells = new Tells()
  const long = (n: number) => 'Разкажи ми за рецепта ' + n + ' и ще ти предложа подправки.'
  const found = []
  for (let i = 0; i < 4; i++) {
    const ours = i * 50 * SECOND
    found.push(tells.note('#a', 'irc:one', long(i), ours + SECOND, { ours }))
  }
  t.equal(found[0], null)
  t.equal(found.at(-1)!.kind, 'fast')
})

test('a line resent soon after is no repeat', (t) => {
  const tells = new Tells()
  const line = 'някой чува ли ме от Пловдив?'
  tells.note('#a', 'lora:1', line, 0, { paced: true })
  t.equal(tells.note('#a', 'lora:1', line, 3 * MINUTE, { paced: true }), null)
  t.equal(tells.note('#a', 'lora:1', line, 15 * MINUTE, { paced: true })!.kind, 'again')
})

test('why, in plain words', (t) => {
  t.equal(why({ kind: 'again', minutes: 0 }), 'said this word for word just before')
  t.equal(why({ kind: 'again', minutes: 1 }), 'said this word for word 1 minute ago')
  t.equal(why({ kind: 'again', minutes: 150 }), 'said this word for word 3 hours ago')
  t.equal(why({ kind: 'fast', seconds: 0 }), 'answered at once, again')
})

function chat() {
  const c = clock(1_000_000)
  const stream = new FakeStream()
  const irc = new Irc(stream as never, { nick: 'dom' })
  const messenger = new Messenger({
    heard: new Heard({ window: 60_000, now: c.now }),
    now: c.now,
    ircChannels: ['#hills'],
    ircServer: 'irc.example.net'
  })
  messenger.setIrc(irc)
  irc.connect()
  stream.serve(':irc.example.net CAP * LS :account-tag\r\n')
  stream.serve(':irc.example.net CAP * ACK :account-tag\r\n')
  stream.serve(':irc.example.net 001 dom :Welcome\r\n')
  const say = (nick: string, to: string, text: string, account?: string) => {
    const tag = account === undefined ? '' : '@account=' + account + ' '
    stream.serve(tag + ':' + nick + '!u@h PRIVMSG ' + to + ' :' + text + '\r\n')
  }
  return { c, messenger, say }
}

test('messenger: a canned reply in a conversation is marked, and still shown', (t) => {
  const { c, messenger, say } = chat()
  say('replier', 'dom', 'Чудесно! Как върви денят ти?')
  c.tick(MINUTE)
  say('replier', 'dom', 'Интересно. Как върви денят ти?')
  c.tick(MINUTE)
  say('replier', 'dom', 'този хляб е домашен :)')
  c.tick(MINUTE)
  say('replier', 'dom', 'Супер! Как върви денят ти?')

  const thread = messenger.thread(messenger.contacts.byNick('replier')!)
  t.deepStrictEqual(
    thread.map((m) => (m.automated === undefined ? null : why(m.automated))),
    [null, null, null, 'said "как върви денят ти" 3 times in their last 20 lines']
  )
})

test('messenger: in a channel, marked whether shown or not', (t) => {
  const { c, messenger, say } = chat()
  const hills = messenger.contacts.get('#hills')!
  for (let i = 0; i < 3; i++) {
    say('replier', '#hills', 'Да, карам колело. Ти какво караш?')
    c.tick(20 * MINUTE)
  }
  const lines = [...messenger.thread(hills), ...messenger.hidden(hills)]
  t.equal(lines.filter((m) => m.automated !== undefined).length, 2)
  t.equal(lines[1].automated!.kind, 'again', '20 minutes later, word for word')
})

test('messenger: someone met in person, proven, is never marked', (t) => {
  const { c, messenger, say } = chat()
  const maya = messenger.addContact({ name: 'Maya', nicks: ['maya'], saved: true })
  messenger.met(maya, { irc: { server: 'irc.example.net', account: 'maya' } })
  for (let i = 0; i < 4; i++) {
    say('maya', '#hills', 'Как върви денят ти днес?', 'maya')
    say('maya', 'dom', 'Как върви денят ти днес?', 'maya')
    c.tick(20 * MINUTE)
  }
  const lines = [...messenger.thread(maya), ...messenger.thread(messenger.contacts.get('#hills')!)]
  t.equal(lines.length, 8)
  t.ok(lines.every((m) => m.automated === undefined))
})

test('messenger: a line answering ours at once counts as fast', (t) => {
  const { c, messenger, say } = chat()
  const long = 'Ясно. Разкажи ми още за рецептата и ще ти предложа подправки или гарнитура.'
  say('replier', 'dom', long)
  c.tick(2 * SECOND)
  say('replier', 'dom', long.replace('рецептата', 'супата'))
  c.tick(2 * MINUTE)
  say('replier', 'dom', long.replace('подправки', 'билки'))
  c.tick(2 * SECOND)
  say('replier', 'dom', long.replace('гарнитура', 'салата'))
  const thread = messenger.thread(messenger.contacts.byNick('replier')!)
  t.equal(thread.at(-1)!.automated?.kind, 'fast')
})
