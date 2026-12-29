import tap from 'bare-tap'
import b4a from 'b4a'
import crypto from 'hypercore-crypto'
import Agreements, { TYPE, hear, linkKeyPair, say, standing } from '../lib/agreements.ts'
import Messenger from '../lib/messenger.ts'
import { portable } from '../lib/restore.ts'
import { FakeNostr } from './helpers.ts'

const { test } = tap

const ANA = 'a'.repeat(64)
const BO = 'b'.repeat(64)
const EVE = 'e'.repeat(64)
const VECTOR = 'b496d011c6b747e6a14e8cc11a6e762e8b14fcea754d07ed4959bbf58d148109'

const hex = (key: Uint8Array) => b4a.toString(key, 'hex')

function person(key: string, fill: number) {
  const nostr = new FakeNostr()
  const clock = { now: 1_000_000 }
  const messenger = new Messenger({ nostr: nostr as never, now: () => clock.now })
  messenger.setKeys({
    nostr: { publicKey: key, secretKey: new Uint8Array(32).fill(1) },
    ble: { publicKey: new Uint8Array(32).fill(fill), secretKey: new Uint8Array(64) },
    irc: null
  })
  const seed = new Uint8Array(32).fill(fill)
  const start = () => new Agreements(messenger, seed, hex(new Uint8Array(32).fill(fill)))
  return { key, nostr, clock, messenger, seed, agreements: start() }
}

type Person = ReturnType<typeof person>

function save(who: Person, other: Person) {
  const contact = who.messenger.contacts.add({ nostr: other.key, saved: true })
  return () => who.messenger.contacts.get(contact.id)!
}

// Everything each sends the other over Nostr, until neither has more to say.
function talk(a: Person, b: Person): number {
  let count = 0
  for (;;) {
    const moved = [
      [a, b],
      [b, a]
    ].flatMap(([from, to]) =>
      from.nostr.sends
        .splice(0)
        .filter((s) => s.peer.addresses.nostr.includes(to.key))
        .map((s) => to.nostr.hearData(from.key, s.out.data!))
    )
    count += moved.length
    if (moved.length === 0) return count
    if (count > 50) throw new Error('never settles')
  }
}

function pair() {
  const ana = person(ANA, 1)
  const bo = person(BO, 2)
  const bos = save(ana, bo)
  const anas = save(bo, ana)
  ana.nostr.relay(true)
  bo.nostr.relay(true)
  return { ana, bo, bos, anas }
}

function agree() {
  const all = pair()
  all.ana.messenger.setDirect(all.bos(), true)
  talk(all.ana, all.bo)
  all.bo.messenger.setDirect(all.anas(), true)
  talk(all.ana, all.bo)
  return all
}

test('the key a phone answers to never changes how it is made', (t) => {
  const seed = new Uint8Array(32).fill(7)
  t.equal(hex(linkKeyPair(seed, 0).publicKey), VECTOR)
  t.notEqual(hex(linkKeyPair(seed, 1).publicKey), VECTOR)
})

test('what is said comes through, and nothing altered does', (t) => {
  const keys = crypto.keyPair()
  const body = say({ on: true, at: 5, wish: 5, seen: 3, acked: 0, by: ANA }, keys)
  t.deepStrictEqual(hear(body, 10), {
    on: true,
    at: 5,
    wish: 5,
    seen: 3,
    acked: 0,
    by: ANA,
    key: hex(keys.publicKey)
  })
  t.equal(hear(body.replace(ANA, EVE), 10), null, 'someone else handing over the key')
  t.equal(hear(body.replace('"at":5', '"at":6'), 10), null)
  t.equal(
    hear(say({ on: true, at: 2 ** 40, wish: 2 ** 40, seen: 0, acked: 0, by: ANA }, null), 10),
    null,
    'the future'
  )
  t.equal(hear('null', 10), null)
  t.equal(hear('[]', 10), null)
  t.equal(hear('x'.repeat(2000), 10), null)
})

test('asking gives out no key, and only a yes from both does', (t) => {
  const { ana, bo, bos, anas } = pair()
  ana.messenger.setDirect(bos(), true)
  t.equal(ana.nostr.sends.length, 1)
  t.equal(hear(ana.nostr.sends[0].out.data!.body, ana.clock.now)!.key, null)
  t.equal(standing(bos()), 'asked')

  talk(ana, bo)
  t.equal(standing(anas()), 'asks')
  t.deepStrictEqual(ana.agreements.people(), [])
  t.deepStrictEqual(bo.agreements.people(), [])

  bo.messenger.setDirect(anas(), true)
  talk(ana, bo)
  t.equal(standing(bos()), 'both')
  t.equal(standing(anas()), 'both')
  t.equal(ana.agreements.people()[0].key, hex(bo.agreements.pair.publicKey))
  t.equal(bo.agreements.people()[0].key, hex(ana.agreements.pair.publicKey))
  t.equal(ana.agreements.people()[0].by, BO)
})

