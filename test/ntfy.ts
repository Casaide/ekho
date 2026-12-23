import tap from 'bare-tap'
import Irc from '../lib/irc.ts'
import Messenger from '../lib/messenger.ts'
import { brief } from '../lib/brief.ts'
import Notifier from '../lib/notifier.ts'
import { topic, load } from '../lib/setup.ts'
import { pictureOf, signs, words } from '../lib/alerts.ts'
import { FakeNtfy, FakeStream } from './helpers.ts'

const { test } = tap

const ALERTS = 'https://ntfy.example.org/alerts'

function setup(topics: string[] = [ALERTS]) {
  const ntfy = new FakeNtfy()
  const messenger = new Messenger({ ntfy: ntfy as never, topics })
  return { ntfy, messenger }
}

test('a followed topic is a channel conversation, named for the topic', (t) => {
  const { ntfy, messenger } = setup()
  const alerts = messenger.contacts.get(ALERTS)!

  t.ok(alerts.channel)
  t.equal(alerts.name, 'alerts')
  t.deepStrictEqual(ntfy.topics, [ALERTS], 'and the carrier follows it')
})

test('topics followed and unfollowed while running', (t) => {
  const { ntfy, messenger } = setup([])
  const pi = 'https://ntfy.example.org/pi'

  messenger.followTopic(pi)
  t.ok(messenger.contacts.get(pi))
  t.deepStrictEqual(ntfy.topics, [pi])

  messenger.unfollowTopic(pi)
  t.equal(messenger.contacts.get(pi), null)
  t.deepStrictEqual(ntfy.topics, [])
})

test('a topic saved last run stays, and is followed again', (t) => {
  const first = setup()
  const state = first.messenger.toJSON()

  const ntfy = new FakeNtfy()
  const again = new Messenger({ ntfy: ntfy as never, topics: [ALERTS], state })
  t.ok(again.contacts.get(ALERTS))
  t.deepStrictEqual(ntfy.topics, [ALERTS])
})

test('a message on a topic lands in its conversation', (t) => {
  const { ntfy, messenger } = setup()
  ntfy.hear(ALERTS, 'front door: opened')

  const [msg] = messenger.thread(messenger.contacts.get(ALERTS)!)
  t.equal(msg.text, 'front door: opened')
  t.equal(msg.via, 'ntfy')
  t.equal(msg.state, 'received')
})

test('one sent while ekho was closed shows when it was sent, and counts as new', (t) => {
  const { ntfy, messenger } = setup()
  const sent = Date.now() - 3 * 3600_000
  ntfy.hear(ALERTS, 'water the plants', sent)

  const alerts = messenger.contacts.get(ALERTS)!
  t.equal(messenger.thread(alerts)[0].time, sent)
  t.equal(messenger.unread(alerts), 1)
})

test('a message on a topic not followed is dropped', (t) => {
  const { ntfy, messenger } = setup()
  ntfy.hear('https://ntfy.example.org/other', 'not ours')
  t.equal(messenger.contacts.get('https://ntfy.example.org/other'), null)
})

test('writing in a topic publishes to it, and never goes over IRC', (t) => {
  const { ntfy, messenger } = setup()
  const stream = new FakeStream()
  const irc = new Irc(stream as never, { nick: 'dom' })
  messenger.setIrc(irc)
  irc.connect()
  stream.serve(':irc.example.net 001 dom :Welcome\r\n')
  stream.lines.length = 0

  const alerts = messenger.contacts.get(ALERTS)!
  t.equal(messenger.routeFor(alerts), 'ntfy')
  const msg = messenger.send(alerts, 'reboot done')
  t.equal(msg.via, 'ntfy')
  t.equal(msg.state, 'sent')
  t.deepStrictEqual(ntfy.sends[0].peer.addresses.ntfy, [ALERTS])
  t.equal(stream.lines.length, 0)
})

test('off screen, every topic message is a notification, unlike busy channels', (t) => {
  const { ntfy, messenger } = setup()
  const shown: { title: string; body: string }[] = []
  const notifier = new Notifier(messenger, {
    show: (id, opts) => shown.push(opts),
    cancel() {}
  })
  notifier.foreground = false

  ntfy.hear(ALERTS, 'front door: opened')
  t.equal(shown.length, 1)
  t.equal(shown[0].body, 'front door: opened')
})

test('topics are typed as URLs, extra slashes ignored', (t) => {
  t.equal(topic('https://ntfy.example.org//alerts'), ALERTS)
  t.equal(topic('https://ntfy.example.org/alerts/'), ALERTS)
  t.equal(topic('ntfy.example.org/alerts'), ALERTS)
  t.equal(topic('http://ntfy.home.example/alerts'), 'http://ntfy.home.example/alerts')
  t.equal(topic('https://ntfy.example.org/'), null, 'no topic')
  t.equal(topic('two words'), null)
})

test('a topic is made whole where URL has no origin, as on some Bare runtimes', (t) => {
  const Real = globalThis.URL
  class NoOrigin extends Real {
    get origin(): string {
      return undefined as unknown as string
    }
  }
  globalThis.URL = NoOrigin as typeof URL
  t.teardown(() => {
    globalThis.URL = Real
  })
  t.equal(topic('https://ntfy.example.org//alerts'), ALERTS)
})

