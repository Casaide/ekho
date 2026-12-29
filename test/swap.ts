import tap from 'bare-tap'
import native from 'bare-native'
import Added from '../lib/added.ts'
import Messenger from '../lib/messenger.ts'
import style from '../lib/ui/style.ts'
import Ui from '../lib/ui/index.ts'
import { fresh } from '../lib/setup.ts'
import { npub, shortNpub } from '../lib/npub.ts'
import { FakeNostr, press, texts } from './helpers.ts'

const { test } = tap
const { Window } = native

const OURS = '79be667ef9dcbbac55a06295ce870b07029bfcdb2dce28d959f2815b16f81798'
const THEIRS = 'c6047f9441ed7d6d3045406e95c07cd85c778e4b8cef3ca7abac09b95c709ee5'

function open(t: any, opts: { nostr?: boolean } = {}) {
  const nostr = new FakeNostr() as FakeNostr & { publicKey: string }
  nostr.publicKey = OURS
  const messenger = new Messenger({ nostr: nostr as never })
  new Added(messenger)
  const setup = fresh()
  setup.nostr = opts.nostr ?? true
  const setNostr = (on: boolean) => (setup.nostr = on)
  const ui = new Ui(messenger, { setNostr } as never, { compact: true, setup })
  ui.onboarded = true
  const window = new Window(390, 800)
  window.content(ui.root)
  window.show()
  t.teardown(() => window.hide())
  return { messenger, nostr, ui, says: () => texts(ui.root).join(' ').toLowerCase() }
}

test('someone far away is added by their key, and waits until they add you', async (t) => {
  const { messenger, nostr, ui, says } = open(t)
  ui.openSwap('')
  t.ok(says().includes(shortNpub(OURS)), 'your key to give them')
  ui._swap._key.value = 'nostr:' + npub(THEIRS)
  ui._swap._name.value = 'Sam'
  await press(ui, style.say('add'))

  const sam = messenger.contacts.byNostr(THEIRS)!
  t.equal(sam.name, 'Sam')
  t.ok(sam.saved)
  t.equal(ui.page, 'contact')
  t.equal(ui.selected, sam)
  t.ok(says().includes('waiting for sam to add you'))
  t.equal(ui.reachLine(sam), 'asked')
  const msg = messenger.send(sam, 'hi')
  t.equal(nostr.sends.length, 0, 'nothing goes that they would not take')
  t.equal(messenger.thread(sam)[0], msg)

  ui.back()
  t.equal(ui.page, 'chats', 'the keys are not in the way going back')
  nostr.come({ from: THEIRS, text: 'hello' })
  ui.showInfo(sam)
  t.notOk(says().includes('waiting for sam'))
  t.notEqual(ui.reachLine(sam), 'asked')
})

test('a key that is wrong, or your own, says so and keeps what was typed', async (t) => {
  const { messenger, ui, says } = open(t)
  ui.openSwap('npub1nope')
  await press(ui, style.say('add'))
  t.ok(says().includes("that isn't a key"))
  t.equal(ui._swap._key.value, 'npub1nope')
  ui._swap._key.value = npub(OURS)
  await press(ui, style.say('add'))
  t.ok(says().includes("that's your own key"))
  t.equal(messenger.contacts.all().filter((c) => !c.channel).length, 0)
})

test('someone you have already opens, and stays as they are', async (t) => {
  const { messenger, ui } = open(t)
  const kit = messenger.addContact({ name: 'Kit', nostr: THEIRS, saved: true })
  ui.openSwap(npub(THEIRS))
  ui._swap._name.value = 'Someone'
  await press(ui, style.say('add'))
  t.equal(ui.selected, kit)
  t.equal(kit.name, 'Kit')
  t.equal(kit.alias, null)
  t.deepStrictEqual(kit.added, [])
})

test('a key pasted in search is one tap from being added', async (t) => {
  const { ui } = open(t)
  ui._chats.search(true)
  ui._chats._search.value = npub(THEIRS)
  ui.render()
  await press(ui, style.say('add ' + shortNpub(THEIRS) + ' ›', [shortNpub(THEIRS)]))
  t.equal(ui.page, 'swap')
  t.equal(ui._swap._key.value, npub(THEIRS))
})

test('with nostr off it is turned on first, and a linked device leaves it to the phone', async (t) => {
  const { messenger, ui, says } = open(t, { nostr: false })
  ui.openSwap('')
  t.notOk(says().includes('npub1'))
  await press(ui, style.say('turn on nostr'))
  t.ok(says().includes('npub1'))
  messenger.relay = () => {}
  ui.render()
  t.ok(says().includes('on your phone'))
})
