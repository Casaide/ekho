import tap from 'bare-tap'
import native from 'bare-native'
import b4a from 'b4a'
import crypto from 'hypercore-crypto'
import Protomux from 'protomux'
import createTestnet from 'hyperdht/testnet'
import IdentityKey from 'keet-identity-key'
import Fleets from '../lib/fleets.ts'
import { PROTOCOL, messages } from '../lib/fleet-codec.ts'
import { describes, asks, argsOf, labelOf, shows } from '../lib/describes.ts'
import Messenger from '../lib/messenger.ts'
import Ui from '../lib/ui/index.ts'
import { press, settle, texts } from './helpers.ts'

const { test } = tap
const { Window } = native

const PUZZLE = {
  id: 'tile-puzzle',
  label: 'tile puzzle',
  commands: [
    { name: 'signIn', label: 'sign in', ask: false },
    {
      name: 'showHints',
      args: { on: 'bool' },
      field: 'hints',
      labels: { on: 'hide hints', off: 'show hints' },
      ask: false
    },
    { name: 'reset', ask: 'they lose their progress.', askWhen: 'playing' },
    { name: 'playVideo', args: { link: 'string' } }
  ],
  events: [{ name: 'moved' }, { name: 'reset', label: 'reset for the next team', role: 'change' }],
  state: [
    { name: 'playing', display: 'badge' },
    { name: 'moves', display: 'count' },
    { name: 'secret', display: 'hidden' },
    { name: 'download', display: 'progress', label: 'new picture' }
  ]
}

async function until(done: () => boolean, ms = 10_000) {
  const end = Date.now() + ms
  while (!done()) {
    if (Date.now() > end) throw new Error('never happened')
    await new Promise((resolve) => setTimeout(resolve, 10))
  }
}

// A Master Control with one puzzle in its fleet, as the real one speaks
// (scripts/room-trial tries ekho against that).
async function room(t: any, opts = {}) {
  const testnet = await createTestnet(3)
  const keyPair = crypto.keyPair()
  const puzzle = crypto.keyPair().publicKey
  const key = b4a.toString(keyPair.publicKey, 'hex')
  const thing = b4a.toString(puzzle, 'hex')
  const said: string[] = []
  const asked: any[] = []
  const conns: any[] = []
  let send: any = null
  const at = { role: 'user', answers: true, state: {} as object }
  const server = testnet.createNode().createServer((conn: any) => {
    conns.push(conn)
    conn.on('error', () => {})
    const channel = Protomux.from(conn).createChannel({ protocol: PROTOCOL })
    const on: Record<string, (m: any) => void> = {
      attestation({ proof }) {
        const info = IdentityKey.verify(proof, null, { expectedDevice: conn.remotePublicKey })
        said.push(b4a.toString(info.identityPublicKey, 'hex'))
        send.hello({ role: at.role })
        send.subsystem(describe())
        send.state({ key: puzzle, state: JSON.stringify(at.state), ts: 0 })
      },
      invoke(m) {
        asked.push([m.name, JSON.parse(m.args)])
        if (at.answers) send.result({ id: m.id, ok: true, result: '"ok"' })
      }
    }
    send = {}
    for (const [name, encoding] of messages) {
      const type = channel.addMessage({ encoding, onmessage: (m: any) => on[name]?.(m) })
      send[name] = (m: any) => type.send(m)
    }
    channel.open()
  })
  const describe = (own = {}) => ({
    key: puzzle,
    adopted: true,
    online: true,
    appId: 'tile-puzzle',
    appVersion: '1',
    caps: JSON.stringify(PUZZLE),
    ...own
  })
  await server.listen(keyPair)
  const needs: string[] = []
  const net = {
    dht: testnet.createNode(),
    need: () => needs.push('need'),
    done: () => needs.push('done')
  }
  const fleets = new Fleets(net, null, { waits: [50], ...opts })
  t.teardown(async () => {
    fleets.close()
    await testnet.destroy()
  })
  return {
    fleets,
    key,
    thing,
    at,
    said,
    asked,
    conns,
    needs,
    describe,
    say: (name: string, m: any) => send[name](m),
    puzzle
  }
}

