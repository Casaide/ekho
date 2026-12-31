import tap from 'bare-tap'
import file from '../android/res/raw/boldly.json' with { type: 'json' }
import { answer, Refused } from '../lib/capabilities.ts'
import type { Source, Names, Around } from '../lib/capabilities.ts'
import CapabilityNews from '../lib/capability-news.ts'
import type { Contact, Message, RadioChannel } from '../lib/types.ts'

const { test } = tap

const NOW = 1_800_000_000_000
const MIN = 60_000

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
      lastRead: (c) => (c.id === 'ana' ? 1 : null),
      markRead: (c) => read.push(c.id)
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
  spot: () => null,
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
  return answer(source, names, around, verb, params, NOW) as any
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
    'message.read': { id: 'ana/1' }
  }
  const people = [person('ana')]
  for (const verb of Object.keys(file.manifest.verbs)) {
    t.ok(ask(verb, needs[verb] ?? {}, {}, people) !== undefined, verb)
  }
  const verbs = file.manifest.verbs as Record<string, { tier: string; role?: string }>
  for (const [name, event] of Object.entries(file.events)) {
    t.equal(verbs[event.read]?.tier, 'read', name + ' reads back through a read verb')
  }
  for (const verb of ['nearby.list', 'message.since', 'message.read']) {
    t.equal(verbs[verb].role, 'private', verb + ' is asked for first')
  }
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
    spot: (n) => (n === '!aaa' ? { lat: 42.123456, lon: 23.1, about: 0, at: NOW } : null),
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
    people.map((p: any) => [p.id, p.name, p.ways, p.saved, p.here]),
    [
      ['ana', 'Ana', ['bluetooth', 'bitchat', 'lora', 'irc'], true, true],
      ['bc2', 'ivo', ['bitchat'], false, true]
    ],
    'her radio and Bitchat key fold into her; someone not around is left out'
  )
  t.equal(people[0].how, 'Bluetooth, Bitchat, radio, IRC')
  t.deepStrictEqual([people[0].hops, people[0].lat], [2, 42.1235], 'how far, where, to ten metres')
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
    person('box', { machine: { key: 'k', inbox: 'x' } as any, saved: false }),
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
  const after = ask('message.since', { after: 'ana/1' }, threads, people).messages
  t.deepStrictEqual(
    after.map((m: any) => m.text),
    ['still there?', '92%'],
    'only what came after'
  )
})

test('marking read from Boldly reads the chat in ekho', (t) => {
  read.length = 0
  t.deepStrictEqual(ask('message.read', { id: 'ana/3' }, {}, [person('ana')]), { read: true })
  t.deepStrictEqual(read, ['ana'])
  t.throws(() => ask('message.read', { id: 'irc:#bulgaria/1' }), /no such message/, 'not a channel')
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
  news.check()
  news.check()
  t.deepStrictEqual(told, [], 'what is there at the start is no news')
  people = [{ id: 'ana', ways: ['bluetooth', 'lora'] }]
  radios = ['!aaa', '!bbb']
  battery = 18
  news.check()
  t.deepStrictEqual(told, ['nearby.changed', 'node.found', 'radio.changed'])
  battery = 17
  radios = ['!bbb']
  news.check()
  t.equal(told.length, 3, 'still low, and a radio gone is not found')
  news.message(msg('ana', 'hi', NOW, { via: 'nostr' }), person('ana'))
  news.message(msg('x', 'hi', NOW, { via: 'irc' }), person('x', { saved: false }))
  news.read(person('ana'))
  t.deepStrictEqual(told.slice(3), ['message.arrived', 'message.read'])
})
