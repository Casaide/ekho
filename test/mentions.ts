import tap from 'bare-tap'
import Messenger from '../lib/messenger.ts'
import Presence from '../lib/presence.ts'
import Irc from '../lib/irc.ts'
import { fill, labels, lead, mentionable, namesIn, pick, suggest } from '../lib/mentions.ts'
import { withNames } from '../lib/nicks.ts'
import { names } from '../lib/wake.ts'
import { FakeRadio, FakeStream } from './helpers.ts'

const { test } = tap

// A channel on the radio and IRC, both up, with a bridge between them.
function hills() {
  const messenger = new Messenger({ mesh: true, ircChannels: ['#hills'] })
  const presence = new Presence(messenger.heard)
  messenger.who = (node) => presence.who(node)
  const radio = new FakeRadio()
  messenger.setRadio(radio as never)
  messenger.setRadioChannels([{ index: 1, name: 'hills', role: 2, private: false }])
  const stream = new FakeStream()
  const irc = new Irc(stream as never, { nick: 'ana' })
  messenger.setIrc(irc)
  irc.connect()
  stream.serve(':irc.example.net 001 ana :Welcome\r\n')
  presence.self = { node: radio.id, nick: 'ana' }
  presence.node({ id: radio.id, longName: 'Ana radio', shortName: 'ANA' })
  presence.node({ id: '!0e8666a6', longName: 'Root Node', shortName: 'RT' })
  presence.names('#hills', ['ana', 'Ana_radio|mt', 'Root_Node|mt', 'lena', 'Hill|mc'])
  const say = (nick: string, text: string) =>
    stream.serve(':' + nick + '!u@h PRIVMSG #hills :' + text + '\r\n')
  const contact = messenger.contacts.get('#hills')!
  const people = () => mentionable(messenger, presence, contact)
  return { messenger, presence, radio, stream, say, contact, people }
}

test('those in a channel can be mentioned, whoever wrote last first, never us', (t) => {
  const { say, people } = hills()
  say('lena', 'hi')
  say('ivo', 'hello')
  t.deepStrictEqual(
    people().map((p) => p.label),
    ['ivo', 'lena', 'Hill', 'Root Node']
  )
})

test('nobody is offered in a private chat', (t) => {
  const { messenger, presence } = hills()
  const lena = messenger.addContact({ nicks: ['lena'] })
  t.deepStrictEqual(mentionable(messenger, presence, lena), [])
})

test('typing @ offers people, narrowed as it goes on', (t) => {
  const { say, people } = hills()
  say('lena', 'hi')
  const offered = (text: string) => suggest(text, people).map((p) => p.label)
  t.equal(offered('@')[0], 'lena')
  t.deepStrictEqual(offered('ok @no'), ['Root Node'], 'by any word of the name')
  t.deepStrictEqual(offered('@LE'), ['lena'])
  t.deepStrictEqual(offered('@lena '), [], 'done')
  t.deepStrictEqual(offered('lena@le'), [], 'an address')
  t.deepStrictEqual(offered('/msg @le'), [], 'a command')
  t.deepStrictEqual(offered('/me waves at @le'), ['lena'])
  t.equal(pick('ok @no', 'Root Node'), 'ok @Root Node ')
})

test('what goes out mentions them as its path does', (t) => {
  const { people } = hills()
  t.equal(fill('@Root Node, up?', people, 'lora'), '@!0e8666a6, up?')
  t.equal(fill('@Root Node, up?', people, 'irc'), '@Root_Node|mt, up?')
  t.equal(fill('@root node and @lena!', people, 'lora'), '@!0e8666a6 and @lena!')
  t.equal(fill('@Hill up?', people, 'irc'), '@[Hill] up?')
  t.equal(fill('@lenaa, a@lena, @lena|mt', people, 'irc'), '@lenaa, a@lena, @lena|mt')
  t.equal(fill('no mention', people, 'irc'), 'no mention')
})

test('what you call someone never goes out', (t) => {
  const { messenger, people } = hills()
  const root = messenger.addContact({ name: 'Root Node', nodes: ['!0e8666a6'] })
  root.alias = 'Grumpy'
  root.saved = true
  const [found] = suggest('@gru', people)
  t.equal(found.label, 'Root Node', 'found by it, but the box has their own name')
  t.equal(found.known, 'Grumpy')
})

