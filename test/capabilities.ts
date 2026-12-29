import tap from 'bare-tap'
import fs from 'bare-fs'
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
    ...more
  } as Message
}

const longFast: RadioChannel = { index: 0, name: 'LongFast', role: 1, private: false }
const secret: RadioChannel = { index: 1, name: 'family', role: 2, private: true }

function world(): { source: Source; names: Names } {
  const contacts = [
    contact('radio:longfast'),
    contact('radio:private:family'),
    contact('irc:#bulgaria', ['#bulgaria']),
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
    'lena-id': [msg('lena-id', 'private words', NOW, { via: 'nostr' })]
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

const ask = (verb: string, params: Record<string, unknown> = {}) => {
  const { source, names } = world()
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
  const file = JSON.parse(
    fs.readFileSync(new URL('../android/res/raw/boldly.json', import.meta.url)).toString()
  )
  const needs: Record<string, Record<string, unknown>> = {
    'irc.recent': { channel: '#bulgaria' },
    'place.recent': { place: 'bansko' }
  }
  for (const verb of Object.keys(file.manifest.verbs)) {
    t.ok(ask(verb, needs[verb] ?? {}) !== undefined, verb)
  }
  t.equal(file.boldly, 1, 'format 1')
})
