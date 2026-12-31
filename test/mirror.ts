import tap from 'bare-tap'
import Irc from '../lib/irc.ts'
import Messenger, { isWaiting } from '../lib/messenger.ts'
import Hub from '../lib/hub.ts'
import type { Entry } from '../lib/hub.ts'
import Mirror from '../lib/mirror.ts'
import { displayName } from '../lib/contacts.ts'
import Profiles from '../lib/profiles.ts'
import type { Command } from '../lib/types.ts'
import { jpegOf } from './crop.ts'
import { FakeGeo, FakeLog, FakeNostr, FakeRadio, FakeStream, settle, typing } from './helpers.ts'

const { test } = tap

// The phone, holding IRC, with a conversation from before it was linked.
function phone() {
  const stream = new FakeStream()
  const messenger = new Messenger({ mesh: true, ircChannel: '#bulgaria', now: typing() })
  messenger.setIrc(new Irc(stream as never, { nick: 'dom' }))
  stream.serve(':irc.motaba.net 001 dom :Welcome\r\n')
  stream.serve(':georgi!u@h PRIVMSG dom :are you up?\r\n')
  stream.lines.length = 0
  return { stream, messenger }
}

async function linked() {
  const { stream, messenger } = phone()
  const feed = new FakeLog<Entry>()
  const outbox = new FakeLog<Command>()
  const hub = new Hub(messenger, feed)
  await hub.ready()
  hub.follow(outbox, 'mac')

  const mac = new Messenger({ mesh: true, ircChannel: '#bulgaria' })
  const mirror = new Mirror(mac, feed, outbox)
  await mirror.update()

  return { stream, messenger, feed, outbox, hub, mac, mirror }
}

test('a linked device starts with the whole history, and follows what arrives', async (t) => {
  const { stream, mac } = await linked()

  const georgi = mac.contacts.byNick('georgi')!
  t.deepStrictEqual(
    mac.thread(georgi).map((m) => m.text),
    ['are you up?']
  )
  t.equal(mac.route(), 'irc', 'the route is the phone’s')

  stream.serve(':georgi!u@h PRIVMSG dom :the hut has power\r\n')
  await settle()
  t.deepStrictEqual(
    mac.thread(georgi).map((m) => m.text),
    ['are you up?', 'the hut has power']
  )
})

test('a linked device is sent the newest of a long chat, not all of it', async (t) => {
  const { stream, messenger } = phone()
  messenger.keep = 3
  messenger.send(messenger.contacts.byNick('georgi')!, 'yes')
  for (let i = 1; i <= 5; i++) stream.serve(':georgi!u@h PRIVMSG dom :' + i + '\r\n')

  const feed = new FakeLog<Entry>()
  await new Hub(messenger, feed).ready()
  const mac = new Messenger({ mesh: true, ircChannel: '#bulgaria' })
  await new Mirror(mac, feed, new FakeLog<Command>()).update()

  t.deepStrictEqual(
    mac.thread(mac.contacts.byNick('georgi')!).map((m) => m.text),
    ['3', '4', '5']
  )
})

test('sending on a linked device goes out the phone, and shows as the phone sent it', async (t) => {
  const { stream, mac, outbox } = await linked()
  const georgi = mac.contacts.byNick('georgi')!

  const msg = mac.send(georgi, 'yes, leaving now')
  t.equal(msg.state, 'sending')
  await settle()

  t.equal(outbox.length, 1)
  t.deepStrictEqual(stream.lines, ['PRIVMSG georgi :yes, leaving now'])
  t.equal(mac.thread(georgi).length, 2, 'one copy, not two')
  t.equal(msg.state, 'sent')
  t.ok(msg.ref !== undefined, 'numbered by the phone')
})

test('a failed LoRa message is retried or sent over IRC from the linked device', async (t) => {
  const { messenger, mac } = await linked()
  const radio = new FakeRadio()
  messenger.setRadio(radio as never)
  radio.emit('position', { from: '!a7c3e91f' })
  const ivan = messenger.addContact({ name: 'ivan', node: '!a7c3e91f', nick: 'ivanp' })

  const sent = messenger.send(ivan, 'take the spare cable')
  radio.emit('ack', { id: sent.id, delivered: false, reason: 'MAX_RETRANSMIT' })
  await settle()

  const copy = mac.thread(mac.contacts.get(ivan.id)!)[0]
  t.equal(copy.state, 'failed')

  mac.sendViaIrc(copy)
  await settle()
  t.equal(sent.via, 'irc')
  t.equal(copy.state, 'sent')
})

test('the phone restarting keeps numbering where it was, without a new snapshot', async (t) => {
  const { messenger, feed } = await linked()
  const before = feed.length

  const again = new Messenger({ mesh: true, ircChannel: '#bulgaria', state: messenger.toJSON() })
  await new Hub(again, feed).ready()

  t.equal(feed.length, before)
})

test('numbering carries on from the feed when the saved state is older', async (t) => {
  const { stream, messenger, feed } = await linked()
  const stale = messenger.toJSON()
  stream.serve(':georgi!u@h PRIVMSG dom :one more\r\n')
  await settle()
  const last = messenger.thread(messenger.contacts.byNick('georgi')!).at(-1)!

  // Restarted before saving: the state on disk doesn't have the last message.
  const again = new Messenger({
    mesh: true,
    ircChannel: '#bulgaria',
    state: JSON.parse(JSON.stringify(stale))
  })
  const hub = new Hub(again, feed)
  await hub.ready()
  const georgi = again.contacts.byNick('georgi')!
  again.receive(georgi, { ...last, ref: undefined, id: 1 })
  t.ok(again.thread(georgi).at(-1)!.ref! > last.ref!, 'a new number, not one already used')
})

