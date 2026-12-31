import tap from 'bare-tap'
import { invite, newChannel, withoutKeys } from '../lib/channel-link.ts'
import Irc from '../lib/irc.ts'
import Messenger from '../lib/messenger.ts'
import Notifier, { notificationId } from '../lib/notifier.ts'
import { FakeRadio, FakeStream, typing } from './helpers.ts'

const { test } = tap

function setup() {
  const stream = new FakeStream()
  const messenger = new Messenger({ mesh: true, ircChannel: '#bulgaria', now: typing() })
  messenger.setIrc(new Irc(stream as never, { nick: 'dom' }))
  stream.serve(':irc.motaba.net 001 dom :Welcome\r\n')

  const shown: { id: number; title: string; body: string; quiet: boolean }[] = []
  const cancelled: number[] = []
  const notifier = new Notifier(
    messenger,
    {
      show: (id, { title, body, quiet = false }) => shown.push({ id, title, body, quiet }),
      cancel: (id) => cancelled.push(id)
    },
    { names: () => ['dom', 'Dom'] }
  )

  // A saved contact: anyone else writing first is a message request.
  messenger.addContact({ nicks: ['georgi'], saved: true })

  return { stream, messenger, notifier, shown, cancelled }
}

test('a file offered says so, a photo without its name', (t) => {
  const { messenger, notifier, shown } = setup()
  const georgi = messenger.contacts.byNick('georgi')!
  notifier.foreground = false
  const came = { via: 'nostr' } as never
  messenger.file(georgi, { id: '1', name: 'IMG_1.JPG', size: 9 }, came)
  messenger.file(georgi, { id: '2', name: 'map.pdf', size: 9 }, came)
  messenger.file(georgi, { id: '3', name: 'mine.pdf', size: 9 }, null)
  t.deepStrictEqual(
    shown.map((s) => s.body),
    ['📎 wants to send you a photo', '📎 wants to send you map.pdf']
  )
})

test('off screen, a message to you shows one notification per conversation', (t) => {
  const { stream, messenger, notifier, shown } = setup()

  stream.serve(':georgi!u@h PRIVMSG dom :are you up?\r\n')
  t.equal(shown.length, 0, 'nothing while on screen')

  notifier.foreground = false
  stream.serve(':georgi!u@h PRIVMSG dom :the hut has power\r\n')
  stream.serve(':georgi!u@h PRIVMSG dom :bring the cable\r\n')

  t.deepStrictEqual(
    shown.map((s) => s.title + ': ' + s.body),
    ['georgi: the hut has power', 'georgi · 2: bring the cable']
  )
  t.equal(shown[0].id, shown[1].id)
  t.equal(notifier.contact(shown[0].id), messenger.contacts.byNick('georgi'))
})

test('a reaction notifies on what you said, not on what they said', (t) => {
  const { stream, messenger, notifier, shown } = setup()
  const georgi = messenger.contacts.byNick('georgi')!
  stream.serve(':georgi!u@h PRIVMSG dom :waiting for you at the hut\r\n')
  messenger.send(georgi, 'coming at seven tonight')
  notifier.foreground = false

  stream.serve(':georgi!u@h PRIVMSG dom :↩️ "georgi: waiting for…": ✅\r\n')
  t.equal(shown.length, 0)

  stream.serve(':georgi!u@h PRIVMSG dom :↩️ "dom: coming at…": 👍\r\n')
  stream.serve(':georgi!u@h PRIVMSG dom :↩️ "georgi: waiting for…": no hurry\r\n')
  t.equal(shown.length, 2, 'a reply to it is said')
})

test('channel lines notify only when they name you', (t) => {
  const { stream, notifier, shown } = setup()
  notifier.foreground = false

  stream.serve(':maria!u@h PRIVMSG #bulgaria :anyone near Vitosha?\r\n')
  stream.serve(':maria!u@h PRIVMSG #bulgaria :dom, are you on the ridge?\r\n')

  t.deepStrictEqual(
    shown.map((s) => s.title + ': ' + s.body),
    ['maria in mesh: dom, are you on the ridge?']
  )
})

