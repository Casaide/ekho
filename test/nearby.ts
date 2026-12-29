import tap from 'bare-tap'
import os from 'bare-os'
import path from 'bare-path'
import b4a from 'b4a'
import EventEmitter from 'bare-events'
import Corestore from 'corestore'
import NoiseSecretStream from '@hyperswarm/secret-stream'
import LogCarrier from 'anypath/log'
import Protomux from 'protomux'
import c from 'compact-encoding'
import crypto from 'hypercore-crypto'
import Nearby, { GLANCE, UNPROVEN, identity, logSecret } from '../lib/nearby.ts'
import Profiling from '../lib/profiling.ts'
import { fakeTimers } from './helpers.ts'
import Heard from '../lib/heard.ts'
import Messenger from '../lib/messenger.ts'
import native from 'bare-native'
import Ui from '../lib/ui/index.ts'
import { fresh } from '../lib/setup.ts'
import type Meeting from '../lib/meet.ts'
import type { Card } from '../lib/meet.ts'
import { low } from './low.ts'

const { test } = tap
const { Window } = native

function dir(name: string): string {
  return path.join(os.tmpdir(), 'ekho-test-' + name + '-' + Math.random().toString(16).slice(2))
}

// ble-swarm as Nearby sees it: links come in once their handshake is done.
class FakeBluetooth extends EventEmitter {
  state = 'on'
}

// A phone: its identity key pair, which it proves on each link, and its
// conversations as logs.
function phone(t: any, name: string, opts = {}) {
  const store = new Corestore(dir(name))
  t.teardown(() => store.close())
  const keyPair = NoiseSecretStream.keyPair()
  const logs = new LogCarrier(store, b4a.alloc(32, name), { answer: 10 })
  const messenger = new Messenger({ heard: new Heard(), logs: logs as never })
  const bt = new FakeBluetooth()
  const nearby = new Nearby(bt, logs, keyPair, {
    known: (key) => messenger.contacts.byBle(key)?.saved === true,
    card: () => ({ name, node: null, nick: name, nostr: null }),
    ...opts
  })
  return { bt, keyPair, logs, messenger, nearby, key: b4a.toString(keyPair.publicKey, 'hex') }
}

type Phone = ReturnType<typeof phone>

// A Bluetooth link, with keys new to this session on both ends.
async function streams() {
  const x = new NoiseSecretStream(true, null)
  const y = new NoiseSecretStream(false, null)
  for (const s of [x, y, x.rawStream, y.rawStream]) s.on('error', () => {})
  x.rawStream.pipe(y.rawStream).pipe(x.rawStream)
  await Promise.all([x.opened, y.opened])
  return { x, y }
}

async function link(a: Phone, b: Phone) {
  const { x, y } = await streams()
  a.bt.emit('connection', x)
  b.bt.emit('connection', y)
  return { x, y }
}

function once(emitter: any, name: string): Promise<any> {
  return new Promise((resolve) => emitter.once(name, resolve))
}

// What the app does once both confirmed: save them, with their phone's key
// and their log, in the conversation started for the meeting.
function save(p: Phone, meeting: Meeting, card: Card) {
  const contact = p.messenger.addContact({ name: card.name, ble: [card.ble!], saved: true })
  p.messenger.addLog(contact, meeting.log!, card.log!)
  return contact
}

test('what a phone is known by and its logs are keyed from never change', (t) => {
  const seed = b4a.alloc(32, 1)
  t.equal(
    b4a.toString(identity(seed).publicKey, 'hex'),
    '7d96f6c51332304a0739255235f9af19bd2bec640c0cb8203849671dc6333c35'
  )
  t.equal(
    b4a.toString(logSecret(seed), 'hex'),
    '526ea19615c53798a220f7398135e5fce59c8a33b327d2bdba222586ceb41f56'
  )
})

test("a saved contact's phone proves who it is and stays linked, whatever key it links with", async (t) => {
  const a = phone(t, 'ana')
  const b = phone(t, 'bo')
  a.messenger.addContact({ name: 'Bo', ble: [b.key], saved: true })
  b.messenger.addContact({ name: 'Ana', ble: [a.key], saved: true })
  const { x } = await link(a, b)
  t.notEqual(b4a.toString(x.remotePublicKey, 'hex'), b.key, 'not the key it is known by')
  while (a.nearby.linked().length === 0) await once(a.nearby, 'update')
  t.deepStrictEqual(a.nearby.linked(), [b.key])

  const gone = once(a.nearby, 'unlink')
  let glances = 0
  a.nearby.glance = () => void glances++
  x.destroy()
  t.equal((await gone) === x, true, 'and says when the link goes')
  await new Promise((resolve) => setTimeout(resolve, 0))
  t.equal(glances, 1, 'and looks whether they are back')
  t.deepStrictEqual(a.nearby.linked(), [])
})