test('applying the feed again from the start changes nothing', async (t) => {
  const { feed, outbox, mac } = await linked()
  const before = JSON.stringify(mac.toJSON().threads)

  const again = new Mirror(mac, feed, outbox)
  await again.update()

  t.equal(JSON.stringify(mac.toJSON().threads), before)
})

test('the phone skips what isn’t a request from a linked device', async (t) => {
  const { stream, outbox } = await linked()
  stream.lines.length = 0

  await outbox.append({ type: 'send', contact: 'irc:georgi', text: 7 } as never)
  await outbox.append({ type: 'wipe' } as never)
  await outbox.append({ type: 'send', local: 1, contact: 'irc:georgi', text: 'ok', via: null })
  await settle()

  t.deepStrictEqual(stream.lines, ['PRIVMSG georgi :ok'])
})

test('a feed from a newer ekho stops being applied, and says so', async (t) => {
  const { feed, mac, mirror } = await linked()
  let newer = false
  mirror.on('newer', () => (newer = true))
  const at = mirror.applied

  await feed.append({ format: 99, type: 'status', status: mac.status() } as never)
  await settle()

  t.ok(newer)
  t.equal(mirror.applied, at)
})

test('a linked device that missed the whole state asks for it, and gets every conversation', async (t) => {
  const { stream, messenger, feed, outbox } = await linked()
  stream.serve(':maria!u@h PRIVMSG dom :from before\r\n')
  await settle()

  // A device that only follows from here on: the start of the feed is lost to it.
  const late = new Messenger({ mesh: true, ircChannel: '#bulgaria' })
  const mirror = new Mirror(late, feed, outbox, { applied: feed.length })
  let synced = false
  mirror.on('synced', () => (synced = true))
  await mirror.update()
  t.equal(late.contacts.byNick('maria'), null)

  mirror.sync()
  await settle()

  t.ok(synced)
  t.deepStrictEqual(
    late.thread(late.contacts.byNick('maria')!).map((m) => m.text),
    ['from before']
  )
  t.ok(messenger.contacts.byNick('georgi') !== null && late.contacts.byNick('georgi') !== null)
})

function around(irc: Record<string, string[]>) {
  return {
    radioChannels: [{ index: 3, name: 'Bulgaria', role: 2, private: false }],
    server: [{ name: '#sofia', users: 41, topic: '' }],
    self: { node: '!0e8666a6', nick: 'dom' },
    nodes: [{ id: '!a7c3e91f', longName: 'Ivan', shortName: 'IV' }],
    heard: { '!a7c3e91f': 1_700_000_000_000 },
    irc
  }
}

test('a linked device sees the phone’s channels, people and nodes', async (t) => {
  const { hub, mac, mirror } = await linked()
  const seen: unknown[] = []
  mirror.on('around', (value: unknown) => seen.push(value))

  hub.around(around({ '#bulgaria': ['dom', 'Ivan|mt', 'mirco'] }))
  await settle()

  t.deepStrictEqual(seen, [around({ '#bulgaria': ['dom', 'Ivan|mt', 'mirco'] })])
  t.equal(mac.radioChannelOf('#bulgaria'), 3, 'the phone’s radio channel')
  hub.close()
})

test('a linked device too old to know a room can make nobody of it', async (t) => {
  const { hub, feed, messenger: phone, outbox } = await linked()
  const contact = phone.addFleet('ab'.repeat(32), 'the workshop')
  const ana = phone.contacts.byNick('georgi')!
  phone.happened(contact, 'you: reset')
  await settle()
  const tried = [
    { type: 'join', contact: ana.id, other: contact.id },
    { type: 'address', contact: contact.id, node: null, nick: 'ana' },
    { type: 'save', contact: contact.id, saved: false },
    { type: 'forget', contact: contact.id, last: null }
  ]
  for (const command of tried) {
    const at = feed.length
    await outbox.append(command as never)
    await settle()
    t.ok(feed.length > at, 'told how it is: ' + command.type)
  }
  t.equal(phone.contacts.get(contact.id), contact)
  t.ok(contact.saved)
  t.deepStrictEqual(contact.nicks, [])
  t.equal(phone.thread(contact).length, 1)
  hub.close()
})

test('where radios are is written only when one moved, and again with the whole state', async (t) => {
  const { hub, feed, mirror } = await linked()
  hub.around(around({ '#bulgaria': ['dom'] }))
  await settle()
  const seen: unknown[] = []
  mirror.on('where', (spots: unknown) => seen.push(spots))
  const spots = { '!a7c3e91f': { lat: 51.5, lon: -0.1, about: 0, at: 1_700_000_000_000 } }
  hub.where(spots)
  await settle()
  const at = feed.length
  hub.where({ ...spots })
  await settle()
  t.equal(feed.length, at)
  t.deepStrictEqual(seen, [spots])
  t.equal((await feed.get(at - 1)).type, 'around', 'a kind every version reads')
  hub.snapshot()
  await settle()
  t.deepStrictEqual(seen, [spots, spots])
  hub.close()
})

test('a newer ekho is told of once, with what the phone sees and the whole state', async (t) => {
  const { hub, feed, mirror } = await linked()
  const seen: any[] = []
  mirror.on('release', (event: unknown) => seen.push(event))
  hub.release({ id: 'one' })
  hub.around(around({ '#bulgaria': ['dom'] }))
  await settle()
  t.deepStrictEqual(seen, [{ id: 'one' }], 'with the first there is to go with')
  const at = feed.length
  hub.release({ id: 'one' })
  await settle()
  t.equal(feed.length, at)
  hub.release({ id: 'two' })
  hub.snapshot()
  await settle()
  t.deepStrictEqual(
    seen.map((e) => e.id),
    ['one', 'two', 'two']
  )
  hub.close()
})

