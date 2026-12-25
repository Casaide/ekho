import 'anypath/nostr'
import tap from 'bare-tap'
import EventEmitter from 'bare-events'
import b4a from 'b4a'
import native from 'bare-native'
import * as pure from 'nostr-tools/pure'
import Updates, { sourceOf } from '../lib/updates.ts'
import type { PlayState } from '../lib/updates.ts'
import { codeOf, linesOf, newer, notice, versionOf } from '../lib/release.ts'
import built from '../lib/release.json' with { type: 'json' }
import { clean } from '../lib/saved.ts'
import Messenger from '../lib/messenger.ts'
import Ui from '../lib/ui/index.ts'
import { looks, themes } from '../lib/theme.ts'
import { wear } from '../lib/ui/style.ts'
import { clock, press } from './helpers.ts'

const { test } = tap
const { Window } = native

const OURS = b4a.alloc(32, 1)
const EVE = b4a.alloc(32, 2)
const KEY = pure.getPublicKey(OURS)
const DAY = 24 * 60 * 60 * 1000
const NOTES = "## What's new\n\n- **Pin chats.** They stay at the top."
const BUILD = { version: '0.82.0', notes: '- **Reactions.** On any path.', key: KEY }

function told(version: string, opts: { by?: Uint8Array; at?: number; on?: string[] } = {}): any {
  const { by = OURS, at = 1000, on = ['android', 'darwin'] } = opts
  // As it comes over a socket: nostr-tools marks its own as checked already.
  return JSON.parse(
    JSON.stringify(pure.finalizeEvent(notice({ version, notes: NOTES }, on, at), by))
  )
}

// A relay's socket, and what was asked over it.
function relay() {
  const socket: any = new EventEmitter()
  const asked: any[][] = []
  socket.write = (frame: string) => asked.push(JSON.parse(frame))
  const say = (event: unknown) => socket.emit('data', JSON.stringify(['EVENT', asked[0][1], event]))
  return { socket, asked, say }
}

function updates(opts: Record<string, unknown> = {}, build = BUILD) {
  const time = clock(5_000_000)
  const made = new Updates(build, {
    saved: { event: null, ran: build.version, updated: null, dismissed: null },
    source: 'github',
    platform: 'android',
    now: time.now,
    ...opts
  })
  return { updates: made, time }
}

const playing = (state: PlayState['state'], version = '0.83.0', percent = 0): PlayState => ({
  state,
  code: codeOf(version),
  percent
})

test('a release told of on a relay is offered, with what is new and where to get it', (t) => {
  const { updates: ekho } = updates()
  const { socket, asked, say } = relay()
  ekho.attach('wss://relay.example', socket)
  t.deepStrictEqual(asked[0][2].authors, [KEY])
  t.equal(ekho.notice, null)

  let changes = 0
  ekho.on('change', () => changes++)
  say(told('0.83.0'))
  t.equal(changes, 1)
  t.equal(ekho.notice!.kind, 'out')
  t.equal(ekho.notice!.version, '0.83.0')
  t.equal(ekho.notice!.notes, NOTES)
  t.equal(ekho.url, 'https://github.com/Casaide/ekho/releases/download/v0.83.0/ekho-v0.83.0.apk')

  ekho.detach('wss://relay.example')
  say(told('0.84.0', { at: 2000 }))
  t.equal(ekho.notice!.version, '0.83.0', 'a relay let go of says no more')
})

test('only the key ekho came with can tell of a release', (t) => {
  const { updates: ekho } = updates()
  ekho.take(told('0.83.0', { by: EVE }))
  ekho.take({ ...told('0.83.0', { by: EVE }), pubkey: KEY })
  ekho.take({ ...told('0.83.0'), content: '{"version":"9.0.0","notes":"","on":["android"]}' })
  const junk = [null, 'hi', [], {}, { ...told('0.83.0'), tags: null, sig: 3 }]
  for (const event of junk) ekho.take(event)
  t.equal(ekho.event, null)
  t.equal(ekho.notice, null)
})

test('an older release is never offered, nor taken over a newer', (t) => {
  const { updates: ekho } = updates()
  ekho.take(told('0.82.0'))
  t.equal(ekho.notice, null, 'the one running')
  ekho.take(told('0.84.0', { at: 3000 }))
  ekho.take(told('0.83.0', { at: 2000 }))
  t.equal(ekho.notice!.version, '0.84.0', 'a relay that missed one is behind')
  ekho.take(told('0.83.0', { at: 4000 }))
  t.equal(ekho.notice!.version, '0.84.0', 'an old one told again')
  t.ok(newer('0.100.0', '0.99.9'))
})

