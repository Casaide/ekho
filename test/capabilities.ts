import tap from 'bare-tap'
import file from '../android/res/raw/boldly.json' with { type: 'json' }
import { answer, Refused, PRIVATE } from '../lib/capabilities.ts'
import type { Source, Names, Around } from '../lib/capabilities.ts'
import Messenger from '../lib/messenger.ts'
import CapabilityNews from '../lib/capability-news.ts'
import type { Contact, Message, RadioChannel } from '../lib/types.ts'

const { test } = tap

const NOW = 1_800_000_000_000
const MIN = 60_000
const LAUNCHER = 'casa.cassidy.boldly'

function contact(id: string, nicks: string[] = [], name = id): Contact {
  return {
    id,
    name,
    alias: null,
    nicks,
    nodes: [],
    ble: [],
    bitchat: [],
    channel: true,
    saved: false,
    machine: null,
    fleet: null
  } as unknown as Contact
}

function person(id: string, more: Partial<Contact> = {}): Contact {
  return { ...contact(id), channel: false, saved: true, ...more }
}

function msg(contact: string, text: string, at: number, more: Partial<Message> = {}): Message {
  return {
    id: 0,
    contact,
    from: 'lena',
    text,
    via: 'lora',
    state: 'received',
    time: at,
    ...((more.via ?? 'lora') === 'lora' ? { key: 'public' } : {}),
    ...more
  } as Message
}

const longFast: RadioChannel = { index: 0, name: 'LongFast', role: 1, private: false }
const secret: RadioChannel = { index: 1, name: 'family', role: 2, private: true }

const read: string[] = []

function world(
  more: Record<string, Message[]> = {},
  people: Contact[] = []
): { source: Source; names: Names } {
  const contacts = [
    ...people,
    contact('radio:longfast'),
    contact('radio:private:family'),
    { ...contact('irc:#bulgaria', ['#bulgaria']), places: ['sx8f'] },
    contact('geo:sx8d', [], 'bansko'),
    { ...contact('lena-id'), channel: false }
  ]
  const threads: Record<string, Message[]> = {
    'radio:longfast': [
      msg('radio:longfast', 'old', NOW - 9 * MIN),
      msg('radio:longfast', 'new', NOW - MIN, { packet: 42 }),
      msg('radio:longfast', 'key added', NOW, { notice: true })
    ],
    'radio:private:family': [msg('radio:private:family', 'family only', NOW, { key: 'private' })],
    'irc:#bulgaria': [
      msg('irc:#bulgaria', 'здрасти', NOW - 2 * MIN, { via: 'irc', from: 'mirco' }),
      msg('irc:#bulgaria', 'mine', NOW - MIN, { via: 'irc', from: null })
    ],
    'geo:sx8d': [msg('geo:sx8d', 'snow today', NOW, { via: 'geo' })],
    'lena-id': [msg('lena-id', 'private words', NOW, { via: 'nostr' })],
    ...more
  }
  const heard = { '!aaa': NOW - MIN, '!bbb': NOW - 30 * MIN, '!me': NOW }
  return {
    source: {
      contacts: { all: () => contacts },
      heard: {
        toJSON: () => heard,
        through: (n) => (n === '!aaa' ? { hops: 2, internet: false } : null)
      },
      thread: (c) => threads[c.id] ?? [],
      placeName: (cell) => (cell === 'sx8d' ? 'bansko' : 'razlog'),
      placeChat: (cell) => contacts[cell === 'sx8d' ? 3 : 2],
      status: () => ({ radio: true, irc: true, heard: 1, route: 'lora', live: ['lora', 'irc'] }),
      radioRooms: () => [
        { id: 'radio:longfast', name: 'LongFast', channel: longFast },
        { id: 'radio:private:family', name: 'family', channel: secret }
      ],
      unread: () => 1,
      lastRead: (c) => (c.id === 'ana' ? 1 : null),
      markReadTo: (c, id) => read.push(c.id + '/' + id),
      chats: 'these'
    },
    names: {
      self: { node: '!me' },
      nodeName: (id) => (id === '!aaa' ? 'Lena' : null),
      shortName: (id) => (id === '!aaa' ? 'LN' : null)
    }
  }
}

const nobody: Around = {
  linked: () => [],
  bitchat: () => [],
  nicks: () => [],
  battery: () => null
}