test('an address only you know is theirs never goes out', (t) => {
  const { messenger, presence, radio, people } = hills()
  presence.node({ id: '!5b0d2c44', longName: 'Hilltop', shortName: 'HT' })
  presence.joined('#hills', 'secret')
  const hill = messenger.addContact({ nodes: ['!5b0d2c44'], nicks: ['secret'] })
  hill.saved = true
  radio.emit('message', {
    from: '!5b0d2c44',
    name: 'HT',
    text: 'hi',
    snr: 1,
    rssi: 1,
    hops: 0,
    direct: false,
    channel: 1
  })
  t.equal(people()[0].label, 'Hilltop', 'by their full name, not the short one a line has')
  t.equal(fill('@Hilltop hi', people, 'lora'), '@!5b0d2c44 hi')
  t.equal(fill('@Hilltop hi', people, 'irc'), '@[Hilltop] hi')
})

test('someone who wrote through a bridge is still a radio once irc is down', (t) => {
  const { presence, say, people } = hills()
  say('Root_Node|mt', 'hi')
  presence.clearIrc()
  t.deepStrictEqual(
    people().map((p) => p.label),
    ['Root Node']
  )
  t.equal(fill('@Root Node hi', people, 'lora'), '@!0e8666a6 hi')
})

test('someone muted is not offered', (t) => {
  const { messenger, say, contact, people } = hills()
  say('lena', 'hi')
  messenger.mute(messenger.thread(contact).at(-1)!)
  t.notOk(people().some((p) => p.label === 'lena'))
})

test('two of one name are told apart', (t) => {
  const { presence, people } = hills()
  presence.node({ id: '!5b0d2c44', longName: 'lena', shortName: 'LE' })
  const both = people()
    .map((p) => p.label)
    .filter((label) => label === 'lena' || label.startsWith('!'))
  t.deepStrictEqual(both.sort(), ['!5b0d2c44', 'lena'])
  t.equal(fill('@!5b0d2c44 hi', people, 'lora'), '@!5b0d2c44 hi')
})

test('a message for the radio sent over irc instead names the person', (t) => {
  const { messenger, stream, contact } = hills()
  const msg = messenger.send(contact, '@!0e8666a6 up?', { via: 'lora' })
  msg.state = 'failed'
  messenger.sendViaIrc(msg)
  t.ok(stream.lines.includes('PRIVMSG #hills :@Root_Node|mt up?'))
  t.equal(msg.text, '@Root_Node|mt up?')

  const unknown = messenger.send(contact, '@!aaaaaaaa up?', { via: 'irc' })
  t.equal(unknown.text, '@!aaaaaaaa up?')
})

test('the mentions a line starts with are kept from the translator', (t) => {
  const { people } = hills()
  t.deepStrictEqual(lead('@lena, @Root Node: see you', people), ['@lena, @Root Node: ', 'see you'])
  t.deepStrictEqual(lead('see @lena', people), ['', 'see @lena'])
  t.deepStrictEqual(lead('@nobody hi', people), ['', '@nobody hi'])
  t.deepStrictEqual(labels('see @lena and @hill', people), ['lena', 'Hill'])
})

test('a bare @name is someone in the chat, or us', (t) => {
  const { messenger, presence, contact, people } = hills()
  const knows = namesIn(messenger, presence, contact, people())
  t.ok(knows('lena'))
  t.ok(knows('ANA'))
  t.ok(knows('Root_Node|mt'))
  t.ok(knows('kuku#cc3e'), 'by its shape')
  t.notOk(knows('home'))
})

test('mentions read as names in a list', (t) => {
  const nodeName = (node: string) => (node === '!0e8666a6' ? 'Root' : null)
  t.equal(withNames('@!0e8666a6 and @[Hill 👾]: hi', nodeName), '@Root and @Hill 👾: hi')
  t.equal(withNames('@!aaaaaaaa hi', nodeName), '@!aaaaaaaa hi')
})

test('a radio mentioned as a bridge writes it is named', (t) => {
  t.ok(names('@Root_Node|mt up?', ['Root Node']))
  t.notOk(names('@Root up?', ['Root Node']))
  t.notOk(names('some freedom is good', ['dom_']), 'a nick ending in _ is all of it')
})
