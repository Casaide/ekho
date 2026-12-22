import tap from 'bare-tap'
import OnlyRelays, { TYPE, hear, say, standing } from '../lib/only-relay.ts'
import Messenger, { isWaiting } from '../lib/messenger.ts'
import { onlyThis } from '../lib/ui/contact.ts'
import Ui from '../lib/ui/index.ts'
import { fresh } from '../lib/setup.ts'
import { portable } from '../lib/restore.ts'
import { FakeNostr, press, texts } from './helpers.ts'

const { test } = tap

const ANA = 'a'.repeat(64)
const BO = 'b'.repeat(64)
const OURS = 'wss://ours.test'
const OTHER = 'wss://other.test'
const PUBLIC = 'wss://public.test'

function person(key: string, relays: string[], state: any = null) {
  const nostr = new FakeNostr()
  const clock = { now: 1_000_000_000 }
  const messenger = new Messenger({ nostr: nostr as never, now: () => clock.now, state })
  const only = new OnlyRelays(messenger, {
    relays: () => relays,
    add: (url) => relays.push(url)
  })
  return { key, relays, nostr, clock, messenger, only }
}

type Person = ReturnType<typeof person>

function save(who: Person, key: string) {
  const contact = who.messenger.contacts.add({ nostr: key, saved: true })
  return () => who.messenger.contacts.get(contact.id)!
}

// Everything each sends the other, over a relay both have on, until neither
// has more to say. Gives what went where.
function talk(a: Person, b: Person): { text: string; relays: string[] }[] {
  const went: { text: string; relays: string[] }[] = []
  for (let i = 0; i < 50; i++) {
    let moved = 0
    for (const [from, to] of [
      [a, b],
      [b, a]
    ]) {
      for (const { out, relays } of from.nostr.sends.splice(0)) {
        moved++
        went.push({ text: out.data === undefined ? out.text : out.data.type, relays })
        const relay = relays.find((url) => to.nostr.up(url))
        if (relay === undefined) continue
        const signed = from.clock.now
        const proof = { kind: 'key', key: from.key }
        const data = out.data === undefined ? {} : { data: out.data }
        const text = out.text
        to.nostr.emit('message', {
          via: 'nostr',
          from: from.key,
          text,
          relay,
          signed,
          proof,
          ...data
        })
      }
    }
    if (moved === 0) return went
    for (const who of [a, b]) who.clock.now += 1000
  }
  throw new Error('never settles')
}

function pair() {
  const ana = person(ANA, [PUBLIC, OURS])
  const bo = person(BO, [PUBLIC])
  const bos = save(ana, BO)
  const anas = save(bo, ANA)
  ana.nostr.turn(PUBLIC, OURS)
  bo.nostr.turn(PUBLIC)
  return { ana, bo, bos, anas }
}

function agree() {
  const all = pair()
  all.ana.messenger.setOnlyRelay(all.bos(), OURS)
  talk(all.ana, all.bo)
  all.bo.messenger.setOnlyRelay(all.anas(), OURS)
  all.bo.nostr.turn(PUBLIC, OURS)
  talk(all.ana, all.bo)
  return all
}

test('what is said comes through, and nothing wrong does', (t) => {
  const said = { on: true, url: OURS, here: false, at: 5, seen: 3 }
  t.deepStrictEqual(hear(say(said), 10), said)
  const off = { on: false, url: null, here: false, at: 5, seen: 3 }
  t.deepStrictEqual(hear(say(off), 10), off)
  t.equal(hear(say({ ...said, url: 'ws://plain.test' }), 10), null, 'not a secure one')
  t.equal(hear(say({ ...said, url: null }), 10), null)
  t.equal(hear(say({ ...off, url: OURS }), 10), null)
  t.equal(hear(say({ ...said, at: 2 ** 40 }), 10), null, 'the future')
  t.equal(hear('null', 10), null)
  t.equal(hear('x'.repeat(2000), 10), null)
})

