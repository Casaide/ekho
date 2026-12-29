import tap from 'bare-tap'
import native from 'bare-native'
import { gallery } from '../lib/gallery.ts'
import Messenger from '../lib/messenger.ts'
import Ui from '../lib/ui/index.ts'
import type { Message } from '../lib/types.ts'
import { FakeRadio, press, texts } from './helpers.ts'
import { low } from './low.ts'

const { test } = tap
const { Window } = native

const HUT = 'https://example.test/hut'
const MAP = 'https://example.test/map'

const said = (id: number, text: string, more: object = {}) =>
  ({ id, text, state: 'received', ...more }) as Message

test('what was shared in a chat: files and links, the latest first, each link once', (t) => {
  const thread = [
    said(1, 'look ' + HUT),
    said(2, 'and ' + MAP + ' too'),
    said(3, '📎 trip.pdf', { file: { id: 'a', name: 'trip.pdf', size: 1 } }),
    said(4, HUT + ' again'),
    said(5, '📎 trip.gpx', { file: { id: 'b', name: 'trip.gpx', size: 1 } })
  ]
  const { files, links } = gallery(thread)
  t.deepStrictEqual(
    files.map((m) => m.id),
    [5, 3]
  )
  t.deepStrictEqual(
    links.map(({ url, msg }) => [url, msg.id]),
    [
      [HUT, 4],
      [MAP, 2]
    ]
  )
  t.equal(thread[0].id, 1, 'the chat is left as it was')
})

test('a link a reply only quotes was not shared by it, nor is a position a page', (t) => {
  const { links } = gallery([
    said(1, '↩️ "lena: ' + HUT + '": nice'),
    said(2, '↩️ "lena: which map": ' + MAP),
    said(4, 'left ' + HUT, { notice: true }),
    said(
      3,
      '📍 https://www.openstreetmap.org/?mlat=41.83480&mlon=23.48850#map=15/41.83480/23.48850'
    )
  ])
  t.deepStrictEqual(
    links.map(({ url }) => url),
    [MAP]
  )
})

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

function chat(t: any, { compact = true } = {}) {
  const messenger = new Messenger()
  const known = new Map<string, any>()
  const asked = new Set<string>()
  const previews = {
    get(url: string) {
      asked.add(url)
      return known.get(url) ?? null
    },
    cleared: new Set(),
    held: (url: string) => known.get(url),
    tried: (url: string) => known.has(url),
    on() {}
  }
  const opened: string[] = []
  const actions = { openUrl: (url: string) => opened.push(url) }
  const ui = new Ui(messenger, actions as never, { compact, previews: previews as never })
  if (!compact) ui.setWidth(1200)
  const window = new Window(compact ? 380 : 1200, 800)
  window.content(ui.root)
  window.show()
  t.teardown(() => window.hide())
  const radio = new FakeRadio()
  messenger.setRadio(radio as never)
  let id = 1000
  const hear = (text: string, from = '!a1b2c3d4', name = 'lena') =>
    radio.emit('message', {
      from,
      name,
      text,
      snr: 1,
      rssi: -90,
      hops: 0,
      direct: true,
      id: id++
    })
  hear('hello')
  const lena = messenger.contacts.byNode('!a1b2c3d4')!
  messenger.save(lena, true)
  return { messenger, ui, hear, lena, known, asked, opened }
}

function bubbles(node: any): any[] {
  return [...(node.icon === 'message' ? [node] : []), ...(node.children ?? []).flatMap(bubbles)]
}

async function tap1(ui: Ui, node: any): Promise<void> {
  node.emit('pointerdown', { x: 2, y: 2 })
  node.emit('pointerup', { x: 2, y: 2 })
  await wait(50)
  ui.render()
}

