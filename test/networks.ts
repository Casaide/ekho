import tap from 'bare-tap'
import Contacts from '../lib/contacts.ts'
import { called, calledIn, calledSeen } from '../lib/networks.ts'

const { test } = tap

test("a contact's name goes without its ending only where an icon says it", (t) => {
  const contacts = new Contacts()
  const of = (entry: object) => called(contacts.add(entry))

  t.deepStrictEqual(of({ nick: 'fern|mc' }), { name: 'fern', network: 'meshcore' })
  t.deepStrictEqual(of({ nick: 'Rowan|MT' }), { name: 'Rowan', network: 'meshtastic' })
  t.deepStrictEqual(of({ nick: 'kit|bc' }), { name: 'kit', network: 'bitchat' })
  t.deepStrictEqual(of({ nick: 'otis|ns' }), { name: 'otis', network: 'nostr' })
  t.deepStrictEqual(of({ nick: 'ana' }), { name: 'ana', network: null }, 'irc itself has none')
  t.deepStrictEqual(of({ nick: 'ana|away' }), { name: 'ana|away', network: null })
  t.deepStrictEqual(
    of({ nick: 'lena|mc', alias: 'Lena|mt' }),
    { name: 'Lena|mt', network: 'meshcore' },
    'what you named them stays as you wrote it'
  )
  t.deepStrictEqual(
    of({ node: '!a7c3e91f', name: 'Hill|mc' }),
    { name: 'Hill|mc', network: 'meshtastic' },
    "and so does a radio's own name"
  )
  t.deepStrictEqual(
    of({ name: 'Tomas', nodes: ['!5b0d2c44'], nicks: ['tomas'] }),
    { name: 'Tomas', network: null },
    'on two networks, neither'
  )
  t.deepStrictEqual(
    of({ name: 'Noor', nodes: ['!5b0d2c45'], nostr: 'ab'.repeat(32) }),
    { name: 'Noor', network: null },
    'reached in ways of ekho too'
  )
  t.equal(of({ nick: '#hills|mt', channel: true }).network, null)
})

test('someone seen has the icon of the one network they are on', (t) => {
  const seen = { name: 'fern', nodes: [], nicks: [] as never[] }
  const nick = (network: string) => ({ nick: 'fern|' + network, network: 'irc', channels: [] })
  t.equal(calledSeen({ ...seen, nicks: [nick('mc')] as never }).network, 'meshcore')
  t.equal(calledSeen({ ...seen, nodes: [{ id: '!1', heard: 0 }] }).network, 'meshtastic')
  t.equal(calledSeen(seen).network, null)
})

test('a line in a channel has the icon of the network it was written on', (t) => {
  const line = (via: string, from: string) => ({ via, from }) as never
  t.deepStrictEqual(calledIn(line('irc', 'fern|mc'), 'fern|mc', { nick: true }), {
    name: 'fern',
    network: 'meshcore'
  })
  t.deepStrictEqual(calledIn(line('irc', 'fern|mc'), 'Fern'), {
    name: 'Fern',
    network: 'meshcore'
  })
  t.deepStrictEqual(calledIn(line('lora', 'Ridge'), 'Ridge'), {
    name: 'Ridge',
    network: 'meshtastic'
  })
  t.deepStrictEqual(calledIn(line('irc', 'ana'), 'ana', { nick: true }), {
    name: 'ana',
    network: null
  })
  t.deepStrictEqual(
    calledIn(line('irc', 'ana'), 'Ana_Pocket|mt', { nick: true }),
    { name: 'Ana_Pocket|mt', network: null },
    'no icon, so the name stays whole'
  )
  t.deepStrictEqual(calledIn(line('irc', 'kit|ns'), 'kit|ns', { nick: true }), {
    name: 'kit',
    network: 'nostr'
  })
  t.deepStrictEqual(
    calledIn(line('irc', 'kit|ns'), 'kit', { bridged: true }),
    { name: 'kit', network: 'bitchat' },
    'copied from a place linked into the channel'
  )
  t.equal(
    calledIn(line('geo', 'kit'), 'kit', { bridged: true }).network,
    'bitchat',
    'as said there'
  )
  t.deepStrictEqual(
    calledIn(line('irc', 'kit|bc'), 'kit|bc', { nick: true, bridged: true }),
    { name: 'kit|bc', network: null },
    'someone else of that name, told apart from who is in the place'
  )
  t.deepStrictEqual(
    calledIn(line('irc', 'rowan|mc'), 'rowan|mt', { nick: true }),
    { name: 'rowan', network: 'meshcore' },
    'from another nick of theirs'
  )
  t.deepStrictEqual(
    calledIn(line('irc', 'lena|mc'), 'Lena|mc', { nick: false }),
    { name: 'Lena|mc', network: 'meshcore' },
    'a name you gave stays as you wrote it'
  )
})