const ask = (
  verb: string,
  params: Record<string, unknown> = {},
  more: Record<string, Message[]> = {},
  people: Contact[] = [],
  around: Around = nobody
) => {
  const { source, names } = world(more, people)
  return answer(source, names, around, verb, params, { caller: LAUNCHER, now: NOW }) as any
}

test('who is in range: heard inside the window, newest first, not our own radio', (t) => {
  t.deepStrictEqual(ask('lora.heard').nodes, [
    { id: '!aaa', name: 'Lena', short: 'LN', heard: NOW - MIN, hops: 2 }
  ])
  t.equal(ask('lora.heard', { minutes: 60 }).nodes.length, 2, 'a longer window')
  t.equal(ask('lora.heard', { minutes: 'lots' }).nodes.length, 1, 'a bad window is the default')
})

test('radio channels: only those on a published key', (t) => {
  t.deepStrictEqual(ask('lora.channels').channels, [
    { id: 'radio:longfast', name: 'LongFast', way: 'lora' }
  ])
})

test('recent on LoRa: public channels only, no notices, newest last', (t) => {
  const lines = ask('lora.recent').messages
  t.deepStrictEqual(
    lines.map((m: any) => m.text),
    ['old', 'new']
  )
  t.equal(lines[1].id, '42', 'named by its packet')
  t.equal(ask('lora.recent', { limit: 1 }).messages[0].text, 'new')
  t.throws(() => ask('lora.recent', { channel: 'family' }), /no public radio channel/)
})