test('what the phone sees is written once while unchanged, and at most once a while', async (t) => {
  const { hub, feed } = await linked()
  const at = feed.length

  hub.around(around({ '#bulgaria': ['dom'] }))
  hub.around(around({ '#bulgaria': ['dom'] }))
  hub.around(around({ '#bulgaria': ['dom', 'maria'] }))
  await settle()
  t.equal(feed.length, at + 1, 'the change waits its turn')

  hub.close()
})

test('a linked device joins and leaves channels through the phone', async (t) => {
  const { hub, outbox } = await linked()
  const asked: [string, boolean][] = []
  hub.on('channel', (name: string, join: boolean) => asked.push([name, join]))

  await outbox.append({ type: 'channel', name: '#sofia', join: true })
  await outbox.append({ type: 'channel', name: 'sofia', join: true } as never)
  await outbox.append({ type: 'channel', name: '#varna', join: false })
  await settle()

  t.deepStrictEqual(asked, [
    ['#sofia', true],
    ['#varna', false]
  ])
})

test('a linked device asks the phone for the channels on the server', async (t) => {
  const { hub, outbox } = await linked()
  let asked = 0
  hub.on('channels', () => asked++)
  await outbox.append({ type: 'channels' })
  await settle()
  t.equal(asked, 1)
})

test('a linked device asks the phone who a nick is, and hears back', async (t) => {
  const { stream, outbox, mirror } = await linked()
  const answers: unknown[] = []
  mirror.on('whois', (nick: string, info: { realname: string } | null) =>
    answers.push([nick, info?.realname])
  )

  await outbox.append({ type: 'whois', nick: 'mirco' })
  await settle()
  t.equal(stream.lines.at(-1), 'WHOIS mirco', 'asked of the phone’s IRC')

  stream.serve(':s 311 dom mirco ~m h * :Mirco R\r\n:s 318 dom mirco :End\r\n')
  await settle()
  await mirror.update()
  t.deepStrictEqual(answers, [['mirco', 'Mirco R']])
})

test('a linked device asks who a nick is through the device holding IRC for the phone', async (t) => {
  const { stream, messenger, feed, outbox, mirror } = await linked()
  const answers: unknown[] = []
  mirror.on('whois', (...answer: unknown[]) => answers.push(answer))
  stream.emit('close')
  await settle()

  const ask = async () => {
    await outbox.append({ type: 'whois', nick: 'lena' })
    await settle()
    await mirror.update()
  }
  await ask()
  t.deepStrictEqual(answers.pop(), ['lena', null, false], 'no IRC anywhere')

  let answer: unknown = { ok: true, value: null }
  const pi: any = new FakeNostr()
  pi.name = 'irc via pi'
  pi.network = 'irc'
  pi.query = async () => answer
  pi.relay(true)
  messenger.paths.add(pi)
  await ask()
  t.deepStrictEqual(answers.pop(), ['lena', null, true], 'nobody by that nick')
  answer = { ok: false, reason: 'TIMEOUT' }
  await ask()
  t.deepStrictEqual(answers.pop(), ['lena', null, false], 'no answer')

  await feed.append({ type: 'whois', nick: 'lena', info: null })
  await mirror.update()
  t.deepStrictEqual(answers.pop(), ['lena', null, false], 'an older phone, that may not have asked')
})

test('contacts saved, renamed or deleted on a linked device stay so on the phone', async (t) => {
  const { stream, messenger, mac } = await linked()
  stream.serve(':maria!u@h PRIVMSG dom :new here\r\n')
  await settle()

  const georgi = mac.contacts.byNick('georgi')!
  mac.save(georgi, true)
  mac.rename(georgi, 'Georgi from the hut')
  mac.forget(mac.contacts.byNick('maria')!)
  await settle()

  const there = messenger.contacts.byNick('georgi')!
  t.equal(there.saved, true, 'saved on the phone')
  t.equal(there.alias, 'Georgi from the hut', 'renamed on the phone')
  t.equal(messenger.contacts.byNick('maria'), null, 'the request is gone from the phone')

  // The phone's next word on its contacts keeps them so.
  stream.serve(':ivan!u@h PRIVMSG dom :hi\r\n')
  await settle()
  t.equal(mac.contacts.byNick('georgi')!.alias, 'Georgi from the hut')
  t.equal(mac.contacts.byNick('maria'), null)
})

test('reading on one linked device reads it on the other', async (t) => {
  const { stream, messenger, mac } = await linked()
  const there = messenger.contacts.byNick('georgi')!
  const here = mac.contacts.byNick('georgi')!
  t.equal(messenger.unread(there), 1)
  t.equal(mac.unread(here), 1)

  mac.markRead(here)
  await settle()
  t.equal(messenger.unread(there), 0, 'read on the phone too')

  stream.serve(':georgi!u@h PRIVMSG dom :and now?\r\n')
  await settle()
  t.equal(mac.unread(here), 1)
  messenger.markRead(there)
  await settle()
  t.equal(mac.unread(here), 0, 'read on the Mac too')
})

