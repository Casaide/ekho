import tap from 'bare-tap'
import native from 'bare-native'
import EventEmitter from 'bare-events'
import Messenger from '../lib/messenger.ts'
import Ui from '../lib/ui/index.ts'
import { FakeNtfy } from './helpers.ts'
import { low } from './low.ts'

const { test } = tap
const { Window } = native

const ALERTS = 'https://ntfy.example.org/alerts'
const PHOTO = 'https://ntfy.example.org/file/abc.jpg'

class FakePreviews extends EventEmitter {
  found: Map<string, { image: string | null; bytes: number }>
  asked: Set<string>

  constructor() {
    super()
    this.found = new Map()
    this.asked = new Set()
  }

  picture(url: string): { image: string | null } | null {
    this.asked.add(url)
    return this.found.get(url) ?? null
  }

  tried(url: string): boolean {
    return this.found.has(url)
  }
}

function setup(t: any, { compact = true } = {}) {
  const ntfy = new FakeNtfy()
  const messenger = new Messenger({ ntfy: ntfy as never, topics: [ALERTS] })
  const previews = new FakePreviews()
  const opened: string[] = []
  const unfollowed: string[] = []
  const actions = {
    openUrl: (url: string) => opened.push(url),
    unfollowTopic: (url: string) => {
      unfollowed.push(url)
      messenger.unfollowTopic(url)
    }
  }
  const ui = new Ui(messenger, actions as never, { compact, previews: previews as never })
  const window = new Window(compact ? 380 : 1200, 800)
  window.content(ui.root)
  window.show()
  t.teardown(() => window.hide())
  const alerts = messenger.contacts.get(ALERTS)!
  return { ntfy, messenger, previews, opened, unfollowed, ui, alerts }
}

function texts(node: any): string[] {
  const own = typeof node.text === 'string' ? [node.text] : []
  return [...own, ...(node.children ?? []).flatMap(texts)]
}

// The innermost thing to press that says `label`, tapped.
async function touch(node: any, label: string): Promise<boolean> {
  const found = tapped(node, label)
  // What a tap does runs once it's over.
  await new Promise((resolve) => setTimeout(resolve, 5))
  return found
}

function tapped(node: any, label: string): boolean {
  for (const child of node.children ?? []) if (tapped(child, label)) return true
  if (!(node.listenerCount?.('pointerdown') > 0) || !texts(node).includes(label)) return false
  node.emit('pointerdown', { x: 1, y: 1 })
  node.emit('pointerup', { x: 1, y: 1 })
  return true
}

function pictures(node: any): string[] {
  const own = typeof node.source === 'string' ? [node.source] : []
  return [...own, ...(node.children ?? []).flatMap(pictures)]
}

test('a topic is a feed: the newest at the end, titles apart, and no message box', (t) => {
  const { ntfy, messenger, ui, alerts } = setup(t)
  ui.select(alerts)
  t.ok(texts(ui.root).some((s) => s.startsWith('No alerts yet')))

  const now = Date.now()
  ntfy.hear(ALERTS, 'Backup: done', now - 3000, { title: 'Backup', body: 'done', priority: 2 })
  ntfy.hear(ALERTS, 'Freezer: warm', now - 1000, {
    title: 'Freezer',
    body: 'warm',
    priority: 5,
    tags: ['warning']
  })
  // Missed while ekho was closed, so it comes after a newer one.
  ntfy.hear(ALERTS, 'from an older ekho', now - 2000)
  ui.render()

  const shown = texts(ui.root)
  const at = (value: string) => shown.indexOf(value)
  t.ok(at('Backup') !== -1 && at('Backup') < at('from an older ekho'))
  t.ok(at('from an older ekho') < at('⚠️ Freezer'))
  t.ok(shown.includes('warm'), 'its words under its title')
  t.ok(shown.some((s) => s.startsWith('Urgent · ')))
  t.notOk(low(shown).includes('send'))
  t.notOk(low(shown).includes('message'))
  t.equal(messenger.unread(alerts), 0, 'read by being open')
})

