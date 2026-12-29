import tap from 'bare-tap'
import native from 'bare-native'
import Messenger from '../lib/messenger.ts'
import Link from '../lib/link.ts'
import RadioChoice from '../lib/radio-choice.ts'
import Towns from '../lib/towns.ts'
import townList from '../lib/towns.txt' with { type: 'binary' }
import Ui from '../lib/ui/index.ts'
import Watching from '../lib/watching.ts'
import { fresh } from '../lib/setup.ts'
import look, { apply, followSystem } from '../lib/theme.ts'
import { center } from 'anypath/geohash'
import { FakeGeo, texts } from './helpers.ts'

const { test } = tap
const { Window } = native

const OURS = { ble: 'aa:bb', node: '!0e8666a6', usb: null, name: 'Maya' }

function show(t: any, ui: any) {
  const window = new Window(390, 800)
  window.content(ui.root)
  window.show()
  t.teardown(() => window.hide())
}

const signs = (node: any): string[] => [
  ...(node.icon === undefined ? [] : [node.icon]),
  ...(node.children ?? []).flatMap(signs)
]

function open(t: any, chosen: typeof OURS | null) {
  const radio = new Link('radio', () => new Promise(() => {}))
  const messenger = new Messenger({ mesh: true })
  const setup = { ...fresh(), lora: true, mesh: true }
  const choice = new RadioChoice(chosen)
  const ui = new Ui(messenger, { wore() {} } as never, { compact: true, setup, radio, choice })
  ui.onboarded = true
  show(t, ui)
  return { ui, messenger, radio }
}

test('the radio’s own channel is there before the radio, breathing until it is', (t) => {
  const { ui, messenger, radio } = open(t, OURS)
  messenger.setRadioChannels([{ index: 0, role: 1, name: 'Home', private: true } as never])
  messenger.setRadioChannels([])
  ui.open('chats')
  ui.render()
  t.ok(texts(ui._chats.root).includes('Home'), 'by the name the radio said last')
  t.notOk(signs(ui._chats.root).includes('radio'), 'still while nothing is being connected')

  radio.start()
  ui.render()
  t.equal(radio.state, 'connecting')
  t.ok(signs(ui._chats._list).includes('radio'))
  const home = messenger.contacts.get('mesh')!
  ui.select(home)
  ui.render()
  t.ok(signs(ui._thread.root).includes('radio'), 'and in it')
  t.notOk(
    texts(ui.root).some((words) => /waiting/i.test(words)),
    'with no words for it'
  )
  radio.stop()
  ui.render()
  t.notOk(signs(ui._thread.root).includes('radio'))
})

test('with no radio ever connected, its channel is not in chats', (t) => {
  const { ui } = open(t, null)
  ui.open('chats')
  ui.render()
  t.notOk(ui._chats.root.children.flatMap(texts).includes('mesh'))
})

test('the map: a number is tapped for its area, which is marked off', async (t) => {
  const geo = new FakeGeo()
  const now = 10 * 3_600_000
  const messenger = new Messenger({ geo: geo as never, now: () => now })
  messenger.towns = new Towns(townList as never)
  const setup = { ...fresh(), mapPeople: true }
  const watching = new Watching(() => {})
  const ui: any = new Ui(messenger, {} as never, { compact: true, setup, watching })
  show(t, ui)
  geo.busy.u24q4 = { here: 5, messages: 9, last: now - 3 * 60_000 }
  ui.open('map')
  const map = ui._map
  while (map._size.width === 0) await new Promise((r) => setTimeout(r, 20))
  map.look = { ...center('u24q4'), scale: 2000 }
  ui.render()
  const [{ rect }] = map._bubbles
  map.tap(rect.x + rect.width / 2, rect.y + 5)
  t.equal(map.picked.cell, 'u24q4')
  t.ok(texts(map._panel).includes('5 people here · last message 3m ago'))
})

test('a page is made once it is asked for', (t) => {
  const { ui } = open(t, null)
  t.equal(ui._if('_about'), null)
  ui.open('about')
  t.equal(ui._if('_about'), ui._about)
  ui._wear('night')
  t.equal(ui.page, 'about')
  t.equal(ui._if('_storage'), null, 'nor by another look')
})

test('dark or light by itself: what is being written stays, and it changes once left', (t) => {
  let night = false
  followSystem(() => night)
  t.teardown(() => {
    followSystem(() => false)
    apply('auto')
  })
  const { ui } = open(t, null)
  ui.setTheme('auto')
  ui.open('swap')
  const page = ui._if('_swap')
  night = true
  ui.darkened()
  t.equal(ui._if('_swap'), page, 'the page it was on')
  t.equal(look.current.night, false)
  ui.goBack()
  ui.render()
  t.equal(look.current.night, true)
})

test('ekho opens on the chats alone: finding people is made after, or when it’s asked for', (t) => {
  const { ui } = open(t, OURS)
  const chats = (ui as any)._chats
  t.equal(chats._begins, null, 'no first page, with a chat there')
  t.equal(chats._found, null)

  ui._chats.search(true)
  t.equal(chats._found.root.style.display, 'flex')
  t.equal(chats._list.style.display, 'none')
  ui._chats.search(false)
  t.equal(chats._found.root.style.display, 'none')

  const other = open(t, OURS).ui
  other._chats.warm()
  t.equal((other as any)._chats._found.root.style.display, 'none', 'made, and not shown')
})

test('held as ekho starts, it draws once with all it was given, or by itself after', async (t) => {
  const make = () => {
    const messenger = new Messenger({ mesh: true })
    const setup = { ...fresh(), lora: true, mesh: true }
    const choice = new RadioChoice(OURS)
    const opts = { compact: true, onboarded: true, setup, choice, held: true }
    return new Ui(messenger, { wore() {} } as never, opts)
  }
  const ui = make()
  show(t, ui)
  let drawn = 0
  const chats = ui._chats as any
  const list = chats._renderList
  chats._renderList = function () {
    drawn++
    list.call(this)
  }
  ui.setWidth(390)
  ui.render()
  t.equal(drawn, 0)
  ui.release()
  t.equal(drawn, 1)
  ui.release()
  t.equal(drawn, 1, 'only what was held')

  const left = make()
  show(t, left)
  t.equal((left._chats as any)._rows.size, 0)
  await new Promise((resolve) => setTimeout(resolve, 20))
  t.ok((left._chats as any)._rows.size > 0, 'never left undrawn')
})
