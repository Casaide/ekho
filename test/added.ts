import tap from 'bare-tap'
import Added, { TYPE, hear } from '../lib/added.ts'
import Messenger, { isWaiting } from '../lib/messenger.ts'
import { invite, newCode } from '../lib/connect.ts'
import { isAsked } from '../lib/contacts.ts'
import { portable } from '../lib/restore.ts'
import { waysOut } from '../lib/waits.ts'
import Irc from '../lib/irc.ts'
import { FakeNostr, FakeStream, clock } from './helpers.ts'

const { test } = tap

const ANA = 'a'.repeat(64)
const BO = 'b'.repeat(64)
const EVE = 'e'.repeat(64)
const DAY = 24 * 60 * 60_000

function phone(key: string, opts: { state?: any; now?: any; nostr?: FakeNostr } = {}) {
  const nostr = opts.nostr ?? new FakeNostr()
  const now = opts.now ?? clock(1000)
  const messenger = new Messenger({ nostr: nostr as never, now: now.now, state: opts.state })
  const added = new Added(messenger)
  nostr.relay(true)
  return { key, nostr, messenger, added, now }
}
type Phone = ReturnType<typeof phone>

// What each sent the other so far, delivered, until neither has more to say.
function relay(...phones: Phone[]): void {
  for (let more = true; more;) {
    more = false
    for (const from of phones) {
      for (const { peer, out } of from.nostr.sends.splice(0)) {
        const to = phones.find((p) => p.key === peer.addresses.nostr[0])
        if (to === undefined) continue
        more = true
        if (out.data !== undefined) to.nostr.hearData(from.key, out.data)
        else to.nostr.hear(from.key, out.text)
      }
    }
  }
}

const says = (p: Phone, c: any) =>
  p.messenger
    .thread(c)
    .filter((m) => m.notice !== true)
    .map((m) => m.text)

test('added: what waits goes once each has added the other, whoever was first', (t) => {
  const [ana, bo] = [phone(ANA), phone(BO)]
  const toBo = ana.messenger.addKey(ana.messenger.addContact({ name: 'Bo', nostr: BO }), BO)
  t.ok(toBo.saved && isAsked(toBo))
  const msg = ana.messenger.send(toBo, 'hi bo')
  t.ok(isWaiting(msg), 'not shown as sent, as it would be dropped')
  const [way] = waysOut(toBo, msg, { offline: () => false, reached: false }, { bluetooth: null })
  t.equal(way.says, "hasn't added you yet")
  relay(ana, bo)
  t.equal(bo.messenger.contacts.all().length, 0, 'and he hears nothing of it')
  t.ok(isAsked(toBo))

  const toAna = bo.messenger.addKey(bo.messenger.addContact({ name: 'Ana', nostr: ANA }), ANA)
  t.deepStrictEqual(bo.nostr.asked, [[ANA]], 'relays are asked for what she sent')
  relay(ana, bo)
  t.deepStrictEqual(toBo.added, [])
  t.deepStrictEqual(toAna.added, [])
  t.equal(msg.state, 'sent')
  t.deepStrictEqual(says(bo, toAna), ['hi bo'])
  t.deepStrictEqual(
    ana.messenger
      .thread(toBo)
      .filter((m) => m.notice)
      .map((m) => m.text),
    ['🔑 Bo added you']
  )
  bo.messenger.send(toAna, 'hi ana')
  relay(ana, bo)
  t.deepStrictEqual(says(ana, toBo), ['hi bo', 'hi ana'])
})

test('added: it works too where relays forgot what was dropped', (t) => {
  const [ana, bo] = [phone(ANA), phone(BO)]
  const toBo = ana.messenger.addKey(ana.messenger.addContact({ nostr: BO }), BO)
  relay(ana, bo)
  bo.nostr.dropped = []
  const toAna = bo.messenger.addKey(bo.messenger.addContact({ nostr: ANA }), ANA)
  relay(ana, bo)
  t.deepStrictEqual(toBo.added, [])
  t.deepStrictEqual(toAna.added, [])
})

