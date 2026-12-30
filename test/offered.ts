import tap from 'bare-tap'
import Messenger from '../lib/messenger.ts'
import Offered from '../lib/offered.ts'
import type { Offer, OfferedOptions } from '../lib/offered.ts'
import { FakeNostr } from './helpers.ts'

const { test } = tap

function fixture(t: any, opts: OfferedOptions = {}) {
  let clock = 1_790_000_000_000
  const nostr = new FakeNostr()
  const messenger = new Messenger({ nostr: nostr as never, now: () => clock++ })
  nostr.relay(true)
  const given: Offer[][] = []
  const offered = new Offered(messenger, (offers) => given.push(offers), { gather: 5, ...opts })
  const person = (digit: string, name: string) => {
    const contact = messenger.contacts.add({ nostr: digit.repeat(64), name })
    messenger.save(contact, true)
    return contact
  }
  const names = () => given.at(-1)?.map((o) => o.name) ?? null
  const used = () => given.at(-1)?.flatMap((o) => (o.used ? [o.name] : [])) ?? null
  return { messenger, offered, given, person, names, used }
}

// As someone else's message comes in.
const theirs = (text: string) =>
  ({ text, from: 'someone', via: 'irc', state: 'received', time: 1_790_000_001_000 }) as never

const later = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

test('the share menu offers the latest chats, and pinned ones whatever their place', (t: any) => {
  const pinned = new Set<string>()
  const { messenger, offered, person, names } = fixture(t, { pinned: (c) => pinned.has(c.id) })
  const all = ['Ana', 'Bo', 'Cy', 'Di', 'Ed', 'Fay', 'Gus', 'Hal', 'Ivy', 'Jo']
  const people = all.map((name, i) => person('123456789a'[i], name))
  person('b', 'Never written to')
  for (const contact of people) messenger.send(contact, 'hello')
  offered.update()
  t.deepStrictEqual(names(), ['Jo', 'Ivy', 'Hal', 'Gus', 'Fay', 'Ed', 'Di', 'Cy'], 'eight at most')
  pinned.add(people[0].id)
  offered.update()
  t.deepStrictEqual(names(), ['Jo', 'Ivy', 'Hal', 'Gus', 'Fay', 'Ed', 'Di', 'Ana'])
  for (const contact of people) pinned.add(contact.id)
  for (const contact of people.slice(0, 4)) pinned.delete(contact.id)
  messenger.send(people[1], 'hello again')
  offered.update()
  t.equal(names()![0], 'Bo', 'the latest is there however many are pinned')
})

test('someone who answers counts as talked to, and a channel only by what you say', (t: any) => {
  const { messenger, offered, person, names, used } = fixture(t)
  const ana = person('1', 'Ana')
  const bo = person('2', 'Bo')
  const trail = messenger.addChannel('#trail')
  messenger.send(trail, 'anyone up there?')
  messenger.send(ana, 'hello')
  messenger.send(bo, 'hello')
  offered.update()
  t.deepStrictEqual(names(), ['Bo', 'Ana', '#trail'])
  messenger.receive(ana, theirs('hi'))
  messenger.receive(trail, theirs('hi all'))
  offered.update()
  t.deepStrictEqual(names(), ['Ana', 'Bo', '#trail'])
  t.deepStrictEqual(used(), ['Ana'])
})

test("neither a machine's messages nor ekho's own lines count as talking", (t: any) => {
  const { messenger, offered, given, person, names } = fixture(t)
  const ana = person('1', 'Ana')
  const server = person('2', 'Server')
  server.machine = { key: '2'.repeat(64) } as never
  const bo = person('3', 'Bo')
  for (const contact of [ana, server, bo]) messenger.send(contact, 'hello')
  offered.update()
  const times = given.length
  messenger.receive(server, theirs('disk is full'))
  messenger.receive(ana, { ...(theirs('Ana added you') as object), notice: true } as never)
  offered.update()
  t.equal(given.length, times)
  t.deepStrictEqual(names(), ['Bo', 'Server', 'Ana'])
})

test('one only others write in is not offered, nor one with its notifications off', (t: any) => {
  const { messenger, offered, names } = fixture(t)
  const trail = messenger.addChannel('#trail')
  const busy = messenger.addChannel('#busy')
  messenger.receive(busy, theirs('hi all'))
  messenger.send(trail, 'anyone up there?')
  offered.update()
  t.deepStrictEqual(names(), ['#trail'])
  messenger.setNotify(trail, 'none')
  offered.update()
  t.deepStrictEqual(names(), [])
})

test('it says who takes files, and whether it is a person', (t: any) => {
  const { messenger, offered, given, person } = fixture(t, {
    files: (c) => !c.channel,
    picture: (c) => (c.channel ? null : '/pictures/ana.png')
  })
  const ana = person('1', 'Ana')
  const trail = messenger.addChannel('#trail')
  messenger.send(trail, 'hello')
  messenger.send(ana, 'hello')
  offered.update()
  t.deepStrictEqual(given.at(-1), [
    {
      id: ana.id,
      name: 'Ana',
      picture: '/pictures/ana.png',
      person: true,
      files: true,
      used: true
    },
    { id: trail.id, name: '#trail', picture: null, person: false, files: false, used: true }
  ])
})

test('it follows what is written by itself, and says each time a chat is used', async (t: any) => {
  const { messenger, offered, given, person, names, used } = fixture(t)
  const ana = person('1', 'Ana')
  messenger.send(ana, 'hello')
  await later(40)
  t.deepStrictEqual(names(), ['Ana'])
  const times = given.length
  messenger.send(ana, 'again')
  await later(40)
  t.equal(given.length, times + 1)
  t.deepStrictEqual(used(), ['Ana'])
  offered.update()
  t.equal(given.length, times + 1, 'the same is not given again')
  messenger.send(person('2', 'Bo'), 'hello')
  await later(40)
  t.deepStrictEqual(names(), ['Bo', 'Ana'])
  t.deepStrictEqual(used(), ['Bo'], 'only the one written to')
})

test('turned off, no chat is left there', (t: any) => {
  const { messenger, offered, person, names } = fixture(t)
  messenger.send(person('1', 'Ana'), 'hello')
  offered.update()
  t.deepStrictEqual(names(), ['Ana'])
  offered.set(false)
  t.deepStrictEqual(names(), [])
  offered.set(true)
  t.deepStrictEqual(names(), ['Ana'])
})