test("an alert's links say where they go, and only a browser's open", async (t: any) => {
  const { ntfy, ui, alerts, opened, previews } = setup(t)
  ntfy.hear(ALERTS, 'see https://b.example/x', undefined, {
    body: 'see https://b.example/x',
    click: 'https://cam.example.org/front',
    file: { name: 'log.txt', url: 'https://ntfy.example.org/file/a.txt', type: 'text/plain' },
    tags: ['nas'],
    buttons: 2
  })
  ntfy.hear(ALERTS, 'tap me', undefined, { body: 'tap me', click: 'tel:+15550100' })
  ui.select(alerts)
  ui.render()

  t.ok(await touch(ui.root, 'cam.example.org/front ›'))
  t.ok(await touch(ui.root, 'b.example/x ›'))
  t.ok(await touch(ui.root, '📎 ntfy.example.org · log.txt ›'))
  t.deepStrictEqual(opened, [
    'https://cam.example.org/front',
    'https://b.example/x',
    'https://ntfy.example.org/file/a.txt'
  ])
  t.notOk(texts(ui.root).some((s) => s.includes('tel:') && s.endsWith('›')))
  t.equal(previews.asked.size, 0, 'nothing is fetched for being there')

  t.notOk(low(texts(ui.root)).includes('nas'))
  await touch(ui.root, 'see https://b.example/x')
  ui.render()
  t.ok(texts(ui.root).includes('nas'), 'its tags, once tapped')
  t.ok(texts(ui.root).some((s) => s.includes('not shown: they can act')))
  await touch(ui.root, 'see https://b.example/x')
  ui.render()
  t.notOk(low(texts(ui.root)).includes('nas'), 'and put away again')
})

test("a picture on the topic's server shows by itself, unless links aren't loaded", (t) => {
  const { ntfy, ui, alerts, previews } = setup(t)
  const file = { name: 'front.jpg', url: PHOTO, type: 'image/jpeg' }
  const elsewhere = { ...file, url: 'https://elsewhere.example/file/a.jpg' }
  ntfy.hear(ALERTS, 'door', undefined, { body: 'door', file })
  ntfy.hear(ALERTS, 'bait', undefined, { body: 'bait', file: elsewhere })
  ui.setLoadLinks(false)
  ui.select(alerts)
  ui.render()
  t.equal(previews.asked.size, 0)

  ui.setLoadLinks(true)
  ui.render()
  t.deepStrictEqual([...previews.asked], [PHOTO], "only the topic's own is asked for")
  t.ok(texts(ui.root).includes('📎 ntfy.example.org · front.jpg ›'), 'a link until it comes')
  previews.found.set(PHOTO, { image: '/tmp/front.jpg', bytes: 8_000_000 })
  ui.render()
  t.ok(pictures(ui.root).includes('/tmp/front.jpg'))
  t.notOk(low(texts(ui.root)).includes('📎 ntfy.example.org · front.jpg ›'))
  t.ok(texts(ui.root).includes('📎 elsewhere.example · front.jpg ›'))
})

test('posting to a topic is in its details, and shows in its feed', async (t: any) => {
  const { ntfy, messenger, ui, alerts } = setup(t)
  ui.select(alerts)
  ui.toggleInfo()
  t.equal(ui.page, 'contact')
  const shown = texts(ui.root)
  t.ok(shown.includes('Post to this topic'))
  t.notOk(
    shown.some((s) => s.includes('tap to message')),
    'nobody is listed as in it'
  )

  const { _post } = (ui as any)._contact
  await touch(ui.root, 'Post')
  t.equal(ntfy.sends.length, 0, 'nothing to post')
  _post.value = 'bins out'
  ui.render()
  t.equal(_post.value, 'bins out', 'kept across a redraw')
  await touch(ui.root, 'Post')
  t.equal(ntfy.sends[0].out.text, 'bins out')
  t.equal(_post.value, '')
  t.equal(ui.page, 'thread')
  t.ok(texts(ui.root).includes('bins out'))
  t.ok(texts(ui.root).some((s) => s.startsWith('From you · ')))
  t.equal(ui.goBack(), true)
  t.equal(ui.page, 'chats', 'one step back, not through its details')

  const [msg] = messenger.thread(alerts)
  msg.state = 'failed'
  msg.reason = 'NTFY_UNREACHABLE'
  ui.select(alerts)
  t.ok(texts(ui.root).includes('Not delivered: ntfy server unreachable'))
  await touch(ui.root, 'Post again')
  t.equal(ntfy.sends.length, 2)
})

test('words shared from another app wait where a topic is posted to', (t) => {
  const { ntfy, ui, alerts } = setup(t)
  ui.receive({ text: 'look at this', files: [], left: 0, cut: false } as never)
  ui.shareWith(alerts)
  t.equal(ui.page, 'contact')
  t.equal((ui as any)._contact._post.value, 'look at this')
  t.equal(ntfy.sends.length, 0)
  t.equal(ui.goBack(), true)
  t.equal(ui.page, 'thread')
})