test('every relay is used until both said yes and were heard through the one', (t) => {
  const { ana, bo, bos, anas } = pair()
  ana.messenger.setOnlyRelay(bos(), OURS)
  talk(ana, bo)
  t.equal(standing(bos()), 'asked')
  t.equal(standing(anas()), 'asks')
  ana.messenger.send(bos(), 'one')
  t.deepStrictEqual(ana.nostr.sends.pop()!.relays, [PUBLIC, OURS])

  // Yes, but their phone doesn't reach it yet.
  bo.messenger.setOnlyRelay(anas(), OURS)
  t.deepStrictEqual(bo.relays, [PUBLIC, OURS], 'added to their relays')
  talk(ana, bo)
  t.equal(standing(anas()), 'trying')
  t.equal(standing(bos()), 'asked', 'not told by any other relay')
  bo.messenger.send(anas(), 'two')
  t.deepStrictEqual(bo.nostr.sends.pop()!.relays, [PUBLIC])

  bo.nostr.turn(PUBLIC, OURS)
  talk(ana, bo)
  t.equal(standing(bos()), 'only')
  t.equal(standing(anas()), 'only')
  ana.messenger.send(bos(), 'three')
  bo.messenger.send(anas(), 'four')
  const went = talk(ana, bo)
  t.deepStrictEqual(went, [
    { text: 'three', relays: [OURS] },
    { text: 'four', relays: [OURS] }
  ])
})

test('a message waits for the relay, goes by itself in order, and nowhere else', (t) => {
  const { ana, bo, bos } = agree()
  bos().nicks.push('bo')
  ana.nostr.turn(PUBLIC)
  const one = ana.messenger.send(bos(), 'one')
  const two = ana.messenger.send(bos(), 'two')
  t.ok(isWaiting(one) && isWaiting(two))
  t.equal(one.via, 'nostr')
  t.deepStrictEqual(
    ana.nostr.sends.splice(0).flatMap((s) => s.relays),
    []
  )

  ana.nostr.turn(PUBLIC, OURS)
  t.equal(one.state, 'sent')
  t.equal(one.reason, null)
  t.deepStrictEqual(
    talk(ana, bo).map((w) => w.text + ' ' + w.relays),
    ['one ' + OURS, 'two ' + OURS]
  )
})

test('waiting messages are kept through a restart, and so is one cut off', (t) => {
  const { ana, bos } = agree()
  ana.nostr.turn(PUBLIC)
  ana.messenger.send(bos(), 'waiting')
  const cut = ana.messenger.send(bos(), 'cut off')
  cut.reason = null
  const state = JSON.parse(JSON.stringify(ana.messenger.toJSON()))

  const again = person(ANA, [PUBLIC, OURS], state)
  again.nostr.turn(PUBLIC)
  t.equal(again.nostr.sends.length, 0)
  again.nostr.turn(PUBLIC, OURS)
  t.deepStrictEqual(
    again.nostr.sends.map((s) => [s.out.text, ...s.relays]),
    [
      ['waiting', OURS],
      ['cut off', OURS]
    ]
  )
})

test('a relay gone before it answered, or busy, is tried again; a refusal is said', (t) => {
  const { ana, bos } = agree()
  const state = 'sending'
  const send = ana.nostr.send.bind(ana.nostr)
  ana.nostr.send = (...args) => ({ ...send(...args), state }) as never
  const tell = (msg: any, reason: string) =>
    ana.messenger.paths.emit('sent', {
      via: 'nostr',
      id: ana.nostr.sends.length,
      state: 'failed',
      reason
    })

  const gone = ana.messenger.send(bos(), 'gone')
  tell(gone, 'RELAY_CLOSED')
  t.ok(isWaiting(gone))
  ana.messenger.sendWaiting()
  t.equal(gone.reason, null, 'sent again')

  tell(gone, 'rate-limited: slow down')
  t.ok(isWaiting(gone))
  ana.messenger.sendWaiting()
  t.ok(isWaiting(gone), 'not at once')
  ana.clock.now += 61_000
  ana.messenger.sendWaiting()
  t.equal(gone.reason, null)

  tell(gone, 'blocked: not you')
  t.equal(gone.state, 'failed')
})

test('one gone unanswered for long says so, for the connection to be checked', (t) => {
  const { ana, bos } = agree()
  const send = ana.nostr.send.bind(ana.nostr)
  ana.nostr.send = (...args) => ({ ...send(...args), state: 'sending' }) as never
  let asked = 0
  ana.only.onunanswered = () => asked++
  ana.messenger.send(bos(), 'hello?')
  ana.only.check()
  t.equal(asked, 0)
  ana.clock.now += 30_000
  ana.only.check()
  t.equal(asked, 1)
})