test('reading a conversation removes its notification, and counts start over', (t) => {
  const { stream, messenger, notifier, shown, cancelled } = setup()
  notifier.foreground = false

  stream.serve(':georgi!u@h PRIVMSG dom :one\r\n')
  messenger.markRead(messenger.contacts.byNick('georgi')!)
  t.deepStrictEqual(cancelled, [shown[0].id])

  stream.serve(':georgi!u@h PRIVMSG dom :two\r\n')
  t.equal(shown.at(-1)!.title, 'georgi')
})

test('message requests share one quiet notification, cleared once they are opened', (t) => {
  const { stream, messenger, notifier, shown, cancelled } = setup()
  notifier.foreground = false

  stream.serve(':kestrel!u@h PRIVMSG dom :is this the repeater owner?\r\n')
  stream.serve(':sparrow|mc!u@h PRIVMSG dom :hello\r\n')
  stream.serve(':georgi!u@h PRIVMSG dom :saved, so his own\r\n')

  t.deepStrictEqual(
    shown.map((s) => [s.title, s.body, s.quiet]),
    [
      ['message request', 'kestrel: is this the repeater owner?', true],
      ['message requests · 2 people', 'sparrow|mc: hello', true],
      ['georgi', 'saved, so his own', false]
    ]
  )
  t.equal(shown[0].id, shown[1].id)
  t.ok(notifier.isRequests(shown[0].id))
  t.equal(notifier.isRequests(shown[2].id), false)
  t.equal(notifier.contact(shown[0].id), null)

  notifier.clearRequests()
  t.deepStrictEqual(cancelled, [shown[0].id])

  // Answered, kestrel is a chat like any other.
  messenger.send(messenger.contacts.byNick('kestrel')!, 'yes')
  stream.serve(':kestrel!u@h PRIVMSG dom :great\r\n')
  t.deepStrictEqual(shown.at(-1)!.title, 'kestrel')
})

test('a saved contact never met in person is no priority conversation, as anyone can use a nick', (t) => {
  const { stream, messenger, notifier } = setup()
  const people: unknown[] = []
  notifier.sink = { show: (_id, opts) => people.push(opts.person ?? null), cancel: () => {} }
  notifier.foreground = false

  const georgi = messenger.contacts.byNick('georgi')!
  messenger.rename(georgi, 'Georgi K')
  stream.serve(':georgi!u@h PRIVMSG dom :saved\r\n')
  const kestrel = messenger.addContact({ nicks: ['kestrel'] })
  messenger.send(kestrel, 'hi')
  stream.serve(':kestrel!u@h PRIVMSG dom :not saved\r\n')
  stream.serve(':maria!u@h PRIVMSG #bulgaria :dom, a channel\r\n')

  t.deepStrictEqual(people, [null, null, null])
})

test('a signal report for you is told in its short form', (t) => {
  const { stream, notifier, shown } = setup()
  notifier.foreground = false

  stream.serve(
    ':georgi!u@h PRIVMSG dom :@[Dom], ack: SNR 6.5 dB, RSSI -90 dBm, 2 hops via AA01\r\n'
  )

  t.equal(shown[0].body, 'heard Dom · 2 hops · -90 dBm')
})

test('ids are the same every run, and match the push addon’s for a conversation', (t) => {
  const { messenger, notifier } = setup()
  const bo = messenger.addContact({ nicks: ['bo'], saved: true })
  const again = new Notifier(messenger, { show: () => {}, cancel: () => {} })
  t.equal(notifier.id(bo), again.id(bo))
  t.ok(notifier.id(bo) >= 16, 'clear of the fixed ones')
  t.deepStrictEqual(notifier.directory()['irc:bo'], { id: notifier.id(bo), name: 'bo' })
  // What the Java side works out for the same (PushBridge.hash).
  t.equal(notificationId('irc:#mesh'), 918379574)
  t.equal(notificationId('irc:ünï'), 39249304)
})