test('a phone that is not a contact is dropped once it says who it is', async (t) => {
  const a = phone(t, 'ana')
  const b = phone(t, 'bo')
  const { x } = await link(a, b)
  await once(x, 'close')
  t.deepStrictEqual(a.nearby.linked(), [])
})

test('a link that never says who it is is dropped', async (t) => {
  const a = phone(t, 'ana', { timeout: 50 })
  const { x } = await streams()
  a.bt.emit('connection', x)
  await once(x, 'close')
  t.pass('dropped')
})

test("a link that proves someone else's key is dropped", async (t) => {
  const a = phone(t, 'ana')
  const b = phone(t, 'bo')
  a.messenger.addContact({ name: 'Bo', ble: [b.key], saved: true })
  const { x, y } = await streams()
  a.bt.emit('connection', x)
  // Bo's key, but signed for another link.
  const channel = Protomux.from(y).createChannel({ protocol: 'ekho/who' })
  const message = channel.addMessage({ encoding: c.raw })
  channel.open()
  const signature = crypto.sign(crypto.randomBytes(32), b.keyPair.secretKey)
  message.send(b4a.concat([b.keyPair.publicKey, signature]))
  await once(x, 'close')
  t.deepStrictEqual(a.nearby.linked(), [])
})

test('only a few links at once may still be proving who they are', async (t) => {
  const a = phone(t, 'ana')
  t.ok(a.nearby.shouldConnect())
  for (let i = 0; i < UNPROVEN; i++) a.bt.emit('connection', (await streams()).x)
  t.notOk(a.nearby.shouldConnect(), 'no more until those prove or go')
})

test('two phones both looking meet, swap keys, and then talk over Bluetooth', async (t) => {
  const a = phone(t, 'ana')
  const b = phone(t, 'bo')
  a.nearby.look()
  b.nearby.look()
  const meetings = Promise.all([once(a.nearby, 'meeting'), once(b.nearby, 'meeting')])
  await link(a, b)
  const [ma, mb]: Meeting[] = await meetings

  const [wa, wb] = await Promise.all([ma.words ?? once(ma, 'words'), mb.words ?? once(mb, 'words')])
  t.deepStrictEqual(wa, wb, 'the same three words on both phones')

  const met = Promise.all([once(ma, 'met'), once(mb, 'met')])
  await Promise.all([ma.card ?? once(ma, 'card'), mb.card ?? once(mb, 'card')])
  ma.confirm()
  mb.confirm()
  const [cardB, cardA]: Card[] = await met
  t.equal(cardB.name, 'bo')
  t.equal(cardB.ble, b.key, "their phone's key")
  t.ok(cardB.log !== null && cardB.log !== undefined, 'and their log')

  const friend = save(a, ma, cardB)
  const me = save(b, mb, cardA)
  a.nearby.stop()
  b.nearby.stop()

  t.equal(a.messenger.routeFor(friend), 'log')
  const arrived = once(b.messenger, 'message')
  a.messenger.send(friend, 'found you')
  const got = await arrived
  t.equal(got.text, 'found you')
  t.equal(got.contact, me.id)
})