test('a topic is unfollowed from its details, and chats are as they were', async (t: any) => {
  const { messenger, ui, alerts, unfollowed } = setup(t)
  const lena = messenger.addContact({ name: 'Lena', node: '!a7c3e91f', saved: true })
  ui.select(alerts)
  ui.toggleInfo()
  t.ok(await touch(ui.root, 'Unfollow'))
  ui.render()
  t.deepStrictEqual(unfollowed, [ALERTS])
  t.equal(ui.page, 'chats')

  ui.select(lena)
  t.equal(ui._thread._composer.root.style.display, 'flex', 'a person still has a message box')
})

test('beside its details on a desktop, posting leaves both open', async (t: any) => {
  const { ntfy, ui, alerts } = setup(t, { compact: false })
  ui.select(alerts)
  ui.info = true
  ui.render()
  ;(ui as any)._side._post.value = 'from the desk'
  await touch((ui as any)._side.root, 'Post')
  t.equal(ntfy.sends[0].out.text, 'from the desk')
  t.equal(ui.page, 'thread')
  t.ok(texts((ui as any)._feed.root).includes('from the desk'))
})

test('many alerts show a page at a time', async (t: any) => {
  const { ntfy, ui, alerts } = setup(t)
  for (let i = 0; i < 50; i++) ntfy.hear(ALERTS, 'alert ' + i, Date.now() - (50 - i) * 1000)
  ui.select(alerts)
  ui.render()
  t.ok(texts(ui.root).includes('alert 49'))
  t.notOk(low(texts(ui.root)).includes('alert 9'))
  await touch(ui.root, 'Show earlier alerts')
  ui.render()
  t.ok(texts(ui.root).includes('alert 0'))
  t.notOk(low(texts(ui.root)).includes('show earlier alerts'))
})

test('it opens on as many as fill the screen, and the rest are laid above them', async (t: any) => {
  const { ntfy, ui, alerts } = setup(t)
  for (let i = 0; i < 50; i++) ntfy.hear(ALERTS, 'alert ' + i, Date.now() - (50 - i) * 1000)
  ui.select(alerts)
  const { _feed } = ui as any
  t.ok(_feed._cards.size < 20, 'opened with ' + _feed._cards.size)
  await until(() => _feed._laying === null)
  t.equal(_feed._cards.size, 40)
})

test('a tapped feed shows its page first, then its alerts', async (t: any) => {
  const { ntfy, messenger, ui, alerts } = setup(t)
  for (let i = 0; i < 50; i++) ntfy.hear(ALERTS, 'alert ' + i, Date.now() - (50 - i) * 1000)
  const { _feed } = ui as any
  const covered = () => _feed._cover.style.display !== 'none'
  ui.pick(alerts)
  t.ok(covered(), 'with nothing in it yet')
  t.equal(_feed._cards.size, 0)
  await until(() => !covered())
  t.ok(_feed._cards.size >= 8, 'shown with ' + _feed._cards.size)
  t.ok(texts(_feed._list).includes('alert 49'))
  await until(() => _feed._cards.size === 40)

  // Another chat between, and back: it's still drawn, and so is the chat.
  const ana = messenger.addContact({ alias: 'ana', nicks: ['ana'] })
  const { _thread } = ui as any
  const settled = () => _thread._opening === null && _thread._laying === null
  ui.back()
  ui.pick(ana)
  await until(settled)
  ui.back()
  ui.pick(alerts)
  t.notOk(covered(), 'the feed is still there')
  ui.back()
  ui.pick(ana)
  t.equal(_thread._opening, null, 'and the chat')
  t.equal(_thread._page, 40)

  // Left with only some of it brought in, for a feed, and back.
  const bo = messenger.addContact({ alias: 'bo', nicks: ['bo'] })
  ui.back()
  ui.pick(bo)
  _thread._page = 3
  ui.back()
  ui.pick(alerts)
  ui.back()
  ui.pick(bo)
  t.equal(_thread._page, 40, 'not the few there were')

  // The last feed's list still moving under a finger as another opens.
  const other = messenger.followTopic('https://ntfy.example.org/other')
  for (let i = 0; i < 90; i++) ntfy.hear(other.id, 'more ' + i, Date.now() - (90 - i) * 1000)
  ui.back()
  ui.pick(other)
  _feed._scrolled(100)
  await until(() => !covered())
  t.ok(_feed._stick, 'at its end')
  await until(() => _feed._cards.size === 40)
})