test('either turning it off ends it for both, and what waited goes by every relay', (t) => {
  const { ana, bo, bos, anas } = agree()
  ana.nostr.turn(PUBLIC)
  const msg = ana.messenger.send(bos(), 'waiting')
  ana.nostr.sends.length = 0
  bo.messenger.setOnlyRelay(anas(), null)
  talk(ana, bo)
  t.equal(standing(bos()), 'off')
  t.equal(standing(anas()), 'off')
  t.equal(msg.state, 'sent')
  t.deepStrictEqual(
    bo.messenger.thread(anas()).map((m) => m.text),
    ['waiting']
  )
  // And again, asked and agreed as the first time.
  ana.nostr.turn(PUBLIC, OURS)
  bo.messenger.setOnlyRelay(anas(), OURS)
  talk(ana, bo)
  t.equal(standing(bos()), 'asks')
  ana.messenger.setOnlyRelay(bos(), OURS)
  talk(ana, bo)
  t.equal(standing(bos()), 'only')
  t.equal(standing(anas()), 'only')
})

test('taking the relay off your list, or them off your contacts, ends it', (t) => {
  const { ana, bo, bos, anas } = agree()
  ana.relays.splice(ana.relays.indexOf(OURS), 1)
  ana.only.settle()
  talk(ana, bo)
  t.equal(standing(bos()), 'off')
  t.equal(standing(anas()), 'off')

  const other = agree()
  other.bo.messenger.save(other.anas(), false)
  talk(other.ana, other.bo)
  t.equal(standing(other.bos()), 'off')
})

test('not now is no, until they ask again', (t) => {
  const { ana, bo, bos, anas } = pair()
  ana.messenger.setOnlyRelay(bos(), OURS)
  talk(ana, bo)
  bo.messenger.setOnlyRelay(anas(), null)
  talk(ana, bo)
  t.equal(standing(anas()), 'off')
  t.equal(standing(bos()), 'asked')
  ana.messenger.setOnlyRelay(bos(), null)
  talk(ana, bo)
  ana.messenger.setOnlyRelay(bos(), OURS)
  talk(ana, bo)
  t.equal(standing(anas()), 'asks')
})

test('two relays wanted: nothing changes until both want the same', (t) => {
  const { ana, bo, bos, anas } = pair()
  bo.relays.push(OTHER)
  ana.messenger.setOnlyRelay(bos(), OURS)
  bo.messenger.setOnlyRelay(anas(), OTHER)
  talk(ana, bo)
  t.equal(standing(bos()), 'asks')
  t.equal(standing(anas()), 'asks')
  bo.messenger.setOnlyRelay(anas(), OURS)
  bo.nostr.turn(PUBLIC, OURS)
  talk(ana, bo)
  t.equal(standing(bos()), 'only')
  t.equal(standing(anas()), 'only')
})

test('they lost it, as from an old backup: seen, and every relay used again', (t) => {
  const { ana, bos } = agree()
  const bo = person(BO, [PUBLIC])
  bo.clock.now = ana.clock.now + 60_000
  const anas = save(bo, ANA)
  bo.nostr.turn(PUBLIC)
  bo.messenger.send(anas(), 'new phone')
  talk(ana, bo)
  t.equal(standing(bos()), 'asked')
  t.equal(standing(anas()), 'asks', 'asked again')
  ana.messenger.send(bos(), 'got it?')
  talk(ana, bo)
  t.ok(bo.messenger.thread(anas()).some((m) => m.text === 'got it?'))
})

