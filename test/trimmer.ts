import tap from 'bare-tap'
import Messenger from '../lib/messenger.ts'
import Trimmer, { MONTH } from '../lib/trimmer.ts'
import { portable } from '../lib/restore.ts'
import { clean } from '../lib/saved.ts'
import type { Contact, Message } from '../lib/types.ts'

const { test } = tap

const DAY = 24 * 60 * 60_000
const NOW = new Date(2026, 5, 1).getTime()
const copy = <T>(value: T): T => JSON.parse(JSON.stringify(value))

let id = 0
function line(contact: Contact, days: number, more: Partial<Message> = {}): Message {
  return {
    id: ++id,
    contact: contact.id,
    from: null,
    text: days + ' days old',
    via: 'nostr',
    state: 'received',
    reason: null,
    address: null,
    time: NOW - days * DAY,
    ...more
  }
}

// More in a chat, as if it came.
function said(messenger: Messenger, contact: Contact, ...lines: Message[]): void {
  const { _threads: threads } = messenger as any
  threads.set(contact.id, [...messenger.thread(contact), ...lines])
}

// An ekho with a chat with Ana, read, and with as old lines as `days`.
function ekho(days: number[] = [90, 40, 20, 1], opts: any = {}) {
  const at = { now: NOW }
  const messenger = new Messenger({ now: () => at.now, ...opts })
  const ana = messenger.addContact({ name: 'Ana', nostr: 'a'.repeat(64), saved: true })
  said(messenger, ana, ...days.map((d) => line(ana, d)))
  messenger.markRead(ana)
  const trimmer = new Trimmer(messenger, { now: () => at.now, state: opts.trimmer })
  return { at, messenger, ana, trimmer }
}

const left = (messenger: Messenger, contact: Contact) =>
  messenger.thread(contact).map((m) => m.text)

test('nothing goes until the user chose', async (t) => {
  const { messenger, ana, trimmer } = ekho()
  t.equal(trimmer.asks, true)
  trimmer.run()
  t.equal(messenger.thread(ana).length, 4)
  t.equal(trimmer.older(), 2)
  trimmer.choose('all')
  trimmer.run()
  t.equal(messenger.thread(ana).length, 4)
  t.equal(trimmer.asks, false)
})

test('a month: older messages go, now and as days pass', async (t) => {
  const { at, messenger, ana, trimmer } = ekho()
  const gone: string[] = []
  messenger.on('trimmed', (_c: any, _b: any, was: any) => {
    gone.push(...was.map((m: any) => m.text))
  })
  trimmer.choose('month')
  t.deepStrictEqual(left(messenger, ana), ['20 days old', '1 days old'])
  t.deepStrictEqual(gone, ['90 days old', '40 days old'])
  t.equal(messenger.unread(ana), 0)
  for (let i = 0; i < 12; i++) {
    at.now += DAY
    trimmer.run()
  }
  t.deepStrictEqual(left(messenger, ana), ['1 days old'])
})

test('what isn’t read, or wasn’t sent, stays, and what’s read stays read', async (t) => {
  const { messenger, ana, trimmer } = ekho([90, 80])
  messenger.thread(ana).splice(1, 0, line(ana, 85, { state: 'failed', text: 'failed' }))
  said(
    messenger,
    ana,
    line(ana, 60, { state: 'sent', text: 'sent' }),
    line(ana, 59, { state: 'sending', text: 'waiting' }),
    line(ana, 58, { via: 'log', state: 'relayed', text: 'not there yet' }),
    line(ana, 57, { text: 'unread' })
  )
  t.equal(messenger.unread(ana), 1)
  trimmer.choose('month')
  t.deepStrictEqual(left(messenger, ana), ['failed', 'waiting', 'not there yet', 'unread'])
  t.equal(messenger.unread(ana), 1)
  messenger.markRead(ana)
  trimmer.run()
  t.notOk(left(messenger, ana).includes('unread'))
})

test('a late message, or one marked unread, stays until it’s read', async (t) => {
  const { messenger, ana, trimmer } = ekho([90, 80, 1])
  messenger.thread(ana)[0].unseen = true
  messenger.thread(ana)[1].later = true
  trimmer.choose('month')
  t.equal(messenger.thread(ana).length, 3)
  t.equal(messenger.unread(ana), 2)
})

test('one chat can be kept its own way', async (t) => {
  const { messenger, ana, trimmer } = ekho()
  const kit = messenger.addContact({ name: 'Kit', nostr: 'b'.repeat(64), saved: true })
  said(messenger, kit, line(kit, 90))
  messenger.markRead(kit)
  trimmer.chooseFor(ana, 'all')
  t.equal(trimmer.older(), 1, 'only of those that go')
  trimmer.choose('month')
  t.equal(messenger.thread(ana).length, 4)
  t.equal(messenger.thread(kit).length, 0)

  const again = new Messenger({ state: copy(messenger.toJSON()) })
  t.equal(again.contacts.get(ana.id)!.kept, 'all')
})

test('public chats, machines and rooms are left alone', async (t) => {
  const { messenger, trimmer } = ekho([], { ircChannels: ['#hut'] })
  const hut = messenger.contacts.get('#hut')!
  said(messenger, hut, line(hut, 90))
  messenger.markRead(hut)
  trimmer.choose('month')
  trimmer.clear(hut)
  t.equal(messenger.thread(hut).length, 1)
})

