import tap from 'bare-tap'
import ServerChannels, { channelName } from '../lib/server-channels.ts'
import type { Askers } from '../lib/server-channels.ts'
import { settle } from './helpers.ts'

const { test } = tap

const HILLS = { name: '#hills', users: 3, topic: 'Walks' }
const TOWN = { name: '#town', users: 40, topic: '' }

function setup(askers: Partial<Askers>, opts = {}) {
  let now = 1_000_000
  const channels = new ServerChannels(
    { irc: () => null, remote: () => null, phone: () => null, ...askers },
    { now: () => now, ...opts }
  )
  return { channels, later: (ms: number) => (now += ms) }
}

test('asked of our own IRC, busiest first, and not again for a while', (t) => {
  let asked = 0
  const { channels, later } = setup({ irc: () => ({ ready: true, list: () => asked++ }) })
  t.equal(channels.list, null)
  channels.ask()
  channels.ask()
  t.equal(asked, 1, 'once while it is on its way')
  t.equal(channels.state, 'asking')

  channels.heard([HILLS, TOWN])
  t.deepStrictEqual(channels.list, [TOWN, HILLS])
  t.equal(channels.state, 'none')

  channels.ask()
  t.equal(asked, 1, 'it was just here')
  later(11 * 60_000)
  channels.ask()
  t.equal(asked, 2)
  t.equal(channels.list!.length, 2, 'the last one shows meanwhile')
  channels.reset()
})

test('asked through the device holding the nick', async (t) => {
  const queries: string[] = []
  const remote = {
    query: async (name: string) => {
      queries.push(name)
      return { ok: true, value: [HILLS] }
    }
  }
  const { channels } = setup({ irc: () => ({ ready: false, list() {} }), remote: () => remote })
  channels.ask()
  await settle()
  t.deepStrictEqual(queries, ['list'])
  t.deepStrictEqual(channels.list, [HILLS])
})

test('one whose ekho is too old to ask says so, and can be asked again', async (t) => {
  const answers = [
    { ok: false, reason: 'UNKNOWN_QUERY' },
    { ok: false, reason: 'TIMEOUT' },
    { ok: true, value: [HILLS] }
  ]
  const { channels } = setup({ remote: () => ({ query: async () => answers.shift()! }) })
  const states: string[] = []
  for (let i = 0; i < 3; i++) {
    channels.ask()
    await settle()
    states.push(channels.state)
  }
  t.deepStrictEqual(states, ['old', 'failed', 'none'])
})

test('a linked device asks the phone, and gives up in time', async (t) => {
  let asked = 0
  const { channels } = setup({ phone: () => () => asked++ }, { timeout: 20 })
  channels.ask()
  t.equal(asked, 1)
  channels.heard(null)
  t.equal(channels.state, 'asking', 'the phone not knowing yet is no answer')
  await new Promise((resolve) => setTimeout(resolve, 40))
  t.equal(channels.state, 'failed')
})

test('our own IRC dropping while the list is on its way: asked again once back', (t) => {
  let asked = 0
  const { channels } = setup({ irc: () => ({ ready: true, list: () => asked++ }) })
  channels.ask()
  channels.dropped()
  t.equal(channels.state, 'failed')
  channels.ask()
  t.equal(asked, 2)
  channels.reset()
})

test('a server that lists none yet can be asked again', (t) => {
  let asked = 0
  const { channels } = setup({ irc: () => ({ ready: true, list: () => asked++ }) })
  channels.ask()
  channels.heard([])
  channels.ask()
  t.equal(asked, 2)
  channels.reset()
})

test('only so much is kept', (t) => {
  const { channels } = setup({})
  const topic = 'x'.repeat(5000)
  channels.heard(Array.from({ length: 3000 }, (_, i) => ({ name: '#c' + i, users: i, topic })))
  t.equal(channels.list!.length, 2000)
  t.equal(channels.list![0].name, '#c2999')
  t.equal(channels.list![0].topic.length, 100)
})

test('with nobody logged in there is nobody to ask', (t) => {
  const { channels } = setup({})
  channels.ask()
  t.equal(channels.state, 'failed')
})

test('an answer from the server before is not taken for this one', async (t) => {
  let answer: (value: unknown) => void = () => {}
  const query = () => new Promise<any>((resolve) => (answer = resolve))
  const { channels } = setup({ remote: () => ({ query }) })
  channels.ask()
  channels.reset()
  answer({ ok: true, value: [HILLS] })
  await settle()
  t.equal(channels.list, null)
})

test('what is not a channel is left out, and topics lose their colours', (t) => {
  const { channels } = setup({})
  channels.heard([
    { name: '*', users: 9, topic: '' },
    { name: '#two words', users: 9, topic: '' },
    { name: '#hills', users: 'many', topic: '' },
    null,
    { name: '#town', users: 1, topic: '\x0304,01Red\x03 \x02news\u202e' }
  ])
  t.deepStrictEqual(channels.list, [{ name: '#town', users: 1, topic: 'Red news' }])
})

test('a channel as typed', (t) => {
  t.equal(channelName(' hills '), '#hills')
  t.equal(channelName('#Hills'), '#Hills')
  t.equal(channelName('##linux'), '##linux')
  for (const typed of ['', '#', 'two words', '#a,#b', 'x'.repeat(60)]) {
    t.equal(channelName(typed), null, typed)
  }
})