test('added: said again less and less often, and kept over a restart', (t) => {
  const ana = phone(ANA)
  ana.messenger.addKey(ana.messenger.addContact({ nostr: BO }), BO)
  const said = () => ana.nostr.sends.filter((s) => s.out.data?.type === TYPE).length
  t.equal(said(), 1)
  for (let day = 0; day < 30; day++) {
    ana.now.tick(DAY)
    ana.added.settle()
  }
  t.ok(said() > 3 && said() < 8, 'in a month: ' + said())

  const state = JSON.parse(JSON.stringify(ana.messenger.toJSON()))
  const again = phone(ANA, { state, now: ana.now })
  const toBo = again.messenger.contacts.byNostr(BO)!
  t.ok(isAsked(toBo))
  t.equal(again.nostr.sends.length, 0)
  t.equal(again.nostr.asked.length, 0, 'nor are relays asked again for people known')
  again.nostr.hear(BO, 'hey')
  t.notOk(isAsked(toBo), 'writing says it too')
})

test('added: a restored phone says so at once', (t) => {
  const ana = phone(ANA)
  ana.messenger.addKey(ana.messenger.addContact({ nostr: BO }), BO)
  const state = portable({ messenger: JSON.parse(JSON.stringify(ana.messenger.toJSON())) } as any)
  const back = phone(ANA, { state: (state as any).messenger, now: ana.now })
  t.equal(back.nostr.sends.length, 1)
})

test('added: with no relay, it is said once one takes it', (t) => {
  const ana = phone(ANA)
  ana.nostr.relay(false)
  const toBo = ana.messenger.addKey(ana.messenger.addContact({ nostr: BO }), BO)
  t.equal(toBo.added[0].sent, 0)
  ana.nostr.relay(true)
  t.equal(toBo.added[0].sent, 1000)
})

test('added: until then it goes by the other ways there are', (t) => {
  const ana = phone(ANA)
  const stream = new FakeStream()
  const irc = new Irc(stream as never, { nick: 'ana' })
  ana.messenger.setIrc(irc)
  irc.connect()
  stream.serve(':irc.example.net 001 ana :Welcome\r\n')
  const toBo = ana.messenger.addKey(ana.messenger.addContact({ name: 'Bo', nick: 'bo' }), BO)
  t.equal(ana.messenger.routeFor(toBo), 'irc')
  ana.nostr.hearData(BO, { type: TYPE, body: JSON.stringify({ v: 1, has: false, at: 5 }) })
  t.equal(ana.messenger.routeFor(toBo), 'nostr')
})

test('added: someone who wrote to you there, or gave you their key, is not asked', (t) => {
  const ana = phone(ANA)
  const { messenger } = ana
  const bo = messenger.addContact({ name: 'Bo', nostr: BO, saved: true })
  ana.nostr.hear(BO, 'hi')
  messenger.addKey(bo, BO)
  t.deepStrictEqual(bo.added, [])

  const eve = messenger.addKey(messenger.addContact({ name: 'Eve', nostr: EVE }), EVE)
  t.ok(isAsked(eve))
  messenger.met(eve, { nostr: EVE })
  t.deepStrictEqual(eve.added, [])
})

test('added: a key someone you know has already changes nothing', (t) => {
  const { messenger } = phone(ANA)
  const bo = messenger.addContact({ name: 'Bo', nostr: BO, saved: true })
  const other = messenger.addContact({ name: 'Other', nick: 'other' })
  t.equal(messenger.addKey(other, BO), bo)
  t.deepStrictEqual(other.nostr, [])
})

test('added: a key they never answered to can be put right', (t) => {
  const { messenger } = phone(ANA)
  const bo = messenger.addKey(messenger.addContact({ name: 'Bo', nick: 'bo' }), EVE)
  messenger.addKey(bo, BO)
  t.deepStrictEqual(bo.nostr, [BO])
  t.equal(bo.added[0].key, BO)
})

test('added: people sharing a private channel get through while they do', (t) => {
  const ana = phone(ANA)
  const { messenger, nostr } = ana
  nostr.hear(BO, 'before their card came')
  t.equal(messenger.contacts.all().length, 0)
  messenger.roommate = (key) => (key === BO ? { name: 'Bo', room: 'family' } : null)
  messenger.matesCame()
  const bo = messenger.contacts.byNostr(BO)!
  t.deepStrictEqual(says(ana, bo), ['before their card came'])

  const eve = 'c'.repeat(64)
  messenger.roommate = (key) => (key === eve ? { name: 'Cy', room: 'family' } : null)
  const cy = messenger.addRoommate(eve)!
  messenger.save(cy, true)
  t.notOk(isAsked(cy))
  t.equal(messenger.send(cy, 'hi').state, 'sent')
})