test('two phones that just met swap profiles over the same link', async (t) => {
  const a = phone(t, 'ana')
  const b = phone(t, 'bo')
  const pa = new Profiling(a.messenger, { nearby: a.nearby })
  const pb = new Profiling(b.messenger, { nearby: b.nearby })
  pa.profiles.set({ name: 'Ana', about: 'hills', picture: null })
  pb.profiles.set({ name: 'Bo', about: '', picture: null })
  a.nearby.look()
  b.nearby.look()
  const meetings = Promise.all([once(a.nearby, 'meeting'), once(b.nearby, 'meeting')])
  await link(a, b)
  const [ma, mb]: Meeting[] = await meetings
  const met = Promise.all([once(ma, 'met'), once(mb, 'met')])
  await Promise.all([ma.card ?? once(ma, 'card'), mb.card ?? once(mb, 'card')])
  t.equal(pa.profiles.get(b.key), null, 'nothing before they are saved')
  ma.confirm()
  mb.confirm()
  const [cardB, cardA]: Card[] = await met

  const bo = save(a, ma, cardB)
  const ana = save(b, mb, cardA)
  while (pa.from(bo) === null || pb.from(ana) === null) {
    await new Promise((resolve) => setTimeout(resolve, 10))
  }
  t.equal(pa.from(bo)!.profile.name, 'Bo')
  t.equal(pa.from(bo)!.via, 'phone')
  t.equal(pb.from(ana)!.profile.about, 'hills')
})

test('profiles go both ways when one phone saves the other a while before', async (t) => {
  const a = phone(t, 'ana')
  const b = phone(t, 'bo')
  const pa = new Profiling(a.messenger, { nearby: a.nearby })
  const pb = new Profiling(b.messenger, { nearby: b.nearby })
  pa.profiles.set({ name: 'Ana', about: 'hills', picture: null })
  pb.profiles.set({ name: 'Bo', about: '', picture: null })
  a.nearby.look()
  b.nearby.look()
  const meetings = Promise.all([once(a.nearby, 'meeting'), once(b.nearby, 'meeting')])
  await link(a, b)
  const [ma, mb]: Meeting[] = await meetings
  const met = Promise.all([once(ma, 'met'), once(mb, 'met')])
  ma.confirm()
  mb.confirm()
  const [cardB, cardA]: Card[] = await met

  // Ana saves Bo, and what she holds reaches Bo before he saves her.
  const bo = save(a, ma, cardB)
  await new Promise((resolve) => setTimeout(resolve, 100))
  const ana = save(b, mb, cardA)
  while (pa.from(bo) === null || pb.from(ana) === null) {
    await new Promise((resolve) => setTimeout(resolve, 10))
  }
  t.equal(pa.from(bo)!.profile.name, 'Bo')
  t.equal(pb.from(ana)!.profile.name, 'Ana')
})

test('profiles swap on a link that proved itself before profiles started', async (t) => {
  const a = phone(t, 'ana')
  const b = phone(t, 'bo')
  const bo = a.messenger.addContact({ name: 'Bo', ble: [b.key], saved: true })
  const ana = b.messenger.addContact({ name: 'Ana', ble: [a.key], saved: true })
  await link(a, b)
  while (a.nearby.linked().length === 0 || b.nearby.linked().length === 0) {
    await once(a.nearby.linked().length === 0 ? a.nearby : b.nearby, 'update')
  }
  const pa = new Profiling(a.messenger, { nearby: a.nearby })
  const pb = new Profiling(b.messenger, { nearby: b.nearby })
  pa.profiles.set({ name: 'Ana', about: '', picture: null })
  pb.profiles.set({ name: 'Bo', about: '', picture: null })
  while (pa.from(bo) === null || pb.from(ana) === null) {
    await new Promise((resolve) => setTimeout(resolve, 10))
  }
  t.equal(pa.from(bo)!.profile.name, 'Bo')
  t.equal(pb.from(ana)!.profile.name, 'Ana')
})

test('done looking, a phone that is not a contact is dropped', async (t) => {
  const a = phone(t, 'ana')
  const b = phone(t, 'bo')
  a.nearby.look()
  b.nearby.look()
  const { x } = await link(a, b)
  while (a.nearby.linked().length === 0) await once(a.nearby, 'update')
  t.equal(a.nearby.linked().length, 1)
  const closed = once(x, 'close')
  a.nearby.stop()
  await closed
  t.equal(a.nearby.linked().length, 0)
})

test('a phone not looking never meets', async (t) => {
  const a = phone(t, 'ana')
  const b = phone(t, 'bo')
  a.nearby.look()
  let met = false
  a.nearby.on('meeting', () => (met = true))
  b.nearby.on('meeting', () => (met = true))
  await link(a, b)
  await new Promise((resolve) => setTimeout(resolve, 100))
  t.notOk(met)
})

