import tap from 'bare-tap'
import Heard from '../lib/heard.ts'
import Messenger from '../lib/messenger.ts'
import { isEmoji } from '../lib/reactions.ts'
import { brief } from '../lib/brief.ts'
import Hub from '../lib/hub.ts'
import Mirror from '../lib/mirror.ts'
import Notifier from '../lib/notifier.ts'
import Irc from '../lib/irc.ts'
import type { Message } from '../lib/types.ts'
import { FakeLog, FakeNostr, FakeRadio, FakeStream, clock, settle, typing } from './helpers.ts'

const { test } = tap

const LENA = '!a7c3e91f'

function setup() {
  const messenger = new Messenger({ mesh: true })
  const radio = new FakeRadio()
  messenger.setRadio(radio as never)
  messenger.setRadioChannels([{ index: 0, name: '', role: 1, private: false }])
  const hear = (text: string, more: object = {}) =>
    radio.emit('message', {
      from: LENA,
      name: 'Lena',
      text,
      snr: 5,
      rssi: -90,
      hops: 1,
      direct: true,
      channel: 0,
      reply: null,
      emoji: false,
      ...more
    })
  return { messenger, radio, hear }
}

test('a reply over the radio names what it answers', (t) => {
  const { messenger, radio, hear } = setup()
  hear('are you coming on saturday?', { id: 11 })
  const lena = messenger.contacts.byNode(LENA)!
  const sent = messenger.reply(messenger.thread(lena)[0], 'yes!')
  t.equal(radio.sent[0].text, 'yes!', 'only the words: the packet says the rest')
  t.deepStrictEqual(radio.sent[0].opts.reply, { id: 11, emoji: false })
  t.equal(sent.reply!.name, 'Lena')
  t.equal(sent.reply!.text, 'are you coming on saturday?')

  hear('great', { id: 12, reply: sent.id })
  t.equal(messenger.thread(lena)[2].reply!.text, 'yes!', 'theirs, to ours')
  hear('and this?', { id: 13, reply: 999 })
  t.equal(messenger.thread(lena)[3].reply, undefined, 'to something never seen')
})

test('sent over irc instead, a reply says what it answers in words', (t) => {
  const { messenger, radio, hear } = setup()
  hear('are you coming on saturday?', { id: 11 })
  const lena = messenger.contacts.byNode(LENA)!
  messenger.link(lena, { nick: 'lena' })
  const sent = messenger.reply(messenger.thread(lena)[0], 'yes!')
  radio.emit('ack', { id: sent.id, delivered: false, reason: 'MAX_RETRANSMIT' })
  const stream = new FakeStream()
  messenger.setIrc(new Irc(stream as never, { nick: 'ana' }))
  stream.serve(':irc.example.net 001 ana :Welcome\r\n')
  messenger.sendViaIrc(sent)
  t.equal(sent.text, '↩️ "lena: are you…": yes!')
  t.equal(sent.reply, undefined)
})

test('an emoji goes on the message, and says if it failed', (t) => {
  const { messenger, radio, hear } = setup()
  hear('the hut has power now', { id: 11 })
  const lena = messenger.contacts.byNode(LENA)!
  const [line] = messenger.thread(lena)
  messenger.react(line, '👍')
  t.equal(radio.sent[0].text, '👍')
  t.deepStrictEqual(radio.sent[0].opts.reply, { id: 11, emoji: true })
  t.equal(messenger.thread(lena).length, 1, 'no line of its own')
  t.equal(line.reactions![0].state, 'sending')
  const ack = (delivered: boolean) =>
    radio.emit('ack', { id: radio.sent.at(-1)!.opts.id, delivered, reason: 'MAX_RETRANSMIT' })
  ack(false)
  t.equal(line.reactions![0].state, 'failed')
  messenger.react(line, '👍')
  ack(true)
  t.deepStrictEqual(
    line.reactions!.map((r) => r.state),
    ['delivered'],
    'tried again, still one'
  )

  messenger.react(line, 'lol')
  t.equal(radio.sent.at(-1)!.text, 'lol')
  t.equal(radio.sent.at(-1)!.opts.reply!.emoji, false, 'words are a reply')
})