test('added: one saved from a private channel is asked once it is left', (t) => {
  const { messenger } = phone(ANA)
  messenger.roommate = (key) => (key === BO ? { name: 'Bo', room: 'family' } : null)
  const bo = messenger.addRoommate(BO)!
  messenger.save(bo, true)
  messenger.roommate = () => null
  messenger.leftRooms([BO])
  t.ok(isAsked(bo))
})

test('added: chats answered before the update stay open, the rest not', (t) => {
  const line = (id: number, contact: string, state: string, address: string | null) => ({
    id,
    contact,
    from: null,
    text: 'old ' + id,
    via: 'nostr',
    state,
    reason: null,
    address,
    time: 1
  })
  const id = (key: string) => 'nostr:' + key
  const state = {
    contacts: [
      { id: id(BO), name: 'Bo', nostr: [BO] },
      { id: id(EVE), name: 'Eve', nostr: [EVE] }
    ],
    threads: {
      [id(BO)]: [line(1, id(BO), 'received', BO), line(2, id(BO), 'sent', BO)],
      [id(EVE)]: [line(3, id(EVE), 'received', EVE)]
    }
  }
  const { messenger, nostr } = phone(ANA, { state })
  nostr.hear(BO, 'still me')
  nostr.hear(EVE, 'hello?')
  const [bo, eve] = [BO, EVE].map((key) => messenger.contacts.byNostr(key)!)
  t.equal(messenger.thread(bo).length, 3)
  t.equal(messenger.thread(eve).length, 1)
  t.deepStrictEqual(messenger.requests(), [eve], 'still there to answer')
  t.equal(messenger.send(eve, 'who is this?').state, 'sent', 'they wrote, so they take it')
  t.equal(messenger.thread(eve).length, 3, 'and what they sent since comes')
})

test('added: a stranger with a made-up yes, or keys of their own, is dropped', (t) => {
  const { messenger, nostr } = phone(ANA)
  messenger.addContact({ name: 'Bo', nick: 'bo' })
  nostr.hearData(EVE, { type: 'ekho/connect', body: JSON.stringify({ v: 1, code: newCode() }) })
  nostr.hearData(EVE, { type: 'ekho/keys', body: '{}' })
  nostr.hearData(EVE, { type: TYPE, body: JSON.stringify({ v: 1, has: false, at: 5 }) })
  nostr.hear(EVE, invite({ key: EVE, code: newCode() }))
  t.equal(nostr.dropped.length, 4)
  t.equal(messenger.contacts.byNostr(EVE), null)
})

test('added: only what it should be is taken', (t) => {
  t.deepStrictEqual(hear(JSON.stringify({ v: 1, has: true, re: 7 })), { has: true, re: 7 })
  const wrong = [
    '',
    'null',
    '[]',
    '{"v":2,"has":true,"re":1}',
    '{"v":1,"has":1}',
    '{"v":1,"has":true}'
  ]
  for (const body of [...wrong, '{"v":1,"has":false,"at":"x"}', 'x'.repeat(999)]) {
    t.equal(hear(body), null)
  }
  const { messenger } = phone(ANA)
  const odd = messenger.contacts.add({ nostr: BO, added: [{ key: 5, at: 'x' }, null] } as never)
  t.deepStrictEqual(odd.added, [])
})

test('added: a yes to before they were added again counts for nothing', (t) => {
  const ana = phone(ANA, { now: clock(9 * DAY) })
  const bo = ana.messenger.addKey(ana.messenger.addContact({ nostr: BO }), BO)
  const yes = (re: number) => ({ type: TYPE, body: JSON.stringify({ v: 1, has: true, re }) })
  ana.nostr.hearData(BO, yes(2 * DAY))
  t.ok(isAsked(bo))
  ana.nostr.hearData(BO, yes(9 * DAY))
  t.notOk(isAsked(bo))
})

test('added: clocks apart, or put right since, leave nobody asked', (t) => {
  const ana = phone(ANA, { now: clock(400 * DAY) })
  const bo = phone(BO, { now: clock(1000) })
  const toBo = ana.messenger.addKey(ana.messenger.addContact({ nostr: BO }), BO)
  ana.nostr.sends.splice(0)
  // Hers was a year ahead.
  ana.now.tick(-399 * DAY)
  ana.added.settle()
  t.equal(ana.nostr.sends.length, 1, 'said again')
  const toAna = bo.messenger.addKey(bo.messenger.addContact({ nostr: ANA }), ANA)
  relay(ana, bo)
  t.deepStrictEqual([toBo.added, toAna.added], [[], []])
})