test('a read can only move on, and only to a message the phone has', async (t) => {
  const { stream, messenger, mac, outbox } = await linked()
  stream.serve(':georgi!u@h PRIVMSG dom :two\r\n')
  await settle()
  const there = messenger.contacts.byNick('georgi')!
  messenger.markRead(there)
  await settle()

  const first = messenger.thread(there)[0].id
  await outbox.append({ type: 'read', contact: there.id, id: first })
  await outbox.append({ type: 'read', contact: there.id, id: 12345 })
  await settle()
  t.equal(messenger.unread(there), 0, 'not back to an earlier message')
  t.equal(mac.unread(mac.contacts.get(there.id)!), 0)
})

test('muting or always showing someone on a linked device does it on the phone', async (t) => {
  const { stream, messenger, mac } = await linked()
  stream.serve(':spammer!u@h PRIVMSG #bulgaria :buy now\r\n')
  stream.serve(':kuku!u@h PRIVMSG #bulgaria :hello all\r\n')
  await settle()
  const channel = mac.contacts.get('#bulgaria')!

  mac.mute(mac.thread(channel).find((m) => m.from === 'spammer')!)
  mac.always(
    mac.thread(channel).find((m) => m.from === 'kuku')!,
    true
  )
  await settle()
  t.deepStrictEqual(
    messenger.muted().map((s) => s.name),
    ['spammer'],
    'muted on the phone'
  )
  t.deepStrictEqual(
    messenger.alwaysShown().map((s) => s.name),
    ['kuku']
  )
  t.deepStrictEqual(
    mac.thread(channel).map((m) => m.text),
    ['hello all'],
    'hidden on the Mac'
  )
  t.deepStrictEqual(
    mac.hidden(channel).map((m) => m.text),
    ['buy now'],
    'and shown as hidden there'
  )

  mac.unmute(messenger.muted()[0].key)
  mac.stopAlways(messenger.alwaysShown()[0].key)
  await settle()
  t.equal(messenger.muted().length, 0)
  t.equal(messenger.alwaysShown().length, 0)
  t.equal(mac.thread(channel).length, 2, 'back on the Mac')
})

test('lines the phone hides in a public chat show as hidden on a linked device', async (t) => {
  const { stream, mac, hub } = await linked()
  for (let i = 0; i < 17; i++) stream.serve(':bot!u@h PRIVMSG #bulgaria :line ' + i + '\r\n')
  await settle()
  const channel = mac.contacts.get('#bulgaria')!
  t.equal(mac.thread(channel).length, 15)
  t.deepStrictEqual(
    mac.hidden(channel).map((m) => m.text),
    ['line 15'],
    'the first at once, the rest a while later'
  )
  hub.snapshot()
  await settle()
  t.deepStrictEqual(
    mac.hidden(channel).map((m) => m.text),
    ['line 15', 'line 16']
  )

  // A device linking later gets them with the whole state.
  const late = new Messenger({ mesh: true, ircChannel: '#bulgaria' })
  hub.snapshot()
  await settle()
  const feed = hub.feed!
  const mirror = new Mirror(late, feed, new FakeLog<Command>(), { applied: feed.length - 1 })
  await mirror.update()
  t.equal(late.hidden(late.contacts.get('#bulgaria')!).length, 2)
  hub.close()
})

test('a linked device follows places and topics, and links places, through the phone', async (t) => {
  const { hub, outbox } = await linked()
  const asked: unknown[] = []
  hub.on('place', (...args: unknown[]) => asked.push(['place', ...args]))
  hub.on('topic', (...args: unknown[]) => asked.push(['topic', ...args]))
  hub.on('link', (...args: unknown[]) => asked.push(['link', ...args]))

  await outbox.append({ type: 'place', cell: 'sx8dc', follow: true, name: 'Sofia' })
  await outbox.append({ type: 'place', cell: 'SX8DC!', follow: true, name: null } as never)
  await outbox.append({ type: 'topic', url: 'https://ntfy.sh/hut', follow: false })
  await outbox.append({ type: 'topic', url: 'file:///etc', follow: true } as never)
  await outbox.append({ type: 'link', channel: '#bansko', cell: 'sx2ty', link: true })
  await settle()

  t.deepStrictEqual(asked, [
    ['place', 'sx8dc', true, 'Sofia'],
    ['topic', 'https://ntfy.sh/hut', false],
    ['link', '#bansko', 'sx2ty', true]
  ])
})

test('what was typed before translating reaches the phone with the message', async (t) => {
  const { messenger, mac } = await linked()
  const georgi = mac.contacts.byNick('georgi')!

  mac.send(georgi, 'тръгвам сега', { wrote: 'leaving now' })
  await settle()

  const sent = messenger.thread(messenger.contacts.byNick('georgi')!).at(-1)!
  t.equal(sent.text, 'тръгвам сега')
  t.equal(sent.wrote, 'leaving now')
})

test('a linked device names the path the phone will take, from what it can send on', async (t) => {
  const { mac } = await linked()
  const maria = mac.addContact({ name: 'maria', nick: 'maria' })
  maria.nostr = ['ab'.repeat(32)]

  mac.setRemote({ ...mac.status(), route: 'irc', live: ['nostr', 'irc'] })
  t.equal(mac.send(maria, 'hi').via, 'nostr', 'nostr first while a relay is on')

  mac.setRemote({ ...mac.status(), route: 'irc', live: ['irc'] })
  t.equal(mac.send(maria, 'hi').via, 'irc')
})

