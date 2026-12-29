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
  return { messenger, offered, given, person, names }
}

const later = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

test('the share menu offers the chats last written in, pinned ones first', (t: any) => {
  const pinned = new Set<string>()
  const { messenger, offered, person, names } = fixture(t, { pinned: (c) => pinned.has(c.id) })
  const [ana, bo, cy, di, ed] = ['Ana', 'Bo', 'Cy', 'Di', 'Ed'].map((name, i) =>
    person(String(i + 1), name)
  )
  person('6', 'Never written to')
  for (const contact of [ana, bo, cy, di, ed]) messenger.send(contact, 'hello')
  offered.update()
  t.deepStrictEqual(names(), ['Ed', 'Di', 'Cy', 'Bo'], 'four at most')
  pinned.add(ana.id)
  offered.update()
  t.deepStrictEqual(names(), ['Ana', 'Ed', 'Di', 'Cy'])
})

test('one only others write in is not offered, nor one with its notifications off', (t: any) => {
  const { messenger, offered, names } = fixture(t)
  const trail = messenger.addChannel('#trail')
  const busy = messenger.addChannel('#busy')
  messenger.receive(busy, { text: 'hi all', from: 'someone', via: 'irc' } as never)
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
    { id: ana.id, name: 'Ana', picture: '/pictures/ana.png', person: true, files: true },
    { id: trail.id, name: '#trail', picture: null, person: false, files: false }
  ])
})

test('it follows what is written by itself, and the same is not given again', async (t: any) => {
  const { messenger, given, person, names } = fixture(t)
  const ana = person('1', 'Ana')
  messenger.send(ana, 'hello')
  await later(40)
  t.deepStrictEqual(names(), ['Ana'])
  const times = given.length
  messenger.send(ana, 'again')
  await later(40)
  t.equal(given.length, times)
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