test("an alert can't hide where its links go", async (t: any) => {
  const { ntfy, ui, alerts, previews } = setup(t)
  const file = (name: string, url: string) => ({ name, url, type: 'image/png' })
  const hear = (body: string, alert: object) =>
    ntfy.hear(ALERTS, body, undefined, { body, ...alert })
  hear('a', { file: file('https://bank.example/' + ' '.repeat(150), 'https://evil.example/a') })
  hear('b', { click: 'https://evil.example/\naaaaaaaaaaaaaaaaaaaaaa.bank.example/login' })
  hear('c', { file: file('c', 'https://ntfy.example.org/file/..%2falerts/trigger') })
  hear('d', { file: file('d', 'https://ntfy.example.org/file/a.png?x=1') })
  ui.select(alerts)
  const links = texts(ui.root).filter((s) => s.endsWith('›'))
  t.ok(links.some((s) => s.startsWith('📎 evil.example · ')))
  t.notOk(links.some((s: string) => low(s).includes('/login')))
  t.equal(previews.asked.size, 0)
})

test('only as many pictures are drawn as a phone has memory for', (t) => {
  const { ntfy, ui, alerts, previews } = setup(t)
  for (const n of [1, 2, 3]) {
    const url = 'https://ntfy.example.org/file/' + n + '.png'
    previews.found.set(url, { image: '/tmp/' + n + '.png', bytes: 80_000_000 })
    const file = { name: n + '.png', url, type: 'image/png' }
    ntfy.hear(ALERTS, 'cam', Date.now() - (3 - n) * 1000, { body: 'cam', file })
  }
  ui.select(alerts)
  t.deepStrictEqual(pictures(ui.root), ['/tmp/2.png', '/tmp/3.png'], 'the newest')
  const url = 'https://ntfy.example.org/file/3.png'
  for (let i = 0; i < 5; i++) {
    const file = { name: '3.png', url, type: 'image/png' }
    ntfy.hear(ALERTS, 'again', undefined, { body: 'again', file })
  }
  ui.render()
  t.equal(pictures(ui.root).length, 2, 'the same one again takes as much again')
  t.ok(texts(ui.root).includes('📎 ntfy.example.org · 1.png ›'))
})

test('what is being read stays put when alerts come, however many there are', async (t: any) => {
  for (const count of [20, 40, 60]) {
    const { ntfy, ui, alerts } = setup(t)
    for (let i = 0; i < count; i++) ntfy.hear(ALERTS, 'alert ' + i, Date.now() - (99 - i) * 1000)
    ui.select(alerts)
    const { _feed } = ui as any
    await scrolled(_feed)
    const at = _feed._reading(300)
    // The second was sent before all the others, so it goes in above.
    for (const ago of [0, 200_000]) {
      const { height } = _feed._list.content.measure()
      ntfy.hear(ALERTS, 'another', Date.now() - ago)
      ui.render()
      await until(() => _feed._list.content.measure().height !== height)
      const from = () => _feed._cards.get(at.id).measure().y - _feed._list.contentOffset.y
      await until(() => Math.abs(from() - at.from) < 1)
      t.ok(Math.abs(from() - at.from) < 1, 'the same one there, of ' + count)
    }
  }
})

test('it opens at the newest, and stays there as more come', async (t: any) => {
  const { ntfy, ui, alerts } = setup(t)
  for (let i = 0; i < 50; i++) ntfy.hear(ALERTS, 'alert ' + i, Date.now() - (99 - i) * 1000)
  ui.select(alerts)
  const { _feed } = ui as any
  const { _list } = _feed
  // The whole page laid out, and its end in view.
  const atEnd = () =>
    _feed._laying === null &&
    _list.content.measure().height > 1000 &&
    Math.abs(_feed._reach() - _list.contentOffset.y) < 1
  await until(atEnd)
  t.ok(atEnd())
  const before = _list.contentOffset.y
  ntfy.hear(ALERTS, 'another')
  ntfy.hear(ALERTS, 'and another')
  ntfy.hear(ALERTS, 'a third', undefined, { title: 'A third', body: 'taller' })
  ui.render()
  await until(() => _list.contentOffset.y > before && atEnd())
  t.ok(atEnd(), 'the newest in view')

  // The last opens into view; those before are where they were.
  const last = [..._feed._cards.keys()].at(-1)
  _feed._toggle(last)
  await until(() => _feed._list.contentOffset.y > before && atEnd())
  t.ok(atEnd())

  // One before it opened and put away again: still at the end, so it follows.
  const [first] = _feed._cards.keys()
  for (let i = 0; i < 2; i++) {
    _feed._toggle(first)
    await until(atEnd)
  }
  await until(() => _feed._stick)
  for (let i = 0; i < 5; i++) ntfy.hear(ALERTS, 'later ' + i)
  ui.render()
  await until(() => texts(ui.root).includes('later 4') && atEnd())
  t.ok(atEnd(), 'followed again')

  // Earlier ones go in above what's shown.
  await scrolled(_feed)
  const at = _feed._reading(300)
  await touch(ui.root, 'Show earlier alerts')
  const from = () => _feed._cards.get(at.id).measure().y - _list.contentOffset.y
  await until(() => _list.contentOffset.y > 300 && Math.abs(from() - at.from) < 1)
  t.ok(_list.contentOffset.y > 300 && Math.abs(from() - at.from) < 1)

  ui.goBack()
  ui.select(alerts)
  await until(atEnd)
  t.ok(atEnd(), 'opened anew, at the newest again')
})

