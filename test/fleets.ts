import tap from 'bare-tap'
import native from 'bare-native'
import b4a from 'b4a'
import crypto from 'hypercore-crypto'
import Protomux from 'protomux'
import c from 'compact-encoding'
import createTestnet from 'hyperdht/testnet'
import IdentityKey from 'keet-identity-key'
import Fleets from '../lib/fleets.ts'
import type { Happened } from '../lib/fleets.ts'
import FleetLog, { inShort } from '../lib/fleet-log.ts'
import { PROTOCOL, RECORD, messages } from '../lib/fleet-codec.ts'
import {
  describes,
  asks,
  argsOf,
  labelOf,
  stands,
  stateOf,
  faults,
  firstOf,
  beside,
  reads
} from '../lib/describes.ts'
import Messenger from '../lib/messenger.ts'
import Ui from '../lib/ui/index.ts'
import { portable } from '../lib/restore.ts'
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

const ATTIC = {
  id: 'attic',
  label: 'attic computer',
  commands: [
    { name: 'restart-photos', label: 'restart photos', ask: 'uploads stop.', on: 'photos' },
    { name: 'lights', label: 'lights', on: 7, ask: false }
  ],
  state: [
    { name: 'photos', ok: 'up', busy: ['starting', 'restarting'] },
    { name: 'wifi', ok: ['up', 'idle'] },
    { name: 'door', label: 'door open', ok: false },
    { name: 'floor' },
    { name: 'details', display: 'details' }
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
async function room(t: any, opts: any = {}, record: any[] | null = null) {
  const testnet = await createTestnet(3)
  const keyPair = crypto.keyPair()
  const puzzle = crypto.keyPair().publicKey
  const key = b4a.toString(keyPair.publicKey, 'hex')
  const thing = b4a.toString(puzzle, 'hex')
  const said: string[] = []
  const asked: any[] = []
  const conns: any[] = []
  const follows: any[] = []
  let tell: any = null
  let send: any = null
  const at = {
    epoch: 'one',
    role: 'user',
    answers: true,
    lets: true,
    adopted: true,
    online: true,
    caps: JSON.stringify(PUZZLE),
    state: {} as object | null
  }
  const server = testnet.createNode().createServer((conn: any) => {
    conns.push(conn)
    conn.on('error', () => {})
    const channel = Protomux.from(conn).createChannel({ protocol: PROTOCOL })
    const on: Record<string, (m: any) => void> = {
      attestation({ proof }) {
        const info = IdentityKey.verify(proof, null, { expectedDevice: conn.remotePublicKey })
        said.push(b4a.toString(info.identityPublicKey, 'hex'))
        if (!at.lets) return
        send.hello({ role: at.role })
        send.subsystem(describe())
        if (at.state !== null) send.state({ key: puzzle, state: JSON.stringify(at.state), ts: 0 })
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
    if (record === null) return
    const feed = Protomux.from(conn).createChannel({ protocol: RECORD })
    const type = feed.addMessage({
      encoding: c.string,
      onmessage(json: string) {
        const m = JSON.parse(json)
        follows.push(m)
        const last = record.at(-1)?.seq ?? 0
        tell({ type: 'followed', epoch: at.epoch, last })
        const since = m.epoch === at.epoch && last >= m.since ? m.since : 0
        for (const one of record) if (one.seq > since) tell(one)
      }
    })
    tell = (m: object) => type.send(JSON.stringify(m))
    feed.open()
  })
  const describe = (own = {}) => ({
    key: puzzle,
    adopted: at.adopted,
    online: at.online,
    appId: 'tile-puzzle',
    appVersion: '1',
    caps: at.caps,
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
    follows,
    tell: (m: object) => tell(m),
    say: (name: string, m: any) => send[name](m),
    puzzle
  }
}

test('a backup keeps who we are in a room, and how far we had read', (t) => {
  const fleets = { words: 'some words', places: { ab: { epoch: 'e', since: 4 } } }
  const messenger = new Messenger()
  messenger.addFleet('ab'.repeat(32), 'the workshop')
  const backup = portable(JSON.parse(JSON.stringify({ messenger, fleets })))
  t.deepStrictEqual(backup.fleets, fleets)
  t.equal(
    new Messenger({ state: backup.messenger }).contacts.get('fleet:' + 'ab'.repeat(32))?.fleet,
    'ab'.repeat(32)
  )
})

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
  t.equal(asks(reset, {}), 'they lose their progress.', 'not known: it may matter')
  t.equal(video.label, 'play video', 'no label: its name, in words')
  t.equal(asks(video, {}), '', "doesn't say, so it asks")
  t.deepStrictEqual([...about.events.keys()], ['reset'], 'only what it has words for')
  t.deepStrictEqual(
    stands(about, {
      playing: true,
      moves: 86,
      secret: 'x',
      download: { received: 1, total: 4 },
      other: 1
    }),
    {
      words: ['playing', '86 moves'],
      bars: [{ label: 'new picture', progress: 0.25 }],
      rows: [{ name: 'other', label: 'other', value: '1', is: 'plain' }],
      stats: [],
      details: new Map()
    },
    'and what it never said how to draw'
  )
})

test('what it says is wrong is said first, by name, and a command stands with what it is for', (t) => {
  const about = describes(JSON.stringify(ATTIC), 'attic')
  t.deepStrictEqual(
    about.commands.map((c) => c.on),
    ['photos', null]
  )
  const all = (state: object) => stands(about, state as Record<string, unknown>)
  const now = (state: object) => all(state).rows
  const wrong = (state: object) => faults(all(state), 0)
  const well = { photos: 'up', wifi: 'up', door: false, floor: '2nd' }
  t.deepStrictEqual(
    now(well).map((r) => [r.label, r.value, r.is]),
    [
      ['photos', 'up', 'ok'],
      ['wifi', 'up', 'ok'],
      ['door open', 'no', 'ok'],
      ['floor', '2nd', 'plain']
    ]
  )
  t.deepStrictEqual(wrong(well), [], 'and nothing of its own where there is nothing')
  t.deepStrictEqual(wrong({ ...well, photos: 'restarting', wifi: 'failed' }), ['wifi: failed'])
  t.deepStrictEqual(wrong({ photos: 'up', door: true }), ['door open: yes'])
  t.deepStrictEqual(wrong({}), [], 'not known is no fault')
  const never = describes(
    JSON.stringify({ state: [{ name: 'floor' }, { name: 'b', ok: [] }] }),
    'x'
  )
  t.deepStrictEqual(faults(stands(never, { floor: '2nd', b: 'x' }), 0), [])
  t.equal(firstOf(['a', 'b', 'c'], 3), 'a · b · c')
  t.equal(firstOf(['a', 'b', 'c'], 1), 'a · and 2 more')

  const [photos] = now(well)
  t.equal(beside('restart photos', photos), 'restart')
  t.equal(beside('photos: on', photos), 'photos: on')
  t.equal(beside('photos', photos), 'photos')
  t.equal(beside('new telephotos', photos), 'new telephotos')
})

test('what it measures reads in plain words, and says when it is worth looking at', (t) => {
  const now = 1_700_000_000_000
  const at = now / 1000
  const about = describes(
    JSON.stringify({
      state: [
        { name: 'photos', ok: 'up' },
        { name: 's', display: 'stats' },
        { name: 'd', display: 'details' }
      ]
    }),
    'attic'
  )
  const stats = [
    { label: 'temperature', value: 48.5, unit: '°C', high: 75 },
    { label: 'memory', value: 1.3e9, unit: 'bytes', of: 4e9 },
    { label: 'swap', value: 5e6, unit: 'bytes', of: 1e9 },
    { label: 'load', value: 12, unit: '%' },
    { label: 'started', value: at - 3 * 86_400, unit: 'since' },
    { label: 'why', value: 'a power cut' },
    { label: 'nothing' },
    null,
    { label: 'one too many', value: 1 }
  ]
  const d = { photos: [{ label: 'started', value: at - 3600, unit: 'since' }], gone: 7 }
  const read = (s: object) => stands(about, stateOf(JSON.stringify({ photos: 'up', s, d })))
  const all = read(stats)
  t.deepStrictEqual(
    all.stats.map((r) => reads(r, now)),
    ['48.5 °C', '1.3 of 4 GB', '5 MB of 1 GB', '12%', '3 days ago', 'a power cut']
  )
  t.deepStrictEqual([...all.details.keys()], ['photos'])
  t.equal(reads(all.details.get('photos')![0], now), '1 hour ago')
  t.equal(all.rows.length, 1, 'neither is a line of its own')
  t.deepStrictEqual(faults(all, now), [])
  const hot = read([{ label: 'temperature', value: 75, unit: '°C', high: 75 }])
  t.deepStrictEqual(faults(hot, now), ['temperature: 75 °C'])
  t.deepStrictEqual(read({ odd: true }).stats, [])
  const odd = [
    { label: 'a', value: 48.312000000000005, unit: '°C' },
    { label: 'b', value: at * 1000, unit: 'since' },
    { label: 'c', value: 0, unit: 'since' },
    { label: 'd', value: -5e9, unit: 'bytes' }
  ]
  t.deepStrictEqual(
    read(odd).stats.map((r) => reads(r, now)),
    ['48.31 °C'],
    'nor what cannot be'
  )
})

test('only what can be drawn is kept of how it stands', (t) => {
  const deep = '['.repeat(20_000) + ']'.repeat(20_000)
  const state = stateOf(
    `{"deep":${deep},"on":true,"n":2,"__proto__":{"received":1,"total":2},"d":{"received":1,"total":4,"x":1},"none":null}`
  )
  t.deepStrictEqual(Object.keys(state), ['deep', 'on', 'n', '__proto__', 'd'])
  t.deepStrictEqual(state.deep, [])
  t.deepStrictEqual(state.d, { received: 1, total: 4 })
  t.ok(JSON.stringify(state).length < 200)
  const many = Object.fromEntries(Array.from({ length: 500 }, (_, i) => ['f' + i, i]))
  t.equal(Object.keys(stateOf(JSON.stringify(many))).length, 80)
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
  t.deepStrictEqual(stands(about, { on: { deep: true } }).rows, [])
  const huge = JSON.stringify({ label: 'big', state: 'x'.repeat(100_000) })
  t.equal(describes(huge, 'box').name, 'box', 'too long to be one: not read')
})

test('a room says who is in it and how it stands; a tap runs once', async (t) => {
  const { fleets, key, thing, at, asked, say, puzzle, needs } = await room(t)
  at.state = { playing: true, moves: 3 }
  const happened: unknown[] = []
  fleets.on('happened', ((...e: unknown[]) => happened.push(e[1])) as never)
  t.deepStrictEqual(needs, [], 'no room, no network')

  fleets.use([key])
  await until(() => fleets.things(key)[0]?.state.moves === 3)
  t.equal(needs.at(-1), 'need')
  t.equal(fleets.role(key), 'user')
  t.ok(fleets.run(key, thing, 'showHints', { on: true }))
  t.notOk(fleets.run(key, thing, 'showHints', { on: true }), 'not twice while it runs')
  await until(() => fleets.things(key)[0].runs.get('showHints')?.state === 'done')
  t.deepStrictEqual(asked, [['showHints', { on: true }]])
  t.deepStrictEqual(happened.splice(0), [{ text: 'you: show hints', change: false, at: null }])

  say('event', { key: puzzle, name: 'moved', payload: '{}', ts: 0 })
  say('event', { key: puzzle, name: 'reset', payload: '{}', ts: 0 })
  await until(() => happened.length > 0)
  t.deepStrictEqual(happened, [{ text: 'reset for the next team', change: true, at: null }])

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

test('cut off, nothing is run, and it comes back as the same person', async (t) => {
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
    gone = [now.old, now.runs.get('reset')!.state, fleets.run(key, thing, 'reset', {})]
  })
  conns[0].destroy()
  await until(() => gone !== null)
  t.deepStrictEqual(gone, ['all', 'unknown', false])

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

test('what was missed comes once, with who did it', async (t) => {
  const record: any[] = []
  const r = await room(t, {}, record)
  const { fleets, key, thing, conns, follows, at } = r
  const happened: Happened[] = []
  fleets.on('happened', ((_k: string, what: Happened) => happened.push(what)) as never)
  const add = (seq: number, kind: string, name: string, by: unknown, payload: unknown = null) => {
    const who = kind === 'run' ? { by } : { by: null, during: { name, by } }
    record.push({ type: 'happened', seq, key: thing, kind, name, payload, ts: 1000 + seq, ...who })
  }
  const ana = { key: 'aa'.repeat(32), name: 'Ana' }
  add(3, 'event', 'reset', ana)
  add(4, 'run', 'reset', ana, { ok: true })
  add(5, 'run', 'showHints', { key: null, name: null }, { ok: true })
  add(6, 'run', 'gone', ana, { ok: true })
  fleets.use([key])
  await until(() => happened.length === 2)
  t.deepStrictEqual(happened, [
    { text: 'reset for the next team · Ana', change: true, at: 1_003_000 },
    { text: 'its console: show hints', change: false, at: 1_005_000 }
  ])

  // Cut off, and something happened meanwhile: only that.
  add(7, 'run', 'playVideo', { key: fleets.identity, name: null }, { ok: null })
  conns[0].destroy()
  await until(() => happened.length === 3)
  t.equal(happened[2].text, 'you: play video · no answer')
  t.deepStrictEqual(follows.at(-1), { type: 'follow', epoch: 'one', since: 6 })

  // Another record: read from its start.
  at.epoch = 'two'
  record.splice(0)
  add(1, 'run', 'signIn', { key: 'bb'.repeat(32), name: null }, { ok: false })
  conns[1].destroy()
  await until(() => happened.length === 4)
  t.equal(happened[3].text, "bbbbbbbbbbbb: sign in · didn't run")
  t.deepStrictEqual(fleets.toJSON()!.places, { [key]: { epoch: 'two', since: 1 } })

  // No longer let in: nothing of it stays.
  r.say('hello', { role: 'pending' })
  await until(() => fleets.role(key) === 'pending')
  t.equal(fleets.things(key).length, 0)
})

test('what was missed of a thing not described yet waits until it is', async (t) => {
  const record: any[] = []
  const { fleets, key, thing, say, describe, conns, follows, tell } = await room(t, {}, record)
  const other = 'cd'.repeat(32)
  const line = (seq: number, of = thing) => ({
    type: 'happened',
    seq,
    key: of,
    kind: 'run',
    name: 'signIn',
    payload: { ok: true },
    ts: seq,
    by: { key: null, name: 'Ana' + seq }
  })
  const happened: string[] = []
  fleets.on('happened', ((_k: string, { text }: Happened) => happened.push(text)) as never)
  record.push(line(1), line(2, other), line(3))
  fleets.use([key])
  await until(() => happened.length === 2)
  t.deepStrictEqual(fleets.toJSON()!.places[key], {
    epoch: 'one',
    since: 3,
    missing: { [other]: 2 }
  })

  // Cut off before it said what it is: asked for again, and what was said
  // isn't said twice.
  conns[0].destroy()
  await until(() => follows.length === 2)
  t.equal(follows[1].since, 1)
  await until(() => fleets.things(key)[0].online)
  tell(line(4, other))
  await until(() => fleets.toJSON()!.places[key].since === 4)
  t.equal(happened.length, 2)
  say('subsystem', describe({ key: b4a.from(other, 'hex'), caps: '{}' }))
  await until(() => fleets.things(key).length === 2)
  t.equal(happened.length, 2)
  say('subsystem', describe({ key: b4a.from(other, 'hex') }))
  await until(() => happened.length === 4)
  t.deepStrictEqual(
    happened,
    [1, 3, 2, 4].map((n) => 'Ana' + n + ': sign in')
  )
  t.deepStrictEqual(fleets.toJSON()!.places[key], { epoch: 'one', since: 4, missing: {} })
})

test('missed before its Master Control started again, it still comes', async (t) => {
  // Each start skips a million numbers.
  const record: any[] = []
  const { fleets, key, thing } = await room(t, {}, record)
  const add = (seq: number) => {
    const run = { type: 'happened', seq, key: thing, kind: 'run', name: 'signIn', ts: seq }
    record.push({ ...run, payload: { ok: true }, by: { key: null, name: 'n' + seq } })
  }
  for (let seq = 1; seq <= 400; seq++) add(seq)
  add(1_000_400)
  const happened: string[] = []
  fleets.on('happened', ((_k: string, { text }: Happened) => happened.push(text)) as never)
  fleets.use([key])
  await until(() => fleets.toJSON()?.places[key]?.since === 1_000_400)
  t.equal(happened.length, 401, 'all at once')
  t.equal(happened[0], 'n1: sign in')
})

test('what an event carries never costs its line, and one cut off says when it began', async (t) => {
  const record: any[] = []
  const { fleets, key, thing } = await room(t, {}, record)
  const line = { type: 'happened', key: thing, kind: 'event', name: 'reset', by: null }
  record.push({ ...line, seq: 1, ts: 100, payload: { board: 'x'.repeat(100_000) } })
  const run = { ...line, kind: 'run', name: 'signIn', by: { key: null, name: 'Ana' } }
  record.push({ ...run, seq: 2, ts: 500, began: 200, payload: { ok: null } })
  const happened: Happened[] = []
  fleets.on('happened', ((_k: string, what: Happened) => happened.push(what)) as never)
  fleets.use([key])
  await until(() => happened.length === 2)
  t.deepStrictEqual(happened, [
    { text: 'reset for the next team', change: true, at: 100_000 },
    { text: 'Ana: sign in · no answer', change: false, at: 200_000 }
  ])
})

test('a record without end is cut short', async (t) => {
  const record: any[] = []
  const { fleets, key, thing } = await room(t, {}, record)
  for (let seq = 1; seq <= 1500; seq++) {
    record.push({ type: 'happened', seq, key: thing, kind: 'run', name: 'signIn', ts: seq })
  }
  record.push({ type: 'happened', seq: 1501, key: 'x'.repeat(9000), kind: 'run', name: 'signIn' })
  record.push({ type: 'happened', seq: 1502, key: thing, kind: 'run', name: 'moved', ts: 1 })
  let count = 0
  fleets.on('happened', () => count++)
  fleets.use([key])
  await until(() => fleets.toJSON()?.places[key]?.since === 1502)
  t.equal(count, 1030)
  t.notOk(JSON.stringify(fleets).includes('xx'), 'what is no key is not kept')
})

test('back on, what a thing said before it went off is not shown as now', async (t) => {
  const { fleets, key, at, say, puzzle, describe } = await room(t)
  at.state = { playing: true }
  fleets.use([key])
  await until(() => fleets.things(key)[0]?.state.playing === true)
  // Its Master Control tells what it knew of one that's off too.
  say('subsystem', describe({ online: false }))
  say('state', { key: puzzle, state: '{"playing":true}', ts: 0 })
  say('subsystem', describe({ caps: JSON.stringify({ ...PUZZLE, label: 'back' }) }))
  await until(() => fleets.things(key)[0].about.name === 'back')
  t.ok(fleets.things(key)[0].online)
  t.deepStrictEqual(fleets.things(key)[0].state, {})
})

test('things nobody approved take no room from those that are', async (t) => {
  const { fleets, key, say, describe } = await room(t)
  fleets.use([key])
  await until(() => fleets.things(key).length === 1)
  for (let i = 0; i < 150; i++) {
    say('subsystem', describe({ key: b4a.alloc(32, i), adopted: false }))
  }
  say('subsystem', describe({ key: b4a.alloc(32, 200) }))
  await until(() => fleets.things(key).length === 2)
})

test('one that stops talking but stays connected is let go of', async (t) => {
  const { fleets, key, said, conns } = await room(t)
  fleets.use([key])
  await until(() => fleets.role(key) === 'user')
  for (const channel of Protomux.from(conns[0])) channel.close()
  await until(() => said.length === 2)
  await until(() => fleets.role(key) === 'user')
})

test('one that never stops saying things is cut short', async (t) => {
  const { fleets, key, say, puzzle } = await room(t)
  let count = 0
  fleets.on('happened', () => count++)
  fleets.use([key])
  await until(() => fleets.things(key).length === 1)
  for (let i = 0; i < 100; i++) say('event', { key: puzzle, name: 'reset', payload: '{}', ts: 0 })
  say('state', { key: puzzle, state: '{"moves":9}', ts: 0 })
  await until(() => fleets.things(key)[0].state.moves === 9)
  t.equal(count, 30)
})

test('words that are not any say so, and break nothing else', async (t) => {
  const { fleets: working, key } = await room(t)
  const fleets = new Fleets((working as any)._net, { words: 'not the words' })
  t.teardown(() => fleets.close())
  const warned: Error[] = []
  fleets.on('warning', ((err: Error) => warned.push(err)) as never)
  fleets.use([key])
  await until(() => warned.length > 0)
  t.equal(typeof fleets.error, 'string')
  t.equal(fleets.role(key), null)
  t.equal(fleets.toJSON()!.words, 'not the words', 'kept, as they may be mended')

  fleets.use([])
  t.equal(fleets.error, null)
  fleets.use([key])
  await until(() => fleets.role(key) === 'user')
  t.ok(fleets.toJSON()!.words !== 'not the words', 'with no room left, the next makes new ones')
})

test('what was last known stays as it is while it connects again', async (t) => {
  const { fleets, key, thing, at, say, puzzle, describe } = await room(t)
  const messenger = new Messenger()
  const ui = new Ui(messenger, {} as never, { compact: true })
  ui.setFleets(fleets)
  const contact = messenger.addFleet(key, 'the lab')
  t.equal(ui.reachLine(contact), 'not connected')
  fleets.use([key])
  t.equal(ui.reachLine(contact), 'connecting')
  at.state = { photos: 'stopped' }
  at.caps = JSON.stringify(ATTIC)
  await until(() => fleets.things(key)[0]?.state.photos === 'stopped')

  // Every look at it from here on, as ekho leaves the screen and comes back.
  const seen = new Set<string>()
  const look = () => {
    const [{ online, state }] = fleets.things(key)
    seen.add([online, state.photos, ui.reachLine(contact), ui.isOnline(contact)].join())
  }
  fleets.on('change', look)
  fleets.onScreen(false)
  look()
  fleets.onScreen(true)
  look()
  t.notOk(fleets.run(key, thing, 'restart-photos', {}), 'nothing is run by it')
  await until(() => fleets.role(key) === 'user' && fleets.things(key)[0].old === null)
  look()
  t.deepStrictEqual([...seen], ['true,stopped,photos: stopped,true'])

  // Nor with it off, with nothing there, or waiting to be let in.
  const same = async (told: () => boolean) => {
    const before = [ui.reachLine(contact), ui.isOnline(contact)].join()
    const lines = new Set<string>()
    const glance = () => lines.add([ui.reachLine(contact), ui.isOnline(contact)].join())
    fleets.removeListener('change', look)
    fleets.on('change', glance)
    fleets.onScreen(false)
    glance()
    fleets.onScreen(true)
    glance()
    await until(() => fleets.role(key) !== null && told())
    glance()
    fleets.removeListener('change', glance)
    t.deepStrictEqual([...lines], [before])
  }
  at.online = false
  say('subsystem', describe())
  await until(() => !fleets.things(key)[0].online)
  t.equal(ui.reachLine(contact), 'attic computer is off')
  ui.setLook('calm')
  ui.showInfo(contact)
  t.ok(
    texts(ui.root).some((line) => line.startsWith('attic computer is off · in your contacts')),
    'the name it gave itself, as it is'
  )
  ui.setLook('signal')
  await same(() => fleets.things(key)[0].old === null)
  at.adopted = false
  say('subsystem', describe())
  await until(() => fleets.things(key).length === 0)
  t.equal(ui.reachLine(contact), 'connected')
  await same(() => true)
  at.role = 'pending'
  say('hello', { role: 'pending' })
  await until(() => fleets.role(key) === 'pending')
  await same(() => true)
})

test('what nobody says again is not known any more', async (t) => {
  const { fleets, key, at, conns } = await room(t, { remember: 3_000, settle: 500 })
  at.state = { playing: true }
  fleets.use([key])
  await until(() => fleets.things(key)[0]?.state.playing === true)
  // Back, its Master Control says who's there but not how it is.
  at.state = null
  conns[0].destroy()
  await until(() => fleets.role(key) === null)
  await until(() => fleets.role(key) === 'user')
  t.equal(fleets.things(key)[0].state.playing, true)
  await until(() => fleets.things(key)[0].old === null)
  t.ok(fleets.things(key)[0].online)
  t.deepStrictEqual(fleets.things(key)[0].state, {})

  // Nothing answers any more.
  at.lets = false
  conns.at(-1).destroy()
  t.ok(fleets.things(key)[0].online)
  await until(() => !fleets.things(key)[0].online)
  t.equal(fleets.role(key), null)
  t.notOk(fleets.connecting(key))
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
  const again = new Fleets((fleets as any)._net, fleets.toJSON(), { waits: [50] })
  t.teardown(() => again.close())
  again.use([key])
  await until(() => said.length === 2)
  t.equal(said[0], said[1])
})

test('a room says what is wrong in it, and restarts it where it stands', async (t) => {
  const { fleets, key, asked, say, puzzle, describe, at } = await room(t)
  at.state = { photos: 'up', wifi: 'up', door: false }
  const messenger = new Messenger()
  const ui = new Ui(messenger, {} as never, { compact: true })
  ui.setFleets(fleets)
  const contact = messenger.addFleet(key, 'the lab')
  fleets.use([key])
  const window = new Window(380, 800)
  window.content(ui.root)
  window.show()
  t.teardown(() => window.hide())
  await until(() => fleets.role(key) === 'user')
  say('subsystem', describe({ caps: JSON.stringify(ATTIC) }))
  await until(() => fleets.things(key)[0]?.about.name === 'attic computer')
  ui.select(contact)
  t.equal(ui.reachLine(contact), 'connected')
  const shown = () => texts(ui._screenFor(ui.page).root)
  await settle()
  const order = ['lights', 'photos', 'wifi'].map((s) => shown().findIndex((l) => l.startsWith(s)))
  t.ok(order[0] > -1 && order[0] < order[1] && order[1] < order[2], 'what it can do comes first')
  t.notOk(
    shown().some((s) => s.startsWith('restart photos')),
    'its row says which'
  )

  const state = { photos: 'stopped', wifi: 'up', door: false }
  say('state', { key: puzzle, state: JSON.stringify(state), ts: 0 })
  await until(() => fleets.things(key)[0].state.photos === 'stopped')
  t.equal(ui.reachLine(contact), 'photos: stopped')
  await until(() => shown().includes('photos: stopped'))
  await press(ui, 'restart')
  t.ok(shown().includes('attic computer: restart photos?'), 'asked in full')
  fleets.onScreen(false)
  await press(ui, 'restart photos')
  t.ok(shown().includes("not sent: it can't be reached just now."))
  at.state = state
  at.caps = JSON.stringify(ATTIC)
  fleets.onScreen(true)
  await until(() => fleets.role(key) === 'user' && fleets.things(key)[0].old === null)
  await press(ui, 'restart photos')
  await until(() => asked.length === 1)
  t.equal(asked[0][0], 'restart-photos')

  // The first of what's known of it is under its name, the rest at a tap.
  const known = (label: string, value: string) => ({ label, value })
  const details = {
    photos: [known('exit code', '1'), known('memory', 'none'), known('tried', '3 times')],
    wifi: [known('channel', '6')]
  }
  say('state', { key: puzzle, state: JSON.stringify({ ...state, details }), ts: 0 })
  await until(() => shown().includes('exit code 1 · memory none'))
  t.ok(shown().includes('channel 6'))
  t.notOk(shown().includes('tried'))
  await press(ui, 'photos ›')
  t.ok(shown().includes('tried') && shown().includes('3 times'))
  await press(ui, 'photos')
  t.notOk(shown().includes('tried'))

  say('state', { key: puzzle, state: JSON.stringify({ ...state, wifi: 'failed' }), ts: 0 })
  await until(() => fleets.things(key)[0].state.wifi === 'failed')
  t.equal(ui.reachLine(contact), 'photos: stopped +1')
  // Several on their way are no fault.
  const busy = { photos: 'starting', wifi: 'up' }
  say('state', { key: puzzle, state: JSON.stringify(busy), ts: 0 })
  await until(() => fleets.things(key)[0].state.photos === 'starting')
  t.equal(ui.reachLine(contact), 'connected')
  say('subsystem', describe({ caps: JSON.stringify(ATTIC), online: false }))
  await until(() => !fleets.things(key)[0].online)
  t.equal(ui.reachLine(contact), 'attic computer is off')
})

test('a press shows at once, and only what changed is drawn anew', async (t) => {
  const { fleets, key, asked, say, puzzle, describe, at } = await room(t)
  at.caps = JSON.stringify(ATTIC)
  at.state = { photos: 'up', wifi: 'up', door: false }
  at.answers = false
  const messenger = new Messenger()
  const ui = new Ui(messenger, {} as never, { compact: true })
  ui.setFleets(fleets)
  const contact = messenger.addFleet(key, 'the lab')
  fleets.use([key])
  const window = new Window(380, 800)
  window.content(ui.root)
  window.show()
  t.teardown(() => window.hide())
  await until(() => fleets.things(key)[0]?.old === null)
  ui.select(contact)
  const { root } = ui._controls as any
  const holding = (words: string, node: any = root): any => {
    if (node.text === words) return node
    for (const child of node.children ?? []) {
      const found = holding(words, child)
      if (found !== null) return found
    }
    return null
  }
  const wifi = holding('wifi')
  const photos = holding('photos')
  const name = holding('attic computer')
  t.ok(wifi !== null && photos !== null)
  // What a tap does, with no redraw of the test's own after it.
  const tap = async (words: string) => {
    let node = holding(words)
    while (!(node.listenerCount('pointerdown') > 0)) node = node.parent
    node.emit('pointerdown', { x: 2, y: 2 })
    node.emit('pointerup', { x: 2, y: 2 })
    await new Promise((resolve) => setTimeout(resolve, 5))
  }

  await tap('restart')
  await tap('restart photos')
  t.ok(holding('restart …'), 'running, asked first')
  await tap('lights')
  t.ok(holding('lights …'), 'running, not asked')
  t.ok(holding('wifi') === wifi, 'the rest of it is as it was')
  t.ok(holding('attic computer') === name)
  t.ok(photos.destroyed, 'the pressed one is drawn anew')

  // What it answers and what changes by it, in a room that never stops saying
  // things.
  await until(() => asked.length === 2)
  for (let i = 0; i < 20; i++) {
    const state = { photos: 'up', wifi: 'up', door: false, floor: 'mopped ' + i }
    say('state', { key: puzzle, state: JSON.stringify(state), ts: 0 })
    await new Promise((resolve) => setTimeout(resolve, 20))
  }
  await until(() => holding('mopped 19') !== null, 400)
  t.ok(holding('wifi') === wifi)
  say('result', { id: 2, ok: true, result: '"ok"' })
  await until(() => holding('lights') !== null, 400)
  t.pass('and its answer soon after')

  // Another place in the list, and gone from it.
  const { state } = ATTIC
  const less = { ...ATTIC, state: state.filter((f) => f.name !== 'photos') }
  say('subsystem', describe({ caps: JSON.stringify(less) }))
  say('state', { key: puzzle, state: JSON.stringify({ wifi: 'up' }), ts: 0 })
  await until(() => holding('photos') === null)
  t.ok(holding('attic computer') && holding('restart photos …'))
})

test('the same machine in two rooms is run in the one looked at, and its log draws again', async (t: any) => {
  const about = describes(JSON.stringify(ATTIC), 'attic')
  const thing = { key: 'c', online: true, described: true, about, old: null, runs: new Map() }
  const day = 86_400_000
  const noon = new Date(2026, 5, 20, 12).getTime()
  // By the room's clock, which may be set back: a day can come twice.
  const at = [noon, noon - day, noon, noon - day, noon - day]
  const log = at.map((at) => ({ text: 'moved', detail: '', failed: false, at }))
  const ran: string[] = []
  const messenger = new Messenger({ now: () => noon })
  const ui = new Ui(messenger, {} as never, { compact: true }) as any
  ui.fleets = {
    error: null,
    identity: null,
    role: () => 'user',
    shown: () => 'user',
    connecting: () => false,
    things: () => [{ ...thing, state: { photos: 'up' } }],
    log: () => log,
    run: (room: string) => ran.push(room) > 0
  }
  const window = new Window(380, 800)
  window.content(ui.root)
  window.show()
  t.teardown(() => window.hide())
  const rooms = ['a', 'b'].map((k) => messenger.addFleet(k.repeat(64), 'room ' + k))
  for (const room of rooms) {
    ui.select(room)
    await press(ui, 'lights')
  }
  t.deepStrictEqual(ran, ['a'.repeat(64), 'b'.repeat(64)])

  await press(ui, 'everything it reported ›')
  log.unshift({ text: 'solved', detail: '', failed: false, at: noon })
  ui.render()
  const shown = texts(ui._controls.root)
  t.ok(shown.includes('solved'))
  t.equal(shown.filter((s) => s === 'moved').length, 5)
})

test('a log has all a thing reported, asked for again after a restart', async (t) => {
  const record: any[] = []
  const now = () => 2_000_000
  const { fleets, key, thing, conns, at, follows, tell, say } = await room(t, { now }, record)
  const add = (seq: number, kind: string, name: string, payload: unknown, by: unknown = null) => {
    const one = { type: 'happened', seq, key: thing, kind, name, payload, ts: 1000 + seq, by }
    record.push(one)
    return one
  }
  const ana = { key: 'aa'.repeat(32), name: 'Ana' }
  add(1, 'event', 'moved', { tile: 4, to: [1, 2] })
  add(2, 'event', 'jammed', 'x'.repeat(500))
  add(3, 'run', 'signIn', { ok: false }, ana)
  const chat: string[] = []
  fleets.on('happened', ((_k: string, { text }: Happened) => chat.push(text)) as never)
  // All of it was in the chat before ekho was closed.
  fleets.places[key] = { epoch: 'one', since: 3 }
  fleets.use([key])
  await until(() => fleets.log(key, thing).length === 3)
  t.deepStrictEqual(follows[0], { type: 'follow', epoch: 'one', since: 0 })
  t.deepStrictEqual(chat, [], 'and is not said there again')
  const [run, jammed, moved] = fleets.log(key, thing)
  t.deepStrictEqual(run, {
    text: "Ana: sign in · didn't run",
    detail: '',
    failed: true,
    at: 1_003_000
  })
  t.equal(jammed.text, 'jammed', 'by its own name where it has no other')
  t.equal(jammed.detail.length, 160)
  t.equal(moved.detail, 'tile 4 · to [1,2]')

  // Connected again, only what's new is asked for, and nothing comes twice.
  conns[0].destroy()
  await until(() => follows.length === 2)
  t.equal(follows[1].since, 3)
  tell(record[2])
  tell(add(4, 'event', 'moved', null))
  await until(() => fleets.log(key, thing).length === 4)
  t.equal(fleets.log(key, thing)[0].detail, '')
  t.equal(fleets.toJSON()!.places[key].since, 4)
  t.notOk(JSON.stringify(fleets).includes('jammed'), 'none of it is saved')

  for (let seq = 5; seq <= 300; seq++) tell(add(seq, 'event', 'moved', { seq }))
  await until(() => fleets.toJSON()!.places[key].since === 300)
  const kept = fleets.log(key, thing)
  t.equal(kept.length, 201, 'the latest events')
  t.equal(kept.at(-1)!.text, "Ana: sign in · didn't run", 'which push out no command')

  // Another record: this one's lines are not its.
  record.splice(0)
  at.epoch = 'two'
  add(1, 'event', 'moved', null)
  conns[1].destroy()
  await until(() => fleets.toJSON()!.places[key].epoch === 'two')
  await until(() => fleets.log(key, thing).length === 1)
  say('hello', { role: 'pending' })
  await until(() => fleets.role(key) === 'pending')
  t.deepStrictEqual(fleets.log(key, thing), [])
})

test('the log of a thing opens at a tap, also where no record is kept', async (t) => {
  const { fleets, key, thing, say, puzzle, at } = await room(t)
  const messenger = new Messenger()
  const ui = new Ui(messenger, {} as never, { compact: true })
  ui.setFleets(fleets)
  const contact = messenger.addFleet(key, 'the lab')
  fleets.use([key])
  const window = new Window(380, 800)
  window.content(ui.root)
  window.show()
  t.teardown(() => window.hide())
  await until(() => fleets.role(key) === 'user' && fleets.things(key).length === 1)
  ui.select(contact)
  const shown = () => texts(ui._screenFor(ui.page).root)
  await press(ui, 'everything it reported ›')
  t.ok(shown().includes('nothing yet.'))
  const event = (n: number) =>
    say('event', { key: puzzle, name: 'moved', payload: JSON.stringify({ n }), ts: 0 })
  event(1)
  await until(() => shown().includes('n 1'))
  t.ok(shown().includes('moved') && messenger.thread(contact).length === 0)
  at.answers = true
  fleets.run(key, thing, 'signIn', {})
  await until(() => shown().includes('you: sign in'))

  for (let n = 2; n <= 40; n++) event(n)
  await until(() => shown().includes('n 40'))
  t.notOk(shown().includes('n 1'))
  await press(ui, 'older')
  t.ok(shown().includes('n 1'))
  t.notOk(shown().includes('n 40'), 'a page at a time')
  await press(ui, 'newer')
  t.ok(shown().includes('n 40'))
  await press(ui, 'older')
  fleets._fleets.get(key)!.log.clear()
  event(41)
  await until(() => shown().includes('n 41'))
  t.notOk(shown().includes('newer'), 'begun anew, it shows from its start')
  await press(ui, 'hide reports')
  t.notOk(shown().includes('n 41'))
})

test('back from a room goes where it was opened from, whatever was over it', async (t) => {
  const { fleets, key } = await room(t)
  const messenger = new Messenger()
  const ui = new Ui(messenger, {} as never, { compact: true })
  const lab = messenger.addFleet(key, 'the lab')
  const lena = messenger.addContact({ name: 'Lena', node: '!a7c3e91f', saved: true })
  ui.select(lab)
  t.equal(ui.page, 'thread', 'nothing to control it by yet')
  ui.setFleets(fleets)
  t.equal(ui.page, 'controls', 'opened as ekho started')
  ui.goBack()
  t.equal(ui.page, 'chats')

  ui.select(lab)
  ui.openLog()
  ui.toggleInfo()
  t.equal(ui.page, 'contact')
  await press(ui, 'open')
  t.equal(ui.page, 'controls')
  ui.goBack()
  t.equal(ui.page, 'chats', 'no room under itself')

  // As from a notification: one in place of the other.
  ui.select(lab)
  ui.openLog()
  ui.select(lena)
  t.equal(ui.page, 'thread')
  ui.select(lab)
  t.equal(ui.page, 'controls')
  ui.goBack()
  t.equal(ui.page, 'chats')

  ui.select(lena)
  ui.showInfo(lab)
  await press(ui, 'open')
  t.equal(ui.page, 'controls')
  ui.goBack()
  t.ok(ui.page === 'thread' && ui.selected!.id === lena.id, 'back to who it was opened over')

  ui.select(lab)
  ui.showInfo(lena)
  ui.select(lena)
  ui.goBack()
  t.ok(ui.page === 'controls' && ui.reading === lab.id, 'and it is what is open')

  ui.setLinking({ ...ui.linking, role: 'linked' })
  ui.render()
  t.equal(ui.page, 'thread', 'a linked device has only its log')
  ui.goBack()
  ui.select(lab)
  t.equal(ui.page, 'thread')
})

test('beside the chats on a desktop, a room and its log swap places', async (t) => {
  const { fleets, key } = await room(t)
  const messenger = new Messenger()
  const ui = new Ui(messenger, {} as never, { compact: false })
  ui.setFleets(fleets)
  const lab = messenger.addFleet(key, 'the lab')
  const window = new Window(1200, 800)
  window.content(ui.root)
  window.show()
  t.teardown(() => window.hide())
  ui.pick(lab)
  await press(ui, 'log')
  t.equal(ui.page, 'thread')
  await press(ui, 'controls')
  t.equal(ui.page, 'controls')
  ui.info = true
  ui.render()
  t.ok(texts(ui._side.root).includes('remove this room'), 'its details beside it')
})

test('nothing an event carries costs it its line, or fills the memory', async (t) => {
  const { fleets, key, thing, say, puzzle, conns } = await room(t)
  const happened: string[] = []
  fleets.on('happened', ((_k: string, { text }: Happened) => happened.push(text)) as never)
  fleets.use([key])
  await until(() => fleets.role(key) === 'user' && fleets.things(key).length === 1)
  const deep = '{"a":{"b":' + '['.repeat(20_000) + ']'.repeat(20_000) + '}}'
  say('event', { key: puzzle, name: 'x'.repeat(100_000), payload: '1', ts: 0 })
  say('event', { key: puzzle, name: 'two\nlines', payload: '"a\\nb"', ts: 0 })
  say('event', { key: puzzle, name: 'reset', payload: deep, ts: 0 })
  await until(() => happened.length === 1)
  const [reset, two, ...rest] = fleets.log(key, thing)
  t.equal(reset.text, 'reset for the next team')
  t.ok(reset.detail.length <= 160)
  t.deepStrictEqual([two.text, two.detail], ['two lines', 'a b'])
  t.equal(rest.length, 0, 'a name without end is none')
  t.equal(conns.length, 1, 'and it stays connected')

  // How deep is too deep differs by engine.
  const round: Record<string, unknown> = {}
  round.round = round
  t.equal(inShort(round), '')
})

test('a log makes room for whoever spoke last', (t) => {
  const log = new FleetLog()
  const entry = { kind: 'event', name: 'moved', detail: '', who: null, ok: null, at: 0 } as const
  for (let i = 0; i < 100; i++) log.add('t' + i, entry)
  log.add('t0', entry)
  log.add('new', entry)
  t.equal(log.of('t0').length, 2)
  t.equal(log.of('t1').length, 0)
  t.equal(log.of('new').length, 1)
})

test('many buttons for one part all fit on a phone', async (t) => {
  const { fleets, key, say, describe } = await room(t)
  const messenger = new Messenger()
  const ui = new Ui(messenger, {} as never, { compact: true })
  ui.setFleets(fleets)
  const contact = messenger.addFleet(key, 'the lab')
  fleets.use([key])
  const window = new Window(360, 800)
  window.content(ui.root)
  window.show()
  t.teardown(() => window.hide())
  await until(() => fleets.things(key).length === 1)
  const names = ['start', 'stop', 'restart', 'open its whole log and clear it', 'back up']
  const commands = names.map((name) => ({ name, on: 'photos' }))
  const caps = JSON.stringify({ commands, state: [{ name: 'photos', ok: 'up' }] })
  say('subsystem', describe({ caps }))
  await until(() => fleets.things(key)[0].about.commands.length === 5)
  ui.select(contact)
  await settle()
  await until(() => names.every((name) => texts(ui._screenFor(ui.page).root).includes(name)))
  // None beside its name, and never more than two in a row.
  const rows: string[][] = []
  const look = (node: any) => {
    const children = [...(node.children ?? [])]
    if (node.style?.flexDirection === 'row') {
      rows.push(children.flatMap(texts).filter((s) => s === 'photos' || names.includes(s)))
    }
    children.forEach(look)
  }
  look(ui._screenFor(ui.page).root)
  t.deepStrictEqual(
    rows.filter((r) => r.length > 0),
    [['photos'], ['start', 'stop'], ['restart'], [names[3]], ['back up']]
  )
})

test('a room with a lot in it opens on its first controls, and the rest follow', async (t) => {
  const { fleets, key, say, describe } = await room(t)
  const messenger = new Messenger()
  const ui = new Ui(messenger, {} as never, { compact: true })
  ui.setFleets(fleets)
  const contact = messenger.addFleet(key, 'the lab')
  fleets.use([key])
  const window = new Window(360, 800)
  window.content(ui.root)
  window.show()
  t.teardown(() => window.hide())
  await until(() => fleets.things(key).length === 1)
  const names = Array.from({ length: 30 }, (_, i) => 'light ' + i)
  say(
    'subsystem',
    describe({ caps: JSON.stringify({ commands: names.map((name) => ({ name })) }) })
  )
  await until(() => fleets.things(key)[0].about.commands.length === 30)
  const shown = () => {
    const all = texts(ui._screenFor(ui.page).root)
    return names.filter((name) => all.includes(name))
  }
  ui.select(contact)
  t.ok(shown().length < 30, 'opened with ' + shown().length)
  await until(() => shown().length === 30)
  t.deepStrictEqual(shown(), names)

  // From a tap, its page comes before any of it: another room's is never seen.
  const other = messenger.addFleet('b'.repeat(64), 'the shed')
  const controls = ui._controls as any
  const covered = () => controls._cover.style.display !== 'none'
  ui.back()
  ui.pick(other)
  t.ok(covered())
  t.ok(texts(controls.root).includes('the shed'))
  await until(() => !covered())
  t.equal(shown().length, 0, 'nothing of the first one')
  ui.back()
  ui.pick(contact)
  t.ok(covered())
  await until(() => !covered())
  await until(() => shown().length === 30)
})

test('a room added by its key: its controls, what asks first, and the line on reset', async (t) => {
  const { fleets, key, thing, at, asked, say, puzzle } = await room(t)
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
  t.equal(ui.page, 'controls', 'a room opens on what it can do')
  const contact = messenger.contacts.get('fleet:' + key)!
  fleets.on('happened', ((_k: string, { text, change }: Happened) =>
    messenger.happened(contact, text, { change })) as never)
  await until(() => fleets.things(key).length === 1)
  await press(ui, 'log')
  t.equal(ui.page, 'thread')
  t.equal(ui._thread._composer.root.style.display, 'none', 'nobody there to write to')

  await press(ui, 'controls')
  await until(() => shown().includes('playing · 86 moves'))
  t.equal(ui.reachLine(contact), 'connected', 'it never says what is well')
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
  await until(() => messenger.thread(contact).length === 2)
  t.deepStrictEqual(asked[1], ['playVideo', { link: 'https://example.org/a.mp4' }])

  say('event', { key: puzzle, name: 'reset', payload: '{}', ts: 0 })
  await until(() => messenger.thread(contact).at(-1)?.change === true)
  t.deepStrictEqual(
    messenger.thread(contact).map((m) => m.text),
    ['you: show hints', 'you: play video', 'reset for the next team']
  )
  await press(ui, 'log')
  t.ok(shown().some((s) => s.startsWith('reset for the next team · ')))
  ui.goBack()
  t.equal(ui.page, 'controls', 'its log is over them')
  const kept = new Messenger({ state: JSON.parse(JSON.stringify(messenger)) } as never)
  t.equal(kept.contacts.get(contact.id)!.fleet, key)
  t.equal(messenger.unread(contact), 0)

  // What didn't happen isn't said to have.
  at.answers = false
  fleets.run(key, thing, 'signIn', {})
  await until(() => asked.length === 3)
  say('event', { key: puzzle, name: 'reset', payload: '{}', ts: 0 })
  say('result', { id: 3, ok: false, result: '"not authorised"' })
  await until(() => messenger.thread(contact).length === 5)
  t.equal(messenger.thread(contact).at(-1)!.text, "you: sign in · didn't run")
  fleets.run(key, thing, 'reset', {})
  await until(() => asked.length === 4)
  say('event', { key: puzzle, name: 'reset', payload: '{}', ts: 0 })
  say('result', { id: 4, ok: true, result: '"ok"' })
  await until(() => fleets.things(key)[0].runs.get('reset')?.state === 'done')
  t.equal(messenger.thread(contact).length, 6, 'said once')
  t.equal(messenger.thread(contact).at(-1)!.text, 'reset for the next team · you')

  ui.showInfo(contact)
  t.notOk(shown().includes('save to contacts'))
  await press(ui, 'remove this room')
  t.equal(messenger.contacts.get(contact.id), null)
  t.equal(messenger.requests().length, 0)
  t.equal(fleets.role(key), null)
})
