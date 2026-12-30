import tap from 'bare-tap'
import native from 'bare-native'
import b4a from 'b4a'
import Messenger from '../lib/messenger.ts'
import Ui from '../lib/ui/index.ts'
import { fresh } from '../lib/setup.ts'
import { needsCountry } from '../lib/ui/radio-setup.ts'
import { radioSays } from '../lib/ui/paths.ts'
import { settingsLink } from '../lib/radio-plan.ts'
import { FakeNostr, SettableRadio, texts } from './helpers.ts'

const { test } = tap
const { Window } = native

const EU_868 = 3
const SHORT_FAST = 6
const HOME = { name: 'Valley', psk: b4a.alloc(32, 7) }

function open(t: any, opts: { first?: typeof HOME; connect?: boolean } = {}) {
  const nostr = new FakeNostr()
  const messenger = new Messenger({ mesh: true, nostr: nostr as never })
  const shown: string[] = []
  const own = { connectRadio: () => shown.push('connect'), showRoom() {}, setMesh() {} }
  const ui = new Ui(messenger, own as never, {
    compact: true,
    setup: { ...fresh(), lora: true, mesh: true }
  })
  const window = new Window(380, 800)
  window.content(ui.root)
  window.show()
  t.teardown(() => window.hide())
  const radio = new SettableRadio(messenger, opts.first)
  if (opts.connect !== false) {
    messenger.setRadio(radio as never)
    ui.radio.state = 'on'
  }
  const has = (part: string) => {
    ui.render()
    return texts(ui.root).some((s) => s.toLowerCase().includes(part.toLowerCase()))
  }
  const tap = async (label: string) => {
    ui.render()
    const node = pressable(ui.root, label)
    if (node === null) return t.fail('nothing to tap says ' + label)
    node.emit('pointerdown', { x: 5, y: 5 })
    node.emit('pointerup', { x: 5, y: 5 })
    await new Promise((r) => setTimeout(r, 50))
  }
  return { nostr, messenger, ui, radio, shown, has, tap }
}

function pressable(node: any, label: string): any {
  for (const child of node.children ?? []) {
    const found = pressable(child, label)
    if (found !== null) return found
  }
  return node.listenerCount?.('pointerdown') > 0 && texts(node).includes(label) ? node : null
}

test('a new radio is set for a country in a few taps, and nothing changes before the last', async (t) => {
  const { ui, radio, has, tap } = open(t)
  t.ok(needsCountry(ui))
  t.ok(radioSays(ui).includes('choose your country'))
  ui.setUpRadio('country')
  ui._radioSetup._search.value = 'germ'
  t.notOk(has('Bulgaria'), 'narrowed as it is typed')
  await tap('Germany')
  t.ok(has('what changes'))
  t.ok(has('868 MHz (EU_868)'))
  t.equal(radio.changes.length, 0)
  await tap('Change my radio')
  t.equal(radio.settings.region, EU_868)
  t.ok(has('your radio is restarting'))
  await radio.back(ui)
  t.ok(has('done'))
  t.notOk(needsCountry(ui))
})

test('where people agreed on more, how it is used is asked, and a private first channel moves', async (t) => {
  const { ui, messenger, radio, has, tap } = open(t, { first: HOME })
  messenger.send(messenger.channel!, 'dinner at eight')
  ui.setUpRadio('country')
  await tap('Bulgaria')
  t.notOk(has('change my radio'), 'not before how it is used')
  await tap('I carry it')
  t.ok(has('Valley → the public one'))
  t.ok(has('Bulgaria · anyone nearby can read it'))
  await tap('Change my radio')
  await radio.back(ui)
  t.ok(has('done'))
  t.equal(radio.settings.preset, SHORT_FAST)
  t.deepStrictEqual(
    [...radio.channels.values()].map((c) => c.name),
    ['', 'Valley', 'Bulgaria']
  )
  const moved = messenger.contacts.get(messenger.roomId(1)!)!
  t.equal(messenger.thread(moved).length, 1)
  t.equal(messenger.thread(messenger.channel!).length, 0)

  await tap('Ok')
  ui.setUpRadio('country')
  await tap('Bulgaria')
  await tap('I carry it')
  t.ok(has('Your radio is ready for Bulgaria'))
  t.ok(has('868 MHz · Short Fast'))
  t.notOk(has('change my radio'))
  t.notOk(has('433 MHz'), 'a frequency it is not made for is not offered')
  await tap('Done')
  t.ok(ui.page !== 'radio-setup', 'and there is a way on')
})

test('a country not listed: its frequency by hand', async (t) => {
  const { ui, radio, tap } = open(t)
  ui.setUpRadio('country')
  await tap('TW · 920 to 925 MHz')
  await tap('Change my radio')
  t.equal(radio.settings.region, 8)
})

test('a radio made for another frequency can say so, and keeps it after', async (t) => {
  const { ui, radio, has, tap } = open(t)
  ui.setUpRadio('country')
  await tap('Germany')
  await tap('Frequency and speed')
  t.ok(has('only if your radio or its box says so'))
  await tap('433 MHz')
  t.ok(has('433 MHz (EU_433)'))
  await tap('Change my radio')
  t.equal(radio.settings.region, 2)
  await radio.back(ui)
  await tap('Ok')
  ui.setUpRadio('country')
  await tap('Germany')
  t.ok(has('Your radio is ready for Germany'), 'not sent back to 868')

  await tap('Change')
  await tap('Ukraine')
  await tap('Change my radio')
  t.equal(radio.settings.region, 14, 'nor where the same frequency goes by another name')
})