test('latest on IRC: by channel, ours said as me', (t) => {
  const lines = ask('irc.recent', { channel: '#Bulgaria' }).messages
  t.deepStrictEqual(
    lines.map((m: any) => [m.from, m.text]),
    [
      ['mirco', 'здрасти'],
      ['me', 'mine']
    ]
  )
  t.deepStrictEqual(ask('irc.channels').channels, [
    { id: 'irc:#bulgaria', name: '#bulgaria', way: 'irc' }
  ])
  t.throws(() => ask('irc.recent', { channel: '#nope' }), /not in #nope/)
})

test('a place, by its name', (t) => {
  t.equal(ask('place.recent', { place: 'Bansko' }).messages[0].text, 'snow today')
  t.equal(ask('place.recent', { place: 'sx8d' }).messages[0].text, 'snow today', 'or its code')
  const [first] = ask('place.recent', { place: 'razlog' }).messages
  t.deepStrictEqual(
    [first.text, first.where],
    ['здрасти', '#bulgaria'],
    'one linked into a channel'
  )
  t.throws(() => ask('place.recent', { place: 'sofia' }), /not following sofia/)
  // Another in the same county.
  const twin = [contact('geo:sx8g', [], 'razlog')]
  t.throws(() => ask('place.recent', { place: 'razlog' }, {}, twin), /which one: #sx8g, #sx8f\?/)
})

test('by radio, only what is known to have gone under a published key, and went out', (t) => {
  const channel = 'radio:longfast'
  const lines = ask(
    'lora.recent',
    {},
    {
      [channel]: [
        msg(channel, 'before its key was noted', NOW, { key: undefined }),
        msg(channel, 'when it had its own', NOW, { key: 'private' }),
        msg(channel, 'never went', NOW, { from: null, state: 'failed' }),
        msg(channel, 'on its way', NOW, { from: null, state: 'sending' }),
        msg(channel, 'said', NOW, { from: null, state: 'relayed' })
      ]
    }
  ).messages
  t.deepStrictEqual(
    lines.map((m: any) => m.text),
    ['said']
  )
})

test('long lines never make an answer too big for Android to carry', (t) => {
  const long = 'x'.repeat(55_000)
  const place = Array.from({ length: 200 }, (_, i) =>
    msg('geo:sx8d', i + long, NOW - i, { via: 'geo', from: long })
  )
  const answered = ask('place.recent', { place: 'bansko', limit: 200 }, { 'geo:sx8d': place })
  t.ok(JSON.stringify(answered).length < 110_000)
  t.ok(answered.messages.length > 30)
  t.ok(answered.messages.at(-1).text.startsWith('0x'), 'the newest are kept')
  t.ok(answered.messages[0].text.length <= 2000)
})

test('status, and what it has no verb for', (t) => {
  t.deepStrictEqual(ask('lora.status'), {
    radio: true,
    irc: true,
    heard: 1,
    route: 'lora',
    live: ['lora', 'irc'],
    battery: null,
    plugged: false
  })
  try {
    ask('chat.recent', { with: 'lena' })
    t.fail('answered')
  } catch (err) {
    t.ok(err instanceof Refused && err.code === 'unknown', 'private chats are not a verb yet')
  }
})

test('every verb in the file Boldly reads is answered here', (t) => {
  const needs: Record<string, Record<string, unknown>> = {
    'irc.recent': { channel: '#bulgaria' },
    'place.recent': { place: 'bansko' },
    'message.read': { id: NOW + '-1' }
  }
  const people = [person('ana')]
  const threads = { ana: [msg('ana', 'hi', NOW, { id: 1 })] }
  for (const verb of Object.keys(file.manifest.verbs)) {
    t.ok(ask(verb, needs[verb] ?? {}, threads, people) !== undefined, verb)
  }
  const verbs = file.manifest.verbs as Record<string, { tier: string; role?: string }>
  for (const [name, event] of Object.entries(file.events)) {
    t.equal(verbs[event.read]?.tier, 'read', name + ' reads back through a read verb')
  }
  const asked = Object.keys(verbs).filter((verb) => verbs[verb].role === 'private')
  t.deepStrictEqual(asked, PRIVATE, "what is asked for first is the launcher's alone")
  t.equal(file.boldly, 1, 'format 1')
})

test('who is around: a saved contact once, by every way, then strangers', (t) => {
  const ana = person('ana', {
    alias: 'Ana',
    nodes: ['!aaa'],
    ble: ['phone1'],
    nicks: ['ana_bg'],
    bitchat: ['bc1']
  })
  const around: Around = {
    linked: () => ['phone1'],
    bitchat: () => [
      { address: 'bc1', name: 'ana', linked: false },
      { address: 'bc2', name: 'ivo', linked: true }
    ],
    nicks: () => ['Ana_BG', 'mirco'],
    battery: () => null
  }
  const people = ask(
    'nearby.list',
    {},
    {},
    [ana, person('far', { nodes: ['!zzz'] })],
    around
  ).people
  t.deepStrictEqual(
    people.map((p: any) => [p.name, p.ways, p.saved, p.here]),
    [
      ['Ana', ['bluetooth', 'bitchat', 'lora', 'irc'], true, true],
      ['ivo', ['bitchat'], false, true]
    ],
    'her radio and Bitchat key fold into her; someone not around is left out'
  )
  t.equal(people[0].how, 'Bluetooth, Bitchat, radio, IRC')
  t.equal(people[0].hops, 2, 'how far')
  t.notOk(JSON.stringify(people).includes('phone1'), 'never the key ekho knows her by')
  t.equal(ask('nearby.list').people[0].id, '!aaa', 'a radio not saved is there by itself')
})

test('messages for you: saved contacts, machines and topics, never anyone else', (t) => {
  const topic = 'https://ntfy.example/home'
  const threads = {
    ana: [
      msg('ana', 'hi', NOW - 3 * MIN, { via: 'nostr', id: 1 }),
      msg('ana', 'sent', NOW - 2 * MIN, { via: 'nostr', id: 2, state: 'sent' }),
      msg('ana', 'still there?', NOW - MIN, { via: 'nostr', id: 3 })
    ],
    stranger: [msg('stranger', 'buy now', NOW, { via: 'irc', id: 1 })],
    gone: [msg('gone', 'from one removed', NOW, { via: 'ntfy-private', id: 1 })],
    box: [msg('box', 'backup done', NOW - 4 * MIN, { via: 'ntfy-private', id: 1, source: 'cron' })],
    [topic]: [
      msg(topic, 'Disk almost full\n92%', NOW - 30_000, {
        via: 'ntfy',
        id: 1,
        alert: {
          title: 'Disk almost full',
          body: '92%',
          priority: 5,
          tags: ['warning'],
          click: 'intent://anything',
          file: { name: 'd.png', url: 'https://ntfy.example/file/abc.png', type: 'image/png' }
        }
      })
    ]
  }
  const people = [
    person('ana', { alias: 'Ana' }),
    person('stranger', { saved: false }),
    person('box', { machine: { key: 'k', inbox: 'x' } as any }),
    person('gone', { machine: { key: 'g', inbox: 'y' } as any, saved: false }),
    { ...contact(topic), name: 'home' }
  ]
  const lines = ask('message.since', {}, threads, people).messages
  t.deepStrictEqual(
    lines.map((m: any) => [m.from, m.text, m.read]),
    [
      ['box', 'backup done', false],
      ['Ana', 'hi', true],
      ['Ana', 'still there?', false],
      ['home', '92%', false]
    ]
  )
  const alert = lines[3]
  t.deepStrictEqual(
    [alert.level, alert.picture, alert.link],
    ['urgent', 'https://ntfy.example/file/abc.png', null],
    'its picture from its own server, no link that is not a web page'
  )
  t.ok(alert.title.endsWith('Disk almost full'))
  t.equal(lines[0].source, 'cron')
  const after = ask('message.since', { after: lines[1].id }, threads, people).messages
  t.deepStrictEqual(
    after.map((m: any) => m.text),
    ['still there?', '92%'],
    'only what came after'
  )
  t.notOk(
    lines.some((m: any) => m.id.includes('ntfy') || m.id.includes('ana')),
    'an id names nobody'
  )
})

test('marking read from Boldly reads the chat in ekho', (t) => {
  read.length = 0
  const threads = { ana: [msg('ana', 'hi', NOW, { via: 'nostr', id: 3 })] }
  const people = [person('ana')]
  t.deepStrictEqual(ask('message.read', { id: NOW + '-3' }, threads, people), { read: true })
  t.deepStrictEqual(read, ['ana/3'])
  for (const id of [NOW + '-4', 'ana/3', '']) {
    t.throws(() => ask('message.read', { id }, threads, people), /no such message/)
  }
})

test('what is yours is for the launcher alone, not for the terminal', (t) => {
  const { source, names } = world()
  const from = (caller: string, verb: string) =>
    answer(source, names, nobody, verb, {}, { caller, now: NOW })
  for (const verb of PRIVATE) {
    t.throws(() => from('casa.cassidy.boldly.term', verb), /only the launcher/, verb)
  }
  t.ok(from('casa.cassidy.boldly.term', 'lora.heard'), 'what is public, it may')
  t.ok(from('casa.cassidy.boldly', 'message.since'))
})

test('a radio is here only when heard straight, saved or not', (t) => {
  const { source, names } = world({}, [person('ana', { nodes: ['!aaa'] })])
  const here = (hops: number, internet: boolean) => {
    source.heard.through = () => ({ hops, internet })
    return (
      answer(
        source,
        names,
        nobody,
        'nearby.list',
        { minutes: 60 },
        { caller: LAUNCHER, now: NOW }
      ) as any
    ).people.map((p: any) => p.here)
  }
  t.deepStrictEqual(here(0, false), [true, true])
  t.deepStrictEqual(here(1, false), [false, false])
  t.deepStrictEqual(here(0, true), [false, false], 'one over the internet may be anywhere')
})

test('none is missed: late ones, more than fit in one answer, one since removed', (t) => {
  const m = new Messenger({ now: () => NOW })
  const ana = m.contacts.add({ nick: 'ana', saved: true } as any)
  let last = 0
  const say = (text: string, time: number, more: Partial<Message> = {}) =>
    m._push(ana, msg(ana.id, text, time, { via: 'nostr', id: ++last, ...more }))
  const names = world().names
  const since = (params: object = {}) =>
    answer(m as any, names, nobody, 'message.since', params as any, {
      caller: LAUNCHER,
      now: NOW
    }) as any
  const words = (answered: any) => answered.messages.map((l: any) => l.text)

  say('one', NOW)
  say('two', NOW)
  const two = since().messages[1].id
  say('written before', NOW - 60 * MIN, { late: true })
  t.deepStrictEqual(words(since({ after: two })), ['written before'], 'late, and still new')
  t.equal(since({ after: two }).messages[0].read, false)

  for (let i = 0; i < 50; i++) say('n' + i, NOW)
  const seen: string[] = []
  let after = two
  for (let more = true; more;) {
    const answered = since({ after, limit: 20 })
    seen.push(...words(answered))
    after = answered.messages.at(-1).id
    more = answered.more
  }
  t.equal(seen.length, 51, 'every one, however few are asked for')
  t.deepStrictEqual(since({ after }).messages, [])
  t.throws(() => since({ after: 'what' }), /no such message/)

  m._threads.set(
    ana.id,
    m.thread(ana).filter((l) => l.text !== 'two')
  )
  t.equal(words(since({ after: two, limit: 1 }))[0], seen[0], 'the one it names may be gone')

  const again = new Messenger({ now: () => NOW - MIN, state: JSON.parse(JSON.stringify(m)) })
  const her = again.contacts.get(ana.id)!
  again._push(her, msg(ana.id, 'after a restart', NOW, { via: 'nostr', id: 99 }))
  t.deepStrictEqual(
    words(answer(again as any, names, nobody, 'message.since', { after }, { caller: LAUNCHER })),
    ['after a restart'],
    'also with a clock put back'
  )
})

test('read up to one message: what came since stays unread', (t) => {
  const m = new Messenger({ now: () => NOW })
  const ana = m.contacts.add({ nick: 'ana', saved: true } as any)
  const say = (id: number, time = NOW, more: Partial<Message> = {}) =>
    m._push(ana, msg(ana.id, 'm' + id, time, { via: 'nostr', id, ...more }))
  let told = 0
  m.on('read', () => told++)
  say(1)
  say(2)
  say(3, NOW - 60 * MIN, { late: true })
  m.markReadTo(ana, 1)
  t.equal(m.unread(ana), 2, 'the later one, and the late one above it')
  t.equal(told, 1)
  m.markReadTo(ana, 1)
  t.equal(told, 1, 'nothing more to say')
  m.markReadTo(ana, 2)
  t.equal(m.unread(ana), 1)
  m.markReadTo(ana, 3)
  t.equal(m.unread(ana), 0)

  say(4)
  say(5, NOW - 60 * MIN, { late: true })
  say(6)
  m.markReadTo(ana, 5)
  t.equal(m.unread(ana), 1, 'up to a late one, and what came before it below')

  m.markRead(ana)
  say(7, NOW, { state: 'sent', from: null, text: 'see you', rumor: 'r7' })
  say(8, NOW, { text: '↩️ "me: see you": 👍', answers: 'r7' })
  t.equal(m.unread(ana), 0, 'an emoji shown on a message is no line to read')
  const { names } = world()
  const got = answer(m as any, names, nobody, 'message.since', {}, { caller: LAUNCHER }) as any
  t.ok(got.messages.at(-1).read, 'what ekho counts as read is')
})

test('news: each event only on a real change', (t) => {
  const told: string[] = []
  let people = [{ id: 'ana', ways: ['lora'] }]
  let radios = ['!aaa']
  let battery: number | null = 50
  const news = new CapabilityNews(
    { people: () => people, radios: () => radios, radio: () => true, battery: () => battery },
    (event) => told.push(event)
  )
  news.look()
  news.look()
  t.deepStrictEqual(told, [], 'what is there at the start is no news')
  people = [{ id: 'ana', ways: ['bluetooth', 'lora'] }]
  radios = ['!aaa', '!bbb']
  battery = 18
  news.look()
  t.deepStrictEqual(told, ['nearby.changed', 'node.found', 'radio.changed'])
  battery = 17
  radios = ['!bbb']
  news.look()
  t.equal(told.length, 3, 'still low, and a radio gone is not found')
  news.message(msg('ana', 'hi', NOW, { via: 'nostr' }), person('ana'))
  news.message(msg('x', 'hi', NOW, { via: 'irc' }), person('x', { saved: false }))
  news.read(person('ana'))
  t.deepStrictEqual(told.slice(3), ['message.arrived', 'message.read'])
})

test('news: a burst is looked at once, and what throws there is held', async (t) => {
  let looks = 0
  const failed: unknown[] = []
  const people = () => {
    looks++
    throw new Error('not now')
  }
  const news = new CapabilityNews(
    { people, radios: () => [], radio: () => true, battery: () => null },
    () => {},
    {
      gather: 5,
      guard: (fn) => {
        try {
          fn()
        } catch (err) {
          failed.push(err)
        }
      }
    }
  )
  for (let i = 0; i < 300; i++) news.check()
  t.equal(looks, 0, 'not while it comes')
  await new Promise((resolve) => setTimeout(resolve, 30))
  t.deepStrictEqual([looks, failed.length], [1, 1])
})