test('restored from a backup: every relay until they confirm, and nothing sent twice', (t) => {
  const { ana, bo, anas, bos } = agree()
  ana.nostr.turn(PUBLIC)
  ana.messenger.send(bos(), 'waiting')
  const saved = portable({ messenger: ana.messenger.toJSON() })
  const again = person(ANA, [PUBLIC, OURS], saved.messenger)
  again.clock.now = ana.clock.now + 60_000
  const toBo = () => again.messenger.contacts.byNostr(BO)!
  again.nostr.turn(PUBLIC, OURS)
  t.equal(standing(toBo()), 'trying')
  t.notOk(again.nostr.sends.some((s) => s.out.text === 'waiting'))
  t.equal(again.messenger.thread(toBo())[0].reason, 'INTERRUPTED')
  talk(again, bo)
  t.equal(standing(toBo()), 'only')
  t.equal(standing(anas()), 'only')
})

test('a late copy of theirs by another relay heals by itself', (t) => {
  const { ana, bo, bos, anas } = agree()
  const late = { via: 'nostr', from: BO, text: 'late', relay: PUBLIC }
  ana.nostr.emit('message', { ...late, signed: 5 })
  t.equal(standing(bos()), 'only', 'written before')
  ana.nostr.emit('message', { ...late, signed: bo.clock.now + 60_000 })
  t.equal(standing(bos()), 'trying')
  talk(ana, bo)
  t.equal(standing(bos()), 'only')
  t.equal(standing(anas()), 'only')
})

test('said to be through the relay, but come by another, it does not count', (t) => {
  const { ana, bo, bos } = pair()
  ana.messenger.setOnlyRelay(bos(), OURS)
  talk(ana, bo)
  const body = say({ on: true, url: OURS, here: true, at: 5, seen: 0 })
  const said = { via: 'nostr', from: BO, text: '', data: { type: TYPE, body } }
  ana.nostr.emit('message', { ...said, relay: PUBLIC, signed: 5 })
  t.equal(standing(bos()), 'trying')
  t.deepStrictEqual(ana.nostr.only(BO), null)
})

test('a linked device agrees to nothing, and sends nothing that waits', (t) => {
  const { ana, bos } = agree()
  ana.nostr.turn(PUBLIC)
  const msg = ana.messenger.send(bos(), 'waiting')
  ana.nostr.sends.length = 0
  ana.only.own()
  ana.messenger.dropWaiting()
  ana.nostr.turn(PUBLIC, OURS)
  t.equal(msg.state, 'failed')
  t.equal(standing(bos()), 'off')
  t.equal(ana.nostr.sends.length, 0)
})

test('asked in the chat, with whose relay sees what, and taken with a tap', async (t) => {
  const { ana, bo, bos, anas } = pair()
  ana.messenger.setOnlyRelay(bos(), OURS)
  talk(ana, bo)
  const ui = new Ui(bo.messenger, {} as never, { compact: true })
  ui.select(anas())
  ui.render()
  t.ok(texts(ui.root).includes('ours.test'))
  await press(ui, 'allow')
  t.equal(standing(anas()), 'trying')
  t.notOk(texts(ui.root).includes('allow'))
})

test('offered in their info only for a relay of your own', async (t) => {
  const { ana, bos } = pair()
  const setup = { ...fresh(), relays: [...fresh().relays] }
  const ui = new Ui(ana.messenger, {} as never, { compact: true, setup })
  ui.select(bos())
  ui.open('contact')
  ui.render()
  t.notOk(texts(ui.root).some((line: string) => line.startsWith('use only')))
  setup.relays.push(OURS)
  ui.render()
  await press(ui, 'use only ours.test')
  t.equal(standing(bos()), 'asked')
})

test('how it stands, in words, and a waiting message', (t) => {
  const { ana, bo, bos, anas } = pair()
  const words = (up = true) => onlyThis(bos(), 'bo', OURS, up)
  t.ok(words().includes('bo has to say yes too'))
  ana.messenger.setOnlyRelay(bos(), OURS)
  talk(ana, bo)
  t.ok(words().startsWith('asked. waiting for bo'))
  bo.messenger.setOnlyRelay(anas(), OURS)
  bo.nostr.turn(PUBLIC, OURS)
  talk(ana, bo)
  t.ok(words().startsWith('on for both'))
  t.ok(words(false).includes('send themselves'))

  ana.nostr.turn(PUBLIC)
  ana.messenger.send(bos(), 'later')
  const ui = new Ui(ana.messenger, {} as never, { compact: true })
  ui.select(bos())
  ui.render()
  t.ok(texts(ui.root).includes('waiting for your relay'))
})
