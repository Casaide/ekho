import tap from 'bare-tap'
import Messenger from '../lib/messenger.ts'
import Arrivals, { hear } from '../lib/arrivals.ts'
import type { ArrivalsJSON } from '../lib/arrivals.ts'
import Ui from '../lib/ui/index.ts'
import { FakeNostr, clock, press, settle } from './helpers.ts'

const { test } = tap

const ANA = 'a'.repeat(64)
const BO = 'b'.repeat(64)

interface Opts {
  state?: ArrivalsJSON | null
  save?: () => boolean
}

function person(other: string, { state = null, save = () => true }: Opts = {}) {
  const nostr = new FakeNostr()
  const time = clock(1_790_000_000_000)
  const messenger = new Messenger({ nostr: nostr as never, now: time.now })
  nostr.relay(true)
  const contact = messenger.addContact({ name: 'friend', nostr: other })
  messenger.save(contact, true)
  const arrivals = new Arrivals(messenger, { gather: 0, save, state })
  // What they answered, in full.
  const answers = () => {
    const all = nostr.sends.filter((s) => s.out.data?.type === 'ekho/got')
    return all.map((s) => JSON.parse(s.out.data!.body).got as string[])
  }
  return { nostr, time, messenger, contact, arrivals, answers }
}

type Person = ReturnType<typeof person>

// What Bo's answers say reaches Ana.
function carry(bo: Person, ana: Person): void {
  for (const { out } of bo.nostr.sends.splice(0)) {
    if (out.data !== undefined) ana.nostr.hearData(BO, out.data)
  }
}

test('arrivals: a message is delivered once their ekho says it has it', (t) => {
  const ana = person(BO)
  const bo = person(ANA)
  const msg = ana.messenger.send(ana.contact, 'hi')
  t.equal(msg.state, 'sent')
  bo.nostr.hear(ANA, 'hi', undefined, msg.rumor)
  t.deepStrictEqual(bo.answers(), [[msg.rumor]])
  carry(bo, ana)
  t.equal(msg.state, 'delivered')
  t.equal(ana.answers().length, 0, 'an answer is never answered')
  t.equal(ana.messenger.thread(ana.contact).length, 1)
})

test('arrivals: only to saved contacts, for what they sent, and never with it off', (t) => {
  const bo = person(ANA)
  bo.nostr.hear('c'.repeat(64), 'who are you?', undefined, 'r1')
  t.equal(bo.answers().length, 0, 'a stranger')
  bo.nostr.hearData(ANA, { type: 'ekho/other', body: '{}' })
  t.equal(bo.answers().length, 0, 'what the app says')
  bo.arrivals.set(false)
  bo.nostr.hear(ANA, 'hi', undefined, 'r2')
  bo.arrivals.set(true)
  t.equal(bo.answers().length, 0, 'what came while it was off')
  bo.arrivals.off = true
  bo.nostr.hear(ANA, 'hi', undefined, 'r3')
  t.equal(bo.answers().length, 0, 'on a linked device')
})

test('arrivals: one that comes again is answered again, and shown once', (t) => {
  const bo = person(ANA)
  bo.nostr.hear(ANA, 'hi', undefined, 'r1')
  bo.nostr.hear(ANA, 'hi', undefined, 'r1')
  t.deepStrictEqual(bo.answers(), [['r1'], ['r1']])
  t.equal(bo.messenger.thread(bo.contact).length, 1)
})

test('arrivals: said only once it is saved, and kept to say while it cannot be', (t) => {
  let saves = false
  const bo = person(ANA, { save: () => saves })
  bo.nostr.hear(ANA, 'hi', undefined, 'r1')
  t.equal(bo.answers().length, 0)
  saves = true
  bo.nostr.emit('update')
  t.equal(bo.answers().length, 0, 'not at once')
  bo.time.tick(61_000)
  bo.nostr.relay(false)
  t.equal(bo.answers().length, 0)

  const state = JSON.parse(JSON.stringify(bo.arrivals))
  t.deepStrictEqual(Object.values(state.owed), [['r1']])
  const next = person(ANA, { state })
  t.deepStrictEqual(next.answers(), [['r1']], 'next run')
  t.deepStrictEqual(next.arrivals.toJSON().owed, {})
})

test('arrivals: what comes together is answered as one', async (t) => {
  const bo = person(ANA)
  bo.arrivals._gather = 1
  const random = Math.random
  Math.random = () => 0
  t.teardown(() => (Math.random = random))
  for (const id of ['r1', 'r2', 'r3']) bo.nostr.hear(ANA, id, undefined, id)
  await settle()
  t.deepStrictEqual(bo.answers(), [['r1', 'r2', 'r3']])
})

test('arrivals: many are said in parts, all of them', (t) => {
  const owed = Array.from({ length: 120 }, (_, i) => 'r' + i)
  const id = person(ANA).contact.id
  const bo = person(ANA, { state: { on: true, owed: { [id]: owed } } })
  t.deepStrictEqual(
    bo.answers().map((names) => names.length),
    [50, 50, 20]
  )
  t.deepStrictEqual(bo.answers().flat(), owed)
})

test('arrivals: what waits here and is there already does not go again', (t) => {
  const ana = person(BO)
  const msg = ana.messenger.send(ana.contact, 'hi')
  ana.messenger._wait(msg)
  ana.nostr.hearData(BO, { type: 'ekho/got', body: JSON.stringify({ v: 1, got: [msg.rumor] }) })
  t.equal(msg.state, 'delivered')
  ana.nostr.sends.length = 0
  ana.nostr.emit('update')
  t.equal(ana.nostr.sends.length, 0)
})

test('arrivals: only whoever it was sent to can say so, by a key that proves it', (t) => {
  const ana = person(BO)
  const msg = ana.messenger.send(ana.contact, 'hi')
  const eve = ana.messenger.addContact({ name: 'eve', nostr: 'e'.repeat(64) })
  ana.messenger.save(eve, true)
  const body = JSON.stringify({ v: 1, got: [msg.rumor] })
  ana.nostr.hearData('e'.repeat(64), { type: 'ekho/got', body })
  t.equal(msg.state, 'sent')
  // Met in person, with another key than this.
  ana.contact.verified = 1
  ana.contact.proofs = [{ path: 'nostr', key: 'd'.repeat(64), how: 'met', since: 0 }]
  ana.nostr.hearData(BO, { type: 'ekho/got', body })
  t.equal(msg.state, 'sent')
  ana.contact.proofs[0].key = BO
  ana.nostr.hearData(BO, { type: 'ekho/got', body })
  t.equal(msg.state, 'delivered')
})

test('arrivals: anything malformed is passed over', (t) => {
  for (const body of [
    '',
    'null',
    '[]',
    '{"v":2,"got":[]}',
    '{"v":1}',
    '{"v":1,"got":[1]}',
    '{"v":1,"got":[""]}',
    JSON.stringify({ v: 1, got: Array(51).fill('r') }),
    ' '.repeat(9000)
  ]) {
    t.equal(hear(body), null)
  }
  t.deepStrictEqual(hear('{"v":1,"got":["r1"]}'), ['r1'])
})

test('arrivals: turned off in settings', async (t) => {
  const bo = person(ANA)
  const ui = new Ui(bo.messenger, {} as never, { compact: true })
  ui.arrivals = bo.arrivals
  ui.open('messages')
  ui.render()
  await press(ui, 'Delivery reports')
  t.equal(bo.arrivals.on, false)
  await press(ui, 'Delivery reports')
  t.equal(bo.arrivals.on, true)
})