test('what a linked device says goes privately never goes another way', async (t) => {
  const { messenger, mac } = await linked()
  // The phone has no Nostr, only a nick for them on IRC, which is up.
  const lena = messenger.addContact({ name: 'lena', nick: 'lena', saved: true })
  lena.nostr = ['ab'.repeat(32)]
  await settle()
  const there = mac.contacts.get(lena.id) ?? mac.addContact({ name: 'lena', nick: 'lena' })
  there.nostr = ['ab'.repeat(32)]
  mac.setRemote({ ...mac.status(), route: 'irc', live: ['nostr', 'irc'] })

  t.equal(mac.send(there, 'only for you').via, 'nostr')
  await settle()
  const sent = messenger.thread(lena).at(-1)!
  t.equal(sent.text, 'only for you')
  t.equal(sent.via, 'nostr')
  t.ok(isWaiting(sent), 'rather than in the open')

  // No relay up, and the phone has another way by now: still not that one.
  there.nicks = []
  mac.setRemote({ ...mac.status(), route: 'irc', live: ['irc'] })
  t.equal(mac.send(there, 'still only for you').via, 'nostr')
  await settle()
  t.equal(messenger.thread(lena).at(-1)!.via, 'nostr')

  // Close by or connected directly when the phone last said: their log,
  // which says when it arrived, before Nostr, which says a relay took it.
  there.conversations = [{ topic: 'ab', logs: {} } as never]
  for (const linked of ['near', 'across'] as const) {
    mac.near = new Set()
    mac.across = new Set()
    mac[linked] = new Set([there.id])
    mac.setRemote({ ...mac.status(), route: 'irc', live: ['log', 'nostr', 'irc'] })
    mac.send(there, 'wherever you are')
    await settle()
    t.equal(messenger.thread(lena).at(-1)!.via, 'log', linked)
  }

  // Not linked: Nostr, which reaches them anywhere.
  mac.across = new Set()
  mac.setRemote({ ...mac.status(), route: 'irc', live: ['log', 'nostr', 'irc'] })
  mac.send(there, 'wherever you are')
  await settle()
  t.equal(messenger.thread(lena).at(-1)!.via, 'nostr')
})

test('one request that fails does not stop the rest of a linked device’s', async (t) => {
  const { messenger, mac } = await linked()
  const georgi = mac.contacts.byNick('georgi')!
  const { send } = messenger
  messenger.send = () => {
    throw new Error('broken')
  }
  mac.send(georgi, 'lost')
  await settle()
  messenger.send = send
  mac.send(georgi, 'arrives')
  await settle()
  t.equal(messenger.thread(messenger.contacts.byNick('georgi')!).at(-1)!.text, 'arrives')
})

test('the phone tells a linked device which paths can send', async (t) => {
  const { messenger } = await linked()
  t.deepStrictEqual(messenger.status().live, ['irc'])
})

test('a linked device sees places to link and who is close by', async (t) => {
  const { hub, mac } = await linked()
  hub.around({
    ...around({ '#bulgaria': ['dom'] }),
    bridges: { sx2ty: '#bulgaria' },
    near: ['irc:georgi']
  })
  await settle()

  t.equal(mac.bridgedTo('sx2ty'), '#bulgaria')
  t.ok(mac.near.has('irc:georgi'))
  hub.close()
})

test('unlinked, a device has paths of its own again, without a restart', async (t) => {
  const { mac, mirror } = await linked()
  t.ok(mac.mirrored)

  mirror.close()
  t.equal(mac.mirrored, false, 'its own again')
  t.equal(mac.relay, null)

  const nostr = new FakeNostr()
  mac.addPaths({ nostr: nostr as never })
  const maria = mac.addContact({ name: 'maria', nick: 'maria' })
  maria.nostr = ['ab'.repeat(32)]
  nostr.relay(true)
  t.deepStrictEqual(mac.status().live, ['nostr'], 'a path it had none of at start')
  const sent = mac.send(maria, 'hi')
  t.equal(sent.via, 'nostr')
  t.equal(nostr.sends.length, 1, 'sent from here, not through the phone')
})

test('someone new on a linked device is made on the phone, and messages reach them', async (t) => {
  const { stream, messenger, mac } = await linked()
  const mirco = mac.addContact({ nicks: ['mirco'] })
  const sent = mac.send(mirco, 'hello')
  await settle()

  t.ok(messenger.contacts.get(mirco.id) !== null, 'made on the phone, under the same id')
  t.deepStrictEqual(stream.lines, ['PRIVMSG mirco :hello'])
  t.equal(sent.state, 'sent')
})

test('joining two people as one, or adding a nick, on a linked device does it on the phone', async (t) => {
  const { messenger, mac } = await linked()
  const ivan = mac.addContact({ name: 'ivan', nodes: ['!a7c3e91f'] })
  await settle()

  mac.link(ivan, { nick: 'georgi' })
  await settle()
  const there = messenger.contacts.get(ivan.id)!
  t.deepStrictEqual(there.nicks, ['georgi'], 'the nick joined them')
  t.equal(messenger.contacts.byNick('georgi'), there)
  t.deepStrictEqual(
    messenger.thread(there).map((m) => m.text),
    ['are you up?'],
    'with what georgi said'
  )
  t.equal(mac.contacts.byNick('georgi')!.id, ivan.id, 'and stays so on the Mac')
})

test('a nick taken off someone on the phone is off on the linked device too', async (t) => {
  const { messenger, mac, mirror } = await linked()
  const ana = messenger.addContact({ nicks: ['ana', 'ana_web'], saved: true })
  messenger.takeOff(ana, { nick: 'ana_web' })
  const other = messenger.addContact({ nicks: ['ana_web'] })
  await settle()
  await mirror.update()
  t.deepStrictEqual(mac.contacts.get(ana.id)!.nicks, ['ana'])
  t.equal(mac.contacts.byNick('ana_web')!.id, other.id)
})