test("someone's info leads to the links in their chat, and each to its message", async (t) => {
  const { messenger, ui, hear, lena, known, opened } = chat(t)
  ui.select(lena)
  ui.toggleInfo()
  t.notOk(low(texts(ui.root)).includes('photos, files and links'), 'not with nothing shared')
  ui.back()

  hear('the hut: ' + HUT)
  for (let i = 0; i < 100; i++) hear('message ' + i)
  hear(MAP)
  ui.toggleInfo()
  t.ok(texts(ui.root).includes('2 links'))
  await press(ui, 'Photos, files and links')
  t.equal(ui.page, 'gallery')
  t.ok(texts(ui.root).includes('lena'))
  t.ok(texts(ui.root).includes('example.test/hut'), 'its address until its page says more')

  known.set(HUT, { title: 'Ridge hut', image: null })
  known.set(MAP, null)
  ui.render()
  const list = texts(ui._gallery._list)
  t.ok(list.indexOf('example.test/map') < list.indexOf('Ridge hut'), 'the latest first')
  await press(ui, 'Ridge hut')
  t.deepStrictEqual(opened, [HUT])
  t.equal(ui.page, 'gallery', 'still here to come back to')

  await tap1(ui, bubbles(ui._gallery._list)[1])
  t.equal(ui.page, 'thread')
  const original = messenger.thread(lena).find((m) => m.text.includes(HUT))!
  const thread = ui._thread as any
  for (let i = 0; i < 100 && thread._anchor !== null; i++) await wait(50)
  await wait(500)
  const node = thread._views.get(original.id)
  t.ok(node !== undefined && thread._inView(node), 'at that message, far up')
  ui.goBack()
  t.equal(ui.page, 'chats', 'back is as from any chat')
})

test('photos, files and links share the width between them, each a tap', async (t) => {
  const { messenger, ui, hear, lena } = chat(t)
  hear(HUT)
  messenger
    .thread(lena)
    .push(said(5, '📎 trip.pdf', { file: { id: 'a', name: 'trip.pdf', size: 1 } }))
  ui.showInfo(lena)
  await press(ui, 'Photos, files and links')
  await wait(100)
  const tabs = () => (ui._gallery as any)._tabs.children.map((tab: any) => tab.measure().width)
  t.deepStrictEqual(tabs(), [190, 190])
  t.ok(texts(ui._gallery._list).includes('trip.pdf'))
  await press(ui, 'Links · 1')
  await wait(100)
  t.deepStrictEqual(tabs(), [190, 190])
  t.notOk(low(texts(ui._gallery._list)).includes('trip.pdf'))
})

test('a link that waits for a yes in the chat asks nothing of its site here', async (t) => {
  const { messenger, ui, hear, asked, opened } = chat(t)
  hear('win: ' + HUT, '!99999999', 'someone')
  const someone = messenger.contacts.byNode('!99999999')!
  ui.showInfo(someone)
  await press(ui, 'Photos, files and links')
  t.notOk(asked.has(HUT))
  await press(ui, 'example.test/hut')
  t.deepStrictEqual(opened, [])
  t.equal(ui.page, 'thread', 'its chat, where it can be opened up')
  t.equal(ui.selected, messenger.contacts.get(someone.id))
})

test('holding a link leads to its message once the finger lifts, in a chat open before', async (t) => {
  const { messenger, ui, hear, lena, known } = chat(t)
  for (let i = 0; i < 60; i++) hear('before ' + i)
  hear(HUT)
  for (let i = 0; i < 60; i++) hear('after ' + i)
  known.set(HUT, { title: 'Ridge hut', image: null })
  ui.select(lena)
  await wait(700)
  ui.toggleInfo()
  await press(ui, 'Photos, files and links')
  const held = (ui._gallery._list.content.children[0] as any).children[0]
  held.emit('pointerdown', { x: 2, y: 2 })
  await wait(550)
  held.emit('pointerup', { x: 2, y: 2 })
  const thread = ui._thread as any
  const { id } = messenger.thread(lena).find((m) => m.text === HUT)!
  const there = () => thread._views.has(id) && thread._inView(thread._views.get(id))
  for (let i = 0; i < 100 && !(ui.page === 'thread' && there()); i++) await wait(50)
  await wait(300)
  t.equal(ui.page, 'thread')
  t.ok(there())
})