test('a Mac is offered only a release that has a Mac app', (t) => {
  const { updates: mac } = updates({ platform: 'darwin' })
  mac.take(told('0.83.0', { on: ['android'] }))
  t.equal(mac.notice, null)
  mac.take(told('0.84.0', { at: 2000 }))
  t.ok(mac.url!.endsWith('/v0.84.0/ekho-v0.84.0-macos.zip'))
})

test('put away it stays away, and the next waits a day', (t) => {
  const { updates: ekho, time } = updates()
  ekho.take(told('0.83.0'))
  ekho.dismiss()
  t.equal(ekho.notice, null)
  t.equal(ekho.out!.version, '0.83.0', 'settings still have it')

  ekho.take(told('0.84.0', { at: 2000 }))
  t.equal(ekho.notice, null, 'not one after another')
  const saved = JSON.parse(JSON.stringify(ekho))
  t.deepStrictEqual(clean({ updates: saved }).dropped, [])
  const { updates: again } = updates({ saved, now: time.now })
  t.equal(again.notice, null, 'after a restart too')
  time.tick(DAY)
  t.equal(again.notice!.version, '0.84.0')
})

test('a new version says so once, for a day at most, and not on a first run', (t) => {
  const before = { event: null, ran: '0.81.0', updated: null, dismissed: null }
  const { updates: ekho, time } = updates({ saved: before })
  t.equal(ekho.notice!.kind, 'updated')
  t.equal(ekho.notice!.notes, BUILD.notes)
  const saved = JSON.parse(JSON.stringify(ekho))
  t.equal(updates({ saved }).updates.notice!.kind, 'updated', 'closed before it was read')
  time.tick(DAY + 1)
  t.equal(ekho.notice, null)

  const { updates: read } = updates({ saved: before })
  read.seen()
  t.equal(read.notice, null)
  t.equal(updates({ saved: null }).updates.notice!.kind, 'updated', 'from before ekho kept this')
  t.equal(updates({ saved: null, fresh: true }).updates.notice, null)
  t.equal(updates({ saved: { ...before, ran: '0.90.0' } }).updates.notice, null, 'an older one')
  t.equal(updates({ saved: before }, { ...BUILD, notes: '' }).updates.notice, null)
})

test('a copy from Play goes by what Play says, through to the restart', (t) => {
  const { updates: ekho } = updates({ source: 'play' })
  ekho.take(told('0.83.0'))
  t.equal(ekho.notice, null, 'Google may still be looking at it')

  ekho.play(playing('available'))
  t.equal(ekho.notice!.kind, 'out')
  t.equal(ekho.notice!.version, '0.83.0')
  t.equal(ekho.notice!.notes, NOTES)
  t.equal(ekho.url, null, "through Play's own prompt")
  ekho.dismiss()
  t.equal(ekho.notice, null)

  ekho.play(playing('downloading', '0.83.0', 40))
  t.equal(ekho.notice!.percent, 40, 'asked for from settings after all')
  ekho.play(playing('ready'))
  t.equal(ekho.notice!.kind, 'ready')
  ekho.play(playing('available', '0.84.0'))
  t.equal(ekho.notice!.notes, '', 'nobody said what is new in that one')
})

test('another store that takes from Play waits a day; not knowing where from says nothing', (t) => {
  t.equal(sourceOf('com.android.vending'), 'play')
  t.equal(sourceOf('foundation.e.apps'), 'store')
  t.equal(sourceOf('com.google.android.packageinstaller'), 'github')
  t.equal(sourceOf(null), 'github')

  const { updates: ekho, time } = updates({ source: 'store' })
  ekho.take(told('0.83.0', { at: 5000 }))
  t.equal(ekho.notice, null)
  time.tick(DAY)
  t.equal(ekho.url, 'market://details?id=casa.cassidy.ekho')

  const { updates: unknown } = updates({ source: null })
  unknown.take(told('0.83.0'))
  t.equal(unknown.notice, null)
})

test('a build that is no release asks nothing and says nothing', (t) => {
  const { updates: ekho } = updates({ saved: null }, built)
  const { socket, asked } = relay()
  ekho.attach('wss://relay.example', socket)
  t.equal(asked.length, 0)
  t.equal(ekho.notice, null)
  t.deepStrictEqual(clean({ updates: JSON.parse(JSON.stringify(ekho)) }).dropped, [])
  t.deepStrictEqual(clean({ updates: { ran: 5 } }).dropped, ['updates'])
})