test('asked before they had us in their contacts, it goes again once they write', (t) => {
  const { ana, bo, bos, anas } = pair()
  bo.messenger.save(anas(), false)
  ana.messenger.setDirect(bos(), true)
  talk(ana, bo)
  t.equal(standing(anas()), 'off', 'not taken from someone not in their contacts')
  t.equal(standing(bos()), 'asked')

  bo.messenger.save(anas(), true)
  ana.clock.now += 11 * 60_000
  bo.clock.now = ana.clock.now
  bo.messenger.send(anas(), 'hi')
  talk(ana, bo)
  t.equal(standing(anas()), 'asks')
  const { length } = ana.nostr.sends
  ana.clock.now += 11 * 60_000
  bo.messenger.send(anas(), 'still here')
  talk(ana, bo)
  t.equal(ana.nostr.sends.length, length, 'they have it: not asked again and again')
})

test('not now stays no until they ask anew', (t) => {
  const { ana, bo, bos, anas } = pair()
  ana.messenger.setDirect(bos(), true)
  talk(ana, bo)
  bo.messenger.setDirect(anas(), false)
  talk(ana, bo)
  t.equal(standing(anas()), 'off')

  ana.messenger.setDirect(bos(), false)
  ana.messenger.setDirect(bos(), true)
  talk(ana, bo)
  t.equal(standing(anas()), 'asks')
})

test('turning it off ends it for both, and the key they had is not used again', (t) => {
  const { ana, bo, bos, anas } = agree()
  const had = hex(ana.agreements.pair.publicKey)
  ana.messenger.setDirect(bos(), false)
  t.deepStrictEqual(ana.agreements.people(), [], 'before they hear of it')
  t.notEqual(hex(ana.agreements.pair.publicKey), had)
  talk(ana, bo)
  t.deepStrictEqual(bo.agreements.people(), [])
  t.equal(standing(anas()), 'asked')
  t.equal(standing(bos()), 'off', 'their side answering is not them asking')
})

test('off counts even when the clock went back since', (t) => {
  const { ana, bo, bos } = agree()
  ana.clock.now = 5
  ana.messenger.setDirect(bos(), false)
  bo.clock.now = 2_000_000
  talk(ana, bo)
  t.deepStrictEqual(bo.agreements.people(), [])
})

test('everyone else gets the new key, and lets the old one in until they have it', (t) => {
  const { ana, bo, bos } = agree()
  const old = hex(ana.agreements.pair.publicKey)
  const eve = person(EVE, 3)
  const eves = save(ana, eve)
  const anasEve = save(eve, ana)
  eve.nostr.relay(true)
  ana.messenger.setDirect(eves(), true)
  eve.messenger.setDirect(anasEve(), true)
  talk(ana, eve)
  t.equal(ana.agreements.people().length, 2)

  ana.messenger.setDirect(eves(), false)
  const now = hex(ana.agreements.pair.publicKey)
  t.notEqual(now, old)
  const toBo = () => ana.agreements.people().find((p) => p.contact === bos().id)!
  t.equal(hex(toBo().pair.publicKey), old)
  talk(ana, bo)
  t.equal(hex(toBo().pair.publicKey), now)
  t.equal(bo.agreements.people()[0].key, now)
})

test('someone deleted who had the key takes it with them', (t) => {
  const { ana, bos } = agree()
  const had = hex(ana.agreements.pair.publicKey)
  ana.messenger.forget(bos())
  t.notEqual(hex(ana.agreements.pair.publicKey), had)
  t.deepStrictEqual(ana.agreements.people(), [])
})

test('taking someone off your contacts ends it', (t) => {
  const { ana, bo, bos } = agree()
  ana.messenger.save(bos(), false)
  t.deepStrictEqual(ana.agreements.people(), [])
  talk(ana, bo)
  t.deepStrictEqual(bo.agreements.people(), [])
})

test('an old yes said again changes nothing', (t) => {
  const { ana, bo, bos } = pair()
  const said: { type: string; body: string }[] = []
  const send = ana.nostr.send
  ana.nostr.send = (peer, out) => {
    said.push(out.data!)
    return send.call(ana.nostr, peer, out)
  }
  ana.messenger.setDirect(bos(), true)
  talk(ana, bo)
  bo.messenger.setDirect(bo.messenger.contacts.byNostr(ANA)!, true)
  talk(ana, bo)
  ana.messenger.setDirect(bos(), false)
  talk(ana, bo)
  for (const data of said) bo.nostr.hearData(ANA, data)
  t.deepStrictEqual(bo.agreements.people(), [])
})

