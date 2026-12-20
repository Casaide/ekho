import tap from 'bare-tap'
import Irc from '../lib/irc.ts'
import Messenger from '../lib/messenger.ts'
import Hub from '../lib/hub.ts'
import type { Entry } from '../lib/hub.ts'
import Mirror from '../lib/mirror.ts'
import Profiles from '../lib/profiles.ts'
import type { Command } from '../lib/types.ts'
import { FakeLog, FakeRadio, FakeStream, settle } from './helpers.ts'

const { test } = tap

// The phone, holding IRC, with a conversation from before it was linked.
function phone() {
  const stream = new FakeStream()
  const messenger = new Messenger({ mesh: true, ircChannel: '#bulgaria' })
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

// A small JPEG, as far as profiles check: it starts FF D8 FF.
function jpeg(fill: number) {
  const data = new Uint8Array(64).fill(fill)
  data.set([0xff, 0xd8, 0xff])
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
    format: 6,
    type: 'profile',
    key: 'bo-key',
    profile: { v: 3, name: big, about: '', picture: null }
  } as Entry)
  await feed.append({ format: 6, type: 'profile', key: 7, profile: null } as any)
  await feed.append({
    format: 6,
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