test('what a subsystem says of itself, read into what is drawn', (t) => {
  const about = describes(JSON.stringify(PUZZLE), 'tile-puzzle')
  const [signIn, hints, reset, video] = about.commands
  t.equal(about.name, 'tile puzzle')
  t.equal(asks(signIn, {}), null)
  t.equal(labelOf(hints, { hints: false }), 'show hints')
  t.equal(labelOf(hints, { hints: true }), 'hide hints')
  t.deepStrictEqual(argsOf(hints, { hints: true }), { on: false })
  t.equal(asks(reset, { playing: true }), 'they lose their progress.')
  t.equal(asks(reset, { playing: false }), null)
  t.equal(video.label, 'play video', 'no label: its name, in words')
  t.equal(asks(video, {}), '', "doesn't say, so it asks")
  t.deepStrictEqual([...about.events.keys()], ['reset'], 'only what it has words for')
  t.deepStrictEqual(
    shows(about, {
      playing: true,
      moves: 86,
      secret: 'x',
      download: { received: 1, total: 4 },
      other: 1
    }),
    [{ words: 'playing' }, { words: '86 moves' }, { label: 'new picture', progress: 0.25 }]
  )
})

test('a description out of shape shows what it can', (t) => {
  t.deepStrictEqual(describes('nonsense', 'boxOne').name, 'box one')
  const about = describes(
    JSON.stringify({
      label: 7,
      commands: [null, 'x', { name: '' }, { name: 'go', args: 'no', ask: 1, labels: null }],
      events: { reset: true },
      state: [{ name: 'on', display: {} }]
    }),
    'box'
  )
  t.deepStrictEqual(
    about.commands.map((c) => [c.name, c.args, c.ask]),
    [['go', [], '']]
  )
  t.deepStrictEqual(shows(about, { on: { deep: true } }), [])
})

test('a room says who is in it and how it stands; a tap runs once', async (t) => {
  const { fleets, key, thing, at, asked, say, puzzle, needs } = await room(t)
  at.state = { playing: true, moves: 3 }
  const happened: unknown[] = []
  fleets.on('happened', ((...e: unknown[]) => happened.push(e.slice(2))) as never)
  t.deepStrictEqual(needs, [], 'no room, no network')

  fleets.use([key])
  await until(() => fleets.things(key)[0]?.state.moves === 3)
  t.equal(needs.at(-1), 'need')
  t.equal(fleets.role(key), 'user')
  t.ok(fleets.run(key, thing, 'showHints', { on: true }))
  t.notOk(fleets.run(key, thing, 'showHints', { on: true }), 'not twice while it runs')
  await until(() => fleets.things(key)[0].runs.get('showHints')?.state === 'done')
  t.deepStrictEqual(asked, [['showHints', { on: true }]])

  say('event', { key: puzzle, name: 'moved', payload: '{}', ts: 0 })
  say('event', { key: puzzle, name: 'reset', payload: '{}', ts: 0 })
  await until(() => happened.length > 0)
  t.deepStrictEqual(happened, [['reset for the next team', true]])

  fleets.use([])
  t.equal(needs.at(-1), 'done', 'none left, and the network is let go')
})

test('no answer says it may have run, and is never run again by itself', async (t) => {
  const { fleets, key, thing, at, asked } = await room(t, { timeout: 100 })
  at.answers = false
  fleets.use([key])
  await until(() => fleets.things(key).length === 1)
  fleets.run(key, thing, 'reset', {})
  await until(() => fleets.things(key)[0].runs.get('reset')?.state === 'unknown')
  t.equal(fleets.things(key)[0].runs.get('reset')!.why, 'no answer. it may have run.')
  t.equal(asked.length, 1)
})

test('cut off, nothing old is shown or run, and it comes back as the same person', async (t) => {
  const { fleets, key, thing, at, said, conns, asked } = await room(t)
  at.answers = false
  at.state = { playing: true }
  fleets.use([key])
  await until(() => fleets.things(key)[0]?.state.playing === true)
  fleets.run(key, thing, 'reset', {})
  await until(() => asked.length === 1)
  let gone: unknown = null
  fleets.on('change', () => {
    if (fleets.role(key) !== null || gone !== null) return
    const [now] = fleets.things(key)
    gone = [
      now.online,
      now.state,
      now.runs.get('reset')!.state,
      fleets.run(key, thing, 'reset', {})
    ]
  })
  conns[0].destroy()
  await until(() => gone !== null)
  t.deepStrictEqual(gone, [false, {}, 'unknown', false])

  await until(() => fleets.role(key) === 'user')
  t.equal(asked.length, 1, 'not run again')
  t.equal(said.length, 2)
  t.equal(said[0], said[1])
  t.equal(said[0], fleets.identity)
})

