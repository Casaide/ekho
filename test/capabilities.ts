import tap from 'bare-tap'
import file from '../android/res/raw/boldly.json' with { type: 'json' }
import { answer, Refused } from '../lib/capabilities.ts'
import type { Source, Names } from '../lib/capabilities.ts'
import type { Contact, Message, RadioChannel } from '../lib/types.ts'

const { test } = tap

const NOW = 1_800_000_000_000
const MIN = 60_000

function contact(id: string, nicks: string[] = [], name = id): Contact {
  return { id, name, alias: null, nicks, nodes: [], channel: true } as unknown as Contact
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

function world(more: Record<string, Message[]> = {}): { source: Source; names: Names } {
  const contacts = [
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
      ]
    },
    names: {
      self: { node: '!me' },
      nodeName: (id) => (id === '!aaa' ? 'Lena' : null),
      shortName: (id) => (id === '!aaa' ? 'LN' : null)
    }
  }
}

const ask = (
  verb: string,
  params: Record<string, unknown> = {},
  more: Record<string, Message[]> = {}
) => {
  const { source, names } = world(more)
  return answer(source, names, verb, params, NOW) as any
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
    live: ['lora', 'irc']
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
    'place.recent': { place: 'bansko' }
  }
  for (const verb of Object.keys(file.manifest.verbs)) {
    t.ok(ask(verb, needs[verb] ?? {}) !== undefined, verb)
  }
  t.equal(file.boldly, 1, 'format 1')
})