// Before it's laid out nothing has a size, and a Mac closes the app when a list
// is put at a place that isn't a number.
test('a feed is only ever put at a real place in its list', async (t: any) => {
  const { ntfy, ui, alerts } = setup(t)
  const list = (ui as any)._feed._list._view
  const places: number[] = []
  const scroll = list._scroll
  list._scroll = function (x: number, y: number) {
    places.push(y)
    scroll.call(this, x, y)
  }
  for (let i = 0; i < 30; i++) ntfy.hear(ALERTS, 'alert ' + i)

  ui.select(alerts)
  await until(() => places.length > 0 && (ui as any)._feed._laying === null)

  t.ok(places.length > 0 && places.every((y) => y >= 0), 'put at ' + places.join(', '))
})

test('a whole page of earlier alerts leaves the reader where they were', async (t: any) => {
  const { ntfy, ui, alerts } = setup(t)
  for (let i = 0; i < 100; i++) ntfy.hear(ALERTS, 'alert ' + i, Date.now() - (99 - i) * 1000)
  ui.select(alerts)
  const { _feed } = ui as any
  await scrolled(_feed)
  _feed._list.contentOffset = { y: 0 }
  await until(() => _feed._list.contentOffset.y === 0)
  const at = _feed._reading(0)
  const from = () => _feed._cards.get(at.id).measure().y - _feed._list.contentOffset.y
  await touch(ui.root, 'Show earlier alerts')
  await until(() => _feed._list.contentOffset.y > 1000 && Math.abs(from() - at.from) < 1)
  t.ok(Math.abs(from() - at.from) < 1, 'the same alert where it was')
})

test('a flood while reading further up is not all drawn', async (t: any) => {
  const { ntfy, ui, alerts } = setup(t)
  for (let i = 0; i < 40; i++) ntfy.hear(ALERTS, 'alert ' + i, Date.now() - 50_000 + i)
  ui.select(alerts)
  const { _feed } = ui as any
  await scrolled(_feed)
  for (let i = 0; i < 400; i++) ntfy.hear(ALERTS, 'flood ' + i)
  ui.render()
  t.equal(_feed._cards.size, 200)
})

test('writing a post goes on while the details are drawn again', async (t: any) => {
  const { messenger, ui, alerts } = setup(t)
  ui.select(alerts)
  ui.toggleInfo()
  const { _post, _poster } = (ui as any)._contact
  const before = texts(ui.root)
  let removed = 0
  const { content } = (ui as any)._contact._body
  const removeChild = content.removeChild
  content.removeChild = function (node: any) {
    if (node === _poster) removed++
    return removeChild.call(this, node)
  }
  _post.value = 'bins'
  messenger.addContact({ name: 'Lena', node: '!a7c3e91f', saved: true })
  ui.render()
  t.equal(removed, 0)
  t.equal(_post.value, 'bins')
  t.deepStrictEqual(texts(ui.root), before, 'all in the same order')
})

test('an alert in Bulgarian shows both with originals on', (t) => {
  const { ntfy, ui, alerts } = setup(t)
  ;(ui as any).translator = { want() {}, pending: () => false, translation: () => 'power is out' }
  ntfy.hear(ALERTS, 'няма ток', undefined, { body: 'няма ток' })
  ui.select(alerts)
  t.ok(texts(ui.root).includes('power is out'))
  ui.showOriginals(true)
  ui.render()
  t.ok(texts(ui.root).includes('няма ток\npower is out'))
})

// The whole page laid out, which takes a slow machine a while, then read from further up.
async function scrolled(feed: any): Promise<void> {
  await until(() => feed._laying === null && feed._list.content.measure().height > 1000)
  await until(() => {
    feed._list.contentOffset = { y: 300 }
    return feed._list.contentOffset.y === 300
  })
}

async function until(done: () => boolean, ms = 10_000): Promise<void> {
  const end = Date.now() + ms
  do await new Promise((resolve) => setTimeout(resolve, 20))
  while (!done() && Date.now() < end)
}