test('a country with one frequency asks only for the speed', async (t) => {
  const { ui, has, tap } = open(t)
  ui.setUpRadio('country')
  await tap('United States')
  t.notOk(has('Frequency and speed'))
  await tap('Use another speed')
  t.notOk(has('only if your radio or its box says so'))
})

test('settings from a link that it has already say so, and lead back to the chat', async (t) => {
  const { ui, messenger, radio, has, tap } = open(t)
  Object.assign(radio.settings, { region: EU_868, preset: SHORT_FAST })
  const ana = messenger.addContact({ name: 'Ana', nostr: ['a'.repeat(64)] })
  ui.select(ana)
  ui.openLink(settingsLink(radio.settings, [...radio.channels.values()]), ana, true)
  t.ok(has('Your radio has these already'))
  await tap('Done')
  t.equal(ui.page, 'thread')
})

test('another speed says who will not be heard any more', async (t) => {
  const { ui, radio, has, tap } = open(t)
  radio.settings.region = EU_868
  ui.setUpRadio('speed')
  t.notOk(has('Short Turbo'), 'no room for it there')
  await tap('Short Fast')
  t.ok(has("you'll stop hearing radios on 868 MHz Long Fast"))
  await tap('Change my radio')
  t.equal(radio.settings.preset, SHORT_FAST)
})

test('names are checked before the radio is asked', async (t) => {
  const { ui, radio, has, tap } = open(t)
  ui.setUpRadio('name')
  const { _long: long, _short: short } = ui._radioSetup
  t.equal(long.value, 'Hill')
  short.value = 'HILLS'
  await tap('Save')
  t.ok(has('too long'))
  short.value = '🌲'
  await tap('Save')
  t.deepStrictEqual(radio.changes, [{ longName: 'Hill', shortName: '🌲' }])
  await radio.back(ui)
  t.ok(has('done'))
})

test('a position says who sees it, and is shared only once chosen', async (t) => {
  const { ui, radio, has, tap } = open(t)
  ui.setUpRadio('position')
  t.ok(has('everyone nearby'))
  t.equal(radio.changes.length, 0)
  await tap('Within about 3 km')
  t.deepStrictEqual(radio.changes, [{ position: 13 }])
})

test('settings shared never carry a private channel; from a link, they are shown first', async (t) => {
  const { ui, messenger, radio, has, tap } = open(t, { first: HOME })
  Object.assign(radio.settings, { region: EU_868, preset: SHORT_FAST })
  ui.setUpRadio('share')
  t.ok(has('private ones are left out'))
  const url = settingsLink(radio.settings, [...radio.channels.values()])

  Object.assign(radio.settings, { region: EU_868, preset: 0 })
  const ana = messenger.addContact({ name: 'Ana', nostr: ['a'.repeat(64)] })
  ui.openLink(url, ana, false)
  t.equal(ui.page, 'radio-setup')
  t.ok(has('sent as Ana'))
  t.ok(has('Long Fast → Short Fast'))
  t.equal(radio.changes.length, 0)
  await tap('Change my radio')
  t.equal(radio.settings.preset, SHORT_FAST)
})

test('a radio that fails says why, and can be tried again', async (t) => {
  const { ui, radio, has, tap } = open(t)
  radio.fails = 'NO_ANSWER'
  ui.setUpRadio('country')
  await tap('Germany')
  await tap('Change my radio')
  t.ok(has("your radio didn't answer"))
  radio.fails = null
  await tap('Change my radio')
  await radio.back(ui)
  t.ok(has('done'))
})

test('with no radio here, connecting one is right there', async (t) => {
  const { ui, has } = open(t, { connect: false })
  ui.setUpRadio('country')
  t.ok(has('connect your radio first'))
  t.notOk(has('Bulgaria'))
})

test('who sees a position now is who the channels it is told on reach', (t) => {
  const { ui, radio, has } = open(t, { first: HOME })
  radio.channels.set(1, { index: 1, role: 2, name: 'Bulgaria', psk: b4a.from([1]) })
  radio.settings.position = 32
  radio.precisions = new Map([[0, 32]])
  ui.setUpRadio('position')
  t.ok(has('only people in Valley see it'))
  t.ok(has('if you share it, only people in your first channel'))
  radio.channels.set(0, { index: 0, role: 1, name: '', psk: b4a.from([1]) })
  radio.channels.set(2, { index: 2, role: 2, ...HOME })
  radio.precisions = new Map([[2, 32]])
  t.ok(has('now, only people in Valley see it'))
  t.ok(has('if you share it, everyone nearby sees it'), 'before the family alone becomes everyone')
  radio.precisions.set(1, 13)
  t.ok(has('everyone nearby can see it'))
  t.notOk(has('only people in Valley'))
})

test('a frequency only a link gives is said, as nobody around is on it', (t) => {
  const { ui, radio, has } = open(t)
  radio.settings.region = 1
  const slot = { region: 1, preset: 0, slot: 7 }
  ui.setUpRadio({ change: slot, from: null, proven: true })
  t.ok(has('the usual → 7'))
  t.ok(has("you'll stop hearing radios on 915 MHz Long Fast"))
})

test('settings others could not choose are not shared', (t) => {
  const { ui, radio, has } = open(t, { first: HOME })
  Object.assign(radio.settings, { region: 1, preset: 1 })
  ui.setUpRadio('share')
  t.ok(has("can't share these"))
  Object.assign(radio.settings, { region: 27, preset: 0 })
  t.ok(has("can't share these"))
})