test('a meeting not confirmed leaves no conversation behind', async (t) => {
  const a = phone(t, 'ana')
  const b = phone(t, 'bo')
  a.nearby.look()
  b.nearby.look()
  const meetings = Promise.all([once(a.nearby, 'meeting'), once(b.nearby, 'meeting')])
  await link(a, b)
  const [ma, mb]: Meeting[] = await meetings
  await Promise.all([ma.card ?? once(ma, 'card'), mb.card ?? once(mb, 'card')])
  const refused = once(ma, 'refused')
  mb.refuse()
  await refused
  a.nearby.forget(ma)
  t.equal(a.logs.reaches({ channel: false, addresses: { log: [ma.log!] } }), 'no')
})

test('a meeting you confirmed that drops keeps its log until the next start', async (t) => {
  const a = phone(t, 'ana')
  const b = phone(t, 'bo')
  a.nearby.look()
  b.nearby.look()
  const meetings = Promise.all([once(a.nearby, 'meeting'), once(b.nearby, 'meeting')])
  const { x } = await link(a, b)
  const [ma, mb]: Meeting[] = await meetings
  await Promise.all([ma.card ?? once(ma, 'card'), mb.card ?? once(mb, 'card')])
  ma.confirm()
  const closed = once(ma, 'close')
  x.destroy()
  await closed
  a.nearby.forget(ma)
  t.equal(
    a.logs.reaches({ channel: false, addresses: { log: [ma.log!] } }),
    'maybe',
    'they may have saved you'
  )
})

function texts(node: any): string[] {
  const found: string[] = []
  if (typeof node.text === 'string') found.push(node.text)
  for (const child of node.children ?? []) found.push(...texts(child))
  return found
}

function uiFor(p: Phone, own: Record<string, unknown> = {}) {
  const setup = fresh()
  setup.bluetooth = false // as before onboarding turns it on
  const noop = () => {}
  const actions = new Proxy(own, { get: (target, key) => target[key as string] ?? noop })
  const ui = new Ui(p.messenger, actions as never, { compact: true, setup, nearby: p.nearby })
  const window = new Window(380, 800)
  window.content(ui.root)
  window.show()
  return { ui, setup, window }
}

test('bluetooth in settings: off until turned on, with its own screen', (t) => {
  const p = phone(t, 'ana')
  let turned: boolean | null = null
  const { ui, setup, window } = uiFor(p, {
    setBluetooth: (on: boolean) => {
      turned = on
      setup.bluetooth = on
    }
  })
  t.teardown(() => window.hide())

  ui.open('settings')
  const shown = texts(ui.root)
  const at = shown.indexOf('Bluetooth')
  t.ok(at >= 0 && at < shown.indexOf('Radio'), 'tried first, before the radio')
  t.ok(shown.includes('Phones close by, no radio or internet'))

  ui.open('bluetooth')
  t.ok(texts(ui.root).includes('Phones close by'), 'its switch')
  t.notOk(low(texts(ui.root)).includes('no contacts close by'), 'off')
  ui.actions.setBluetooth(true)
  ui.render()
  t.equal(turned, true)
  t.ok(texts(ui.root).includes('No contacts close by'))

  ui.open('settings')
  t.ok(texts(ui.root).includes('None of your contacts close by'))
  t.equal(ui.role('log'), 'ready', 'ready, not off, while on and nobody is near')
  ;(p.bt as any).state = 'waiting'
  ui.render()
  t.ok(texts(ui.root).includes("Your phone's Bluetooth is off"))
  t.equal(ui.role('log'), 'off')
})

