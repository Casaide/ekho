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
  trimmer.choose('month')
  t.deepStrictEqual(left(messenger, ana), ['20 days old', '1 days old'])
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

test('what they may not have yet, by the one relay kept to, stays until deleted by hand', async (t) => {
  const { messenger, ana, trimmer } = ekho([90])
  const waits = { state: 'sent', kept: 1, text: 'have you got this?' }
  said(messenger, ana, line(ana, 60, waits as Partial<Message>))
  trimmer.choose('month')
  t.deepStrictEqual(left(messenger, ana), ['have you got this?'])
  trimmer.clear(ana)
  t.deepStrictEqual(left(messenger, ana), [])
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

// A linked device of that ekho: told all, and each removal while `on`.
function linked(messenger: Messenger) {
  let ref = 0
  const number = () => {
    for (const thread of (messenger as any)._threads.values()) {
      for (const m of thread) m.ref ??= ++ref
    }
  }
  const mac = new Messenger({ now: () => messenger.now() })
  const link = {
    mac,
    on: true,
    // Connected again: what's newest, and that older ones may be missing.
    again: (since = ref, more: object = {}) => {
      number()
      mac.adopt(copy({ ...messenger.recent(since), ...more }), { unread: new Set() })
    },
    lines: (contact: Contact) => left(mac, mac.contacts.get(contact.id)!)
  }
  link.again(0)
  messenger.on('trimmed', (contact: any, before: any) => {
    number()
    const kept = messenger.keptFrom(contact, before).map((m) => m.ref!)
    if (link.on) mac.trimmed(mac.contacts.get(contact.id)!, before, kept)
  })
  return link
}

test('a linked device removes the same', async (t) => {
  const { messenger, ana, trimmer } = ekho()
  const { mac, lines } = linked(messenger)
  t.equal(lines(ana).length, 4)
  trimmer.choose('month')
  t.deepStrictEqual(lines(ana), left(messenger, ana))
  t.equal(mac.unread(mac.contacts.get(ana.id)!), 0)

  // Away at the time: told as it comes back, with only what's newer sent.
  const away = ekho()
  const link = linked(away.messenger)
  link.on = false
  away.trimmer.choose('month')
  link.again(undefined, { cut: [away.ana.id] })
  t.deepStrictEqual(link.lines(away.ana), left(away.messenger, away.ana))
})

test('a linked device keeps what its phone still has, and only that', async (t) => {
  const { at, messenger, ana, trimmer } = ekho()
  const file = line(ana, 50, { text: 'a file on its way' })
  messenger.thread(ana).unshift(file)
  messenger.needs = (m) => m.text === file.text
  const link = linked(messenger)
  trimmer.choose('month')
  t.deepStrictEqual(link.lines(ana), [file.text, '20 days old', '1 days old'])
  messenger.needs = () => false

  // Deleted by hand while the date is far ahead.
  at.now += 300 * DAY
  trimmer.clear(ana)
  t.deepStrictEqual(link.lines(ana), [])
  at.now = NOW
  said(messenger, ana, line(ana, 0), line(ana, 3, { text: 'late' }))
  messenger.markRead(ana)
  link.again()
  link.again()
  t.deepStrictEqual(link.lines(ana), ['0 days old', 'late'])
})

test('a chat emptied while a linked device was away is empty there too', async (t) => {
  const { messenger, ana, trimmer } = ekho()
  ;(messenger as any)._cut.add(ana.id)
  const link = linked(messenger)
  link.on = false
  trimmer.clear(ana)
  link.again()
  t.deepStrictEqual(link.lines(ana), [])
})

test('older messages only a linked device still has go with the rest', async (t) => {
  const { messenger, ana, trimmer } = ekho([90, 1])
  ;(messenger as any)._cut.add(ana.id)
  const link = linked(messenger)
  ;(messenger as any)._threads.set(ana.id, messenger.thread(ana).slice(1))
  trimmer.choose('month')
  t.deepStrictEqual(link.lines(ana), ['1 days old'])
})

test('unlinked, nothing goes until it is asked there', async (t) => {
  const { messenger, ana, trimmer } = ekho()
  trimmer.choose('month')
  said(messenger, ana, line(ana, 60))
  messenger.markRead(ana)
  trimmer.role(true)
  trimmer.run()
  ana.kept = 'month'
  const saved = new Trimmer(messenger, { now: () => NOW, state: copy(trimmer.toJSON()) })
  saved.role(false)
  t.equal(saved.asks, true)
  saved.run()
  t.equal(messenger.thread(ana).length, 3)
})

test('after a restore, a month is asked about again; everything is not', async (t) => {
  const { messenger, ana, trimmer } = ekho()
  trimmer.chooseFor(ana, 'all')
  trimmer.choose('month')
  const saved = () => copy({ messenger, trimmer })
  t.equal(portable(saved()).trimmer, null)
  trimmer.choose('all')
  ana.kept = 'month'
  const back = portable(saved())
  t.equal(back.trimmer.kept, 'all')
  t.equal(back.messenger.contacts[0].kept, null)
})

test('a choice for all leaves chats with their own alone', async (t) => {
  const { messenger, ana, trimmer } = ekho()
  ana.kept = 'month'
  trimmer.choose('all')
  t.equal(messenger.thread(ana).length, 4, 'not now, unasked')
  trimmer.run()
  t.equal(messenger.thread(ana).length, 2, 'by its own choice')
})

test('one chat kept a month goes on being, whatever is chosen for the rest', async (t) => {
  const { at, messenger, ana, trimmer } = ekho([20])
  trimmer.chooseFor(ana, 'month')
  t.equal(trimmer.kept, null)
  for (let i = 0; i < 3; i++) {
    at.now += 5 * DAY
    trimmer.run()
  }
  t.equal(messenger.thread(ana).length, 0)
})

test('a choice does not end the wait after a date that jumped', async (t) => {
  const { at, messenger, ana, trimmer } = ekho([20, 1])
  const kit = messenger.addContact({ name: 'Kit', nostr: 'b'.repeat(64), saved: true })
  trimmer.choose('month')
  at.now += 300 * DAY
  trimmer.run()
  trimmer.chooseFor(kit, 'all')
  trimmer.run()
  t.equal(messenger.thread(ana).length, 2)
})

test('a wrong clock where it was written does not make a message old', async (t) => {
  const { at, messenger, ana, trimmer } = ekho([])
  trimmer.choose('month')
  ;(messenger as any)._push(ana, line(ana, 2000, { via: 'log' }))
  // Ours, sent while our own clock was behind.
  said(messenger, ana, line(ana, 2000, { state: 'sent', text: 'ours' }))
  messenger.markRead(ana)
  at.now += DAY
  trimmer.run()
  t.equal(messenger.thread(ana).length, 2)
  for (let i = 0; i < 7; i++) {
    at.now += 5 * DAY
    trimmer.run()
  }
  t.equal(messenger.thread(ana).length, 0, 'a month after it came')
})

test('a copy of a removed message stays gone', async (t) => {
  const { messenger, ana, trimmer } = ekho([])
  const copyOf = (id: string) =>
    (messenger as any)._takeNostr(ana, { id, text: 'secret', from: 'a' })
  copyOf('one')
  messenger.markRead(ana)
  trimmer.clear(ana)
  const after = new Messenger({ now: () => NOW, state: copy(messenger.toJSON()) })
  for (const on of [messenger, after]) {
    const contact = on.contacts.get(ana.id)!
    ;(on as any)._takeNostr(contact, { id: 'one', text: 'secret', from: 'a' })
    const body = JSON.stringify({ id: 'one', text: 'secret', at: NOW })
    ;(on as any)._onagain(contact, { data: { body }, from: 'a' })
    t.equal(on.thread(contact).length, 0)
    ;(on as any)._takeNostr(contact, { id: 'two', text: 'secret', from: 'a' })
    t.equal(on.thread(contact).length, 1, 'said again is new')
  }
})

test('what was removed is not brought back from an old feed', async (t) => {
  const { messenger, ana, trimmer } = ekho([90, 1], { keep: 1 })
  const old = copy(messenger.thread(ana))
  trimmer.choose('month')
  t.equal(messenger.bringBack(ana, old), 0)
})

test('nor on a linked device, from its own copy of that', async (t) => {
  const { messenger, ana, trimmer } = ekho([90, 80, 1])
  const { mac, lines } = linked(messenger)
  const theirs = mac.contacts.get(ana.id)!
  mac.keep = 1
  const old = copy(mac.thread(theirs))
  trimmer.choose('month')
  t.deepStrictEqual(lines(ana), ['1 days old'])
  t.equal(mac.bringBack(theirs, old), 0)
})

test('one that went while a linked device was away does not wait there for good', async (t) => {
  const { messenger, ana, trimmer } = ekho([90, 1])
  ;(messenger as any)._cut.add(ana.id)
  const link = linked(messenger)
  const theirs = link.mac.contacts.get(ana.id)!
  link.mac.thread(theirs)[0].state = 'sending'
  link.on = false
  trimmer.choose('month')
  link.again()
  t.deepStrictEqual(link.lines(ana), ['1 days old'])
})

test('sent with the date ahead, it can still be deleted by hand', async (t) => {
  const { messenger, ana, trimmer } = ekho([1])
  said(messenger, ana, line(ana, -100, { state: 'sent' }))
  trimmer.clear(ana)
  t.equal(messenger.thread(ana).length, 0)
})

test('a reaction left without its message is not something new', async (t) => {
  const { messenger, ana, trimmer } = ekho([40])
  const [old] = messenger.thread(ana)
  old.rumor = 'one'
  said(messenger, ana, line(ana, 1, { text: '↩️ "ana: 40 days…": 👍', answers: 'one' }))
  t.equal(messenger.unread(ana), 0)
  trimmer.choose('month')
  t.equal(messenger.thread(ana).length, 1)
  t.equal(messenger.unread(ana), 0)
})

test('logs not cleared the first time are cleared the next', async (t) => {
  const { messenger, ana } = ekho()
  let works = false
  const trims: string[] = []
  messenger.logs = { trim: async (id: string) => trims.push(id) } as never
  ana.conversations = [{ id: 'one', logs: [] }]
  const trimmer = new Trimmer(messenger, { now: () => NOW, save: () => works })
  trimmer.choose('all')
  trimmer.clear(ana)
  t.deepStrictEqual(trims, [])
  works = true
  trimmer.run()
  t.deepStrictEqual(trims, ['one'], 'though this chat keeps everything')
})

test('its state is checked before it’s read', async (t) => {
  t.deepStrictEqual(clean({ trimmer: { kept: 'month', at: 1, wait: null } }).dropped, [])
  t.deepStrictEqual(clean({ trimmer: { kept: 'week', at: 1, wait: null } }).dropped, ['trimmer'])
})