test('their emoji shows on what it was put on, never as a line', (t) => {
  const { messenger, hear } = setup()
  hear('hi', { id: 11 })
  const lena = messenger.contacts.byNode(LENA)!
  const ours = messenger.send(lena, 'on my way')
  messenger.markRead(lena)
  const told: string[] = []
  messenger.on('reaction', (r: any, m: any) => told.push(r.emoji + ' ' + m.text))
  const put = (emoji: string) => hear(emoji, { id: 20, reply: ours.id, emoji: true })
  put('👍')
  put('👍')
  t.equal(ours.reactions!.length, 1, 'once')
  put('🎉')
  put('🔥')
  put('💩')
  t.equal(ours.reactions!.length, 3, 'a few from any one person')
  t.equal(messenger.unread(lena), 0)
  t.deepStrictEqual(told, ['👍 on my way', '🎉 on my way', '🔥 on my way'])

  hear('👍', { id: 21, reply: 999, emoji: true })
  t.equal(messenger.thread(lena).at(-1)!.text, '↩️ 👍', 'on something from before: said')
  hear('not an emoji at all', { id: 22, reply: ours.id, emoji: true })
  t.equal(messenger.thread(lena).at(-1)!.text, 'not an emoji at all')
})

test('kept over a restart, one still going out as failed', (t) => {
  const { messenger, hear } = setup()
  hear('hi', { id: 11 })
  const lena = messenger.contacts.byNode(LENA)!
  messenger.react(messenger.thread(lena)[0], '👍')
  const next = new Messenger({ state: JSON.parse(JSON.stringify(messenger)) })
  const [line] = next.thread(next.contacts.byNode(LENA)!)
  t.equal(line.packet, 11)
  t.equal(line.reactions![0].state, 'failed')
})

test('off screen, an emoji on what you said to a contact is notified', (t) => {
  const { messenger, hear } = setup()
  hear('hi', { id: 11 })
  const lena = messenger.contacts.byNode(LENA)!
  const shown: string[] = []
  const notifier = new Notifier(messenger, {
    show: (_id: number, n: { title: string; body: string }) => shown.push(n.title + ': ' + n.body),
    cancel() {}
  } as never)
  notifier.foreground = false
  const ours = messenger.send(lena, 'coming on saturday?')
  hear('👍', { id: 12, reply: ours.id, emoji: true })
  t.deepStrictEqual(shown, [], 'not from a stranger')
  messenger.save(lena, true)
  hear('🎉', { id: 13, reply: ours.id, emoji: true })
  t.deepStrictEqual(shown, ['Lena: 🎉 to: coming on saturday?'])
})

test('from a linked device, the phone sends them', async (t) => {
  const { messenger: phone, radio, hear } = setup()
  hear('hi', { id: 11 })
  const feed = new FakeLog()
  const outbox = new FakeLog()
  const hub = new Hub(phone, feed as never)
  hub.snapshot()
  hub.follow(outbox as never)
  await settle()
  const mac = new Messenger()
  const mirror = new Mirror(mac, feed as never, outbox as never)
  await mirror.update()
  const [first] = mac.thread(mac.contacts.byNode(LENA)!)
  mac.reply(first, 'in words')
  await settle()
  t.equal(radio.sent[0].opts.reply, undefined, 'a phone too old to say it can: in words')
  t.ok(radio.sent[0].text.endsWith('": in words'))
  hub.around({
    radioChannels: [],
    server: [],
    self: { node: null, nick: null },
    nodes: [],
    irc: {},
    heard: {},
    answers: true
  } as never)
  await settle()
  const lena = mac.contacts.byNode(LENA)!
  const [line] = mac.thread(lena)

  mac.react(line, '👍')
  await settle()
  t.deepStrictEqual(radio.sent[1].opts.reply, { id: 11, emoji: true })
  radio.emit('ack', { id: radio.sent[1].opts.id, delivered: true, reason: 'NONE' })
  await settle()
  t.equal(line.reactions!.length, 1)
  t.equal(line.reactions![0].state, 'delivered')

  const answer = mac.reply(line, 'hello')
  t.equal(answer.reply!.text, 'hi')
  await settle()
  t.equal(radio.sent[2].text, 'hello')
  t.equal(radio.sent[2].opts.reply!.id, 11)
  t.equal(mac.thread(lena).length, 3, 'one line, not two')
  t.equal(mac.thread(lena)[2].reply!.packet, 11)

  // The phone's radio gone meanwhile: it can only say it in words.
  mac.react(line, '🎉')
  radio.emit('close')
  await settle()
  t.equal((line.reactions ?? []).filter((r) => r.state === 'sending').length, 0, 'not both')
  t.ok(mac.thread(lena).at(-1)!.text.endsWith('": 🎉'))
})