test('a radio offered on a linked device is never taken from someone the phone knows', async (t) => {
  const { messenger, mac, mirror } = await linked()
  const boris = messenger.addContact({ name: 'Boris', nodes: ['!0badcafe'] })
  messenger.addContact({ name: 'mallory', nicks: ['mallory'] })
  await settle()
  const mallory = mac.contacts.byNick('mallory')!

  // Met on the phone, and the Mac hasn't heard yet.
  messenger.met(boris, { ble: 'bb'.repeat(32) })
  t.ok(mac.addRadio(mallory, '!0badcafe'))
  await settle()
  await mirror.update()

  t.equal(messenger.contacts.byNode('!0badcafe'), boris)
  t.notEqual(boris.verified, null)
  const there = messenger.contacts.byNick('mallory')!
  t.equal(there.verified, null)
  t.deepStrictEqual(there.nodes, [])
  t.equal(displayName(mac.contacts.byNode('!0badcafe')!), 'Boris', 'the Mac is put right')
  t.deepStrictEqual(mac.contacts.byNick('mallory')!.nodes, [])

  // One nobody has is added on both.
  mac.addRadio(mac.contacts.byNick('mallory')!, '!00000abc')
  await settle()
  t.deepStrictEqual(messenger.contacts.byNick('mallory')!.nodes, ['!00000abc'])
})

test('a linked device deletes only a request, and only as it saw it', async (t) => {
  const { stream, messenger, mac, outbox } = await linked()
  const georgi = messenger.contacts.byNick('georgi')!
  messenger.save(georgi, true)
  await outbox.append({ type: 'forget', contact: georgi.id, last: null })
  await settle()
  t.ok(messenger.contacts.get(georgi.id) !== null, 'someone saved is never deleted')

  stream.serve(':maria!u@h PRIVMSG dom :hi\r\n')
  await settle()
  const maria = mac.contacts.byNick('maria')!
  const seen = mac.thread(maria).at(-1)!.id
  stream.serve(':maria!u@h PRIVMSG dom :are you there?\r\n')
  await settle()
  await outbox.append({ type: 'forget', contact: maria.id, last: seen })
  await settle()
  t.ok(messenger.contacts.byNick('maria') !== null, 'not with something newer since')

  mac.forget(mac.contacts.byNick('maria')!)
  await settle()
  t.equal(messenger.contacts.byNick('maria'), null, 'deleted as it was seen')
})

test('a phone on an older ekho is told to update, rather than changes being undone', async (t) => {
  const { feed, mac, mirror } = await linked()
  let older = 0
  mirror.on('older', () => older++)
  await feed.append({ format: 5, type: 'status', status: mac.status() } as never)
  await settle()

  mac.save(mac.contacts.byNick('georgi')!, true)
  t.equal(older, 1)
  const before = mirror.outbox.length
  mac.send(mac.contacts.byNick('georgi')!, 'still sent')
  await settle()
  t.equal(mirror.outbox.length, before + 1, 'sending still goes')
})

test('a phone flooded in a public chat sends a linked device only its newest hidden lines', async (t) => {
  const { stream, mac } = await linked()
  for (let i = 0; i < 40; i++) stream.serve(':bot' + i + '!u@h PRIVMSG #bulgaria :' + i + '\r\n')
  await settle()
  t.ok(mac.hidden(mac.contacts.get('#bulgaria')!).length <= 20)
})

// A small JPEG, as far as profiles check: its headers.
function jpeg(fill: number) {
  const data = jpegOf(160, 160)
  data.fill(fill, 40)
  return data
}

async function withProfiles() {
  const { messenger } = phone()
  const feed = new FakeLog<Entry>()
  const outbox = new FakeLog<Command>()
  const phoneProfiles = new Profiles()
  phoneProfiles.set({ name: 'Dom', about: 'on the hill', picture: jpeg(1) })
  phoneProfiles.accept('ana-key', { v: 5, name: 'Ana', about: '', picture: jpeg(2) })
  const hub = new Hub(messenger, feed, { profiles: phoneProfiles })
  await hub.ready()

  const mac = new Messenger({ mesh: true, ircChannel: '#bulgaria' })
  const macProfiles = new Profiles()
  const mirror = new Mirror(mac, feed, outbox)
  // As the linker does.
  mirror.on('profile', (key: string | null, p: any) => macProfiles.mirror(key, p))
  await mirror.update()
  return { messenger, feed, outbox, hub, phoneProfiles, mac, macProfiles, mirror }
}

function profileEntries(feed: FakeLog<Entry>) {
  return feed.values.map((v) => JSON.parse(v)).filter((e) => e.type === 'profile')
}

test('a linked device shows your profile and your contacts’ pictures, as the phone has them', async (t) => {
  const { macProfiles, feed } = await withProfiles()
  t.equal(macProfiles.mine!.name, 'Dom')
  t.equal(macProfiles.mine!.about, 'on the hill')
  t.deepStrictEqual(Array.from(macProfiles.mine!.picture!), Array.from(jpeg(1)))
  t.equal(macProfiles.get('ana-key')!.name, 'Ana')
  t.deepStrictEqual(Array.from(macProfiles.get('ana-key')!.picture!), Array.from(jpeg(2)))
  t.equal(profileEntries(feed).length, 2)
})