test('a wake-up while off screen shows at once, and the message itself not again', async (t) => {
  const { stream, messenger, notifier, shown } = setup()
  notifier.foreground = false
  notifier.wake({
    v: 1,
    id: 'abcd:7',
    conversation: 'irc:georgi',
    from: 'georgi',
    text: 'on my way',
    channel: false,
    quiet: false,
    count: 1,
    at: Date.now()
  })
  t.equal(shown.length, 1)
  t.equal(shown[0].title, 'georgi')
  t.equal(shown[0].body, 'on my way')
  t.equal(shown[0].id, notifier.id(messenger.contacts.byNick('georgi')!))

  stream.serve(':georgi!u@h PRIVMSG dom :on my way\r\n')
  await new Promise((r) => setTimeout(r, 10))
  t.equal(shown.length, 1, 'not shown twice')
  stream.serve(':georgi!u@h PRIVMSG dom :here now\r\n')
  await new Promise((r) => setTimeout(r, 10))
  t.equal(shown.length, 2, 'the next one is')
})

test('a radio channel sent to you is told once, and without its key', async (t) => {
  const { stream, notifier, shown } = setup()
  notifier.foreground = false
  const text = invite(newChannel('Hikers'))
  const wake = {
    v: 1 as const,
    conversation: 'irc:georgi',
    from: 'georgi',
    channel: false,
    quiet: false,
    count: 1,
    at: Date.now()
  }
  notifier.wake({ ...wake, id: 'abcd:7', text: withoutKeys(text) })
  stream.serve(':georgi!u@h PRIVMSG dom :' + text + '\r\n')
  await new Promise((r) => setTimeout(r, 10))
  t.equal(shown.length, 1)
  t.equal(shown[0].body, 'join my private radio channel Hikers')
  // An always-on device not updated yet sends it whole.
  notifier.wake({ ...wake, id: 'abcd:8', text })
  stream.serve(':georgi!u@h PRIVMSG dom :' + text + '\r\n')
  await new Promise((r) => setTimeout(r, 10))
  t.equal(shown.length, 2)
  t.notOk(shown[1].body.includes('https://'))
})

test('reading a conversation clears a notification shown while ekho was closed', (t) => {
  const { messenger, notifier, cancelled } = setup()
  const georgi = messenger.contacts.byNick('georgi')!
  notifier.clear(georgi)
  t.deepStrictEqual(cancelled, [notifier.id(georgi)])
})

test('a long message’s wake-up, cut short, still stands for the message', async (t) => {
  const { stream, notifier, shown } = setup()
  notifier.foreground = false
  const long = 'x'.repeat(1200)
  notifier.wake({
    v: 1,
    id: 'abcd:8',
    conversation: 'irc:georgi',
    from: 'georgi',
    text: long.slice(0, 1000) + '…',
    channel: false,
    quiet: false,
    count: 1,
    at: Date.now()
  })
  stream.serve(':georgi!u@h PRIVMSG dom :' + long + '\r\n')
  await new Promise((r) => setTimeout(r, 10))
  t.equal(shown.length, 1)
})

test('a tap finds its conversation after a restart, and a stranger’s wake-up is a request', (t) => {
  const { messenger, notifier, shown } = setup()
  const georgi = messenger.contacts.byNick('georgi')!
  const again = new Notifier(messenger, { show: () => {}, cancel: () => {} })
  t.equal(again.contact(notifier.id(georgi))?.id, georgi.id)

  notifier.foreground = false
  notifier.wake({
    v: 1,
    id: 'abcd:9',
    conversation: 'irc:nobody',
    from: 'nobody',
    text: 'hello?',
    channel: false,
    quiet: true,
    count: 1,
    at: Date.now()
  })
  t.equal(shown.at(-1)?.title, 'message request')
})