test('adding in person over bluetooth: looking, the words, saved, and close by', async (t) => {
  const a = phone(t, 'ana')
  const b = phone(t, 'bo')
  const { ui, setup, window } = uiFor(a, {
    setBluetooth: (on: boolean) => (setup.bluetooth = on)
  })
  t.teardown(() => window.hide())

  ui.lookNearby()
  t.equal(ui.page, 'meet')
  t.ok(setup.bluetooth, 'turned on to look')
  t.ok(a.nearby.looking)
  t.ok(texts(ui.root).some((value) => value.startsWith('Looking')))

  b.nearby.look()
  const theirs = once(b.nearby, 'meeting')
  const shown = new Promise<Meeting>((resolve) => a.nearby.once('meeting', resolve))
  await link(a, b)
  const mine = await shown
  ui.meet(mine)
  const other: Meeting = await theirs
  await (mine.card ?? once(mine, 'card'))
  ui.render()
  t.ok(texts(ui.root).includes('bo'), 'their name')

  const saved = once(a.messenger, 'contacts')
  ui._meet.confirm(mine)
  await (other.card ?? once(other, 'card'))
  other.confirm()
  await once(mine, 'met')
  await saved

  const friend = a.messenger.contacts.byBle(b.key)!
  t.ok(friend.saved, 'saved, with their phone')
  t.ok(
    friend.conversations.length === 1 && friend.conversations[0].logs.length === 1,
    'and their log'
  )
  t.equal(ui.page, 'thread', 'their conversation opens')
  t.notOk(a.nearby.looking, 'done looking')
  t.deepStrictEqual(
    ui.closeBy().map((c) => c.id),
    [friend.id],
    'close by now'
  )
  t.equal(a.messenger.routeFor(friend), 'log')

  ui.open('settings')
  const settings = texts(ui.root)
  t.ok(settings.includes('bo close by'), 'settings says who is close by')
  t.equal(ui.role('log'), 'in use', 'and bluetooth shows in use')
  t.ok(ui.overview().head.endsWith('bluetooth'), 'the status line says bluetooth too')
})

test('phones close by are searched for while looking to add someone', async (t) => {
  const searches: boolean[] = []
  const a = phone(t, 'ana', { search: (on: boolean) => searches.push(on) })
  const b = phone(t, 'bo')
  a.messenger.addContact({ name: 'Bo', ble: [b.key], saved: true })
  b.messenger.addContact({ name: 'Ana', ble: [a.key], saved: true })
  t.deepStrictEqual(searches, [], 'not all the time')
  a.nearby.look()
  t.deepStrictEqual(searches, [true])
  await link(a, b)
  while (a.nearby.linked().length === 0) await once(a.nearby, 'update')
  a.nearby.stop()
  t.deepStrictEqual(searches, [true, false])
  t.deepStrictEqual(a.nearby.linked(), [b.key], 'a contact stays linked after')
})

test('a search that cannot start with Bluetooth off is a warning, never thrown', (t) => {
  const { nearby } = phone(t, 'ana', {
    search: () => {
      throw new Error('BT Adapter is not turned on')
    }
  })
  const warned: string[] = []
  nearby.on('warning', (err) => warned.push((err as Error).message))
  nearby.look()
  t.deepStrictEqual(warned, ['BT Adapter is not turned on'])
  t.equal(nearby.looking, true)
})

test('a short search for contacts, only while one of them is not linked', (t) => {
  const timers = fakeTimers()
  let on = false
  let missing = false
  const { bt, nearby } = phone(t, 'ana', {
    search: (want: boolean) => (on = want),
    missing: () => missing,
    timers
  })
  nearby.glance()
  t.equal(on, false, 'nobody to find')
  missing = true
  bt.state = 'waiting'
  nearby.glance()
  t.equal(on, false, "the phone's bluetooth is off")
  bt.state = 'on'
  nearby.glance()
  t.equal(on, true)
  timers.tick(GLANCE)
  t.equal(on, false)

  nearby.glance()
  nearby.look()
  timers.tick(GLANCE)
  t.equal(on, true, 'looking goes on past it')
  nearby.away(true)
  t.equal(on, false, 'and waits while ekho is off screen')
  nearby.away(false)
  t.equal(on, true)
  nearby.stop()
  t.equal(on, false)
})

test('leaving add in person any way ends the search; a chat only bluetooth reaches starts one', (t) => {
  const a = phone(t, 'ana')
  const bo = a.messenger.addContact({ name: 'Bo', ble: ['b0'.repeat(32)], saved: true })
  a.messenger.addLog(bo, 'talk', { key: 'a1'.repeat(32), encryption: 'a2'.repeat(32) })
  const cy = a.messenger.addContact({ name: 'Cy', nick: 'cy' })
  let glances = 0
  a.nearby.glance = () => void glances++
  const { ui, setup, window } = uiFor(a, { setBluetooth: () => (setup.bluetooth = true) })
  t.teardown(() => window.hide())
  ui.lookNearby()
  ui.render()
  t.equal(a.nearby.looking, true)
  ui.select(cy)
  t.equal(a.nearby.looking, false, 'as when a notification is tapped')
  t.equal(glances, 0)
  ui.goBack()
  t.notEqual(ui.page, 'meet', 'back skips the search that ended')
  ui.select(bo)
  t.equal(glances, 1)
})