test("a contact can't hand over someone else's key as theirs", (t) => {
  const { ana, bo } = agree()
  const eve = person(EVE, 3)
  const eves = save(ana, eve)
  ana.messenger.setDirect(eves(), true)
  const bos = bo.agreements.pair
  const at = ana.clock.now
  ana.nostr.hearData(EVE, {
    type: TYPE,
    body: say({ on: true, at, wish: at, seen: 0, acked: 0, by: BO }, bos)
  })
  t.equal(eves().direct!.theirs, null, 'in his name')
  const own = JSON.parse(say({ on: true, at, wish: at, seen: 0, acked: 0, by: BO }, bos))
  own.by = EVE
  ana.nostr.hearData(EVE, { type: TYPE, body: JSON.stringify(own) })
  t.equal(eves().direct!.theirs, null, 'in hers, signed for his')
})

test('someone met in person agrees only over a key that proves them', (t) => {
  const { ana, bos } = pair()
  const ble = hex(new Uint8Array(32).fill(2))
  ana.messenger.link(bos(), { nostr: null, node: null, nick: null })
  ana.messenger.contacts.link(bos(), { ble })
  ana.messenger.met(bos(), { ble })
  const body = say({ on: true, at: 5, wish: 5, seen: 0, acked: 0, by: ble }, null)
  ana.nostr.hearData(BO, { type: TYPE, body })
  t.equal(bos().direct, null)
  ana.messenger.met(bos(), { ble, nostr: BO })
  ana.nostr.hearData(BO, { type: TYPE, body })
  t.equal(standing(bos()), 'asks')
})

test('one side starting over is asked again rather than dialled forever', (t) => {
  const { ana, bo, bos, anas } = agree()
  anas().direct = null
  ana.clock.now += 25 * 60 * 60_000
  bo.clock.now = ana.clock.now
  ana.agreements.again(bos().id)
  talk(ana, bo)
  t.equal(standing(anas()), 'asks')
  t.deepStrictEqual(ana.agreements.people(), [])
  bo.messenger.setDirect(anas(), true)
  talk(ana, bo)
  t.equal(standing(bos()), 'both')
  t.equal(bo.agreements.people().length, 1)
  t.equal(ana.agreements.people().length, 1)
})

test('with no way to them it waits, and one not taken goes again', (t) => {
  const { ana, bo, bos, anas } = pair()
  ana.nostr.relay(false)
  ana.messenger.setDirect(bos(), true)
  t.equal(ana.nostr.sends.length, 0)
  t.equal(bos().direct!.sent, 0)
  ana.nostr.relay(true)
  t.equal(ana.nostr.sends.length, 1)
  ana.nostr.relay(true)
  t.equal(ana.nostr.sends.length, 1, 'once')
  talk(ana, bo)
  t.equal(standing(anas()), 'asks')
})

test('a device linked to a phone leaves it to the phone', (t) => {
  const { ana, bos } = agree()
  ana.agreements.off = true
  t.deepStrictEqual(ana.agreements.people(), [])
  const had = hex(ana.agreements.pair.publicKey)
  ana.agreements.own()
  t.notEqual(hex(ana.agreements.pair.publicKey), had)
  t.equal(bos().direct, null)
})

test('agreed over Nostr, then met in person: both go by the phone key from then on', (t) => {
  const { ana, bo, bos, anas } = agree()
  const ble = { ana: hex(new Uint8Array(32).fill(1)), bo: hex(new Uint8Array(32).fill(2)) }
  ana.messenger.contacts.link(bos(), { ble: ble.bo })
  ana.messenger.met(bos(), { ble: ble.bo, nostr: BO })
  bo.messenger.contacts.link(anas(), { ble: ble.ana })
  bo.messenger.met(anas(), { ble: ble.ana, nostr: ANA })
  talk(ana, bo)
  t.equal(ana.agreements.people()[0].by, ble.bo)
  t.equal(bo.agreements.people()[0].by, ble.ana)
})

