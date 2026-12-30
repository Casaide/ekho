import tap from 'bare-tap'
import OnlyRelays, {
  TYPE,
  alone,
  hear,
  ownRelay,
  relaysToUse,
  say,
  standing
} from '../lib/only-relay.ts'
import { onlyRelay } from '../lib/contacts.ts'
import { SUGGESTED_RELAYS } from '../lib/relays.ts'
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

function person(key: string, relays: string[], state: any = null, now = 1_000_000_000) {
  const nostr = new FakeNostr()
  const clock = { now }
  const messenger = new Messenger({ nostr: nostr as never, now: () => clock.now, state })
  nostr.aside = (url) => !relays.includes(url)
  const only = new OnlyRelays(messenger, { relays: () => relays })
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
      for (const { out, relays, copies } of from.nostr.sends.splice(0)) {
        moved++
        went.push({ text: out.data === undefined ? out.text : out.data.type, relays })
        const relay = [...relays, ...copies].find((url) => to.nostr.up(url))
        if (relay === undefined) continue
        const written = (out as any).written ?? from.clock.now
        const id = [from.key, Math.floor(written / 1000), out.text, out.data?.body].join()
        const proof = { kind: 'key', key: from.key }
        const data = out.data === undefined ? {} : { data: out.data }
        const text = out.text
        to.nostr.emit('message', {
          via: 'nostr',
          from: from.key,
          text,
          relay,
          written,
          id,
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
  const said = { on: true, url: OURS, here: false, up: true, at: 5, seen: 3 }
  t.deepStrictEqual(hear(say(said), 10), said)
  const off = { on: false, url: null, here: false, up: false, at: 5, seen: 3 }
  t.deepStrictEqual(hear(say(off), 10), off)
  t.equal(hear(say({ ...said, url: 'ws://plain.test' }), 10), null, 'not a secure one')
  t.equal(hear(say({ ...said, url: null }), 10), null)
  t.equal(hear(say({ ...off, url: OURS }), 10), null)
  t.equal(hear(say({ ...said, at: 2 ** 40 }), 10), null, 'the future')
  t.equal(hear(say({ ...said, url: 'wss://ours.test@evil.test' }), 10), null, 'another host')
  t.equal(hear(say({ ...said, url: 'wss://' + 'a'.repeat(100) + '.test' }), 10), null)
  t.equal(hear('null', 10), null)
  t.equal(hear('x'.repeat(2000), 10), null)
})

test('the others are used until both said yes and were heard through the one', (t) => {
  const { ana, bo, bos, anas } = pair()
  ana.messenger.setOnlyRelay(bos(), OURS)
  talk(ana, bo)
  t.equal(standing(bos()), 'asked')
  t.equal(standing(anas()), 'asks')
  ana.messenger.send(bos(), 'one')
  t.deepStrictEqual(ana.nostr.sends.pop()!.relays, [PUBLIC], 'not ours, which bo may not read')

  // Yes, but their phone doesn't reach it yet.
  bo.messenger.setOnlyRelay(anas(), OURS)
  t.deepStrictEqual(
    [...alone(bo.messenger.contacts.all(), bo.relays).keys()],
    [OURS],
    'used for ana alone'
  )
  t.deepStrictEqual(bo.relays, [PUBLIC])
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
  ana.only.oncheck = () => asked++
  ana.messenger.send(bos(), 'hello?')
  ana.only.check()
  t.equal(asked, 0)
  ana.clock.now += 30_000
  ana.only.check()
  t.equal(asked, 1)
  // And with nothing sent, every five minutes.
  ana.clock.now += 20 * 60_000
  ana.only.check()
  ana.only.check()
  t.equal(asked, 2)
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
  ana.only.drop(OURS)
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
  ana.clock.now += 180_000
  bo.clock.now = ana.clock.now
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
  const again = person(ANA, [PUBLIC, OURS], saved.messenger, ana.clock.now + 60_000)
  const toBo = () => again.messenger.contacts.byNostr(BO)!
  again.nostr.turn(PUBLIC, OURS)
  t.equal(standing(toBo()), 'trying')
  t.notOk(again.nostr.sends.some((s) => s.out.text === 'waiting'))
  t.equal(again.messenger.thread(toBo())[0].reason, 'INTERRUPTED')
  talk(again, bo)
  t.equal(standing(toBo()), 'only')
  t.equal(standing(anas()), 'only')
})

test('restored with the clock behind, it comes right all the same', (t) => {
  const { ana, bo, anas } = agree()
  const saved = portable({ messenger: ana.messenger.toJSON() })
  const again = person(ANA, [PUBLIC, OURS], saved.messenger, ana.clock.now - 60_000)
  bo.clock.now += 120_000
  again.nostr.turn(PUBLIC, OURS)
  talk(again, bo)
  t.equal(standing(again.messenger.contacts.byNostr(BO)!), 'only')
  t.equal(standing(anas()), 'only')
})

test('restored from before it was agreed: they hear it, and send again what waits', (t) => {
  const before = pair()
  before.ana.messenger.setOnlyRelay(before.bos(), null)
  const saved = portable({ messenger: before.ana.messenger.toJSON() })
  const { ana, bo, anas } = agree()
  ana.nostr.turn()
  bo.messenger.send(anas(), 'left there')
  bo.nostr.sends.length = 0
  bo.clock.now += 3 * 24 * 60 * 60_000

  // A new phone that knows nothing of the relay.
  const again = person(ANA, [PUBLIC], saved.messenger, bo.clock.now)
  again.nostr.turn(PUBLIC)
  talk(again, bo)
  const toBo = again.messenger.contacts.byNostr(BO)!
  t.deepStrictEqual(
    again.messenger.thread(toBo).map((m) => m.text),
    ['left there']
  )
  t.equal(standing(toBo), 'asks')
  t.equal(standing(anas()), 'asked')
})

test('ended while one is away from the relay: what was left there goes again', (t) => {
  const { ana, bo, bos, anas } = agree()
  // Bo's phone lost the way there; ana's message sits at the relay.
  bo.nostr.turn(PUBLIC)
  ana.messenger.send(bos(), 'one')
  ana.nostr.sends.length = 0
  ana.clock.now += 3 * 60 * 60_000
  bo.clock.now += 3 * 60 * 60_000
  bo.messenger.setOnlyRelay(anas(), null)
  talk(ana, bo)
  t.deepStrictEqual(
    bo.messenger.thread(anas()).map((m) => m.text),
    ['one']
  )
  t.equal(standing(bos()), 'off')
})

test('ended while both are there: nothing they read comes twice', (t) => {
  const { ana, bo, bos, anas } = agree()
  ana.messenger.send(bos(), 'one')
  talk(ana, bo)
  ana.clock.now += 3 * 60 * 60_000
  bo.clock.now += 3 * 60 * 60_000
  ana.messenger.setOnlyRelay(bos(), null)
  talk(ana, bo)
  t.equal(bo.messenger.thread(anas()).length, 1)
})

test('off and on again before they hear: agreed anew, never on what they said before', (t) => {
  const { ana, bo, bos, anas } = agree()
  ana.messenger.setOnlyRelay(bos(), null)
  ana.messenger.setOnlyRelay(bos(), OURS)
  t.equal(standing(bos()), 'trying')
  t.deepStrictEqual(ana.nostr.only(BO), [PUBLIC])
  talk(ana, bo)
  t.equal(standing(bos()), 'asked')
  t.equal(standing(anas()), 'asks')
})

test('another key of theirs is asked anew', (t) => {
  const { ana, bos } = agree()
  const next = 'c'.repeat(64)
  bos().nostr.unshift(next)
  ana.only.settle()
  t.equal(standing(bos()), 'asked')
  const said = (key: string) =>
    ana.nostr.sends
      .filter((s) => s.peer.addresses.nostr[0] === key)
      .map((s) => JSON.parse(s.out.data!.body))
      .at(-1)
  t.equal(said(next).on, true)
  t.equal(said(next).here, false)
  t.equal(said(BO).on, false, 'the old one hears it is over')
  // The old one says nothing about it.
  const body = say({ on: true, url: OURS, here: true, up: true, at: 2_000_000_000, seen: 0 })
  const proof = { kind: 'key', key: BO }
  const from = { via: 'nostr', from: BO, text: '', data: { type: TYPE, body }, proof }
  ana.nostr.emit('message', { ...from, relay: OURS })
  t.equal(standing(bos()), 'asked')
})

test('a relay someone asked for sees nothing of anyone else', (t) => {
  const { bo } = agree()
  const ivan = bo.messenger.contacts.add({ nostr: 'd'.repeat(64), saved: true })
  bo.messenger.send(ivan, 'hi')
  t.deepStrictEqual(bo.nostr.sends.at(-1)!.relays, [PUBLIC])
  t.deepStrictEqual([...alone(bo.messenger.contacts.all(), bo.relays).keys()], [OURS])
  bo.only.drop(OURS)
  t.equal(alone(bo.messenger.contacts.all(), bo.relays).size, 0)
})

test('later messages wait behind one the relay is too busy for', (t) => {
  const { ana, bos } = agree()
  ana.nostr.turn(PUBLIC)
  const one = ana.messenger.send(bos(), 'one')
  ana.messenger._waiting.set(one, ana.clock.now + 60_000)
  ana.nostr.turn(PUBLIC, OURS)
  const two = ana.messenger.send(bos(), 'two')
  t.ok(isWaiting(one) && isWaiting(two))
  ana.clock.now += 61_000
  ana.messenger.sendWaiting()
  const went = ana.nostr.sends.filter((s) => s.relays.length > 0 && s.out.data === undefined)
  t.deepStrictEqual(
    went.map((s) => s.out.text),
    ['one', 'two']
  )
})

test('a linked device leaves the asking to its phone', (t) => {
  const { ana, bo, anas } = pair()
  const bos = ana.messenger.contacts.byNostr(BO)!
  ana.messenger.setOnlyRelay(bos, OURS)
  talk(ana, bo)
  bo.messenger.relay = () => {}
  bo.only.off = true
  const ui = new Ui(bo.messenger, {} as never, { compact: true })
  ui.select(anas())
  ui.render()
  t.notOk(texts(ui.root).includes('Allow'))
  bo.messenger.setOnlyRelay(anas(), OURS)
  t.equal(standing(anas()), 'asks')
})

test('a late copy of theirs by another relay heals by itself', (t) => {
  const { ana, bo, bos, anas } = agree()
  ana.clock.now += 180_000
  const late = { via: 'nostr', from: BO, text: 'late', relay: PUBLIC }
  ana.nostr.emit('message', { ...late, written: 5 })
  t.equal(standing(bos()), 'only', 'written before')
  ana.nostr.emit('message', { ...late, written: bo.clock.now + 180_000 })
  t.equal(standing(bos()), 'trying')
  talk(ana, bo)
  t.equal(standing(bos()), 'only')
  t.equal(standing(anas()), 'only')
})

test('said to be through the relay, but come by another, it does not count', (t) => {
  const { ana, bo, bos } = pair()
  ana.messenger.setOnlyRelay(bos(), OURS)
  talk(ana, bo)
  const body = say({ on: true, url: OURS, here: true, up: true, at: 5, seen: 0 })
  const said = { via: 'nostr', from: BO, text: '', data: { type: TYPE, body } }
  ana.nostr.emit('message', { ...said, relay: PUBLIC, written: 5 })
  t.equal(standing(bos()), 'trying')
  t.deepStrictEqual(ana.nostr.only(BO), [PUBLIC])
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
  await press(ui, 'Allow')
  t.equal(standing(anas()), 'trying')
  t.notOk(texts(ui.root).includes('Allow'))
})

test('offered in their info only for a relay of your own', async (t) => {
  const { ana, bos } = pair()
  const setup = { ...fresh(), relays: [...fresh().relays] }
  const ui = new Ui(ana.messenger, {} as never, { compact: true, setup })
  ui.select(bos())
  ui.open('contact')
  ui.render()
  t.notOk(texts(ui.root).some((line: string) => line.startsWith('Use only')))
  setup.relays.push(OURS)
  ui.render()
  await press(ui, 'Use only ours.test')
  t.equal(standing(bos()), 'asked')
})

test('how it stands, in words, and a waiting message', (t) => {
  const { ana, bo, bos, anas } = pair()
  const words = (up = true) => onlyThis(bos(), 'bo', OURS, up)
  t.ok(words().includes('bo has to agree too'))
  ana.messenger.setOnlyRelay(bos(), OURS)
  talk(ana, bo)
  t.ok(words().startsWith('asked. waiting for bo'))
  bo.messenger.setOnlyRelay(anas(), OURS)
  bo.nostr.turn(PUBLIC, OURS)
  talk(ana, bo)
  t.ok(words().startsWith('on for both'))
  t.ok(words(false).includes('so messages wait'))

  ana.nostr.turn(PUBLIC)
  ana.messenger.send(bos(), 'later')
  const ui = new Ui(ana.messenger, {} as never, { compact: true })
  ui.select(bos())
  ui.render()
  t.ok(texts(ui.root).includes('Waiting'))
  const msg = ana.messenger.thread(bos()).at(-1)!
  const why = () => {
    ui._thread._renderDetail(bos())
    return texts(ui._thread._detail).join('\n')
  }
  ui._thread._toggle(msg)
  t.ok(why().includes("The relay you both use can't take it now"))

  ui.onNetwork = () => false
  ui.render()
  t.ok(texts(ui.root).includes('Waiting for internet'))
  t.ok(why().includes('Offline'))
  t.notOk(why().includes('radio'), 'nothing of a radio to who has none')
})

test('on a linked device, what its phone has yet to send says so', (t) => {
  const { ana, bos } = pair()
  ana.messenger.relay = () => {}
  const msg = ana.messenger.send(bos(), 'from the mac')
  const ui = new Ui(ana.messenger, {} as never, { compact: true })
  ui.select(bos())
  ui.render()
  ui._thread._toggle(msg)
  ui._thread._sheet.facts = true
  ui._thread._renderDetail(bos())
  t.ok(texts(ui._thread._detail).join('\n').includes('through your phone'))
})

test('joined into someone with a key of their own: the other key hears it is over', (t) => {
  const { ana, bo, bos, anas } = agree()
  const next = 'c'.repeat(64)
  const into = ana.messenger.contacts.add({ nostr: next, saved: true })
  ana.messenger.join(into, bos())
  t.equal(into.nostr[0], next)
  talk(ana, bo)
  t.equal(standing(anas()), 'off')
  t.deepStrictEqual(into.onlyRelay!.left, [], 'said once')
})

test('before it is agreed, a relay they may not read never takes a message alone', (t) => {
  const { ana, bo, bos } = pair()
  ana.messenger.setOnlyRelay(bos(), OURS)
  talk(ana, bo)
  ana.nostr.turn(OURS)
  const msg = ana.messenger.send(bos(), 'only ours is up')
  t.ok(isWaiting(msg))
  ana.nostr.turn(PUBLIC, OURS)
  t.equal(msg.state, 'sent')
  t.deepStrictEqual(ana.nostr.sends.at(-1)!.relays, [PUBLIC])
})

test('one written days ago waits for a busy relay like any other', (t) => {
  const { ana, bos } = agree()
  ana.nostr.turn(PUBLIC)
  const msg = ana.messenger.send(bos(), 'from days ago')
  ana.clock.now += 3 * 24 * 60 * 60_000
  const send = ana.nostr.send.bind(ana.nostr)
  const reason = 'rate-limited: slow down'
  ana.nostr.send = (...args) => ({ ...send(...args), state: 'failed', reason }) as never
  ana.nostr.turn(PUBLIC, OURS)
  t.ok(isWaiting(msg))
  ana.clock.now += 25 * 60 * 60_000
  ana.messenger.sendWaiting()
  t.equal(msg.state, 'failed', 'said, after a day of that')
})

test('sent again, it is the same message, and how it went before counts no more', (t) => {
  const { ana, bos } = agree()
  const outs: any[] = []
  const send = ana.nostr.send.bind(ana.nostr)
  ana.nostr.send = (...args) => {
    outs.push(args[1])
    return { ...send(...args), state: 'sending' } as never
  }
  const msg = ana.messenger.send(bos(), 'on its way')
  const first = ana.nostr.sends.length
  ana.clock.now += 5000
  ana.messenger.setOnlyRelay(bos(), null)
  ana.messenger.resend(bos())
  ana.messenger.sendWaiting()
  const [one, two] = outs.filter((out) => out.text === 'on its way')
  t.equal(one.written, two.written)
  ana.messenger.paths.emit('sent', {
    via: 'nostr',
    id: first,
    state: 'failed',
    reason: 'RELAY_CLOSED'
  })
  t.equal(msg.state, 'sending')
  t.equal(msg.reason, null)
})

test('the same words twice in a second are two messages', (t) => {
  const { ana, bos } = agree()
  const outs: any[] = []
  const send = ana.nostr.send.bind(ana.nostr)
  ana.nostr.send = (...args) => {
    outs.push(args[1])
    return send(...args)
  }
  ana.messenger.send(bos(), 'ok')
  ana.messenger.send(bos(), 'ok')
  t.notEqual(Math.floor(outs[0].written / 1000), Math.floor(outs[1].written / 1000))
})

test('a second phone of theirs asking is told no once, not for ever', (t) => {
  const { ana, bo } = agree()
  const cy = person('c'.repeat(64), [PUBLIC, OURS])
  const toAna = save(cy, ANA)
  const other = ana.messenger.contacts.add({ nostr: cy.key, saved: true })
  ana.messenger.join(ana.messenger.contacts.byNostr(BO)!, other)
  talk(ana, bo)
  cy.nostr.turn(PUBLIC, OURS)
  cy.messenger.setOnlyRelay(toAna(), OURS)
  // Throws if it never settles. What ana says to bo's key is not for cy.
  for (const who of [ana, cy]) {
    const { sends } = who.nostr
    who.nostr.sends = sends.filter((s) => s.peer.addresses.nostr[0] !== BO)
  }
  talk(ana, cy)
  t.equal(standing(toAna()), 'asked')
})

test('a relay kept to with one never counts as reaching the others, who get a copy', (t) => {
  const { ana } = agree()
  const ivan = ana.messenger.contacts.add({ nostr: 'd'.repeat(64), saved: true })
  ana.nostr.turn(OURS)
  const msg = ana.messenger.send(ivan, 'hi')
  t.ok(isWaiting(msg))
  t.deepStrictEqual(ana.nostr.sends.at(-1)!.copies, [OURS])
  ana.nostr.turn(PUBLIC, OURS)
  t.equal(msg.state, 'sent')
  t.deepStrictEqual(ana.nostr.sends.at(-1)!.relays, [PUBLIC])
})

test('while only a relay kept to with another is up, every message goes there as a copy', (t) => {
  const { ana } = agree()
  const ivan = ana.messenger.contacts.add({ nostr: 'd'.repeat(64), saved: true })
  const copies = () => ana.nostr.sends.filter((s) => s.copies?.length > 0).map((s) => s.out.text)
  ana.nostr.turn()
  ana.messenger.send(ivan, 'one')
  ana.nostr.sends.length = 0
  ana.nostr.turn(OURS)
  t.deepStrictEqual(copies(), ['one'], 'what was written while neither was up')
  ana.messenger.send(ivan, 'two')
  ana.messenger.send(ivan, 'three')
  t.deepStrictEqual(copies(), ['one', 'two', 'three'])
  ana.messenger.sendWaiting()
  t.equal(copies().length, 3, 'once each')
})

test('someone joined into another after a restore still hears it is over', (t) => {
  const { ana, bo, anas } = agree()
  const cy = 'c'.repeat(64)
  const other = ana.messenger.contacts.add({ nostr: cy, saved: true })
  ana.messenger.setOnlyRelay(other, OURS)
  ana.nostr.sends.length = 0
  const bos = ana.messenger.contacts.byNostr(BO)!
  // Restored from when it was off, and not said yet.
  bos.onlyRelay!.on = false
  bos.onlyRelay!.theirs = null
  bos.onlyRelay!.said = { on: false, url: null, here: false, at: 0 }
  ana.messenger.join(other, bos)
  ana.nostr.turn(PUBLIC, OURS)
  ana.only.settle()
  talk(ana, bo)
  t.equal(standing(anas()), 'asked')
})

test('no relay is connected to before setup is done, or with nostr off', (t) => {
  const setup = fresh()
  t.deepStrictEqual(relaysToUse(setup, [], false), [], 'none has seen our address yet')
  t.deepStrictEqual(relaysToUse(setup, [], true), setup.relays)
  t.deepStrictEqual(relaysToUse({ ...setup, nostr: false }, [], true), [])
})

test('files lie only on a relay the two keep to, on a network of their own', (t) => {
  const contact = agree().bos()
  const at = (url: string) => {
    const state = contact.onlyRelay!
    state.url = state.said.url = state.theirs!.url = url
    t.equal(onlyRelay(contact), url)
    return ownRelay(contact)
  }
  const home = ['box.tail1234.ts.net', 'box', 'box.local', '100.101.1.2:7777', '192.168.1.5']
  for (const host of [...home, '10.0.0.2', '172.20.0.1', '[fd7a:115c:a1e0::1]']) {
    t.equal(at('wss://' + host), 'wss://' + host)
  }
  const open = ['relay.test', 'nos.lol/x', 'nos.lol.', 'ts.net.evil.test', '100.1.1.1', '8.8.8.8']
  for (const host of [...open, '172.40.0.1', '[2a00::1]', 'notts.net']) {
    t.equal(at('wss://' + host), null, host)
  }
  for (const url of [...SUGGESTED_RELAYS, 'wss://[', 'box']) t.equal(at(url), null)
  t.equal(ownRelay(null), null)
})