test('from a linked device, an emoji the phone can only say in words leaves the message', async (t) => {
  const { messenger: phone, radio, hear } = setup()
  hear('hi', { id: 11 })
  const feed = new FakeLog()
  const outbox = new FakeLog()
  const hub = new Hub(phone, feed as never)
  hub.snapshot()
  hub.follow(outbox as never)
  await settle()
  const mac = new Messenger()
  const mirror = new Mirror(mac, feed as never, outbox as never)
  await mirror.update()
  mac.answers = true
  const [line] = mac.thread(mac.contacts.byNode(LENA)!)
  mac.react(line, '🎉')
  t.equal(line.reactions!.length, 1)
  radio.emit('close')
  await settle()
  t.equal(line.reactions, undefined)
})

test('an emoji still going out when the radio goes away has failed', (t) => {
  const { messenger, radio, hear } = setup()
  hear('hi', { id: 11 })
  const [line] = messenger.thread(messenger.contacts.byNode(LENA)!)
  messenger.react(line, '👍')
  radio.emit('close')
  t.equal(line.reactions![0].state, 'failed')
})

test('what counts as an emoji', (t) => {
  for (const yes of ['👍', '👍🏽', '❤️', '👨‍👩‍👧', '🇧🇬', '1️⃣', '‼️']) t.ok(isEmoji(yes), yes)
  for (const no of ['', 'ok', 'да', '👍 ok']) t.notOk(isEmoji(no), no || 'nothing')
})

test('a reply leads to what it answers, by its packet or by the words in it', (t) => {
  const { messenger, hear } = setup()
  hear('are you coming on saturday?', { id: 11 })
  const lena = messenger.contacts.byNode(LENA)!
  const [asked] = messenger.thread(lena)
  const sent = messenger.reply(asked, 'yes!')
  t.equal(messenger.original(sent), asked, 'over the radio, by its packet')
  t.equal(messenger.original(asked), null, 'no reply')

  hear('↩️ "ana: yes!": great')
  t.equal(messenger.original(messenger.thread(lena).at(-1)!), sent, 'in words, whatever name')
  hear('↩️ "ana: see you…": great')
  t.equal(messenger.original(messenger.thread(lena).at(-1)!), null, 'to something not here')
})

test('in a channel, a reply in words leads only to who it names', (t) => {
  const messenger = new Messenger({ ircChannels: ['#hills'] })
  const stream = new FakeStream()
  messenger.setIrc(new Irc(stream as never, { nick: 'ana' }))
  stream.serve(':irc.example.net 001 ana :Welcome\r\n')
  const hills = messenger.contacts.get('#hills')!
  const say = (nick: string, text: string) => {
    stream.serve(':' + nick + '!u@h PRIVMSG #hills :' + text + '\r\n')
    return messenger.thread(hills).at(-1)!
  }
  const hut = say('ivo', 'the "old" hut is open')
  const road = say('mila', 'the "old" road is shut')
  t.equal(messenger.original(messenger.reply(road, 'nice')), road)
  t.equal(messenger.original(say('petar', '↩️ "ivo: the \'old\'…": good')), hut)
  t.equal(messenger.original(say('petar', '↩️ "lena: the \'old\'…": good')), null, 'nobody here')
  say('ivo', 'the "old" hut has no stove')
  t.equal(
    messenger.original(say('petar', '↩️ "ivo: the \'old\'…": good')),
    null,
    'either of two: neither'
  )

  const radio = say('Hill_Top|mt', 'snow up here')
  t.equal(messenger.original(say('petar', '↩️ "Hill Top: snow up…": wow')), radio, 'as bridged')
  const mine = messenger.send(hills, 'on my way up')
  t.equal(messenger.original(say('petar', '↩️ "ana: on my…": ok')), mine, 'ours')
  t.equal(messenger.original(say('petar', '↩️ "me: on my…": ok')), null, 'me is who wrote it')
})

// Ivo, reached over Nostr, and what comes from them there.
function overNostr() {
  const nostr = new FakeNostr()
  nostr.relay(true)
  const messenger = new Messenger({ nostr: nostr as never })
  const key = 'b'.repeat(64)
  const ivo = messenger.contacts.add({ name: 'Ivo', nostr: key, saved: true })
  const from = (text: string, id: string, more: object = {}) =>
    nostr.emit('message', { via: 'nostr', from: key, text, id: id.repeat(64), ...more })
  return { nostr, messenger, ivo, from }
}