test('a quiet wake-up from someone answered but not saved is their chat, not a request', (t) => {
  const { stream, messenger, notifier, shown } = setup()
  const wake = (text: string) =>
    notifier.wake({
      v: 1,
      id: 'abcd:' + text,
      conversation: 'irc:ana|mt',
      from: 'ana|mt',
      text,
      channel: false,
      quiet: true,
      count: 1,
      at: Date.now()
    })
  stream.serve(':ana|mt!u@h PRIVMSG dom :is this on?\r\n')
  notifier.foreground = false
  wake('hello?')
  t.equal(shown.at(-1)?.title, 'message request', 'not answered yet')

  const ana = messenger.contacts.byNick('ana|mt')!
  messenger.send(ana, 'loud and clear')
  wake('👌')
  t.deepStrictEqual(shown.at(-1), {
    id: notifier.id(ana),
    title: 'ana|mt',
    body: '👌',
    quiet: false
  })
})

test('a channel notifies as chosen: every message, only your name, or nothing', (t) => {
  const { stream, messenger, notifier, shown } = setup()
  notifier.foreground = false
  const mesh = messenger.channel!
  const say = (text: string) => {
    shown.length = 0
    stream.serve(':maria!u@h PRIVMSG #bulgaria :' + text + '\r\n')
    return shown.map((s) => s.title + ': ' + s.body)
  }

  t.equal(messenger.notifies(mesh), 'names', 'until chosen')
  messenger.setNotify(mesh, 'all')
  t.deepStrictEqual(say('anyone near Vitosha?'), ['maria in mesh: anyone near Vitosha?'])
  t.deepStrictEqual(say('or Rila?'), ['maria in mesh · 2: or Rila?'], 'every one, not one a minute')

  messenger.setNotify(mesh, 'none')
  t.deepStrictEqual(say('dom, are you on the ridge?'), [])

  messenger.setNotify(mesh, 'names')
  t.deepStrictEqual(say('anyone?'), [])
  t.equal(say('dom?').length, 1)
})

test('a channel set to all stays quiet about someone muted', (t) => {
  const { stream, messenger, notifier, shown } = setup()
  notifier.foreground = false
  messenger.setNotify(messenger.channel!, 'all')
  messenger.muteSender('irc:maria', 'maria')
  stream.serve(':maria!u@h PRIVMSG #bulgaria :dom, buy my radio\r\n')
  t.equal(shown.length, 0)
})

test('a wake-up from a channel set to all shows once, unless muted or here already', async (t) => {
  const { stream, messenger, notifier, shown } = setup()
  notifier.foreground = false
  const wake = (text: string) =>
    notifier.wake({
      v: 1,
      id: 'abcd:' + text,
      conversation: 'irc:#bulgaria',
      from: 'maria',
      text,
      channel: true,
      quiet: false,
      count: 1,
      at: Date.now()
    })
  messenger.setNotify(messenger.channel!, 'all')
  wake('anyone?')
  t.equal(shown.length, 1, 'at once, as the message may take a while')
  stream.serve(':maria!u@h PRIVMSG #bulgaria :anyone?\r\n')
  t.equal(shown.length, 1, 'the message itself is not shown again')

  stream.serve(':maria!u@h PRIVMSG #bulgaria :soup is on\r\n')
  t.equal(shown.length, 2)
  wake('soup is on')
  t.equal(shown.length, 2, 'nor its wake-up, coming second')

  messenger.muteSender('irc:maria', 'maria')
  wake('buy my radio')
  t.equal(shown.length, 2, 'muted')
  messenger.unmute('irc:maria')

  messenger.setNotify(messenger.channel!, 'names')
  wake('anyone else?')
  t.equal(shown.length, 2, 'from a device not told yet')
  wake('dom?')
  t.equal(shown.length, 3)
  messenger.setNotify(messenger.channel!, 'none')
  wake('dom, hello?')
  t.equal(shown.length, 3)
})

