import tap from 'bare-tap'
import Heard from '../lib/heard.ts'
import Irc from '../lib/irc.ts'
import Messenger from '../lib/messenger.ts'
import Notifier from '../lib/notifier.ts'
import { FakeRadio, FakeStream, clock } from './helpers.ts'

const { test } = tap

const LIST = ['Packing list:', '    rope, 30 m', '    two lamps', 'Leave at:', '    07:30']

function setup(opts: { names?: string[] } = {}) {
  const c = clock(1_000_000)
  const stream = new FakeStream()
  const messenger = new Messenger({
    heard: new Heard({ window: 60_000, now: c.now }),
    now: c.now,
    ircChannels: ['#hills'],
    ircServer: 'irc.example.net'
  })
  messenger.setIrc(new Irc(stream as never, { nick: 'ana' }))
  stream.serve(':irc.example.net 001 ana :Welcome\r\n')
  messenger.addContact({ nicks: ['georgi'], saved: true })
  const georgi = messenger.contacts.byNick('georgi')!
  const hills = messenger.contacts.get('#hills')!
  const say = (text: string, { nick = 'georgi', to = 'ana', tag = '' } = {}) =>
    stream.serve(tag + ':' + nick + '!u@h PRIVMSG ' + to + ' :' + text + '\r\n')
  const texts = (contact = georgi) => messenger.thread(contact).map((m) => m.text)

  const shown: string[] = []
  const notifier = new Notifier(
    messenger,
    { show: (_id, { title, body }) => shown.push(title + ': ' + body), cancel() {} },
    { names: () => opts.names ?? ['ana'] }
  )
  return { c, stream, messenger, georgi, hills, say, texts, notifier, shown }
}

test('a paste over irc is one message, its line breaks and indents kept', (t) => {
  const { messenger, georgi, say, texts } = setup()
  for (const line of LIST) say(line)
  t.deepStrictEqual(texts(), [LIST.join('\n')])
  t.equal(messenger.unread(georgi), 1, 'one to read')
})

test('a paste the server lets through slowly is one message', (t) => {
  const { c, say, texts } = setup()
  say(LIST[0])
  for (const line of LIST.slice(1)) {
    c.tick(2200)
    say(line)
  }
  t.deepStrictEqual(texts(), [LIST.join('\n')], 'indented: nobody types that')

  c.tick(60_000)
  for (const line of ['one', 'two', 'three']) say(line)
  for (const line of ['four', 'five']) {
    c.tick(2200)
    say(line)
  }
  t.equal(texts()[1], 'one\ntwo\nthree\nfour\nfive', 'the first few came at once')
})

test('short messages typed one after another stay apart', (t) => {
  const { c, say, texts } = setup()
  for (const line of ['hi', 'you there?', 'ok']) {
    say(line)
    c.tick(1200)
  }
  t.deepStrictEqual(texts(), ['hi', 'you there?', 'ok'])
})

test('a paste ends where something else is said', (t) => {
  const { messenger, georgi, hills, say, texts } = setup()
  say('one')
  say('two')
  messenger.send(georgi, 'wait', { via: 'irc' })
  say('three')
  t.deepStrictEqual(texts(), ['one\ntwo', 'wait', 'three'])

  say('a', { to: '#hills' })
  say('b', { to: '#hills' })
  say('c', { to: '#hills', nick: 'maria' })
  say('d', { to: '#hills' })
  t.deepStrictEqual(texts(hills), ['a\nb', 'c', 'd'], 'never two people in one')
})

test('lines that came different ways are never joined', (t) => {
  const { messenger, georgi, say } = setup()
  messenger.contacts.link(georgi, { node: '!a1b2c3d4' })
  const radio = new FakeRadio()
  const heard = (text: string) =>
    radio.emit('message', {
      from: '!a1b2c3d4',
      name: 'georgi',
      text,
      snr: 1,
      rssi: -90,
      hops: 0,
      direct: true
    })
  // Before it connects, so what follows isn't taken as catching up.
  say('one')
  say('two')
  messenger.setRadio(radio as never)
  heard('three')
  t.deepStrictEqual(
    messenger.thread(georgi).map((m) => m.via + ' ' + m.text),
    ['irc one\ntwo', 'lora three']
  )
})

