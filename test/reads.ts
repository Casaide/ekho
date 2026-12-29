import tap from 'bare-tap'
import native from 'bare-native'
import Messenger from '../lib/messenger.ts'
import Reads, { hear, joinedReads } from '../lib/reads.ts'
import { portable } from '../lib/restore.ts'
import Ui from '../lib/ui/index.ts'
import { FakeNostr, press, settle, texts } from './helpers.ts'

const { test } = tap
const { Window } = native

const ANA = '79be667ef9dcbbac55a06295ce870b07029bfcdb2dce28d959f2815b16f81798'
const BO = 'c6047f9441ed7d6d3045406e95c07cd85c778e4b8cef3ca7abac09b95c709ee5'

let clock = 1_790_000_000_000

function person(key: string, other: string, name: string, { on = false } = {}) {
  const nostr = new FakeNostr()
  const now = () => clock++
  const messenger = new Messenger({ nostr: nostr as never, now })
  nostr.relay(true)
  messenger.setKeys({
    nostr: { publicKey: key, secretKey: new Uint8Array(32).fill(1) },
    ble: { publicKey: new Uint8Array(32), secretKey: new Uint8Array(64) },
    irc: null
  })
  const contact = messenger.contacts.add({ nostr: other, name })
  messenger.save(contact, true)
  const reads = new Reads(messenger, { gather: 0 })
  if (on) reads.set(true)
  return { key, nostr, messenger, contact, reads, said: [] as any[] }
}

type Person = ReturnType<typeof person>

// What each sent over Nostr reaches the other, and counts as taken by a relay.
function talk(a: Person, b: Person) {
  for (let round = 0; round < 10; round++) {
    let some = false
    for (const [from, to] of [
      [a, b],
      [b, a]
    ]) {
      for (const { out } of from.nostr.sends.splice(0) as any[]) {
        some = true
        if (out.data) {
          from.said.push(JSON.parse(out.data.body))
          to.nostr.hearData(from.key, out.data)
        } else {
          const all = from.messenger.thread(from.contact)
          const { rumor } = all.filter((m) => m.text === out.text).at(-1)!
          to.nostr.hear(from.key, out.text, undefined, rumor)
        }
      }
    }
    if (!some) return
  }
  throw new Error('they never stop')
}

const last = (p: Person) => p.messenger.thread(p.contact).at(-1)!

function couple(a = true, b = true) {
  return { ana: person(ANA, BO, 'bo', { on: a }), bo: person(BO, ANA, 'ana', { on: b }) }
}

test('reads: a message read is said to be, once both have it on', (t) => {
  const { ana, bo } = couple()
  ana.messenger.send(ana.contact, 'hi')
  talk(ana, bo)
  t.equal(last(ana).read, undefined)
  t.deepStrictEqual(bo.said, [], 'nothing before there is something read')
  bo.messenger.markRead(bo.contact)
  talk(ana, bo)
  t.equal(last(ana).read, true)
  t.deepStrictEqual(bo.said[0].read, [], 'what was read is named only to who has it on')

  ana.messenger.send(ana.contact, 'and again')
  ana.messenger.send(ana.contact, 'third')
  talk(ana, bo)
  t.notEqual(last(ana).read, true)
  bo.messenger.markRead(bo.contact)
  talk(ana, bo)
  t.ok(ana.messenger.thread(ana.contact).every((m) => m.read === true))
  const { length } = bo.said
  bo.messenger.markRead(bo.contact)
  talk(ana, bo)
  t.equal(bo.said.length, length, 'said once')
})

test('reads: with one of them off, neither sees any, and nothing read is named', (t) => {
  for (const [a, b] of [
    [true, false],
    [false, true],
    [false, false]
  ]) {
    const { ana, bo } = couple(a, b)
    ana.messenger.send(ana.contact, 'hi')
    bo.messenger.send(bo.contact, 'hello')
    talk(ana, bo)
    ana.messenger.markRead(ana.contact)
    bo.messenger.markRead(bo.contact)
    talk(ana, bo)
    for (const p of [ana, bo]) {
      t.ok(p.messenger.thread(p.contact).every((m) => m.read !== true))
      t.ok(p.said.every((s) => s.read.length === 0))
    }
    if (!a && !b) t.equal(ana.said.length + bo.said.length, 0, 'not a word')
  }
})

test('reads: turned off, they are told, and no more is said', (t) => {
  const { ana, bo } = couple()
  ana.messenger.send(ana.contact, 'hi')
  talk(ana, bo)
  bo.messenger.markRead(bo.contact)
  talk(ana, bo)
  bo.reads.set(false)
  talk(ana, bo)
  t.equal(ana.contact.reads!.theirs!.on, false)
  const { length } = bo.said
  ana.messenger.send(ana.contact, 'more')
  talk(ana, bo)
  bo.messenger.markRead(bo.contact)
  talk(ana, bo)
  t.equal(bo.said.length, length)
  t.notEqual(last(ana).read, true)
  // On again: only what comes from then on.
  bo.reads.set(true)
  talk(ana, bo)
  t.notEqual(last(ana).read, true)
  ana.messenger.send(ana.contact, 'and more')
  talk(ana, bo)
  bo.messenger.markRead(bo.contact)
  talk(ana, bo)
  t.equal(last(ana).read, true)
  t.notEqual(ana.messenger.thread(ana.contact).at(-2)!.read, true)
})

