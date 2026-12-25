import tap from 'bare-tap'
import Messenger from '../lib/messenger.ts'
import type { MessengerOptions } from '../lib/messenger.ts'
import Heard from '../lib/heard.ts'
import Irc from '../lib/irc.ts'
import { privacy } from '../lib/ui/privacy.ts'
import { roomOf } from '../lib/ui/room.ts'
import { FakeRadio, FakeStream } from './helpers.ts'

const { test } = tap

// The usual first one, a private one, and a public one.
const CHANNELS = [
  { index: 0, name: '', role: 1, private: false },
  { index: 1, name: 'Hikers', role: 2, private: true },
  { index: 2, name: 'Valley', role: 2, private: false },
  { index: 3, name: '', role: 0, private: false }
]

function setup(opts: MessengerOptions = {}, channels = CHANNELS) {
  const messenger = new Messenger({ mesh: true, heard: new Heard(), ...opts })
  const radio = new FakeRadio()
  messenger.setRadio(radio as never)
  messenger.setRadioChannels(channels)
  const say = (channel: number, text: string) =>
    radio.emit('message', {
      from: '!a7c3e91f',
      name: 'ivan',
      text,
      snr: 5,
      rssi: -90,
      hops: 1,
      direct: false,
      channel
    })
  const texts = (id: string) =>
    messenger.contacts.get(id) === null
      ? null
      : messenger.thread(messenger.contacts.get(id)!).map((m) => m.text)
  const irc = () => {
    const stream = new FakeStream()
    messenger.setIrc(new Irc(stream as never, { nick: 'ana' }))
    stream.serve(':irc.example.net 001 ana :Welcome\r\n')
    return stream
  }
  return { messenger, radio, say, texts, irc }
}

test('each radio channel is its own chat', (t) => {
  const { messenger, radio, say, texts } = setup()
  say(0, 'to all')
  say(1, 'to hikers')
  say(2, 'to the valley')
  t.deepStrictEqual(texts('mesh'), ['to all'])
  t.deepStrictEqual(texts('radio:private:hikers'), ['to hikers'])
  t.deepStrictEqual(texts('radio:valley'), ['to the valley'])
  t.equal(messenger.contacts.all().length, 3, 'none for a slot not in use')

  const hikers = messenger.contacts.get('radio:private:hikers')!
  t.equal(hikers.name, 'Hikers')
  const msg = messenger.send(hikers, 'on my way')
  t.equal(msg.via, 'lora')
  t.equal(radio.sent.at(-1)!.opts.channel, 1)
})

test('one can be hidden alone, and comes back with what it said', (t) => {
  const { messenger, say, texts } = setup()
  say(1, 'one')
  messenger.showRoom('radio:private:hikers', false)
  say(1, 'unseen')
  say(2, 'still here')
  t.equal(texts('radio:private:hikers'), null)
  t.deepStrictEqual(texts('radio:valley'), ['still here'])
  t.deepStrictEqual(
    messenger.radioRooms().map((r) => r.shown),
    [true, false, true]
  )
  messenger.showRoom('radio:private:hikers', true)
  t.deepStrictEqual(texts('radio:private:hikers'), ['one'])

  messenger.showRoom('mesh', false)
  say(0, 'unseen')
  t.equal(texts('mesh'), null)
  messenger.showRoom('mesh', true)
  t.deepStrictEqual(texts('mesh'), [])

  messenger.setMesh(false)
  t.deepStrictEqual(messenger.contacts.all(), [], 'all hidden at once')
})

test('a private channel never shares a chat with anything public', (t) => {
  const { messenger, radio, say, texts, irc } = setup(
    { ircChannel: '#general', ircChannels: ['#general', '#hikers', '#valley'] },
    [{ index: 0, name: '', role: 1, private: true }, ...CHANNELS.slice(1)]
  )
  irc()
  say(0, 'home')
  say(1, 'secret')
  say(2, 'open')
  t.deepStrictEqual(texts('#general'), [], 'a private first channel stays out of it')
  t.deepStrictEqual(texts('radio:private:0'), ['home'])
  t.deepStrictEqual(texts('#hikers'), [])
  t.deepStrictEqual(texts('radio:private:hikers'), ['secret'])
  t.deepStrictEqual(texts('#valley'), ['open'], 'a public one is one chat with its irc channel')

  const hikers = messenger.contacts.get('radio:private:hikers')!
  t.ok(privacy(messenger, hikers, 'lora').locked)
  t.deepStrictEqual(
    roomOf(messenger, hikers).paths.map((p) => p.network),
    ['lora']
  )
  // Its radio gone, it fails: never over irc.
  radio.emit('close')
  const msg = messenger.send(hikers, 'anyone?')
  t.equal(msg.via, 'lora')
  t.equal(msg.state, 'failed')
})

