import tap from 'bare-tap'
import { fresh, load, canConnect, server, relay } from '../lib/setup.ts'
import { SUGGESTED_RELAYS } from '../lib/relays.ts'

const { test } = tap

test('a new install starts with nothing chosen: no server, no channels, radio channels hidden', (t) => {
  const setup = load(null)

  t.deepStrictEqual(setup, fresh())
  t.equal(setup.server.host, '')
  t.deepStrictEqual(setup.channels, [])
  t.equal(setup.mesh, false)
  t.equal(setup.meshChannel, null)
  t.equal(canConnect(setup), false, 'no server yet, so IRC stays off')
})

test('IRC connects only with the path on, a server and a nick', (t) => {
  const setup = fresh()
  setup.server = { host: 'irc.example.net', port: 6697, tls: true }
  t.equal(canConnect(setup), false, 'no nick')

  setup.nick = 'ana'
  t.equal(canConnect(setup), false, 'the IRC path is off on a new install')

  setup.irc = true
  t.equal(canConnect(setup), true)

  setup.irc = false
  t.equal(canConnect(setup), false, 'the IRC path is off')
})

test('a saved setup comes back as saved, with anything missing filled in', (t) => {
  const saved = {
    setup: {
      lora: false,
      irc: true,
      server: { host: 'irc.example.net', port: 6667, tls: false },
      nick: 'ana',
      password: 'pw',
      channels: ['#city']
    }
  }
  const setup = load(saved)

  t.equal(setup.lora, false)
  t.deepStrictEqual(setup.server, { host: 'irc.example.net', port: 6667, tls: false })
  t.deepStrictEqual(setup.channels, ['#city'])
  t.equal(setup.mesh, false, 'missing, so the default')
  t.equal(setup.meshChannel, null)
})

test('someone set up before this keeps what they had: server, channels and the mesh channel', (t) => {
  const saved = {
    onboarded: true,
    irc: { nick: 'ana', password: 'pw' },
    channels: ['#city']
  }
  const setup = load(saved)

  t.equal(setup.server.host, 'irc.motaba.net')
  t.equal(setup.server.port, 6697)
  t.equal(setup.server.tls, true)
  t.equal(setup.nick, 'ana')
  t.equal(setup.password, 'pw')
  t.deepStrictEqual(setup.channels, ['#bulgaria', '#city'])
  t.equal(setup.mesh, true)
  t.equal(setup.meshChannel, '#bulgaria')
})

test('a save from before onboarding finished starts fresh', (t) => {
  t.deepStrictEqual(load({ onboarded: false, irc: { nick: '', password: '' } }), fresh())
})

test('a server typed as host, host:port or with spaces reads the same', (t) => {
  t.deepStrictEqual(server(' irc.example.net ', 6697, true), {
    host: 'irc.example.net',
    port: 6697,
    tls: true
  })
  t.deepStrictEqual(server('irc.example.net:6667', 6697, false), {
    host: 'irc.example.net',
    port: 6667,
    tls: false
  })
  t.equal(server('', 6697, true), null, 'no host')
  t.equal(server('irc.example.net', 0, true), null, 'no port')
  t.equal(server('irc.example.net', 70000, true), null, 'past the last port')
  t.equal(server('irc example net', 6697, true), null, 'spaces inside')
})

test('nostr is on from the start, with well-known relays, and only wss:// ones are taken', (t) => {
  t.ok(fresh().nostr)
  t.deepStrictEqual(fresh().relays, SUGGESTED_RELAYS)
  t.ok(fresh().relays !== SUGGESTED_RELAYS, 'a copy, so adding one changes no other setup')

  const before = load({ setup: { lora: true, relays: [] } })
  t.ok(before.nostr, 'a setup saved before nostr was on by default')
  t.deepStrictEqual(before.relays, SUGGESTED_RELAYS, 'gets the well-known relays, once')
  t.deepStrictEqual(
    load({ setup: { lora: true, relays: ['wss://relay.example.org'] } }).relays,
    ['wss://relay.example.org'],
    'relays chosen before are kept'
  )
  t.deepStrictEqual(
    load({ setup: { lora: true, nostr: true, relays: [] } }).relays,
    [],
    'all taken away since stays so'
  )
  t.equal(load({ setup: { lora: true, nostr: false } }).nostr, false, 'off stays off')

  t.equal(relay('wss://relay.example.org'), 'wss://relay.example.org')
  t.equal(relay(' relay.example.org/ '), 'wss://relay.example.org')
  t.equal(relay('wss://relay.example.org/inbox'), 'wss://relay.example.org/inbox')
  t.equal(relay('ws://relay.example.org'), null, 'not in the clear')
  t.equal(relay('https://relay.example.org'), null)
  t.equal(relay('two words'), null)
  t.equal(relay(''), null)
})

test('a saved setting of the wrong type starts fresh, the rest is kept', (t) => {
  const setup = load({
    setup: {
      server: 'irc.example.org',
      channels: '#a',
      nick: 9,
      password: 'secret',
      relays: ['wss://relay.example.org', 5],
      meshChannel: '#hilltops',
      bluetooth: 'yes',
      lora: false
    }
  })
  t.deepStrictEqual(setup, {
    ...fresh(),
    password: 'secret',
    relays: ['wss://relay.example.org'],
    meshChannel: '#hilltops',
    lora: false
  })
})

test('a saved server missing a part starts fresh', (t) => {
  t.deepStrictEqual(load({ setup: { server: { host: 'irc.example.org' } } }).server, fresh().server)
})