test('a linked device given every message anew still leads to the right one', async (t) => {
  const { messenger, ui, hear, lena, known } = chat(t)
  hear(HUT)
  for (let i = 0; i < 60; i++) hear('after ' + i)
  known.set(HUT, null)
  ui.showInfo(lena)
  await press(ui, 'Photos, files and links')
  const shown = bubbles(ui._gallery._list)[0]
  messenger.adopt(JSON.parse(JSON.stringify(messenger.toJSON())))
  await tap1(ui, shown)
  const { id } = messenger.thread(lena).find((m) => m.text === HUT)!
  const thread = ui._thread as any
  const there = () => thread._views.has(id) && thread._inView(thread._views.get(id))
  for (let i = 0; i < 100 && !there(); i++) await wait(50)
  await wait(300)
  t.ok(there())
})

test('a message gone to before anything is laid out scrolls nowhere until it is', async (t) => {
  const messenger = new Messenger()
  const ui = new Ui(messenger, {} as never, { compact: true })
  const radio = new FakeRadio()
  messenger.setRadio(radio as never)
  const heard = { from: '!a1b2c3d4', name: 'lena', text: HUT, snr: 1, rssi: -90, hops: 0 }
  radio.emit('message', { ...heard, direct: true, id: 1000 })
  const lena = messenger.contacts.byNode('!a1b2c3d4')!
  const put: number[] = []
  const thread = ui._thread as any
  const scroll = thread._scroll
  thread._scroll = (y: number) => {
    put.push(y)
    scroll.call(thread, y)
  }
  ui.select(lena)
  ui.showGallery()
  ui.showMessage(messenger.thread(lena)[0])
  await wait(200)
  t.equal(ui.page, 'thread')
  t.notOk(put.some((y) => Number.isNaN(y)))
  thread.close()
})

test('a way to a message whose chat is gone leads to chats', (t) => {
  const { messenger, ui, hear, lena } = chat(t)
  hear(HUT)
  ui.select(lena)
  const msg = messenger.thread(lena).at(-1)!
  ui.showPhoto({ ...msg, file: { id: 'a', name: 'a.jpg', size: 1 } } as Message, {
    file: 'none',
    large: 'none',
    width: 1,
    height: 1
  })
  messenger.forget(lena)
  ui.showMessage(msg)
  t.equal(ui.page, 'chats')
})

test('no site is asked for what is shown, and nothing is kept once left', async (t) => {
  const { ui, hear, lena, known, asked } = chat(t)
  hear([1, 2, 3].map((n) => 'https://example.test/' + n).join(' '))
  known.set('https://example.test/1', { title: 'Ridge hut', image: null })
  known.set('https://example.test/2', null)
  ui.showInfo(lena)
  await press(ui, 'Photos, files and links')
  t.equal(ui._gallery._list.content.children.length, 3)
  t.ok(texts(ui._gallery._list).includes('Ridge hut'), 'what the chat got before')
  t.ok(texts(ui._gallery._list).includes('example.test/2'))
  t.equal(asked.size, 0)
  ui.goBack()
  t.equal(ui._gallery._list.content.children.length, 0)
})

test('left with a finger on it, what it shows stays until that lifts', async (t) => {
  const { ui, hear, lena } = chat(t)
  hear(HUT)
  ui.showInfo(lena)
  await press(ui, 'Photos, files and links')
  const { content } = ui._gallery._list
  const held = (content.children[0] as any).children[0]
  held.emit('pointerdown', { x: 2, y: 2 })
  ui.goBack()
  t.notOk(held.destroyed)
  held.emit('pointercancel')
  await wait(50)
  t.equal(content.children.length, 0)
})

