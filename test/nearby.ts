import tap from 'bare-tap'
import os from 'bare-os'
import path from 'bare-path'
import b4a from 'b4a'
import EventEmitter from 'bare-events'
import Corestore from 'corestore'
import NoiseSecretStream from '@hyperswarm/secret-stream'
import LogCarrier from 'anypath/log'
import Nearby from '../lib/nearby.ts'
import Heard from '../lib/heard.ts'
import Messenger from '../lib/messenger.ts'
import native from 'bare-native'
import Ui from '../lib/ui/index.ts'
import { fresh } from '../lib/setup.ts'
import type Meeting from '../lib/meet.ts'
import type { Card } from '../lib/meet.ts'

const { test } = tap
const { Window } = native

function dir(name: string): string {
  return path.join(os.tmpdir(), 'ekho-test-' + name + '-' + Math.random().toString(16).slice(2))
}

// ble-swarm as Nearby sees it: links come in once their handshake is done.
class FakeBluetooth extends EventEmitter {}

function phone(t: any, name: string) {
  const store = new Corestore(dir(name))
  t.teardown(() => store.close())
  const keyPair = NoiseSecretStream.keyPair()
  const logs = new LogCarrier(store, b4a.alloc(32, name), { name: 'ble' })
  const messenger = new Messenger({ heard: new Heard(), ble: logs as never })
  const bt = new FakeBluetooth()
  const nearby = new Nearby(bt, logs, keyPair.publicKey, {
    known: (key) => messenger.contacts.byBle(key)?.saved === true,
    card: () => ({ name, node: null, nick: name, nostr: null })
  })
  return { bt, keyPair, logs, messenger, nearby, key: b4a.toString(keyPair.publicKey, 'hex') }
}

type Phone = ReturnType<typeof phone>

async function link(a: Phone, b: Phone) {
  const x = new NoiseSecretStream(true, null, { keyPair: a.keyPair })
  const y = new NoiseSecretStream(false, null, { keyPair: b.keyPair })
  for (const s of [x, y, x.rawStream, y.rawStream]) s.on('error', () => {})
  x.rawStream.pipe(y.rawStream).pipe(x.rawStream)
  await Promise.all([x.opened, y.opened])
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

test('only saved contacts may link, unless looking for someone to add', (t) => {
  const p = phone(t, 'a')
  const stranger = b4a.alloc(32, 1)
  t.notOk(p.nearby.shouldConnect(stranger))
  p.messenger.addContact({ name: 'Friend', ble: [b4a.toString(stranger, 'hex')], saved: true })
  t.ok(p.nearby.shouldConnect(stranger), 'a saved contact')
  t.ok(p.nearby.shouldConnect(b4a.alloc(32, 2)) === false)
  p.nearby.look()
  t.ok(p.nearby.shouldConnect(b4a.alloc(32, 2)), 'anyone while looking')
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

  t.equal(a.messenger.routeFor(friend), 'ble')
  const arrived = once(b.messenger, 'message')
  a.messenger.send(friend, 'found you')
  const got = await arrived
  t.equal(got.text, 'found you')
  t.equal(got.contact, me.id)
})

test('done looking, a phone that is not a contact is dropped', async (t) => {
  const a = phone(t, 'ana')
  const b = phone(t, 'bo')
  a.nearby.look()
  const { x } = await link(a, b)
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
  t.equal(a.logs.reaches({ channel: false, addresses: { ble: [ma.log!] } }), 'no')
})

function texts(node: any): string[] {
  const found: string[] = []
  if (typeof node.text === 'string') found.push(node.text)
  for (const child of node.children ?? []) found.push(...texts(child))
  return found
}

function uiFor(p: Phone, own: Record<string, unknown> = {}) {
  const setup = fresh()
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
  const at = shown.indexOf('bluetooth')
  t.ok(at >= 0 && at < shown.indexOf('radio'), 'tried first, before the radio')
  t.ok(shown.includes('phones close by, no radio or internet'))

  ui.open('bluetooth')
  t.ok(texts(ui.root).includes('bluetooth is off'))
  ui.actions.setBluetooth(true)
  ui.render()
  t.equal(turned, true)
  t.ok(texts(ui.root).includes('none of your contacts are in range'))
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
  t.ok(texts(ui.root).some((value) => value.startsWith('looking for a phone close by')))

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
  t.ok(friend.log !== null && friend.log.logs.length === 1, 'and their log')
  t.equal(ui.page, 'thread', 'their conversation opens')
  t.notOk(a.nearby.looking, 'done looking')
  t.deepStrictEqual(
    ui.closeBy().map((c) => c.id),
    [friend.id],
    'close by now'
  )
  t.equal(a.messenger.routeFor(friend), 'ble')
})