test('over nostr, a reply names the very message, though others say the same', (t) => {
  const { nostr, messenger, ivo, from } = overNostr()
  from('see you at six', 'c')
  from('see you at nine', 'd')
  const [six] = messenger.thread(ivo)
  const reply = messenger.reply(six, 'ok')
  t.equal(reply.text, '↩️ "Ivo: see you…": ok', 'still said, for other apps')
  t.equal((nostr.sends.at(-1)!.out as any).answering, 'c'.repeat(64))
  t.equal(messenger.original(reply), six)

  // Theirs, to ours and to one that comes only after it.
  from('↩️ "ana: ok": 👍', 'e', { answering: 'f'.repeat(64) })
  const thumb = messenger.thread(ivo).at(-1)!
  t.equal(thumb.answers, 'f'.repeat(64))
  t.equal(messenger.original(thumb), null, 'not here yet: never one that only reads the same')
  t.notOk(messenger.reactions(ivo).lines.has(thumb))
  from('bring ropes', 'f')
  t.equal(messenger.original(thumb)!.text, 'bring ropes')
  t.ok(messenger.reactions(ivo).lines.has(thumb), 'and now it is on it')
})

test('an emoji on a message shows on it, whichever way it came', (t) => {
  const { messenger, ivo, from } = overNostr()
  from('the hut is open', 'c')
  const [hut] = messenger.thread(ivo)
  messenger.react(hut, '👍')
  messenger.react(hut, '👍')
  const said = messenger.send(ivo, 'on my way')
  from('↩️ "ana: on my…": 🔥', 'd', { answering: said.rumor })
  from('↩️ "ana: on my…": good', 'e', { answering: said.rumor })
  const { on, lines } = messenger.reactions(ivo)
  t.deepStrictEqual(
    on.get(hut)!.map((r) => [r.emoji, r.from, r.address]),
    [['👍', null, null]],
    'ours, once'
  )
  t.deepStrictEqual(
    on.get(said)!.map((r) => [r.emoji, r.from]),
    [['🔥', 'Ivo']]
  )
  t.equal(lines.size, 3)
  const words = messenger.thread(ivo).filter((m) => !lines.has(m))
  t.deepStrictEqual(
    words.map((m) => m.text),
    ['the hut is open', 'on my way', '↩️ "ana: on my…": good']
  )

  // One that didn't go is a line again, to try again.
  const thumb = messenger.thread(ivo)[1]
  thumb.state = 'failed'
  t.notOk(messenger.reactions(ivo).lines.has(thumb))
})

test('in a channel, an emoji shows on the one line it can mean, else as a line', (t) => {
  const messenger = new Messenger({ ircChannels: ['#hills'] })
  const stream = new FakeStream()
  messenger.setIrc(new Irc(stream as never, { nick: 'ana' }))
  stream.serve(':irc.example.net 001 ana :Welcome\r\n')
  const hills = messenger.contacts.get('#hills')!
  const say = (nick: string, text: string) => {
    stream.serve(':' + nick + '!u@h PRIVMSG #hills :' + text + '\r\n')
    return messenger.thread(hills).at(-1)!
  }
  const snow = say('ivo', 'snow on the ridge')
  say('mila', '↩️ "ivo: snow on…": 👍')
  say('petar', '↩️ "ivo: snow on…": 👍')
  t.deepStrictEqual(
    messenger
      .reactions(hills)
      .on.get(snow)!
      .map((r) => r.from),
    ['mila', 'petar']
  )
  say('ivo', 'snow on the road too')
  const either = say('mila', '↩️ "ivo: snow on…": 🔥')
  t.notOk(messenger.reactions(hills).lines.has(either))
})