test('added: with no name given, they go by their key', (t) => {
  const { messenger } = phone(ANA)
  const bo = messenger.addByKey(BO, '')
  t.equal(bo.id, 'nostr:' + BO)
  t.equal(bo.name, 'bbbbbbbb…')
  t.ok(bo.saved && isAsked(bo))
})

test('added: someone near who only says a key is theirs is never taken for its owner', (t) => {
  for (const saved of [true, false]) {
    const ana = phone(ANA)
    const { messenger, nostr } = ana
    const mal = messenger.addContact({ name: 'Mal', bitchat: ['1'.repeat(64)], saved })
    messenger.contacts.setFar(mal, '1'.repeat(64), { key: BO, signed: false, at: 1 })
    const bo = messenger.addByKey(BO, 'Bo')
    t.notEqual(bo, mal)
    t.deepStrictEqual(bo.nostr, [BO])
    t.deepStrictEqual(
      mal.far.filter((f) => f.key === BO),
      []
    )
    nostr.hear(BO, 'hi')
    t.deepStrictEqual(says(ana, bo), ['hi'])
  }
})

test('added: people in a channel take what you send only while they see your name', (t) => {
  const { messenger } = phone(ANA)
  let seen: boolean | null = false
  messenger.roommate = (key) => (key === BO ? { name: 'Bo', room: 'family' } : null)
  messenger.seen = () => seen
  const bo = messenger.addRoommate(BO)!
  const msg = messenger.send(bo, 'hi')
  t.ok(isWaiting(msg), 'they would drop it')
  const [way] = waysOut(bo, msg, { offline: () => false, reached: false }, { bluetooth: null })
  t.equal(way.says, "can't see your name in family")
  seen = true
  messenger.matesSee()
  t.equal(msg.state, 'sent', 'it goes once they do')
  t.equal(messenger.thread(bo).length, 1, 'and nothing says they added you')

  // Left, and only a relay ever said it took anything.
  messenger.roommate = () => null
  messenger.leftRooms([BO])
  t.ok(isWaiting(messenger.send(bo, 'still there?')))
  messenger.save(bo, true)
  t.ok(isAsked(bo))
})

test('added: someone in a channel who wrote to you stays open once you leave it', (t) => {
  const { messenger, nostr } = phone(ANA)
  messenger.roommate = (key) => (key === BO ? { name: 'Bo', room: 'family' } : null)
  nostr.hear(BO, 'hi')
  const bo = messenger.contacts.byNostr(BO)!
  messenger.roommate = () => null
  messenger.leftRooms([BO])
  t.equal(messenger.send(bo, 'hi').state, 'sent')
})

test('added: more people from a channel than an hour takes come in later', (t) => {
  const ana = phone(ANA, { now: clock(DAY) })
  const { messenger, nostr } = ana
  messenger.roommate = (key) => ({ name: key.slice(0, 2), room: 'family' })
  for (let i = 10; i < 20; i++) nostr.hear(String(i).repeat(32), 'hi')
  t.equal(messenger.contacts.all().length, 8)
  messenger.matesCame()
  t.equal(nostr.asked.length, 0, 'no room yet')
  ana.now.tick(DAY)
  messenger.matesCame()
  messenger.matesCame()
  t.equal(nostr.asked.length, 1)
  t.equal(messenger.contacts.all().length, 10)
})

test('added: a finished swap stays so, whatever happens in a channel', (t) => {
  const [ana, bo] = [phone(ANA), phone(BO)]
  const { messenger } = ana
  messenger.roommate = (key) => (key === BO ? { name: 'Bo', room: 'family' } : null)
  const toBo = messenger.addRoommate(BO)!
  messenger.save(toBo, true)
  bo.messenger.addByKey(ANA, 'Ana')
  relay(ana, bo)
  for (let i = 0; i < 3; i++) {
    messenger.matesSee()
    relay(ana, bo)
  }
  t.deepStrictEqual(toBo.added, [])
  t.equal(messenger.thread(toBo).length, 1, 'said once')
  messenger.roommate = () => null
  messenger.leftRooms([BO])
  t.notOk(isAsked(toBo))
  const state = JSON.parse(JSON.stringify(messenger.toJSON()))
  const again = phone(ANA, { state }).messenger.contacts.byNostr(BO)!
  t.deepStrictEqual(again.open, [BO], 'and after a restart')
})

