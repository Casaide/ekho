import tap from 'bare-tap'
import Heard from '../lib/heard.ts'
import Presence, { reachedBy, sortPeople, networkOf } from '../lib/presence.ts'
import type { Person } from '../lib/presence.ts'
import { clock } from './helpers.ts'

const { test } = tap

test('one person per node, with their bridged nick, IRC-only people apart, and not us', (t) => {
  const time = clock()
  const heard = new Heard({ now: time.now })
  const presence = new Presence(heard)
  presence.self = { node: '!0e8666a6', nick: 'dom' }

  presence.node({ id: '!0e8666a6', longName: 'Dom', shortName: 'DOM' })
  presence.node({ id: '!a7c3e91f', longName: 'Ivan Petrov', shortName: 'IP' })
  presence.node({ id: '!5b0d2c44', longName: 'Vitosha relay', shortName: 'VR' })
  heard.mark('!a7c3e91f')
  time.tick(60_000)
  heard.mark('!5b0d2c44')

  presence.names('#bulgaria', ['dom', 'Dom|mt', 'Ivan_Petrov|mt', 'georgi', 'sho|mc'])
  presence.joined('#sofia', 'georgi')

  const people = presence.people()

  t.deepStrictEqual(
    people.map((p) => p.name),
    // In a channel counts as seen now; then by name.
    ['georgi', 'Ivan Petrov', 'sho', 'Vitosha relay']
  )

  const ivan = people.find((p) => p.name === 'Ivan Petrov')!
  t.deepStrictEqual(ivan.nodes, [{ id: '!a7c3e91f', heard: 60_000 }])
  t.deepStrictEqual(ivan.nicks, [
    { nick: 'Ivan_Petrov|mt', network: 'meshtastic', channels: ['#bulgaria'] }
  ])

  const georgi = people.find((p) => p.name === 'georgi')!
  t.deepStrictEqual(georgi.nicks, [
    { nick: 'georgi', network: 'irc', channels: ['#bulgaria', '#sofia'] }
  ])

  t.equal(people.find((p) => p.name === 'sho')!.nicks[0].network, 'meshcore')
})

test('follows people leaving, renaming and quitting, and forgets IRC when it goes', (t) => {
  const presence = new Presence(new Heard())

  presence.names('#bulgaria', ['georgi', 'ivanp'])
  presence.renamed('georgi', 'georgi_')
  presence.parted('#bulgaria', 'ivanp')
  t.deepStrictEqual(
    presence.people().map((p) => p.name),
    ['georgi_']
  )

  presence.quit('georgi_')
  t.equal(presence.people().length, 0)

  presence.names('#bulgaria', ['georgi'])
  presence.clearIrc()
  t.equal(presence.people().length, 0)
})

test('who is in one channel, matched whatever its case', (t) => {
  const presence = new Presence(new Heard())
  presence.self = { node: null, nick: 'dom' }

  presence.names('#bulgaria', ['dom', 'georgi', 'sho|mc'])
  presence.names('#Sofia', ['georgi', 'maria'])

  t.deepStrictEqual(
    presence.inChannel('#sofia').map((p) => p.name),
    ['georgi', 'maria']
  )
  t.deepStrictEqual(
    presence.inChannel('#bulgaria').map((p) => p.name),
    ['georgi', 'sho']
  )
})

test('list only those on one transport, and sort by last seen or name', (t) => {
  const time = clock()
  const heard = new Heard({ now: time.now })
  const presence = new Presence(heard)
  presence.self = { node: null, nick: 'dom' }

  presence.node({ id: '!a7c3e91f', longName: 'Ivan Petrov', shortName: 'IP' })
  presence.node({ id: '!5b0d2c44', longName: 'Vitosha relay', shortName: 'VR' })
  presence.node({ id: '!0c0ffee0', longName: 'Asen', shortName: 'AS' })
  heard.mark('!5b0d2c44')
  time.tick(60_000)
  heard.mark('!a7c3e91f')
  presence.names('#bulgaria', ['Asen|mt', 'georgi', 'sho|mc', 'bitbot|ns'])

  const people = presence.people()
  const names = (list: Person[]) => list.map((p) => p.name)

  const lora = people.filter((p) => reachedBy(p, 'lora'))
  t.deepStrictEqual(
    names(sortPeople(lora, 'seen', 'lora')),
    ['Ivan Petrov', 'Vitosha relay', 'Asen'],
    'by when the radio heard them; Asen only on IRC so far'
  )
  t.deepStrictEqual(names(sortPeople(lora, 'name', 'lora')), [
    'Asen',
    'Ivan Petrov',
    'Vitosha relay'
  ])
  t.deepStrictEqual(names(people.filter((p) => reachedBy(p, 'meshcore'))), ['sho'])
  t.deepStrictEqual(names(people.filter((p) => reachedBy(p, 'nostr'))), ['bitbot'])
  t.deepStrictEqual(names(people.filter((p) => reachedBy(p, 'irc'))), ['georgi'])
  t.equal(networkOf('Asen|mt'), 'meshtastic')
  t.equal(networkOf('bitbot|ns'), 'nostr')
})

test('a linked device loads who the phone sees, as the phone sees them', (t) => {
  const time = clock()
  const heard = new Heard({ now: time.now })
  const phone = new Presence(heard)
  phone.self = { node: '!0e8666a6', nick: 'dom' }
  phone.node({ id: '!0e8666a6', longName: 'Dom', shortName: 'DOM' })
  phone.node({ id: '!a7c3e91f', longName: 'Ivan Petrov', shortName: 'IP' })
  heard.mark('!a7c3e91f')
  phone.names('#bulgaria', ['dom', 'Dom|mt', 'Ivan_Petrov|mt', 'georgi'])

  const macHeard = new Heard({ now: time.now })
  for (const [node, at] of Object.entries(heard.toJSON())) macHeard.mark(node, at)
  const mac = new Presence(macHeard)
  mac.load(JSON.parse(JSON.stringify(phone.toJSON())))

  t.deepStrictEqual(mac.people(), phone.people())
  t.equal(mac.inChannel('#bulgaria').length, 2)
})

test('who another device’s IRC sees in our channels, while it holds the nick for us', (t) => {
  const presence = new Presence(new Heard())
  let changes = 0
  presence.on('change', () => changes++)
  const seen = [
    { address: 'ana', detail: { channels: ['#mesh', '#sofia'] } },
    { address: 'bo', detail: { channels: [] } },
    { address: 'Ivo|mt', detail: { channels: ['#mesh'] } }
  ]
  presence.carried(seen)
  t.deepStrictEqual(presence.toJSON().irc, { '#mesh': ['ana', 'Ivo|mt'], '#sofia': ['ana'] })
  t.equal(changes, 1)

  presence.carried(seen)
  t.equal(changes, 1, 'the same again changes nothing')

  presence.carried([])
  t.deepStrictEqual(presence.toJSON().irc, {})
  t.equal(changes, 2)
})

test('while irc reconnects, who was there stays until each channel says again', (t) => {
  const presence = new Presence(new Heard())
  const names = () => presence.people().map((p) => p.name)
  presence.names('#sofia', ['ana', 'bo'])
  presence.names('#varna', ['ivo'])

  presence.dropIrc()
  t.deepStrictEqual(names(), ['ana', 'bo', 'ivo'])
  presence.names('#sofia', ['ana'])
  t.deepStrictEqual(names(), ['ana', 'ivo'], 'bo left meanwhile')

  presence.settleIrc()
  t.deepStrictEqual(names(), ['ana'], 'a channel we are no longer in is let go')
})