test("a radio's reaction that a bridge writes on irc shows on its message", (t) => {
  const messenger = new Messenger({ ircChannels: ['#hills'], now: typing() })
  const stream = new FakeStream()
  messenger.setIrc(new Irc(stream as never, { nick: 'ana' }))
  stream.serve(':irc.example.net 001 ana :Welcome\r\n')
  const hills = messenger.contacts.get('#hills')!
  const say = (nick: string, text: string) => {
    stream.serve(':' + nick + '!u@h PRIVMSG #hills :' + text + '\r\n')
    return messenger.thread(hills).at(-1)!
  }
  const on = (msg: Message) => (messenger.reactions(hills).on.get(msg) ?? []).map((r) => r.emoji)

  const snow = say('Hill_top|mt', 'Snow on the ridge')
  say('box|mt', '↩️ "Hill_top|mt: Snow on...": 👍')
  t.deepStrictEqual(on(snow), ['👍'], 'cut with three dots')
  t.equal(messenger.original(say('box|mt', '↩️ "Hill_top|mt: Snow on...": nice')), snow)

  const short = say('Hill_top|mt', 'Good morning')
  say('box|mt', '↩️ "Hill_top|mt: Good morning...": 👍')
  t.deepStrictEqual(on(short), ['👍'], 'dots after all of it')

  const trails = say('ivo', 'wait...')
  say('mila', '↩️ "ivo: wait...": 👀')
  t.deepStrictEqual(on(trails), ['👀'], 'dots of its own')

  // Heard by our radio, under the name it has there.
  const radio = say('ivo', 'any sign of them?')
  Object.assign(radio, { via: 'lora', from: 'Hill@top' })
  say('box|mt', '↩️ "Hill_top|mt: any sign...": 👎')
  t.deepStrictEqual(on(radio), ['👎'], 'signs a nick has no room for')
  const other = say('ivo', 'back by nine then')
  Object.assign(other, { via: 'lora', from: 'Hall@top' })
  say('box|mt', '↩️ "Hill_top|mt: back by...": 👎')
  t.deepStrictEqual(on(other), [], "nobody else's")

  const [cut, whole] = [say('ivo', 'see you at the hut'), say('ivo', 'see you')]
  const either = say('mila', '↩️ "ivo: see you...": 👍')
  t.deepStrictEqual([on(cut), on(whole)], [[], []], 'either of two: neither')
  t.equal(messenger.original(either), null)

  const there = say('ivo', 'going down now')
  const morning = say('ivo', 'nice view')
  messenger._hidden.set(hills.id, [{ ...there, id: 1, text: 'nice view from up here' }])
  const reply = say('mila', '↩️ "ivo: nice view...": 👍')
  t.deepStrictEqual(on(morning), [], 'a hidden line may be the one')
  t.equal(messenger.original(reply), null)

  // Ours says exactly whether it's cut.
  const dots = say('ivo', 'ok so...')
  say('mila', '↩️ "ivo: ok so…": 👍')
  t.deepStrictEqual(on(dots), [])
  const long = say('ivo', 'ok so lets go')
  say('mila', '↩️ "ivo: ok so…": 🔥')
  t.deepStrictEqual([on(dots), on(long)], [[], ['🔥']])
})

// A mesh channel paired with one on IRC, where the bridge's copies come first,
// as while no radio has been heard for a while.
function bridged() {
  const { now, tick } = clock(Date.now())
  const heard = new Heard({ now })
  const messenger = new Messenger({ mesh: true, ircChannel: '#hills', now, heard })
  const stream = new FakeStream()
  messenger.setIrc(new Irc(stream as never, { nick: 'ana' }))
  stream.serve(':irc.example.net 001 ana :Welcome\r\n')
  const radio = new FakeRadio()
  messenger.setRadio(radio as never)
  messenger.setRadioChannels([{ index: 0, name: '', role: 1, private: false }])
  const room = messenger.channel!
  const say = (nick: string, text: string, to = '#hills') =>
    stream.serve(':' + nick + '!u@h PRIVMSG ' + to + ' :' + text + '\r\n')
  const hear = (text: string, more: object = {}) =>
    radio.emit('message', {
      from: LENA,
      name: 'Lena@hill',
      text,
      snr: 5,
      rssi: -90,
      hops: 1,
      direct: false,
      channel: 0,
      reply: null,
      emoji: false,
      ...more
    })
  const reacted = () => {
    const { text, opts } = radio.sent.at(-1)!
    return [text, opts.reply]
  }
  // No radio heard lately, so IRC's copies count.
  const quiet = () => tick(60 * 60 * 1000)
  return { messenger, radio, room, say, hear, reacted, quiet }
}

test("a radio's line seen on irc first is still answered the radio's way", (t) => {
  const { messenger, room, say, hear, reacted } = bridged()
  say('Lena_hill|mt', 'anyone up?')
  hear('anyone up?', { id: 41 })
  t.equal(messenger.thread(room).length, 1, 'one line')
  const [line] = messenger.thread(room)
  t.equal(line.from, 'Lena@hill')
  messenger.react(line, '👍')
  t.deepStrictEqual(reacted(), ['👍', { id: 41, emoji: true }])
  t.equal(line.reactions!.length, 1)

  hear('anyone up?', { id: 42 })
  t.equal(messenger.thread(room).length, 2, 'said again: another line')
})