test('until let in, it only looks; what no admin approved is not shown', async (t) => {
  const { fleets, key, thing, at, say, describe, asked } = await room(t)
  at.role = 'pending'
  fleets.use([key])
  await until(() => fleets.things(key).length === 1)
  t.notOk(fleets.run(key, thing, 'signIn', {}))
  say('hello', { role: 'user' })
  await until(() => fleets.role(key) === 'user')
  t.ok(fleets.run(key, thing, 'signIn', {}))
  await until(() => asked.length === 1)
  say('subsystem', describe({ adopted: false }))
  await until(() => fleets.things(key).length === 0)
  t.notOk(fleets.run(key, thing, 'signIn', {}))
})

test('off screen it lets go, and comes back', async (t) => {
  const { fleets, key, needs } = await room(t)
  fleets.use([key])
  await until(() => fleets.role(key) === 'user')
  fleets.onScreen(false)
  t.equal(fleets.role(key), null)
  t.equal(needs.at(-1), 'done')
  fleets.onScreen(true)
  await until(() => fleets.role(key) === 'user')
  t.equal(needs.at(-1), 'need')
})

test('its words are kept, so it is known as the same after a restart', async (t) => {
  const { fleets, key, said } = await room(t)
  fleets.use([key])
  await until(() => fleets.role(key) === 'user')
  const again = new Fleets((fleets as any)._net, fleets.toJSON()!.words, { waits: [50] })
  t.teardown(() => again.close())
  again.use([key])
  await until(() => said.length === 2)
  t.equal(said[0], said[1])
})

test('a room added by its key: its controls, what asks first, and the line on reset', async (t) => {
  const { fleets, key, at, asked, say, puzzle } = await room(t)
  at.state = { playing: true, moves: 86, hints: false }
  const messenger = new Messenger()
  const ui = new Ui(messenger, {} as never, { compact: true })
  ui.setFleets(fleets)
  const sync = () => fleets.use(ui.roomContacts().map((c) => c.fleet!))
  messenger.on('contacts', sync)
  const window = new Window(380, 800)
  window.content(ui.root)
  window.show()
  t.teardown(() => window.hide())
  const shown = () => texts(ui._screenFor(ui.page).root)

  ui.open('machines')
  ui._machines._link.value = key
  ui._machines._paste()
  t.ok(shown().includes('// control this room?'))
  ui._machines._name.value = 'the lab'
  await press(ui, 'add')
  t.equal(ui.page, 'thread')
  const contact = messenger.contacts.get('fleet:' + key)!
  await until(() => fleets.things(key).length === 1)
  t.equal(ui._thread._composer.root.style.display, 'none', 'nobody there to write to')

  await press(ui, 'controls')
  await until(() => shown().includes('playing · 86 moves'))
  t.ok(shown().includes('play video ›'))
  await press(ui, 'show hints')
  await until(() => asked.length === 1)
  t.deepStrictEqual(asked[0], ['showHints', { on: true }], 'no asking')

  await press(ui, 'reset')
  t.ok(shown().includes('they lose their progress.'))
  t.ok(ui.goBack() && ui.page === 'controls', 'back only closes the question')
  t.equal(asked.length, 1)
  await press(ui, 'play video ›')
  await press(ui, 'play video')
  t.ok(shown().includes('link is empty.'))
  ui._controls._asked!.fields[0].input.value = 'https://example.org/a.mp4'
  await press(ui, 'play video')
  await until(() => asked.length === 2)
  t.deepStrictEqual(asked[1], ['playVideo', { link: 'https://example.org/a.mp4' }])

  fleets.on('happened', ((_k: string, _t: unknown, label: string, change: boolean) =>
    messenger.happened(contact, label, { change })) as never)
  say('event', { key: puzzle, name: 'reset', payload: '{}', ts: 0 })
  await until(() => messenger.thread(contact).at(-1)?.change === true)
  t.deepStrictEqual(
    messenger.thread(contact).map((m) => m.text),
    ['you: show hints', 'you: play video', 'reset for the next team']
  )
  ui.goBack()
  await settle()
  t.ok(shown().some((s) => s.startsWith('reset for the next team · ')))
  const kept = new Messenger({ state: JSON.parse(JSON.stringify(messenger)) } as never)
  t.equal(kept.contacts.get(contact.id)!.fleet, key)
  t.equal(messenger.unread(contact), 0)
})
