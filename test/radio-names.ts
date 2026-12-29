import tap from 'bare-tap'
import Heard from '../lib/heard.ts'
import Irc from '../lib/irc.ts'
import Messenger from '../lib/messenger.ts'
import { radioName } from '../lib/radio-names.ts'
import { FakeRadio, FakeStream, clock } from './helpers.ts'

const { test } = tap

const LENA = '!0badcafe'
const HILL = { id: LENA, longName: 'Lena on the hill', shortName: 'LNA' }

function setup(state?: any) {
  const { now, tick } = clock(Date.now())
  const heard = new Heard({ now })
  const messenger = new Messenger({ mesh: true, ircChannel: '#hills', now, heard, state } as never)
  const radio = new FakeRadio()
  messenger.setRadio(radio as never)
  messenger.setRadioChannels([{ index: 0, name: '', role: 1, private: false }])
  const stream = new FakeStream()
  messenger.setIrc(new Irc(stream as never, { nick: 'ana' }))
  stream.serve(':irc.example.net 001 ana :Welcome\r\n')
  let id = 100
  const hear = (text: string, more: object = {}) =>
    radio.emit('message', {
      from: LENA,
      name: LENA,
      text,
      snr: 5,
      rssi: -90,
      hops: 1,
      direct: false,
      channel: 0,
      id: id++,
      reply: null,
      emoji: false,
      ...more
    })
  const say = (nick: string, text: string) =>
    stream.serve(':' + nick + '!u@h PRIVMSG #hills :' + text + '\r\n')
  const names = () => messenger.thread(messenger.channel!).map((m) => m.from)
  return { messenger, radio, hear, say, names, tick }
}

test('a radio goes by its full name, else its short one', (t) => {
  t.deepStrictEqual(radioName(HILL), { name: 'Lena on the hill', short: 'LNA' })
  t.deepStrictEqual(radioName({ longName: null, shortName: 'LNA' }), { name: 'LNA', short: null })
  t.deepStrictEqual(radioName({ longName: ' ', shortName: 'LNA' }), { name: 'LNA', short: null })
  t.deepStrictEqual(radioName({ longName: 'LNA', shortName: 'LNA' }), { name: 'LNA', short: null })
  t.equal(radioName({ longName: null, shortName: null }), null)
  t.equal(radioName({ longName: '\u202eLena\u200b', shortName: null })!.name, 'Lena')
  t.equal(radioName({ longName: '\u200b', shortName: 'LNA' })!.name, 'LNA', 'nothing to see')
})

test('those a bridge says on the mesh go by their nicks, and not at all while on irc', (t) => {
  const { messenger, hear, say, names, tick } = setup()
  const kit = { from: '!00000011', name: 'kit', short: 'irc' }
  const noor = { from: '!00000012', name: 'noor 🇧🇬', short: 'irc' }
  say('kit', 'anyone up?')
  hear('anyone up?', kit)
  t.deepStrictEqual(names(), ['kit'], 'here already')

  tick(60_000)
  messenger.irc!.emit('close')
  hear('still here', kit)
  hear('me too', noor)
  hear('and me', { from: '!00000013', name: 'irc' })
  t.deepStrictEqual(names(), ['kit', 'kit', 'noor 🇧🇬', 'irc'])
  messenger.nameRadios([{ id: '!00000013', longName: 'petar', shortName: 'irc' }])
  t.deepStrictEqual(names(), ['kit', 'kit', 'noor 🇧🇬', 'petar'])
})

test('what someone said before their name was known goes under it once it is', (t) => {
  const { messenger, hear, names } = setup()
  hear('one')
  hear('two', { name: 'LNA' })
  hear('three', { name: 'Lena, before a move' })
  hear('four', { from: '!00000001', name: 'LNA' })
  hear('👍', { emoji: true, reply: 100 })
  let told = 0
  messenger.on('contacts', () => told++)

  messenger.nameRadios([{ id: LENA, longName: null, shortName: 'LNA' }])
  t.deepStrictEqual(names(), ['LNA', 'LNA', 'Lena, before a move', 'LNA'])
  messenger.nameRadios([HILL])
  const full = 'Lena on the hill'
  t.deepStrictEqual(names(), [full, full, 'Lena, before a move', 'LNA'], 'and nobody else’s')
  t.equal(messenger.thread(messenger.channel!)[0].reactions![0].from, full)
  t.equal(told, 2)
  messenger.nameRadios([HILL])
  t.equal(told, 2, 'said again: nothing to do')
})