test("a reply and a reaction seen on irc first become the radio's too", (t) => {
  const { messenger, room, say, hear } = bridged()
  say('Lena_hill|mt', 'snow up here today')
  say('Ivo|mt', '↩️ "Lena_hill|mt: snow up...": how deep?')
  say('Ivo|mt', '↩️ "Lena_hill|mt: snow up...": 👍')
  hear('snow up here today', { id: 41 })
  const ivo = { from: '!0b1a6000', name: 'Ivo' }
  hear('how deep?', { ...ivo, id: 42, reply: 41 })
  hear('👍', { ...ivo, id: 43, reply: 41, emoji: true })
  const [snow, deep] = messenger.thread(room)
  t.deepStrictEqual([deep.text, deep.reply!.packet, deep.packet], ['how deep?', 41, 42])
  const { on, lines } = messenger.reactions(room)
  t.equal(messenger.thread(room).length - lines.size, 2, 'two lines show')
  t.equal(snow.reactions!.length + (on.get(snow) ?? []).length, 1, 'and one 👍')
})

test('in a list or a notification a reaction is said in words', (t) => {
  t.equal(brief('↩️ "Hill|mt: Check": ✅'), 'reacted ✅ to “Check”')
  t.equal(brief('↩️ "Hill|mt: snow up...": ❤️'), 'reacted ❤️ to “snow up…”')
  t.equal(brief('↩️ "Hill|mt: snow up...": how deep?'), '↩️ Hill: how deep?')
  t.equal(brief('✈️'), '✈️', 'an emoji alone is a message')
})

test("a radio's reaction to an irc line the bridge said on the mesh shows on that line", (t) => {
  const { messenger, room, say, hear, quiet } = bridged()
  const irc = { from: '!0000b41d', name: 'irc' }
  const ivo = { from: '!0b1a6000', name: 'Ivo', emoji: true }
  say('petar', 'https://example.com/snow')
  hear('petar: https://example.com/snow', { ...irc, id: 51 })
  hear('😅', { ...ivo, id: 52, reply: 51 })
  const [link] = messenger.thread(room)
  t.equal(messenger.thread(room).length, 1)
  t.deepStrictEqual(
    link.reactions!.map((r) => r.emoji),
    ['😅']
  )

  quiet()
  const ours = messenger.send(room, 'who is up there today?')
  t.equal(ours.via, 'irc')
  hear('who is up there today?', { ...irc, id: 53 })
  hear('👍', { ...ivo, id: 54, reply: 53 })
  t.equal(ours.reactions!.length, 1, 'ours too')

  say('petar', 'ok')
  say('maria', 'ok')
  hear('ok', { ...irc, id: 55 })
  hear('👍', { ...ivo, id: 56, reply: 55 })
  const last = messenger.thread(room).at(-1)!
  t.equal(last.text, '↩️ 👍', 'whose it is not known: a line of its own')
  t.equal(brief(last.text), 'reacted 👍')
})

test('a line the bridge said on the mesh is only ever kept with the one it is', (t) => {
  const { messenger, room, say, hear } = bridged()
  const irc = { from: '!0000b41d', name: 'irc' }
  const find = (id: number) => messenger.thread(room).filter((m) => m.repeated?.includes(id))
  say('petar', 'the hut has power again')
  say('maria', 'petar said the hut has power again, great')
  hear('the hut has power again', { ...irc, id: 61 })
  t.deepStrictEqual(
    find(61).map((m) => m.from),
    ['petar'],
    'the whole line, not a part of another'
  )

  say('dom[m]', 'ok')
  hear('dom[m]: ok', { ...irc, id: 62 })
  t.equal(find(62).length, 1)

  messenger.mute(messenger.thread(room)[0])
  say('petar', 'see you there')
  say('maria', 'see you there')
  hear('see you there', { ...irc, id: 63 })
  t.equal(find(63).length, 0, "one hidden may be the one, so it isn't maria's")
})

test('a paste the bridge repeats a line at a time takes an answer to any of them', (t) => {
  const { messenger, room, say, hear, quiet } = bridged()
  // Past what queued while the radio connected, which is never joined.
  quiet()
  const irc = { from: '!0000b41d', name: 'irc' }
  const lines = ['bring these:', 'rope', 'two lamps', 'water', 'gloves', 'a map']
  for (const line of lines) say('petar', line)
  lines.forEach((line, i) => hear('petar: ' + line, { ...irc, id: 71 + i }))
  const paste = messenger.thread(room).at(-1)!
  t.equal(paste.text, lines.join('\n'))

  hear('👍', { from: '!0000d00d', name: 'Ivo', id: 90, reply: 71, emoji: true })
  hear('🎒', { from: '!0000d00d', name: 'Ivo', id: 91, reply: 76, emoji: true })
  t.deepStrictEqual(
    paste.reactions?.map((r) => r.emoji),
    ['👍', '🎒']
  )
})