test('a topic saved without its server, by an earlier version, is dropped on start', (t) => {
  const setup = load({ setup: { ntfy: ['undefined/alerts', ALERTS] } })
  t.deepStrictEqual(setup.ntfy, [ALERTS])
})

test('the conversation of a topic saved without its server goes on start, and unfollowing removes it now', (t) => {
  const ntfy = new FakeNtfy()
  const before = new Messenger({ ntfy: ntfy as never })
  before.followTopic('undefined/topic')
  t.ok(before.contacts.get('undefined/topic'))
  before.unfollowTopic('undefined/topic')
  t.equal(before.contacts.get('undefined/topic'), null, 'unfollowed: gone now')

  before.followTopic('undefined/topic')
  const state = before.toJSON()
  const again = new Messenger({ ntfy: new FakeNtfy() as never, topics: [], state })
  t.equal(again.contacts.get('undefined/topic'), null, 'and on start')
})

test('an alert notifies by its title, a low one quietly, an urgent one never as a person', (t) => {
  const { ntfy, messenger } = setup()
  const shown: any[] = []
  const notifier = new Notifier(messenger, {
    show: (id, opts) => shown.push(opts),
    cancel() {}
  })
  notifier.foreground = false

  ntfy.hear(ALERTS, 'Freezer: -9 and rising', undefined, {
    title: 'Freezer',
    body: '-9 and rising',
    priority: 5,
    tags: ['warning', 'kitchen']
  })
  ntfy.hear(ALERTS, 'backed up', undefined, { body: 'backed up', priority: 2 })
  ntfy.hear(ALERTS, 'plain')
  t.deepStrictEqual(shown, [
    { title: '⚠️ Freezer · alerts', body: '-9 and rising', quiet: false },
    { title: 'alerts · 2', body: 'backed up', quiet: true },
    { title: 'alerts · 3', body: 'plain' }
  ])
})

test('a low alert caught up on later is quiet too, and no key is shown', async (t: any) => {
  const { ntfy, messenger } = setup()
  const shown: any[] = []
  const sink = { show: (_: number, opts: any) => shown.push(opts), cancel() {} }
  const notifier = new Notifier(messenger, sink, { gather: 1 })
  notifier.foreground = false
  ntfy.hear(ALERTS, 'Old: low', Date.now() - 600_000, { title: 'Old', body: 'low', priority: 1 })
  await new Promise((resolve) => setTimeout(resolve, 20))
  t.deepStrictEqual(shown, [{ title: 'Old · alerts', body: 'low', quiet: true }])

  ntfy.hear(ALERTS, 'hot', Date.now() - 600_000, { body: 'hot', priority: 5 })
  ntfy.hear(ALERTS, 'saved', Date.now() - 500_000, { body: 'saved', priority: 1 })
  await new Promise((resolve) => setTimeout(resolve, 20))
  t.equal(shown[1].body, 'hot', 'the urgent one, not the last')
  t.equal(shown[1].quiet, false)

  const link = 'https://meshtastic.org/e/#' + 'CgMSAQESDAgBOAFA'.repeat(3)
  ntfy.hear(ALERTS, link, undefined, { title: 'join', body: link })
  t.equal(shown[2].body, brief(link))
})

test('an alert keeps its parts over a restart', (t) => {
  const { ntfy, messenger } = setup()
  const alert = { title: 'Freezer', body: 'warm', priority: 4 }
  ntfy.hear(ALERTS, 'Freezer: warm', undefined, alert)
  const state = JSON.parse(JSON.stringify(messenger.toJSON()))
  const again = new Messenger({ ntfy: new FakeNtfy() as never, topics: [ALERTS], state })
  const [msg] = again.thread(again.contacts.get(ALERTS)!)
  t.deepStrictEqual(msg.alert, alert)
  t.equal(msg.text, 'Freezer: warm')
})

test("ntfy's tags are emoji where it has one by that name, else words", (t) => {
  const alert = { body: 'x', tags: ['warning', 'nas', '+1', 'constructor'] }
  t.equal(signs(alert), '⚠️ 👍')
  t.deepStrictEqual(words(alert), ['nas', 'constructor'])
})

test("a picture is shown only from the topic's own files", (t) => {
  const from = (url: string, type: string | null = 'image/jpeg') =>
    pictureOf(ALERTS, { body: '', file: { name: 'a', url, type } })
  const own = 'https://ntfy.example.org/file/abc.jpg'
  t.equal(from(own), own)
  t.equal(from(own, 'video/mp4'), null)
  t.equal(from(own, null), null)
  t.equal(from('https://elsewhere.example/file/abc.jpg'), null)
  t.equal(from('http://ntfy.example.org/file/abc.jpg'), null)
  t.equal(from('https://ntfy.example.org:8443/file/abc.jpg'), null)
  t.equal(from('https://ntfy.example.org@elsewhere.example/file/a.jpg'), null)
  t.equal(from('https://ntfy.example.org/file/../alerts/trigger'), null, 'would post to it')
  t.equal(from('https://ntfy.example.org/alerts/trigger'), null)
  t.equal(from('not an address'), null)
  t.equal(pictureOf(ALERTS, undefined), null)
})