test('a date that jumps ahead removes nothing for a day, and nothing once it’s put right', async (t) => {
  const { at, messenger, ana, trimmer } = ekho([20, 1])
  trimmer.choose('month')
  at.now += 300 * DAY
  trimmer.run()
  at.now += 60_000
  trimmer.run()
  t.equal(messenger.thread(ana).length, 2, 'nor as ekho starts again')

  const again = new Trimmer(messenger, { now: () => at.now, state: copy(trimmer.toJSON()) })
  at.now = NOW + DAY
  again.run()
  t.equal(messenger.thread(ana).length, 2)
  at.now += 12 * DAY
  again.run()
  t.equal(messenger.thread(ana).length, 2, 'a phone that was off waits too')
  at.now += DAY
  again.run()
  t.deepStrictEqual(left(messenger, ana), ['1 days old'])
})

test('someone you answered is no request once your answers are gone', async (t) => {
  const { messenger, trimmer } = ekho([])
  const kit = messenger.addContact({ name: 'Kit', nostr: 'b'.repeat(64) })
  said(messenger, kit, line(kit, 90), line(kit, 89, { state: 'sent' }), line(kit, 1))
  messenger.markRead(kit)
  t.equal(messenger.isRequest(kit), false)
  trimmer.choose('month')
  t.equal(messenger.thread(kit).length, 1)
  t.equal(messenger.isRequest(kit), false)
  const again = new Messenger({ state: copy(messenger.toJSON()) })
  t.equal(again.isRequest(again.contacts.get(kit.id)!), false)
})

test('one chat’s messages can be deleted by hand, and new ones come in after', async (t) => {
  const { messenger, ana, trimmer } = ekho()
  trimmer.choose('all')
  trimmer.clear(ana)
  t.equal(messenger.thread(ana).length, 0)
  said(messenger, ana, line(ana, 0, { time: NOW + 5 }))
  t.equal(messenger.unread(ana), 1)
})

test('their logs are trimmed with them', async (t) => {
  const trims: [string, number][] = []
  const { messenger, ana, trimmer } = ekho()
  messenger.logs = { trim: async (id: string, before: number) => trims.push([id, before]) } as never
  ana.conversations = [{ id: 'one', logs: [] }]
  trimmer.choose('month')
  t.deepStrictEqual(trims, [['one', NOW - MONTH]])
})

test('their logs are trimmed only once the chats are written down without them', async (t) => {
  const { messenger, ana } = ekho()
  const did: string[] = []
  let works = false
  const save = () => {
    did.push('saved with ' + messenger.thread(ana).length)
    return works
  }
  messenger.logs = { trim: async () => did.push('trimmed') } as never
  ana.conversations = [{ id: 'one', logs: [] }]
  const trimmer = new Trimmer(messenger, { now: () => NOW, save })
  trimmer.choose('month')
  t.deepStrictEqual(did, ['saved with 2'], 'not while nothing can be saved')
  works = true
  trimmer.run()
  t.deepStrictEqual(did.slice(1), ['saved with 2', 'trimmed'], 'the next day it is')
})

test('a linked device removes the same, but for what it hasn’t read', async (t) => {
  const { messenger, ana, trimmer } = ekho()
  const mac = new Messenger({ now: () => NOW })
  let ref = 0
  for (const m of messenger.thread(ana)) m.ref = ++ref
  mac.adopt(copy(messenger.recent()))
  t.equal(mac.thread(mac.contacts.get(ana.id)!).length, 4)
  messenger.on('trimmed', (contact: any, before: any) => {
    mac.trimmed(mac.contacts.get(contact.id)!, before)
  })
  trimmer.choose('month')
  t.equal(mac.thread(mac.contacts.get(ana.id)!).length, 2)

  // Away at the time: told as it comes back, with only what's newer sent.
  const away = new Messenger({ now: () => NOW })
  const before = ekho()
  ref = 0
  for (const m of before.messenger.thread(before.ana)) m.ref = ++ref
  away.adopt(copy(before.messenger.recent()))
  before.trimmer.choose('month')
  const state = copy(before.messenger.recent(ref))
  state.cut = [before.ana.id]
  away.adopt(state, { unread: new Set() })
  t.equal(away.thread(away.contacts.get(before.ana.id)!).length, 2)
})

test('after a restore, a month is asked about again; everything is not', async (t) => {
  const { messenger, ana, trimmer } = ekho()
  trimmer.chooseFor(ana, 'all')
  trimmer.choose('month')
  const saved = () => copy({ messenger, trimmer })
  t.equal(portable(saved()).trimmer, null)
  trimmer.choose('all')
  t.equal(portable(saved()).trimmer.kept, 'all')
  trimmer.chooseFor(ana, 'month')
  t.equal(portable(saved()).trimmer, null)
})

test('its state is checked before it’s read', async (t) => {
  t.deepStrictEqual(clean({ trimmer: { kept: 'month', at: 1, wait: null } }).dropped, [])
  t.deepStrictEqual(clean({ trimmer: { kept: 'week', at: 1, wait: null } }).dropped, ['trimmer'])
})