test('reads: with no relay up, it is said once one is', (t) => {
  const { ana, bo } = couple()
  ana.messenger.send(ana.contact, 'hi')
  talk(ana, bo)
  bo.nostr.relay(false)
  bo.messenger.markRead(bo.contact)
  talk(ana, bo)
  t.deepStrictEqual(bo.said, [])
  bo.nostr.relay(true)
  talk(ana, bo)
  t.equal(last(ana).read, true)
})

test('reads: one that still has no way waits, this run and the next', (t) => {
  const { ana, bo } = couple()
  ana.messenger.send(ana.contact, 'hi')
  talk(ana, bo)
  bo.nostr.relay(false)
  bo.messenger.markRead(bo.contact)
  // Something changed, and it's no way to them.
  bo.messenger.paths.emit('update')
  bo.messenger.paths.emit('update')
  t.deepStrictEqual(bo.said, [])

  const state = JSON.parse(JSON.stringify(bo.messenger))
  const nostr = new FakeNostr()
  const messenger = new Messenger({ nostr: nostr as never, now: () => clock++, state })
  const reads = new Reads(messenger, { gather: 0, state: bo.reads.toJSON() })
  messenger.paths.emit('update')
  t.equal(nostr.sends.length, 0)
  nostr.relay(true)
  t.equal(nostr.sends.length, 1, 'said once one is up')
  t.ok(reads.on)
})

test('reads: someone with no private way for it never holds ekho up', (t) => {
  const nostr = new FakeNostr()
  const messenger = new Messenger({ nostr: nostr as never })
  nostr.relay(true)
  const contact = messenger.contacts.add({ bitchat: ['ab'.repeat(32)], name: 'ana' })
  messenger.save(contact, true)
  new Reads(messenger, { gather: 0 }).set(true)
  const file = { id: 'cd'.repeat(16), name: 'voice.m4a', size: 5000 }
  messenger.file(contact, file as never, { via: 'bitchat' } as never)
  messenger.markRead(contact)
  messenger.paths.emit('update')
  t.equal(nostr.sends.length, 0)
})

test('reads: only what it should be is taken, and nothing older', (t) => {
  const { ana, bo } = couple()
  const now = clock
  t.equal(hear('no', now), null)
  t.equal(hear('null', now), null)
  t.equal(hear(JSON.stringify({ v: 1, on: 1, at: now, read: [] }), now), null)
  t.equal(hear(JSON.stringify({ v: 1, on: true, at: now + 1e10, read: [] }), now), null)
  t.equal(hear(JSON.stringify({ v: 1, on: true, at: now, read: [5] }), now), null)
  t.equal(hear(JSON.stringify({ v: 1, on: true, at: now, read: Array(21).fill('a') }), now), null)
  const old = JSON.stringify({ v: 1, on: false, at: now - 1000, read: [] })
  ana.messenger.send(ana.contact, 'hi')
  talk(ana, bo)
  bo.messenger.markRead(bo.contact)
  talk(ana, bo)
  ana.nostr.hearData(BO, { type: 'ekho/read', body: old })
  t.equal(ana.contact.reads!.theirs!.on, true)
})

test('reads: saved, and as it was next run', (t) => {
  const { ana, bo } = couple()
  ana.messenger.send(ana.contact, 'hi')
  talk(ana, bo)
  bo.messenger.markRead(bo.contact)
  talk(ana, bo)
  const state = JSON.parse(JSON.stringify([bo.messenger.toJSON(), bo.reads]))
  const nostr = new FakeNostr()
  const messenger = new Messenger({ nostr: nostr as never, state: state[0] })
  nostr.relay(true)
  const again = new Reads(messenger, { state: state[1], gather: 0 })
  t.equal(again.on, true)
  t.equal(nostr.sends.length, 0, 'said already')
  const linked = new Reads(messenger, { state: state[1], off: true })
  linked.set(false)
  t.equal(linked.on, true, 'the phone has the say')
})

test('reads: a restored phone says anew that it is on, and is believed', (t) => {
  const { ana, bo } = couple()
  ana.messenger.send(ana.contact, 'hi')
  talk(ana, bo)
  bo.messenger.markRead(bo.contact)
  talk(ana, bo)
  const saved = { messenger: bo.messenger.toJSON(), reads: bo.reads.toJSON() }
  const backup = portable(JSON.parse(JSON.stringify(saved)), bo.messenger.now())
  // Turned off after it was made, and heard to be.
  bo.reads.set(false)
  talk(ana, bo)
  t.equal(ana.contact.reads!.theirs!.on, false)

  bo.contact.reads = backup.messenger.contacts[0].reads
  bo.reads = new Reads(bo.messenger, { state: backup.reads, gather: 0 })
  ana.messenger.send(ana.contact, 'back?')
  talk(ana, bo)
  bo.messenger.markRead(bo.contact)
  talk(ana, bo)
  t.equal(ana.contact.reads!.theirs!.on, true)
  t.equal(last(ana).read, true)
})