test('added: relays are not asked again for what stays out', (t) => {
  const ana = phone(ANA, { now: clock(DAY) })
  const { messenger, nostr } = ana
  messenger.roommate = (key) => ({ name: key.slice(0, 2), room: 'family' })
  // One who saved you, and one you muted.
  nostr.hearData(BO, { type: TYPE, body: JSON.stringify({ v: 1, has: false, at: 5 }) })
  messenger.muteRoommate(messenger.addRoommate(EVE)!)
  nostr.hear(EVE, 'hello?')
  nostr.asked.splice(0)
  for (let i = 0; i < 24 * 60; i++) {
    ana.now.tick(60_000)
    messenger.matesCame()
  }
  t.equal(nostr.asked.length, 0)
})

test('added: someone from a channel you wrote to may answer once you left it', (t) => {
  const ana = phone(ANA)
  const { messenger, nostr } = ana
  messenger.roommate = (key) => (key === BO ? { name: 'Bo', room: 'family' } : null)
  const bo = messenger.addRoommate(BO)!
  messenger.send(bo, 'hi')
  messenger.roommate = () => null
  messenger.leftRooms([BO])
  const msg = messenger.send(bo, 'still there?')
  t.ok(isWaiting(msg))
  nostr.hearData(BO, { type: TYPE, body: JSON.stringify({ v: 1, has: false, at: 5 }) })
  t.equal(msg.state, 'sent', 'he added you')
  nostr.hear(BO, 'yes')
  t.deepStrictEqual(says(ana, bo), ['hi', 'still there?', 'yes'])
})

test('added: someone in a channel who added you before you wrote is known to have', (t) => {
  const { messenger, nostr } = phone(ANA)
  messenger.roommate = (key) => (key === BO ? { name: 'Bo', room: 'family' } : null)
  messenger.seen = () => false
  nostr.hearData(BO, { type: TYPE, body: JSON.stringify({ v: 1, has: false, at: 5 }) })
  const bo = messenger.addRoommate(BO)!
  const msg = messenger.send(bo, 'hi')
  t.equal(msg.state, 'sent')
  messenger.send(bo, 'and again')
  t.equal(nostr.asked.length, 1)
})

test('added: someone met is open at every key they have', (t) => {
  const { messenger } = phone(ANA)
  const bo = messenger.addContact({ name: 'Bo', nostr: BO, room: 'family', saved: true })
  messenger.met(bo, { nostr: null, ble: 'd'.repeat(64) } as never)
  messenger.matesSee()
  t.deepStrictEqual(bo.added, [])
})

test('added: a second key is added beside one that was not typed in', (t) => {
  const { messenger, added } = phone(ANA)
  const bo = messenger.addContact({ name: 'Bo', nostr: BO, saved: true })
  added.own()
  messenger.addKey(bo, EVE)
  t.deepStrictEqual([...bo.nostr].sort(), [BO, EVE])
})

test('added: two people joined into one keep what is known of each key', (t) => {
  const { messenger, nostr } = phone(ANA)
  const bo = messenger.addByKey(BO, 'Bo')
  messenger.join(bo, messenger.addByKey(EVE, 'Bo too'))
  const msg = messenger.send(bo, 'hi')
  t.ok(isWaiting(msg))
  nostr.sends.splice(0)
  nostr.hear(EVE, 'hey')
  t.equal(msg.state, 'sent')
  const to = nostr.sends.filter((s) => s.out.text === 'hi').map((s) => s.peer.addresses.nostr)
  t.deepStrictEqual(to, [[EVE]], 'only to the one that takes it')
})

test('added: with an IRC nick too, it waits while nothing reaches them', (t) => {
  const { messenger } = phone(ANA)
  const bo = messenger.addKey(messenger.addContact({ name: 'Bo', nick: 'bo' }), BO)
  t.ok(isWaiting(messenger.send(bo, 'hi')))
})

test('added: no longer linked to a phone, everyone has to add this device', (t) => {
  const { messenger, added, nostr } = phone(ANA)
  const bo = messenger.addContact({ name: 'Bo', nostr: BO, saved: true })
  nostr.hear(BO, 'hi, phone')
  added.off = true
  added.own()
  t.ok(isAsked(bo))
  t.equal(nostr.sends.length, 1, 'and is told')
})