test('many links come a page at a time, and one new preview redraws only its own row', async (t) => {
  const { ui, hear, lena, known } = chat(t)
  for (let i = 0; i < 40; i++) hear('https://example.test/' + i)
  ui.showInfo(lena)
  await press(ui, 'Photos, files and links')
  const { content } = ui._gallery._list
  t.equal(content.children.length, 31, 'thirty, and a way to more')
  const before = [...content.children]
  known.set('https://example.test/39', { title: 'Newest', image: null })
  ui.render()
  t.equal(content.children.filter((node: any, i: number) => node !== before[i]).length, 1)
  t.ok(texts(content.children[0]).includes('Newest'))
  await press(ui, 'Show earlier')
  t.equal(content.children.length, 40)
})

test('another chat opened over what was shared does not leave it behind as theirs', (t) => {
  const { messenger, ui, hear, lena } = chat(t)
  hear(HUT)
  hear('hi', '!99999999', 'mira')
  ui.select(lena)
  ui.toggleInfo()
  ui.showGallery()
  ui.select(messenger.contacts.byNode('!99999999')!)
  t.equal(ui.page, 'thread')
  for (let i = 0; i < 3 && ui.page !== 'chats'; i++) {
    ui.goBack()
    t.notEqual(ui.page, 'gallery')
  }
  t.equal(ui.page, 'chats')
})

test('another chat opened from what was shared leaves a new message there unread', async (t) => {
  const { messenger, ui, hear, lena } = chat(t, { compact: false })
  hear(HUT)
  hear('hi', '!99999999', 'mira')
  const mira = messenger.contacts.byNode('!99999999')!
  ui.select(lena)
  ui.toggleInfo()
  await press(ui, 'Photos, files and links')
  hear('are you there?')
  t.equal(messenger.unread(lena), 1)
  ui.select(mira)
  t.equal(ui.page, 'thread')
  t.equal(ui.selected!.id, mira.id)
  t.equal(messenger.unread(lena), 1, 'not seen yet')
  ui.select(lena)
  t.equal(messenger.unread(lena), 0)
})

test('photos are under the day they came, each with its time and whose it was', async (t) => {
  const { messenger, ui, lena } = chat(t)
  const now = new Date(2026, 5, 10, 12, 0).getTime()
  messenger.now = () => now
  const at = (day: number, hour: number) => new Date(2026, 5, day, hour, 5).getTime()
  const add = (id: string, time: number, own = {}) => {
    const file = { id, name: id + '.jpg', size: 3_400_000 }
    messenger.thread(lena).push({ ...said(5, id, { file, ...own }), time })
  }
  messenger.thread(lena).length = 0
  add('a', at(3, 9))
  // The clock was put back between these two.
  add('c', at(10, 8))
  add('b', at(9, 10))
  add('d', at(10, 11), { state: 'sent' })
  ui.attachments = {
    photo: ({ file }: Message) => ({ file: file!.id, large: file!.id, width: 1, height: 1 }),
    coming: () => false,
    look() {},
    of: () => null
  } as never
  ui.showInfo(lena)
  ui.showGallery()
  t.deepStrictEqual(texts(ui._gallery._list), [
    'Today',
    'You · 11:05',
    '08:05',
    'Yesterday',
    '10:05',
    'Wed 3 Jun',
    '09:05'
  ])
  ui.showPhoto(messenger.thread(lena)[2], { file: 'b', large: 'b', width: 1, height: 1 })
  t.ok(texts(ui.root).includes('Yesterday 10:05 · b.jpg'))
})

test('deleting the chat leaves what was shared in it', (t) => {
  const { messenger, ui, hear, lena } = chat(t)
  hear(HUT)
  ui.select(lena)
  ui.toggleInfo()
  ui.showGallery()
  messenger.forget(lena)
  ui.render()
  t.equal(ui.page, 'chats')
})

test('on a desktop it opens in the middle, from the info beside the chat', async (t) => {
  const { ui, hear, lena } = chat(t, { compact: false })
  hear(HUT)
  ui.select(lena)
  ui.toggleInfo()
  await press(ui, 'Photos, files and links')
  t.equal(ui.page, 'gallery')
  await tap1(ui, bubbles(ui._gallery._list)[0])
  t.equal(ui.page, 'thread')
  t.equal(ui.selected!.id, lena.id)
})