test('lines the server says come from another login are never joined', (t) => {
  const { messenger, say, texts } = setup()
  messenger.irc!.accounts = true
  say('one', { tag: '@account=georgi ' })
  say('two', { tag: '@account=georgi ' })
  say('three', { tag: '@account=other ' })
  say('four')
  t.deepStrictEqual(texts(), ['one\ntwo', 'three', 'four'])
})

test('a line that comes twice in a paste is there twice', (t) => {
  const { hills, say, texts } = setup()
  const lines = ['if (cold) {', '  wait()', '}', 'if (dark) {', '  wait()', '}']
  for (const line of lines) say(line)
  t.deepStrictEqual(texts(), [lines.join('\n')])

  const long = ['if (cold) {', '  log("same words here")', '}', '  log("same words here")', '}']
  for (const line of long) say(line, { to: '#hills', nick: 'maria' })
  t.deepStrictEqual(texts(hills), [long.join('\n')], 'from a stranger in a channel too')

  for (let i = 0; i < 5; i++) say('cheap lamps at lamps today', { to: '#hills', nick: 'seller' })
  t.equal(texts(hills)[1], 'cheap lamps at lamps today', 'one line over and over still folds')
})

test('a linked device shows the whole paste, and hears of a later line naming you', (t) => {
  const { messenger, hills, say } = setup()
  const mac = new Messenger({})
  mac.adopt(JSON.parse(JSON.stringify(messenger.toJSON())))
  const shown: string[] = []
  const notifier = new Notifier(
    mac,
    { show: (_id, { title, body }) => shown.push(title + ': ' + body), cancel() {} },
    { names: () => ['ana'] }
  )
  notifier.foreground = false
  let ref = 1
  messenger.on('message', (msg: any, contact: any) => {
    msg.ref = ref++
    mac.receive(contact, { ...msg })
  })
  messenger.on('update', (msg: any) => mac.change({ ...msg }))
  for (const line of ['Who brings what:', 'ana: rope', 'maria: lamps']) say(line, { to: '#hills' })
  t.deepStrictEqual(
    mac.thread(mac.contacts.get('#hills')!).map((m) => m.text),
    messenger.thread(hills).map((m) => m.text)
  )
  t.deepStrictEqual(shown, ['georgi in #hills: ana: rope'])
})

test('what a bridge says for a radio stays as the radio sent it', (t) => {
  const { hills, say, texts } = setup()
  say('one', { to: '#hills', nick: 'georgi|mt' })
  say('two', { to: '#hills', nick: 'georgi|mt' })
  t.deepStrictEqual(texts(hills), ['one', 'two'])
})

test('an action or an emoji on a message is no line of a paste', (t) => {
  const { messenger, georgi, say, texts } = setup()
  messenger.send(georgi, 'rope is packed', { via: 'irc' })
  say('great')
  say('↩️ "ana: rope is…": 👍')
  say('\x01ACTION waves\x01')
  t.deepStrictEqual(texts().slice(1), ['great', '↩️ "ana: rope is…": 👍', '* georgi waves'])
  t.equal(messenger.reactions(georgi).lines.size, 1)
})

test('one long line irc had cut is whole again', (t) => {
  const { stream, messenger, georgi, say, texts } = setup()
  const long = 'лампа и въже '.repeat(60).trim()
  messenger.send(georgi, long, { via: 'irc' })
  const cut = stream.lines
    .filter((l) => l.startsWith('PRIVMSG georgi'))
    .map((l) => l.slice('PRIVMSG georgi :'.length))
  t.ok(cut.length > 1)
  for (const line of cut) say(line)
  t.equal(texts()[1], long)
})

test('lines that waited while the phone slept stay as they were sent', (t) => {
  const { messenger, say, texts } = setup()
  messenger.shield.catchUp()
  say('left the hut')
  say('at the ridge')
  t.deepStrictEqual(texts(), ['left the hut', 'at the ridge'])
})

test('a paste has an end: a long one starts another message', (t) => {
  const { say, texts } = setup()
  for (let i = 0; i < 130; i++) say('line ' + i)
  t.deepStrictEqual(
    texts().map((text) => text.split('\n').length),
    [60, 60, 10]
  )
})