test('a reply notifies once, however a device or the radio has it', (t) => {
  const { stream, messenger, notifier, shown } = setup()
  const radio = new FakeRadio()
  messenger.setRadio(radio as never)
  messenger.setRadioChannels([{ index: 0, name: '', role: 1, private: false }])
  notifier.foreground = false
  messenger.setNotify(messenger.channel!, 'all')
  let id = 0
  const wake = (from: string, text: string) =>
    notifier.wake({
      v: 1,
      id: 'abcd:' + ++id,
      conversation: 'irc:#bulgaria',
      from,
      text,
      channel: true,
      quiet: false,
      count: 1,
      at: Date.now()
    })
  const map = 'https://www.openstreetmap.org/?mlat=46.36&mlon=-14.11'
  stream.serve(':ivo!u@h PRIVMSG #bulgaria :↩️ "Hill|mt: where…": ' + map + '\r\n')
  t.equal(shown.length, 1)
  t.equal(shown[0].body, '↩️ Hill: a position')
  wake('ivo', '↩️ Hill: a position')
  wake('ivo', '↩️ "Hill|mt: where…": a position')
  t.equal(shown.length, 1, 'as an always-on device has it, updated or not')

  const heard = { snr: 1, rssi: -90, hops: 0, direct: false, channel: 0 }
  radio.emit('message', { ...heard, from: '!a1b2c3d4', name: 'Hill', text: 'snow up', id: 41 })
  const ivo = { ...heard, from: '!b1b2c3d4', name: 'Ivo' }
  radio.emit('message', { ...ivo, text: 'how deep?', id: 42, reply: 41 })
  t.equal(shown.length, 3)
  wake('Ivo|mt', '↩️ Hill: how deep?')
  t.equal(shown.length, 3, 'nor what the radio had first')
  wake('Ivo|mt', '↩️ Hill: how…')
  t.equal(shown.length, 4, 'one that ends in … itself is another')
})

test('what a channel notifies is kept after a restart, and an odd one is as if not chosen', (t) => {
  const { messenger } = setup()
  messenger.setNotify(messenger.channel!, 'all')
  const state = JSON.parse(JSON.stringify(messenger.toJSON()))
  const again = new Messenger({ mesh: true, ircChannel: '#bulgaria', state })
  t.equal(again.notifies(again.channel!), 'all')

  for (const contact of state.contacts) if (contact.channel) contact.notify = 'loud'
  const odd = new Messenger({ mesh: true, ircChannel: '#bulgaria', state })
  t.equal(odd.notifies(odd.channel!), 'names')
})

test('lines from a while ago, catching up, make one notification on a channel set to all', async (t) => {
  const { messenger, notifier, shown } = setup()
  notifier.foreground = false
  notifier.gather = 10
  const mesh = messenger.channel!
  messenger.setNotify(mesh, 'all')
  let at = Date.now() - 60 * 60_000
  const old = (text: string) =>
    messenger._onirc({ from: 'maria', to: '#bulgaria', text, direct: false }, (at += 10_000))
  old('soup is on')
  old('bread too')
  old('all gone')
  t.equal(shown.length, 0)
  await new Promise((r) => setTimeout(r, 40))
  t.deepStrictEqual(
    shown.map((s) => s.title + ': ' + s.body),
    ['maria in mesh · 3: all gone']
  )

  old('washing up')
  messenger.markRead(mesh)
  await new Promise((r) => setTimeout(r, 40))
  t.equal(shown.length, 1, 'read meanwhile')
})

test('a wake-up stands for its own message only, not another starting the same', (t) => {
  const { stream, messenger, notifier, shown } = setup()
  notifier.foreground = false
  messenger.setNotify(messenger.channel!, 'all')
  const wake = {
    v: 1 as const,
    id: 'abcd:1',
    conversation: 'irc:#bulgaria',
    from: 'maria',
    text: 'ok',
    channel: true,
    quiet: false,
    count: 1,
    at: Date.now()
  }
  notifier.wake(wake)
  t.equal(shown.length, 1)
  stream.serve(':ivan!u@h PRIVMSG #bulgaria :okay, need a lift\r\n')
  t.equal(shown.length, 2, 'someone else')
  stream.serve(':maria!u@h PRIVMSG #bulgaria :ok\r\n')
  t.equal(shown.length, 2, 'hers')
})