test('an answer by radio to a message not here is taken beside one also sent in a log', (t) => {
  const { messenger, hear } = setup()
  hear('hi', { id: 11 })
  const lena = messenger.contacts.byNode(LENA)!
  messenger.thread(lena)[0].copies = 1
  hear('yes', { id: 12, reply: 99 })
  t.equal(messenger.thread(lena).at(-1)!.text, 'yes')
})

test('the same answer to two messages, seen on irc first, stays with each', (t) => {
  const { messenger, room, say, hear } = bridged()
  say('Lena_hill|mt', 'coming on friday then?')
  say('Lena_hill|mt', 'bring the ropes too?')
  say('Ivo|mt', '↩️ "Lena_hill|mt: coming on...": yes')
  say('Ivo|mt', '↩️ "Lena_hill|mt: bring the...": yes')
  hear('coming on friday then?', { id: 41 })
  hear('bring the ropes too?', { id: 42 })
  hear('yes', { from: '!0b1a6000', name: 'Ivo', id: 43, reply: 41 })
  const [, , friday, ropes] = messenger.thread(room)
  t.deepStrictEqual([friday.packet, friday.reply!.packet], [43, 41])
  t.equal(ropes.via, 'irc')
})

test("a name cut to fit a nick is still that radio's", (t) => {
  const { messenger, room, say, hear, quiet } = bridged()
  say('The_old_hut_above_the_villa|mt', 'come on over')
  hear('come on over', { id: 41, name: 'The old hut above the village' })
  t.equal(messenger.thread(room).length, 1)

  quiet()
  say('The_old|mt', 'fire is lit')
  hear('fire is lit', { id: 42, name: 'The old hut' })
  t.equal(messenger.thread(room).length, 3, "one with room left wasn't cut")

  quiet()
  say('Old_mill_by_the_river_W|mt', 'test')
  hear('test', { id: 43, name: 'Old mill by the river W 2' })
  t.equal(messenger.thread(room).length, 5, 'nor one a letter short of full')
})

test('from someone joined across both paths, irc first, too', (t) => {
  const { messenger, hear, say, reacted } = bridged()
  const lena = messenger.contacts.add({ name: 'Lena', node: LENA, nicks: ['lena'] })
  say('lena', 'coming?', 'ana')
  hear('coming?', { id: 41, direct: true })
  t.equal(messenger.thread(lena).length, 1)
  messenger.react(messenger.thread(lena)[0], '👍')
  t.deepStrictEqual(reacted(), ['👍', { id: 41, emoji: true }])
})

test('someone muted on the radio stays apart', (t) => {
  const { messenger, room, say, hear, quiet } = bridged()
  hear('hi', { id: 40 })
  messenger.mute(messenger.thread(room)[0])
  quiet()
  say('Lena_hill|mt', 'anyone up?')
  hear('anyone up?', { id: 41 })
  t.notOk(messenger.thread(room).some((m) => m.packet === 41))
  t.equal(messenger.thread(room).at(-1)!.via, 'irc')
})

test("what irc said of a line that's now the radio's goes on linked devices too", async (t) => {
  const { messenger: phone, room, say, hear } = bridged()
  const feed = new FakeLog()
  const hub = new Hub(phone, feed as never)
  hub.snapshot()
  const mac = new Messenger({ mesh: true, ircChannel: '#hills' })
  const mirror = new Mirror(mac, feed as never, new FakeLog() as never)
  say('Lena_hill|mt', 'anyone up?')
  const [line] = phone.thread(room)
  line.unnamed = 'irc.example.net'
  phone.emit('update', line)
  await settle()
  await mirror.update()
  t.equal(mac.thread(mac.contacts.get(room.id)!)[0].unnamed, 'irc.example.net')
  hear('anyone up?', { id: 41 })
  await settle()
  await mirror.update()
  const [theirs] = mac.thread(mac.contacts.get(room.id)!)
  t.deepStrictEqual([theirs.via, theirs.unnamed, theirs.from], ['lora', undefined, 'Lena@hill'])
})