test('each version goes to linked devices once, and a newer one follows', async (t) => {
  const { messenger, feed, phoneProfiles, macProfiles, outbox, hub } = await withProfiles()

  // The phone starting again writes nothing it wrote before.
  hub.close()
  const again = new Hub(messenger, feed, { profiles: phoneProfiles })
  await again.ready()
  t.equal(profileEntries(feed).length, 2, 'not written again')

  phoneProfiles.accept('ana-key', { v: 6, name: 'Ana P', about: 'new', picture: null })
  phoneProfiles.set({ name: 'Dom', about: 'down the hill', picture: jpeg(1) })
  await again.flushed()
  await settle()
  t.equal(profileEntries(feed).length, 4)
  t.equal(macProfiles.get('ana-key')!.name, 'Ana P')
  t.equal(macProfiles.get('ana-key')!.picture, null, 'her picture removed')
  t.equal(macProfiles.mine!.about, 'down the hill')

  // Applying the whole feed again, as a device linking later does, ends
  // with the newest.
  const late = new Profiles()
  const mirror = new Mirror(new Messenger({ mesh: true, ircChannel: '#bulgaria' }), feed, outbox)
  mirror.on('profile', (key: string | null, p: any) => late.mirror(key, p))
  await mirror.update()
  t.equal(late.get('ana-key')!.name, 'Ana P')
  t.equal(late.mine!.about, 'down the hill')
})

test('a profile entry that breaks a limit is skipped, and the feed goes on', async (t) => {
  const { feed, macProfiles, messenger } = await withProfiles()
  const big = 'x'.repeat(65)
  await feed.append({
    format: 7,
    type: 'profile',
    key: 'bo-key',
    profile: { v: 3, name: big, about: '', picture: null }
  } as Entry)
  await feed.append({ format: 7, type: 'profile', key: 7, profile: null } as any)
  await feed.append({
    format: 7,
    type: 'profile',
    key: 'bo-key',
    profile: { v: 4, name: 'Bo', about: '', picture: 'bm90IGEganBlZw==' }
  } as Entry)
  messenger.emit('status')
  await settle()
  t.equal(macProfiles.get('bo-key'), null)
  t.ok(macProfiles.mine, 'what came before is still there')
})

test('a new feed gets every profile, and a whole state carries them again', async (t) => {
  const { messenger, phoneProfiles, feed, hub: first } = await withProfiles()
  first.close()
  // The same profiles, written to a feed that isn't the one before.
  const fresh = new FakeLog<Entry>()
  const hub = new Hub(messenger, fresh, { profiles: phoneProfiles, feedKey: 'other' })
  await hub.ready()
  t.equal(profileEntries(fresh).length, 2, 'all of them, though the old feed has them')
  // Back to the first: it's taken as new too, so nothing is ever missed.
  const before = profileEntries(feed).length
  hub.close()
  const again = new Hub(messenger, feed, { profiles: phoneProfiles, feedKey: 'first' })
  await again.ready()
  t.equal(profileEntries(feed).length, before + 2)

  // A whole state asked for (a device that dropped one) has them all again.
  again.snapshot()
  await again.flushed()
  t.equal(profileEntries(feed).length, before + 4)
  // And nothing is left owed.
  t.deepStrictEqual(phoneProfiles.unfed(), [])
})

test('messages moved between conversations write the state again, not every picture', async (t) => {
  const { messenger, feed, hub } = await withProfiles()
  await hub.flushed()
  const before = profileEntries(feed).length
  messenger.emit('linked')
  await hub.flushed()
  t.equal(profileEntries(feed).length, before, 'no picture written again')
  t.ok(
    feed.values.map((v) => JSON.parse(v)).some((e) => e.type === 'state'),
    'the state is'
  )
})

test('a contact made on a linked device takes only addresses nobody on the phone has', async (t) => {
  const { messenger } = phone()
  const hub = new Hub(messenger, new FakeLog<Entry>())
  await hub.ready()
  // georgi wrote at the start, so the phone has a contact with that nick.
  hub.run({
    type: 'contact',
    id: 'mac-1',
    name: 'G',
    nodes: ['!0000beef'],
    nicks: ['georgi']
  } as any)
  const made = messenger.contacts.get('mac-1')!
  t.deepStrictEqual(made.nicks, [], 'the nick stays with who has it')
  t.deepStrictEqual(made.nodes, ['!0000beef'], 'a free node is taken')
  t.equal(messenger.contacts.byNick('georgi')!.id !== 'mac-1', true)
})

test('a hub closed while it writes is done once flushed', async (t) => {
  let done: () => void = () => {}
  let written = 0
  const feed = {
    append: () =>
      new Promise<void>((resolve) => {
        done = () => {
          written++
          resolve()
        }
      })
  }
  const hub = new Hub(new Messenger(), feed as never)
  hub.around({ people: [], online: [] } as never)
  await Promise.resolve()
  await Promise.resolve()
  hub.close()
  const flushed = hub.flushed()
  let over = false
  flushed.then(() => (over = true))
  await Promise.resolve()
  t.notOk(over, 'still writing')
  const timer = setInterval(() => done(), 5)
  await flushed
  clearInterval(timer)
  t.ok(written > 0)
})

test('once stopped, what a forgotten device asks is not done', async (t) => {
  const { stream, messenger } = phone()
  const outbox = new FakeLog<Command>()
  const feed = new FakeLog<Entry>()
  const hub = new Hub(messenger, feed)
  await hub.ready()
  const stop = hub.follow(outbox, 'mac')

  const georgi = messenger.contacts.byNick('georgi')!
  const mac = new Messenger({ mesh: true, ircChannel: '#mesh' })
  const mirror = new Mirror(mac, feed, outbox)
  await mirror.update()
  mac.send(mac.contacts.byNick('georgi')!, 'one')
  await settle()
  t.deepStrictEqual(stream.lines, ['PRIVMSG georgi :one'])

  stop()
  mac.send(mac.contacts.byNick('georgi')!, 'two')
  await settle()
  t.deepStrictEqual(stream.lines, ['PRIVMSG georgi :one'], 'not sent')
  t.equal(messenger.thread(georgi).length, 2)
})