test('notes are read without their Markdown', (t) => {
  const lines = linesOf(
    [
      "## What's new",
      '',
      '- **Pin chats** from a [chat](https://example.com)',
      '  or from `settings`.',
      '- Plain one.',
      '![picture](x.png)',
      '',
      '**Heads up:** update your Mac.'
    ].join('\n')
  )
  t.deepStrictEqual(lines, [
    { kind: 'heading', lead: '', text: "What's new" },
    { kind: 'item', lead: 'Pin chats', text: 'from a chat or from settings.' },
    { kind: 'item', lead: '', text: 'Plain one.' },
    { kind: 'text', lead: 'Heads up:', text: 'update your Mac.' }
  ])
  t.equal(versionOf(codeOf('12.34.56')), '12.34.56')
  const long = notice({ version: '1.0.0', notes: '- a line of it\n'.repeat(1000) }, [], 1)
  t.ok(JSON.parse(long.content).notes.length <= 4000)
})

test('the line over chats offers it in every look and theme', (t) => {
  const messenger = new Messenger({ mesh: true })
  const ui = new Ui(messenger, { update() {}, openUrl() {} } as any, { compact: true })
  const window = new Window(320, 700)
  window.content(ui.root)
  const { updates: ekho } = updates()
  ui.setUpdates(ekho)

  for (const look of looks) {
    ui.setLook(look.name)
    const calm = look.name === 'calm'
    for (const theme of themes) {
      ui.setTheme(theme.name)
      ui.open('chats')
      t.ok(!shows(ui, 'is out'))
      ekho.take(told('0.83.0'))
      ui.render()
      t.ok(shows(ui, 'ekho 0.83.0 is out'))
      t.ok(shows(ui, calm ? 'From GitHub' : 'from GitHub'), 'where it comes from, before the tap')
      ekho.event = null
      ;(ekho as any)._out = null
      ui.render()
    }
  }
  t.teardown(() => wear(null))
})

test('the line over chats opens what is new, and goes when put away', async (t) => {
  let got = 0
  const messenger = new Messenger({ mesh: true })
  const ui = new Ui(messenger, { update: () => got++, openUrl() {} } as any, { compact: true })
  const window = new Window(320, 700)
  window.content(ui.root)
  const { updates: ekho } = updates()
  ui.setUpdates(ekho)
  t.teardown(() => wear(null))
  ui.setLook('signal')
  ekho.take(told('0.83.0'))
  ui.render()
  t.ok(shows(ui, 'from GitHub'))
  ui.setLook('calm')
  t.ok(shows(ui, 'From GitHub'), 'a line on screen changes with the look')
  ui.setLook('signal')
  ekho.event = null
  ;(ekho as any)._out = null
  ui.render()

  // Play can say so before a relay says what's new in it.
  ekho.source = 'play'
  ekho.play(playing('available'))
  ui.render()
  t.ok(!shows(ui, "what's new ›"))
  t.ok(shows(ui, 'from Google Play'))
  ekho.take(told('0.83.0'))
  ui.render()
  await press(ui, 'update')
  t.equal(got, 1)
  await press(ui, "what's new ›")
  t.equal(ui.page, 'whats-new')
  t.ok(shows(ui, 'Pin chats.'))
  t.ok(shows(ui, 'Updates come from Google Play'), 'and what the button does')
  t.ok(shows(ui, 'the one you have'))
  ekho.play(playing('ready'))
  ui.render()
  t.ok(shows(ui, 'closes ekho for a moment'), 'as is what a restart does')
  ekho.play(playing('available'))
  t.ok(ui.goBack())
  t.equal(ui.page, 'chats')
  await press(ui, '×')
  ui.render()
  t.ok(!shows(ui, 'is out'))
  ui.open('settings')
  t.ok(shows(ui, 'ekho 0.83.0 is out'), 'still in settings')
  ui.open('about')
  t.ok(shows(ui, 'ekho 0.83.0 is out'), 'and on the screen it leads to')
  await press(ui, "what's new")
  t.equal(ui.page, 'whats-new')
  ui.goBack()
  t.equal(ui.page, 'about')
})

// Whether what's on screen has some words, skipping what's hidden.
function shows(ui: Ui, words: string): boolean {
  const has = (node: any): boolean =>
    node.style?.display !== 'none' &&
    ((typeof node.text === 'string' && node.text.includes(words)) ||
      (node.children ?? []).some(has))
  return has(ui.root)
}