test('from a linked device, what a reply over nostr answers goes with it', async (t) => {
  const { nostr, messenger: phone, ivo, from } = overNostr()
  from('see you at six', 'c')
  const feed = new FakeLog()
  const outbox = new FakeLog()
  const hub = new Hub(phone, feed as never)
  hub.snapshot()
  hub.follow(outbox as never)
  await settle()
  const mac = new Messenger()
  const mirror = new Mirror(mac, feed as never, outbox as never)
  await mirror.update()
  const there = mac.contacts.get(ivo.id)!
  const [six] = mac.thread(there)
  mac.react(six, '👍')
  await settle()
  await mirror.update()
  t.equal((nostr.sends.at(-1)!.out as any).answering, 'c'.repeat(64))
  t.deepStrictEqual(
    mac
      .reactions(there)
      .on.get(six)!
      .map((r) => r.emoji),
    ['👍']
  )
  t.equal(mac.thread(there).length, 2)
})

test('a name too long to be one is left out', (t) => {
  const { messenger, ivo, from } = overNostr()
  from('hi', 'c', { answering: 'x'.repeat(101) })
  t.equal(messenger.thread(ivo)[0].answers, undefined)
})

test('an emoji on a message is no unread line', (t) => {
  const { messenger, ivo, from } = overNostr()
  const said = messenger.send(ivo, 'on my way')
  messenger.markRead(ivo)
  from('↩️ "ana: on my…": 🔥', 'c', { answering: said.rumor })
  t.equal(messenger.unread(ivo), 0)
  from('↩️ "ana: some thing…": 🔥', 'd')
  t.equal(messenger.unread(ivo), 1, 'one shown as a line is')
  from('good', 'e')
  t.equal(messenger.unread(ivo), 2)
})

test('by words alone, an old line or one that may be hidden is never the one', (t) => {
  let at = Date.now()
  const messenger = new Messenger({ ircChannels: ['#hills'], now: () => at })
  const stream = new FakeStream()
  messenger.setIrc(new Irc(stream as never, { nick: 'ana' }))
  stream.serve(':irc.example.net 001 ana :Welcome\r\n')
  const hills = messenger.contacts.get('#hills')!
  const say = (nick: string, text: string) => {
    stream.serve(':' + nick + '!u@h PRIVMSG #hills :' + text + '\r\n')
    return messenger.thread(hills).at(-1)!
  }
  const morning = say('ivo', 'good morning everyone')
  at += 5 * 24 * 60 * 60_000
  const thumb = say('mila', '↩️ "ivo: good morning…": 👍')
  t.notOk(messenger.reactions(hills).lines.has(thumb), 'an emoji days later is a line')
  t.equal(messenger.original(thumb), morning, 'but leads there')
  at += 5 * 24 * 60 * 60_000
  t.equal(messenger.original(say('mila', '↩️ "ivo: good morning…": hi')), null, 'not weeks later')

  say('ivo', 'snow on the ridge')
  messenger._hidden.set(hills.id, [{ ...morning, id: 1, text: 'snow on the road', time: at }])
  t.equal(messenger.original(say('mila', '↩️ "ivo: snow on…": wow')), null)
})

test('ours in a channel are known by our names, though irc is not up here', (t) => {
  const messenger = new Messenger({ ircChannels: ['#hills'] })
  const hills = messenger.contacts.get('#hills')!
  const stream = new FakeStream()
  const irc = new Irc(stream as never, { nick: 'ana' })
  messenger.setIrc(irc)
  stream.serve(':irc.example.net 001 ana :Welcome\r\n')
  const ours = messenger.send(hills, 'on my way up')
  stream.serve(':petar!u@h PRIVMSG #hills :↩️ "Ana_radio|mt: on my…": 👍\r\n')
  t.equal(messenger.reactions(hills).on.get(ours), undefined)
  messenger.names = () => ['ana', 'Ana radio']
  t.equal(messenger.reactions(hills).on.get(ours)!.length, 1, "as the bridge names our radio's")
})

test('a reply to a reply quotes the answer, not what that quoted', (t) => {
  const { messenger, ivo, from } = overNostr()
  from('are you coming up?', 'c')
  const yes = messenger.reply(messenger.thread(ivo)[0], 'yes at nine')
  t.equal(messenger.replyTo(yes), '↩️ "me: yes at…": ')
  from('↩️ "ana: yes at…": 👍', 'd')
  t.equal(messenger.reactions(ivo).on.get(yes)!.length, 1)
})