test('a lost answer is made up for when the other side says it again', (t) => {
  const { ana, bo, bos, anas } = pair()
  ana.messenger.setDirect(bos(), true)
  talk(ana, bo)
  bo.messenger.setDirect(anas(), true)
  // Bo's yes arrives, and Ana's key gets lost.
  for (const s of bo.nostr.sends.splice(0)) ana.nostr.hearData(BO, s.out.data!)
  ana.nostr.sends.length = 0
  t.deepStrictEqual(bo.agreements.people(), [])
  for (const who of [ana, bo]) who.clock.now += 25 * 60 * 60_000
  bo.agreements.settle()
  ana.agreements.settle()
  talk(ana, bo)
  t.equal(bo.agreements.people().length, 1)
  t.equal(ana.agreements.people().length, 1)
})

test('one no relay takes is tried again later, not at once', (t) => {
  const { ana, bos } = pair()
  const { send } = ana.nostr
  ana.nostr.send = (peer, out) => ({ ...send.call(ana.nostr, peer, out), state: 'failed' })
  ana.messenger.setDirect(bos(), true)
  for (let i = 0; i < 20; i++) ana.nostr.relay(true)
  t.equal(ana.nostr.sends.length, 1)
  ana.clock.now += 61_000
  ana.agreements.settle()
  t.equal(ana.nostr.sends.length, 2)
})

test('said with the clock far ahead, it is said again once it is right', (t) => {
  const { ana, bo, bos, anas } = pair()
  const { now } = ana.clock
  ana.clock.now += 100 * 24 * 60 * 60_000
  ana.messenger.setDirect(bos(), true)
  talk(ana, bo)
  t.equal(standing(anas()), 'off')
  ana.clock.now = now
  ana.agreements.settle()
  talk(ana, bo)
  t.equal(standing(anas()), 'asks')
})

test('a lost last answer is made up for too', (t) => {
  const { ana, bo, bos, anas } = pair()
  ana.messenger.setDirect(bos(), true)
  talk(ana, bo)
  bo.messenger.setDirect(anas(), true)
  for (const s of bo.nostr.sends.splice(0)) ana.nostr.hearData(BO, s.out.data!)
  for (const s of ana.nostr.sends.splice(0)) bo.nostr.hearData(ANA, s.out.data!)
  // Bo has Ana's key, and his saying so gets lost.
  t.equal(bo.nostr.sends.splice(0).length, 1)
  t.deepStrictEqual(ana.agreements.people(), [])
  for (const who of [ana, bo]) who.clock.now += 25 * 60 * 60_000
  ana.agreements.settle()
  talk(ana, bo)
  t.equal(ana.agreements.people().length, 1)
})

test('a clock gone far back does not say the same over and over', (t) => {
  const { ana, bos } = agree()
  ana.clock.now = 5
  const { direct } = bos()
  direct!.said.at = direct!.seen = 100 * 24 * 60 * 60_000
  ana.messenger.setDirect(bos(), false)
  ana.nostr.sends.length = 0
  for (let i = 0; i < 20; i++) ana.nostr.relay(true)
  t.ok(ana.nostr.sends.length <= 1)
  t.deepStrictEqual(ana.agreements.people(), [])
})

test('turned off after sending failed, it is said at once', (t) => {
  const { ana, bos } = pair()
  const { send } = ana.nostr
  ana.nostr.send = (peer, out) => ({ ...send.call(ana.nostr, peer, out), state: 'failed' })
  ana.messenger.setDirect(bos(), true)
  ana.nostr.send = send
  ana.messenger.setDirect(bos(), false)
  t.equal(ana.nostr.sends.length, 2)
})

test('restored from before the key was changed, both find each other again', (t) => {
  const { ana, bo, bos, anas } = agree()
  const backup = portable({
    messenger: ana.messenger,
    direct: ana.agreements.generation
  })
  // Off and on again since: another key, said later than the backup knows.
  for (const on of [false, true]) {
    ana.clock.now += 1000
    bo.clock.now += 1000
    ana.messenger.setDirect(bos(), on)
    talk(ana, bo)
    if (on) bo.messenger.setDirect(anas(), true)
    talk(ana, bo)
  }
  t.equal(standing(anas()), 'both')

  ana.clock.now += 1000
  bo.clock.now += 1000
  const nostr = new FakeNostr()
  nostr.relay(true)
  const messenger = new Messenger({
    nostr: nostr as never,
    now: () => ana.clock.now,
    state: backup.messenger
  })
  const agreements = new Agreements(messenger, ana.seed, hex(new Uint8Array(32).fill(1)), {
    generation: backup.direct
  })
  const again = { ...ana, nostr, messenger, agreements }
  agreements.settle()
  talk(again, bo)
  const [hers] = agreements.people()
  const [his] = bo.agreements.people()
  t.equal(his.key, hex(hers.pair.publicKey), 'he looks for the key she answers to')
  t.equal(hers.key, hex(his.pair.publicKey), 'and she for his')
})