test('two people joined on the phone are one on the linked device, with everything they said', async (t) => {
  const { messenger, stream, mac } = await linked()
  stream.serve(':goran!u@h PRIVMSG dom :new phone\r\n')
  await settle()
  const georgi = messenger.contacts.byNick('georgi')!
  const goran = messenger.contacts.byNick('goran')!
  const merged: string[][] = []
  mac.on('merged', (from: string, to: string) => merged.push([from, to]))

  messenger.join(georgi, goran)
  await settle()

  t.equal(mac.contacts.get(goran.id), null)
  t.deepStrictEqual(
    mac
      .thread(mac.contacts.get(georgi.id)!)
      .map((m) => m.text)
      .sort(),
    ['are you up?', 'new phone']
  )
  t.deepStrictEqual(merged, [[goran.id, georgi.id]])
})

test('a linked device asks the phone to connect to someone directly', async (t) => {
  const { messenger, mac } = await linked()
  const georgi = mac.contacts.byNick('georgi')!
  const asked: unknown[] = []
  messenger.on('direct', (contact: any, on: any) => asked.push([contact.id, on]))
  mac.setDirect(georgi, true)
  await settle()
  t.deepStrictEqual(asked, [[messenger.contacts.byNick('georgi')!.id, true]])
})

test('what notifies in a channel, chosen on a linked device, is so on the phone, and back', async (t) => {
  const { messenger, mac, outbox } = await linked()
  const there = messenger.contacts.get('#bulgaria')!
  mac.setNotify(mac.contacts.get('#bulgaria')!, 'all')
  await settle()
  t.equal(messenger.notifies(there), 'all')

  messenger.setNotify(there, 'none')
  await settle()
  t.equal(mac.notifies(mac.contacts.get('#bulgaria')!), 'none')

  await outbox.append({ type: 'notify', contact: '#bulgaria', notify: 'loud' } as never)
  await settle()
  t.equal(messenger.notifies(there), 'none', 'anything else is skipped')
})

test('a phone that says nothing of notifications in channels is said to need a newer ekho', async (t) => {
  const { mac, mirror, hub, outbox } = await linked()
  let older = 0
  mirror.on('older', () => older++)
  hub.around({ radioChannels: [], server: null, heard: {}, nicks: {} } as never)
  await settle()
  mac.setNotify(mac.contacts.get('#bulgaria')!, 'all')
  await settle()
  t.equal(older, 1)
  t.equal(outbox.length, 0)
  hub.close()
})

test('someone from a Bitchat place is opened and joined on the linked device', async (t) => {
  const { messenger, mac, hub } = await linked()
  const key = 'b'.repeat(64)
  const geo = new FakeGeo()
  messenger.addPaths({ geo: geo as never })
  messenger.followPlace('sx2ty')
  geo.say('sx2ty', key, 'hello', 'k'.repeat(1000))
  await settle()
  const place = mac.contacts.get('geo:sx2ty')!
  const line = mac.thread(place)[0]
  t.ok(mac.canOpen(line))
  const georgi = mac.contacts.byNick('georgi')!
  mac.join(georgi, mac.placePerson(line))
  await settle()
  t.equal(messenger.contacts.byGeo(key)?.id, georgi.id, 'the phone has them as one')

  // As from a phone that doesn't keep the place, so can't take them.
  delete line.cell
  t.notOk(mac.canOpen(line))
  t.equal(mac.wrote(place).length, 1, 'said to have written all the same')

  // Asked for by a device that hadn't heard they were joined.
  const before = messenger.contacts.all().length
  const who = { cell: 'sx2ty', key, name: 'kuku' }
  hub.run({ type: 'contact', id: 'late', name: 'kuku', nodes: [], nicks: [], geo: [who] })
  t.equal(messenger.contacts.all().length, before, 'nobody new, with no way to them')
})

test('written to a channel that has moved since, a message never goes to the one in its place', async (t) => {
  const messenger = new Messenger({ mesh: true })
  const radio = new FakeRadio()
  messenger.setRadio(radio as never)
  messenger.setRadioChannels([{ index: 0, name: '', role: 1, private: true, print: 'aa' }])
  const feed = new FakeLog<Entry>()
  const hub = new Hub(messenger, feed)
  await hub.ready()
  const mac = new Messenger({ mesh: true })
  const outbox = new FakeLog<Command>()
  const mirror = new Mirror(mac, feed, outbox)
  await mirror.update()

  mac.send(mac.contacts.get('mesh')!, 'dinner at eight')
  await settle()
  messenger.setRadioChannels([
    { index: 0, name: '', role: 1, private: false },
    { index: 1, name: '', role: 2, private: true, print: 'aa' }
  ])
  hub.follow(outbox, 'mac')
  await settle()
  t.equal(outbox.length, 1)
  t.deepStrictEqual(
    radio.sent.map((m) => [m.text, m.opts.channel]),
    [['dinner at eight', 1]]
  )

  // And taken off since, to nobody.
  mac.send(mac.contacts.get('mesh')!, 'or nine')
  messenger.setRadioChannels([{ index: 0, name: 'Hill', role: 1, private: false }])
  await settle()
  t.equal(radio.sent.filter((m) => m.opts.channel === 0).length, 0)
})