test('an answer to any line of a paste shows on it', (t) => {
  const { c, messenger, georgi, hills, say } = setup()
  for (const line of LIST) say(line, { to: '#hills' })
  c.tick(5000)
  say('↩️ "georgi: two lamps": 👍', { to: '#hills', nick: 'maria' })
  say('↩️ "georgi: rope, 30…": take 40', { to: '#hills', nick: 'maria' })
  const [paste, , reply] = messenger.thread(hills)
  t.equal(messenger.reactions(hills).on.get(paste)?.length, 1)
  t.equal(messenger.original(reply), paste)

  for (const line of LIST) say(line)
  messenger.reply(messenger.thread(georgi)[0], 'on it')
  t.equal(messenger.thread(georgi)[1].text, '↩️ "georgi: Packing list:": on it')
})

test('an answer to a paste that starts with a word or two shows on it', (t) => {
  const { c, messenger, georgi, hills, say } = setup()
  for (const lines of [
    ['rope', 'lamp', 'water'],
    ['rope 30', 'lamp']
  ]) {
    c.tick(60_000)
    for (const line of lines) say(line)
    const paste = messenger.thread(georgi).at(-1)!
    messenger.react(paste, '👍')
    t.equal(messenger.thread(georgi).at(-1)!.text, `↩️ "georgi: ${lines[0]}": 👍`, 'its first line')
    t.equal(messenger.reactions(georgi).on.get(paste)?.length, 1)
    messenger.reply(paste, 'got it')
    t.equal(messenger.original(messenger.thread(georgi).at(-1)!), paste)
  }

  const ours = messenger.send(hills, 'rope\nlamp\nwater', { via: 'irc' })
  say('↩️ "ana: rope lamp…": 👍', { to: '#hills', nick: 'maria' })
  t.equal(messenger.reactions(hills).on.get(ours)?.length, 1, 'as older versions quote it')
})

test('a paste notifies once, whoever else writes meanwhile', (t) => {
  const { c, messenger, say, notifier, shown } = setup()
  messenger.addContact({ nicks: ['maria'], saved: true })
  notifier.foreground = false
  for (const line of LIST) {
    say(line)
    say(line, { nick: 'maria' })
    c.tick(2000)
  }
  t.deepStrictEqual(shown, ['georgi: Packing list:', 'maria: Packing list:'])
})

test('a channel paste naming you further down notifies, once', (t) => {
  const { say, notifier, shown } = setup()
  notifier.foreground = false
  for (const line of ['Who brings what:', 'ana: rope', 'maria: lamps', 'ana: tea']) {
    say(line, { to: '#hills' })
  }
  t.deepStrictEqual(shown, ['georgi in #hills: ana: rope'])
})

test('a stranger pasting the same block again is folded, a rule in it kept', (t) => {
  const { c, messenger, hills, say } = setup()
  const block = [
    'Cheap lamps at lamps today',
    '-'.repeat(30),
    'only until this evening',
    '-'.repeat(30)
  ]
  for (const line of block) say(line, { to: '#hills', nick: 'seller' })
  t.equal(messenger.thread(hills)[0].text, block.join('\n'))
  c.tick(10_000)
  for (const line of block) say(line, { to: '#hills', nick: 'seller' })
  t.equal(messenger.thread(hills).length, 1)
})

test('a wake-up stands for a line of a paste, also one naming networks for a bridge', (t) => {
  const { c, messenger, hills, say, texts, notifier, shown } = setup()
  notifier.foreground = false
  messenger.setNotify(hills, 'all')
  say('!mc!mt! good day', { nick: 'maria', to: '#hills' })
  c.tick(100)
  say('soup is on', { nick: 'maria', to: '#hills' })
  t.deepStrictEqual(texts(hills), ['!mc!mt! good day\nsoup is on'], 'one message')
  const before = shown.length
  notifier.wake({
    v: 1,
    id: 'abcd:1',
    conversation: 'irc:#hills',
    from: 'maria',
    text: 'good day',
    channel: true,
    quiet: false,
    count: 1,
    at: c.now()
  })
  t.equal(shown.length, before, 'not shown again')
})
