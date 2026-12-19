import tap from 'bare-tap'
import Irc from '../lib/irc.ts'
import Messenger from '../lib/messenger.ts'
import Notifier from '../lib/notifier.ts'
import { FakeStream } from './helpers.ts'

const { test } = tap

function setup() {
  const stream = new FakeStream()
  const messenger = new Messenger({ mesh: true, ircChannel: '#bulgaria' })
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

test('a saved contact notifies as their own conversation; others and channels do not', (t) => {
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

  t.deepStrictEqual(people, [{ key: georgi.id, name: 'Georgi K' }, null, null])
})