test('reads: chosen for one person, whatever it is for everyone', (t) => {
  const { ana, bo } = couple(false, true)
  ana.reads.setWith(ana.contact, true)
  ana.messenger.send(ana.contact, 'hi')
  talk(ana, bo)
  bo.messenger.markRead(bo.contact)
  talk(ana, bo)
  t.equal(ana.reads.on, false, 'off for everyone else')
  t.equal(last(ana).read, true)

  // Off for one, though on for everyone; and turning that off and on is not about them.
  bo.reads.setWith(bo.contact, false)
  talk(ana, bo)
  t.equal(ana.contact.reads!.theirs!.on, false, 'they are told')
  bo.reads.set(false)
  bo.reads.set(true)
  ana.messenger.send(ana.contact, 'more')
  talk(ana, bo)
  bo.messenger.markRead(bo.contact)
  talk(ana, bo)
  t.notEqual(last(ana).read, true)

  const state = JSON.parse(JSON.stringify([bo.messenger.toJSON(), bo.reads]))
  const messenger = new Messenger({ nostr: new FakeNostr() as never, state: state[0] })
  const again = new Reads(messenger, { state: state[1], gather: 0 })
  t.equal(again.with(messenger.contacts.byNostr(ANA)!).on, false, 'kept')
  t.equal(again.on, true)
})

test('reads: on for one person alone, it is said anew by a restored phone', (t) => {
  const { ana, bo } = couple(true, false)
  bo.reads.setWith(bo.contact, true)
  ana.messenger.send(ana.contact, 'hi')
  talk(ana, bo)
  bo.messenger.markRead(bo.contact)
  talk(ana, bo)
  t.equal(last(ana).read, true)
  const saved = { messenger: bo.messenger.toJSON(), reads: bo.reads.toJSON() }
  const backup = portable(JSON.parse(JSON.stringify(saved)), bo.messenger.now())
  bo.contact.reads = backup.messenger.contacts[0].reads
  bo.reads = new Reads(bo.messenger, { state: backup.reads, gather: 0 })
  t.ok(bo.contact.reads!.mine!.at > 0)
  ana.messenger.send(ana.contact, 'back?')
  talk(ana, bo)
  bo.messenger.markRead(bo.contact)
  talk(ana, bo)
  t.equal(last(ana).read, true)
})

test('reads: two contacts made one keep a no said to either', (t) => {
  const theirs = { on: true, at: 5 }
  const one = { theirs, said: 7, last: 'a' }
  const two = { theirs: null, said: 9, last: null, mine: { on: false, at: 8 } }
  t.deepStrictEqual(joinedReads(one, two), { ...one, said: 9, mine: { on: false, at: 10 } })
  t.deepStrictEqual(joinedReads(two, one)?.mine, { on: false, at: 10 })
  t.deepStrictEqual(joinedReads(null, two)?.mine, { on: false, at: 10 })
  t.deepStrictEqual(joinedReads(one, null), one)
  t.equal(joinedReads(null, null), null)
})

test('ticks in place of words, for how far ours got', async (t) => {
  const { ana, bo } = couple()
  const ui = new Ui(ana.messenger, {} as never, { compact: true })
  ui.reads = ana.reads
  const window = new Window(380, 800)
  window.content(ui.root)
  window.show()
  t.teardown(() => window.hide())
  ana.messenger.send(ana.contact, 'hi')
  talk(ana, bo)
  ui.select(ana.contact)
  ui.render()
  const says = (word: string) => (ui.render(), texts(ui.root).includes(word))
  t.ok(says('Sent'))
  bo.messenger.markRead(bo.contact)
  talk(ana, bo)
  t.ok(says('Read'))

  ui.open('messages')
  ui.render()
  await settle()
  t.ok(texts(ui.root).includes('See what was read, once you both have this on') === false)
  await press(ui, 'Ticks')
  t.equal(ui.ticks, true)
  await press(ui, 'Read marks')
  t.equal(ana.reads.on, false)
  ui.select(ana.contact)
  t.notOk(says('Read'))
  ana.nostr.relay(false)
  ana.messenger.send(ana.contact, 'later')
  t.ok(
    texts((ui.render(), ui.root)).some(
      (s) => s.startsWith('Waiting') || s === 'Sending' || s.startsWith('Failed')
    ),
    'what waits is still in words'
  )

  ui.open('contact')
  ui.render()
  await settle()
  await press(ui, 'Read marks')
  t.equal(ana.reads.with(ana.contact).on, true, 'for one person, on their own page')
  t.equal(ana.reads.on, false)
})