test('someone who wrote to us is renamed so too, but not over a name of their own', (t) => {
  const { messenger, hear } = setup()
  hear('hi', { direct: true, name: 'LNA' })
  const lena = messenger.contacts.byNode(LENA)!
  const max = messenger.contacts.add({ name: 'MAX', node: '!00000002', nostr: 'a'.repeat(64) })
  messenger.nameRadios([HILL, { id: '!00000002', longName: 'Max portable', shortName: 'MAX' }])
  t.equal(lena.name, 'Lena on the hill')
  t.equal(max.name, 'MAX', 'as their card says')
})

test('a chat with someone on the radio is named as their radio is now', (t) => {
  const { messenger } = setup()
  // Saved under a name they had before.
  const old = messenger.contacts.add({ name: 'LN2', node: LENA })
  const both = messenger.contacts.add({ name: 'noor', node: '!00000003', nick: 'noor' })
  messenger.nameRadios([HILL, { id: '!00000003', longName: 'Noor base', shortName: 'NOR' }])
  t.equal(old.name, 'Lena on the hill')
  t.equal(both.name, 'noor', 'on irc too, by their nick')
  // From a line of theirs that still has the short one.
  messenger.contacts.remove(old)
  const made = messenger.addContact({ name: 'LNA', nodes: [LENA] })
  t.equal(made.name, 'Lena on the hill')
  messenger.contacts.remove(made)
  const met = messenger.addContact({ name: 'Lena', nodes: [LENA], ble: 'ab'.repeat(32) })
  t.equal(met.name, 'Lena', 'met in person: as on their card')
})

test('a muted sender is listed by their full name', (t) => {
  const { messenger, hear } = setup()
  hear('one', { name: 'LNA' })
  messenger.mute(messenger.thread(messenger.channel!)[0])
  messenger.nameRadios([HILL])
  t.deepStrictEqual(messenger.muted(), [{ key: 'lora:' + LENA, name: 'Lena on the hill' }])
})

test('a line on irc first is the radio’s own when it comes, by its full name', (t) => {
  const { messenger, hear, say } = setup()
  say('Lena_on_the_hill|mt', 'anyone up?')
  hear('anyone up?', { name: 'Lena on the hill', short: 'LNA' })
  const lines = messenger.thread(messenger.channel!)
  t.equal(lines.length, 1)
  t.equal(lines[0].via, 'lora')
  t.equal(lines[0].from, 'Lena on the hill')
})

test('a reply on irc finds the line whichever of its sender’s names it quotes', (t) => {
  const { messenger, hear, say } = setup()
  hear('snow up here today', { name: 'Lena on the hill', short: 'LNA' })
  const thread = messenger.thread(messenger.channel!)
  say('petar', '↩️ "LNA: snow up…": how deep?')
  say('petar', '↩️ "Lena_on_the_hill|mt: snow up...": nice')
  t.equal(messenger.original(thread[1]), thread[0])
  t.equal(messenger.original(thread[2]), thread[0])
})

test('a name once known stays when the radio forgets who it was', (t) => {
  const { messenger, hear, names } = setup()
  messenger.nameRadios([HILL])
  hear('one')
  hear('two', { name: 'LNA' })
  hear('three', { name: 'Lena', short: 'LNA' })
  t.deepStrictEqual(names(), ['Lena on the hill', 'Lena on the hill', 'Lena'], 'or a newer one')
})

test('someone you know from irc is not taken for a copy when the bridge says them', (t) => {
  const { messenger, hear } = setup()
  messenger.contacts.add({ nick: 'kit', saved: true })
  messenger.irc!.emit('close')
  hear('hi', { from: '!00000011', name: 'kit', short: 'irc' })
  hear('hi all', { from: '!00000012', name: 'kit', short: 'KIT' })
  const room = messenger.channel!
  const [bridged, other] = messenger.thread(room)
  t.equal(messenger.lookalike(room, bridged), null)
  t.ok(messenger.lookalike(room, other))
})