test('two private channels of one name are two chats', (t) => {
  const { say, texts } = setup({}, [
    CHANNELS[0],
    CHANNELS[1],
    { index: 2, name: 'hikers', role: 2, private: true }
  ])
  say(1, 'ours')
  say(2, 'theirs')
  t.deepStrictEqual(texts('radio:private:hikers'), ['ours'])
  t.deepStrictEqual(texts('radio:private:hikers:2'), ['theirs'])
})

test('joining the irc channel of its name takes what it said along, and leaving gives it back', (t) => {
  const { messenger, say, texts } = setup()
  say(2, 'before')
  messenger.addChannel('#valley')
  say(2, 'after')
  t.deepStrictEqual(texts('#valley'), ['before', 'after'])
  t.equal(texts('radio:valley'), null)
  messenger.removeChannel('#valley')
  say(2, 'alone again')
  t.deepStrictEqual(texts('radio:valley'), ['before', 'after', 'alone again'])
})

test('they are there after a restart, before the radio is', (t) => {
  const { messenger, say } = setup()
  say(0, 'zero')
  say(1, 'one')
  const saved = JSON.parse(JSON.stringify(messenger))
  const next = new Messenger({ mesh: true, state: saved })
  const hikers = next.contacts.get('radio:private:hikers')!
  t.deepStrictEqual(
    next.thread(hikers).map((m) => m.text),
    ['one']
  )
  t.ok(privacy(next, hikers, 'lora').locked, 'and still known to be private')
  const hidden = new Messenger({ mesh: true, state: saved, hiddenRooms: ['radio:private:hikers'] })
  t.equal(hidden.contacts.get('radio:private:hikers'), null)

  // The channel taken off the radio since: kept for what it said.
  next.setRadioChannels([CHANNELS[0]])
  t.ok(next.contacts.get('radio:private:hikers'))
  t.deepStrictEqual(
    next.radioRooms().map((r) => [r.name, r.channel === null]),
    [
      ['primary', false],
      ['Hikers', true]
    ]
  )
})

test('a channel added since the radio connected is taken as private', (t) => {
  const { say, texts } = setup()
  say(5, 'new')
  t.deepStrictEqual(texts('radio:private:5'), ['new'])
})

test("a hidden radio channel's lines still come over irc", (t) => {
  const { messenger, say, texts, irc } = setup({ ircChannels: ['#valley'] })
  const stream = irc()
  say(0, 'the radio is heard')
  const line = (text: string) => stream.serve(':ivan|mt!u@h PRIVMSG #valley :' + text + '\r\n')
  line('the radio has it')
  t.deepStrictEqual(texts('#valley'), [])
  messenger.showRoom('#valley', false)
  line('only irc has it')
  t.deepStrictEqual(texts('#valley'), ['only irc has it'])
})

test('hiding the first channel leaves it paired with its irc channel', (t) => {
  const { messenger, say, texts, irc } = setup({
    ircChannel: '#general',
    ircChannels: ['#general']
  })
  const stream = irc()
  say(0, 'the radio is heard')
  messenger.showRoom('#general', false)
  const general = messenger.contacts.get('#general')!
  t.equal(messenger.send(general, 'anyone?').via, 'lora', 'as one paired by name')
  say(0, 'hidden')
  stream.serve(':ivan|mt!u@h PRIVMSG #general :only irc has it\r\n')
  t.deepStrictEqual(texts('#general')!.slice(-2), ['anyone?', 'only irc has it'])
})

test('what was read stays read when it moves to its irc channel', (t) => {
  const { messenger, say } = setup()
  say(2, 'one')
  say(2, 'two')
  messenger.markRead(messenger.contacts.get('radio:valley')!)
  messenger.addChannel('#valley')
  t.equal(messenger.unread(messenger.contacts.get('#valley')!), 0)
})
