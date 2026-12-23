import tap from 'bare-tap'
import Messenger, { isEmoji } from '../lib/messenger.ts'
import Hub from '../lib/hub.ts'
import Mirror from '../lib/mirror.ts'
import Notifier from '../lib/notifier.ts'
import Irc from '../lib/irc.ts'
import { FakeLog, FakeRadio, FakeStream, settle } from './helpers.ts'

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
  say('ivo', 'the "old" hut is open')
  const other = say('mila', 'the "old" road is shut')
  const again = say('ivo', 'the "old" hut is open now')
  t.equal(messenger.original(messenger.reply(other, 'nice')), other)
  t.equal(messenger.original(say('petar', '↩️ "ivo: the \'old\'…": good')), again, 'their latest')
  t.equal(messenger.original(say('petar', '↩️ "lena: the \'old\'…": good')), null, 'nobody here')

  const radio = say('Hill_Top|mt', 'snow up here')
  t.equal(messenger.original(say('petar', '↩️ "Hill Top: snow up…": wow')), radio, 'as bridged')
  const mine = messenger.send(hills, 'on my way up')
  t.equal(messenger.original(say('petar', '↩️ "ana: on my…": ok')), mine, 'ours')
  t.equal(messenger.original(say('petar', '↩️ "me: on my…": ok')), null, 'me is who wrote it')
})
