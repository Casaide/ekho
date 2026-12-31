import tap from 'bare-tap'
import { invite, newChannel } from '../lib/channel-link.ts'
import b4a from 'b4a'
import AnyPath from 'anypath'
import IrcCarrier from 'anypath/irc'
import { Recorder } from 'anypath/history'
import type { Record } from 'anypath/history'
import Irc from '../lib/irc.ts'
import Wakes, { validPush } from '../lib/wakes.ts'
import type { PushSetup } from '../lib/wakes.ts'
import { rulesFor, wakes } from '../lib/wake.ts'
import Messenger from '../lib/messenger.ts'
import { decrypt, deviceKeys, vapidKeys } from 'anypath/push'
import type { Post } from 'anypath/push'
import { FakeLog, FakeStream, settle } from './helpers.ts'

const { test } = tap

const rules = { names: ['kai'], saved: ['bo'] }

test('rule: direct messages wake, quietly from someone not saved', (t) => {
  t.deepStrictEqual(wakes({ via: 'irc', from: 'Bo', text: 'hi', to: 'kai', direct: true }, rules), {
    conversation: 'irc:bo',
    channel: false,
    quiet: false,
    named: false
  })
  t.deepStrictEqual(
    wakes({ via: 'irc', from: 'stranger', text: 'hi', to: 'kai', direct: true }, rules),
    { conversation: 'irc:stranger', channel: false, quiet: true, named: false }
  )
})

test('rule: channel lines only when they name us', (t) => {
  t.equal(wakes({ via: 'irc', from: 'ana', text: 'busy day', to: '#Mesh' }, rules), null)
  t.deepStrictEqual(
    wakes({ via: 'irc', from: 'ana', text: 'KAI, you there?', to: '#Mesh' }, rules),
    {
      conversation: 'irc:#mesh',
      channel: true,
      quiet: false,
      named: true
    }
  )
})

test('rule: a channel set to all wakes for every line, one set to nothing for none', (t) => {
  const chosen = { ...rules, channels: { '#hut': 'all', '#noise': 'none' } as const }
  const line = (from: string, text: string, to: string, more = {}) =>
    wakes({ via: 'irc', from, text, to }, { ...chosen, ...more })

  t.deepStrictEqual(line('ana', 'soup is on', '#Hut'), {
    conversation: 'irc:#hut',
    channel: true,
    quiet: false,
    named: false
  })
  t.equal(line('ana', 'kai, soup is on', '#hut')?.named, true)
  t.equal(line('ana', 'kai, you there?', '#noise'), null)
  t.equal(line('ana', 'busy day', '#mesh'), null, 'the rest as before')
  t.equal(line('_07c091a5|mt', 'Echo !7b53a9d3>!ffffffff p67: 0dcf02', '#hut'), null, 'radio data')
  t.equal(line('kai|mt', 'on my way up', '#hut'), null, 'our own radio, copied by a bridge')
  t.equal(line('Ana[1]', 'kai!', '#hut', { muted: ['ana{1}'] }), null, 'muted')
})

test('what wakes a phone follows what is chosen for each channel, and who is muted', (t) => {
  const messenger = new Messenger({ ircChannels: ['#Hut', '#noise', '#mesh'] })
  messenger.addContact({ nicks: ['bo'], saved: true })
  messenger.setNotify(messenger.contacts.byNick('#hut')!, 'all')
  messenger.setNotify(messenger.contacts.byNick('#noise')!, 'none')
  messenger.muteSender('irc:spammer', 'spammer')
  messenger.muteSender('geo:abcd', 'elsewhere')

  t.deepStrictEqual(rulesFor(messenger, ['kai']), {
    names: ['kai'],
    saved: ['bo'],
    channels: { '#hut': 'all', '#noise': 'none' },
    muted: ['spammer']
  })
})

test('someone answered but not saved wakes a phone as a chat, not a request', (t) => {
  const messenger = new Messenger()
  const stream = new FakeStream()
  messenger.setIrc(new Irc(stream as never, { nick: 'kai' }))
  stream.serve(':srv 001 kai :Welcome\r\n')
  stream.serve(':ana|mt!u@h PRIVMSG kai :is this on?\r\n')
  t.deepStrictEqual(rulesFor(messenger, ['kai']).saved, [], 'a request until answered')

  // As the app tells its always-on device: whenever contacts change.
  let told: string[] = []
  messenger.on('contacts', () => (told = rulesFor(messenger, ['kai']).saved))
  messenger.send(messenger.contacts.byNick('ana|mt')!, 'loud and clear')
  t.deepStrictEqual(told, ['ana|mt'])
})

// An always-on device's IRC, recorded into its history core, with wake-ups
// going out to one phone through a fake push server.
function keeper(
  opts: { status?: number[]; retry?: number[]; now?: () => number; every?: number } = {}
) {
  const stream = new FakeStream()
  const irc = new Irc(stream as never, { nick: 'kai' })
  const carrier = new IrcCarrier()
  carrier.attach(irc)
  const history = new FakeLog<Record>()
  const paths = new AnyPath([carrier])
  const statuses = opts.status ?? []
  const posts: { url: string; headers: Record<string, string>; body: Uint8Array }[] = []
  const post: Post = async (url, init) => {
    posts.push({ url, headers: init.headers, body: init.body })
    const status = statuses.length > 0 ? statuses.shift()! : 201
    if (status === 0) throw new Error('offline')
    return { status, headers: { get: () => null } }
  }
  const wakesFor = new Wakes(history, post, {
    core: 'abcd',
    retry: opts.retry ?? [5, 5, 5],
    now: opts.now,
    every: opts.every
  })
  paths.add(wakesFor as never)
  const recorder = new Recorder(paths, history, { every: 0 })
  const keys = deviceKeys()
  const setup: PushSetup = {
    endpoint: 'https://push.example.net/up/phone',
    p256dh: keys.publicKey,
    auth: keys.auth,
    vapid: vapidKeys(),
    ...rules
  }
  stream.serve(':irc.example.net 001 kai :Welcome\r\n')
  const opened = () => posts.map((p) => JSON.parse(b4a.toString(decrypt(keys, p.body)!)))
  return { stream, history, wakes: wakesFor, recorder, setup, posts, opened }
}

async function until(fn: () => boolean) {
  for (let i = 0; i < 600 && !fn(); i++) await new Promise((r) => setTimeout(r, 5))
}

test('a direct message heard while the phone is away wakes it, encrypted', async (t) => {
  const k = keeper()
  k.wakes.set('phone', 'pixel', k.setup)
  k.stream.serve(':bo!u@h PRIVMSG kai :call me\r\n')
  await settle()
  await until(() => k.wakes.states.get('phone') === 'on')
  t.equal(k.posts.length, 1)
  t.equal(k.posts[0].url, k.setup.endpoint)
  t.equal(k.posts[0].headers.urgency, 'high')
  t.equal(k.posts[0].body.byteLength, 1536 + 1 + 16 + 86, 'always the same size')
  const [wake] = k.opened()
  t.equal(wake.from, 'bo')
  t.equal(wake.text, 'call me')
  t.equal(wake.conversation, 'irc:bo')
  t.ok(wake.id.startsWith('abcd:'), 'named by history core and index')
  t.equal(k.wakes.states.get('phone'), 'on')
  k.wakes.close()
  k.recorder.close()
})

test("a radio channel sent while the phone is away wakes it without the channel's key", async (t) => {
  const k = keeper()
  k.wakes.set('phone', 'pixel', k.setup)
  k.stream.serve(':bo!u@h PRIVMSG kai :' + invite(newChannel('Hikers')) + '\r\n')
  await settle()
  await until(() => k.wakes.states.get('phone') === 'on')
  t.equal(k.opened()[0].text, 'join my private radio channel Hikers')
  k.wakes.close()
  k.recorder.close()
})

test('busy channels stay quiet; nothing for a phone without push', async (t) => {
  const k = keeper()
  k.stream.serve(':bo!u@h PRIVMSG kai :before push\r\n')
  await settle()
  await k.wakes.update()
  k.wakes.set('phone', 'pixel', k.setup)
  k.stream.serve(':ana!u@h PRIVMSG #mesh :weather is fine\r\n')
  await settle()
  await k.wakes.update()
  await new Promise((r) => setTimeout(r, 30))
  t.equal(k.posts.length, 0)
  k.wakes.close()
  k.recorder.close()
})

test('retries until the push server takes it, then says it got through', async (t) => {
  const k = keeper({ status: [0, 503, 201] })
  k.wakes.set('phone', 'pixel', k.setup)
  k.stream.serve(':bo!u@h PRIVMSG kai :are you up?\r\n')
  await settle()
  await until(() => k.wakes.states.get('phone') === 'failing')
  t.equal(k.wakes.states.get('phone'), 'failing')
  await until(() => k.posts.length === 3 && k.wakes.pending.length === 0)
  t.equal(k.posts.length, 3, 'offline, busy, then through')
  t.equal(k.wakes.states.get('phone'), 'on')
  t.equal(k.wakes.pending.length, 0)
  k.wakes.close()
  k.recorder.close()
})

test('a burst in one conversation is one wake-up with a count', async (t) => {
  // The retry waits long enough for the next two lines to join it, even
  // on a slow runner: at 40 ms it sometimes went before they arrived.
  const k = keeper({ status: [503, 201], retry: [300] })
  k.wakes.set('phone', 'pixel', k.setup)
  k.stream.serve(':bo!u@h PRIVMSG kai :one\r\n')
  await settle()
  await until(() => k.posts.length === 1)
  k.stream.serve(':bo!u@h PRIVMSG kai :two\r\n')
  k.stream.serve(':bo!u@h PRIVMSG kai :three\r\n')
  await settle()
  await until(() => k.posts.length === 2)
  const wakes = k.opened()
  t.equal(wakes[1].text, 'three')
  t.equal(wakes[1].count, 3)
  k.wakes.close()
  k.recorder.close()
})

test('a gone endpoint stops until the phone sends a new one', async (t) => {
  const k = keeper({ status: [410] })
  k.wakes.set('phone', 'pixel', k.setup)
  k.stream.serve(':bo!u@h PRIVMSG kai :hello?\r\n')
  await settle()
  await until(() => k.wakes.states.get('phone') === 'gone')
  t.equal(k.wakes.states.get('phone'), 'gone')
  t.equal(k.wakes.state, 'failed')
  t.deepStrictEqual(
    k.wakes.peers().map((p) => p.detail),
    [{ push: 'gone' }],
    'the phone reads it in history'
  )
  k.stream.serve(':bo!u@h PRIVMSG kai :still there?\r\n')
  await settle()
  await new Promise((r) => setTimeout(r, 20))
  t.equal(k.posts.length, 1, 'nothing more to a gone endpoint')

  k.wakes.set('phone', 'pixel', k.setup)
  t.equal(k.wakes.states.get('phone'), 'gone', 'the same endpoint is still gone')
  k.wakes.set('phone', 'pixel', { ...k.setup, endpoint: 'https://push.example.net/up/new' })
  k.stream.serve(':bo!u@h PRIVMSG kai :now?\r\n')
  await settle()
  await until(() => k.posts.length === 2)
  t.equal(k.posts[1].url, 'https://push.example.net/up/new')
  k.wakes.close()
  k.recorder.close()
})

test('set up again after its push server refused: waiting, and what is owed goes', async (t) => {
  const k = keeper({ status: [401, 503, 201], retry: [60_000] })
  k.wakes.set('phone', 'pixel', k.setup)
  k.stream.serve(':bo!u@h PRIVMSG kai :one\r\n')
  await settle()
  await until(() => k.wakes.states.get('phone') === 'failing')
  k.stream.serve(':bo!u@h PRIVMSG kai :two\r\n')
  await settle()
  await until(() => k.posts.length === 2 && k.wakes.pending[0].tries === 1)

  k.wakes.set('phone', 'pixel', { ...k.setup, names: ['kai', 'kai2'] })
  t.equal(k.wakes.states.get('phone'), 'failing', 'other changes say nothing about it')
  k.wakes.set('phone', 'pixel', { ...k.setup, endpoint: 'https://push.example.net/up/new' })
  t.equal(k.wakes.states.get('phone'), 'waiting')
  await until(() => k.posts.length === 3 && k.wakes.pending.length === 0)
  t.equal(k.posts[2]?.url, 'https://push.example.net/up/new', 'without waiting out the retry')
  t.equal(k.wakes.states.get('phone'), 'on')
  k.wakes.close()
  k.recorder.close()
})

test('a new way sent while a wake-up is out the old way: it goes the new way at once', async (t) => {
  for (const status of [503, 401, 201, 410]) {
    const k = keeper({ status: [status, 201], retry: [60_000] })
    const { post } = k.wakes
    let answer = () => {}
    k.wakes.post = async (url, init) => {
      const result = await post(url, init)
      if (url === k.setup.endpoint) await new Promise<void>((resolve) => (answer = resolve))
      return result
    }
    k.wakes.set('phone', 'pixel', k.setup)
    k.stream.serve(':bo!u@h PRIVMSG kai :hello?\r\n')
    await settle()
    await until(() => k.posts.length === 1)
    await settle()
    k.wakes.set('phone', 'pixel', { ...k.setup, endpoint: 'https://push.example.net/up/new' })
    answer()
    await until(() => k.posts.length === 2 && k.wakes.pending.length === 0)
    t.equal(k.posts[1]?.url, 'https://push.example.net/up/new', 'after ' + status)
    t.equal(k.wakes.states.get('phone'), 'on')
    k.wakes.close()
    k.recorder.close()
  }
})

test('what is owed survives a restart, and nothing is sent twice', async (t) => {
  const k = keeper({ status: [503], retry: [60_000] })
  k.wakes.set('phone', 'pixel', k.setup)
  k.stream.serve(':bo!u@h PRIVMSG kai :before the restart\r\n')
  await settle()
  await until(() => k.posts.length === 1)
  const saved = JSON.parse(JSON.stringify(k.wakes.toJSON()))
  k.wakes.close()
  t.equal(saved.pending.length, 1)

  const posts: Uint8Array[] = []
  const again = new Wakes(
    k.history,
    async (_url, init) => {
      posts.push(init.body)
      return { status: 201, headers: { get: () => null } }
    },
    {
      core: 'abcd',
      state: { ...saved, pending: saved.pending.map((p: any) => ({ ...p, due: 0 })) }
    }
  )
  again.set('phone', 'pixel', k.setup)
  await again.update()
  await until(() => posts.length === 1)
  await new Promise((r) => setTimeout(r, 20))
  t.equal(posts.length, 1, 'sent once, and history not read again')
  again.close()
  k.recorder.close()
})

test('waits for the clock before signing anything', async (t) => {
  let now = 0
  const k = keeper({ now: () => now })
  k.wakes.set('phone', 'pixel', k.setup)
  k.stream.serve(':bo!u@h PRIVMSG kai :at boot\r\n')
  await settle()
  await k.wakes.update()
  await new Promise((r) => setTimeout(r, 20))
  t.equal(k.posts.length, 0, 'not in 1970')
  now = Date.now()
  await k.wakes._flush()
  t.equal(k.posts.length, 1)
  k.wakes.close()
  k.recorder.close()
})

test('a message that comes in while the last one is still out is not lost', async (t) => {
  const k = keeper()
  let release: (() => void) | null = null
  const bodies: Uint8Array[] = []
  k.wakes.post = (_url, init) => {
    bodies.push(init.body)
    if (bodies.length > 1) return Promise.resolve({ status: 201, headers: { get: () => null } })
    return new Promise((resolve) => {
      release = () => resolve({ status: 201, headers: { get: () => null } })
    })
  }
  k.wakes.set('phone', 'pixel', k.setup)
  k.stream.serve(':bo!u@h PRIVMSG kai :first\r\n')
  await settle()
  await until(() => release !== null)
  k.stream.serve(':bo!u@h PRIVMSG kai :second\r\n')
  await settle()
  await k.wakes.update()
  release!()
  await until(() => bodies.length === 2 && k.wakes.pending.length === 0)
  t.equal(bodies.length, 2, 'the second goes too')
  k.wakes.close()
  k.recorder.close()
})

test('a push server that never answers does not hold up the rest', async (t) => {
  const k = keeper()
  let calls = 0
  k.wakes.timeout = 20
  k.wakes.retry = [5]
  k.wakes.post = () => {
    calls++
    if (calls === 1) return new Promise(() => {})
    return Promise.resolve({ status: 201, headers: { get: () => null } })
  }
  k.wakes.set('phone', 'pixel', k.setup)
  k.stream.serve(':bo!u@h PRIVMSG kai :hello\r\n')
  await settle()
  await until(() => k.wakes.states.get('phone') === 'on')
  t.equal(k.wakes.states.get('phone'), 'on')
  t.equal(calls, 2, 'tried again after the timeout')
  k.wakes.close()
  k.recorder.close()
})

test('owed wake-ups wait for the phone’s setup after a restart, rather than going', async (t) => {
  const k = keeper()
  k.wakes.close()
  const posts: Uint8Array[] = []
  const pending = [
    {
      device: 'phone',
      wake: {
        v: 1 as const,
        id: 'abcd:1',
        conversation: 'irc:bo',
        from: 'bo',
        text: 'hi',
        channel: false,
        quiet: false,
        count: 1,
        at: Date.now()
      },
      urgency: 'high' as const,
      tries: 0,
      due: 0,
      first: Date.now()
    }
  ]
  const again = new Wakes(
    k.history,
    (_url, init) => {
      posts.push(init.body)
      return Promise.resolve({ status: 201, headers: { get: () => null } })
    },
    { core: 'abcd', retry: [10], state: { read: k.history.length, pending, gone: [] } }
  )
  await again.update()
  await new Promise((r) => setTimeout(r, 30))
  t.equal(again.pending.length, 1, 'still owed')
  again.set('phone', 'pixel', k.setup)
  await until(() => posts.length === 1)
  t.equal(posts.length, 1)
  again.close()
  k.recorder.close()
})

test('a channel set to all wakes at once, then takes turns; a line naming us does not wait', async (t) => {
  let now = Date.UTC(2026, 5, 1)
  const k = keeper({ now: () => now, every: 60_000 })
  k.wakes.set('phone', 'pixel', { ...k.setup, channels: { '#hut': 'all' } })
  const say = async (text: string) => {
    k.stream.serve(':ana!u@h PRIVMSG #hut :' + text + '\r\n')
    await settle()
    await k.wakes.update()
  }

  await say('soup is on')
  await until(() => k.posts.length === 1 && k.wakes.pending.length === 0)
  t.equal(k.posts.length, 1, 'the first at once')

  await say('bread too')
  await say('and tea')
  await new Promise((r) => setTimeout(r, 30))
  t.equal(k.posts.length, 1, 'the next wait')
  t.equal(k.wakes.pending[0].due, now + 60_000)

  await say('kai, are you coming?')
  await until(() => k.posts.length === 2 && k.wakes.pending.length === 0)
  t.deepStrictEqual(
    k.opened().map((w) => [w.text, w.count]),
    [
      ['soup is on', 1],
      ['kai, are you coming?', 3]
    ]
  )

  now += 60_000
  await say('all gone')
  await until(() => k.posts.length === 3)
  t.equal(k.posts.length, 3, 'its turn again a minute on')
  k.wakes.close()
  k.recorder.close()
})

test('a channel set to nothing is owed nothing that was still waiting', async (t) => {
  const k = keeper({ status: [503], retry: [60_000] })
  k.wakes.set('phone', 'pixel', k.setup)
  k.stream.serve(':ana!u@h PRIVMSG #hut :kai?\r\n')
  await settle()
  await until(() => k.wakes.states.get('phone') === 'failing')
  t.equal(k.wakes.pending.length, 1)
  k.wakes.set('phone', 'pixel', { ...k.setup, channels: { '#hut': 'none' } })
  t.equal(k.wakes.pending.length, 0)
  k.wakes.close()
  k.recorder.close()
})

test('a push setup is taken with or without the choices for channels, never with odd ones', (t) => {
  const { setup, wakes: w, recorder } = keeper()
  t.ok(validPush(setup), 'from an older ekho')
  t.ok(validPush({ ...setup, channels: { '#hut': 'all' }, muted: ['spammer'] }))
  t.notOk(validPush({ ...setup, channels: { '#hut': 'loud' } }))
  t.notOk(validPush({ ...setup, muted: 'spammer' }))
  w.close()
  recorder.close()
})

test('a line naming us stays the one shown, whatever is said after it', async (t) => {
  const k = keeper({ status: [503, 201], retry: [80] })
  k.wakes.set('phone', 'pixel', { ...k.setup, channels: { '#hut': 'all' } })
  k.stream.serve(':ana!u@h PRIVMSG #hut :kai, help!\r\n')
  await settle()
  await until(() => k.wakes.states.get('phone') === 'failing')
  k.stream.serve(':bo!u@h PRIVMSG #hut :nice weather\r\n')
  await settle()
  await until(() => k.posts.length === 2 && k.wakes.pending.length === 0)
  t.deepStrictEqual(
    k.opened().map((w) => [w.text, w.count]),
    [
      ['kai, help!', 1],
      ['kai, help!', 2]
    ]
  )
  const [first, second] = k.opened()
  t.ok(first.id !== second.id, 'not skipped by a phone that had the first')
  k.wakes.close()
  k.recorder.close()
})

test('a line that comes while one naming us is on its way is told after it, or with it if that fails', async (t) => {
  for (const status of [201, 503]) {
    const k = keeper({ retry: [5], every: 20 })
    const answers: ((status: number) => void)[] = []
    const post = k.wakes.post
    k.wakes.post = async (url, init) => {
      const answer = new Promise<number>((resolve) => answers.push(resolve))
      await post(url, init)
      return { status: await answer, headers: { get: () => null } }
    }
    k.wakes.set('phone', 'pixel', { ...k.setup, channels: { '#hut': 'all' } })
    k.stream.serve(':ana!u@h PRIVMSG #hut :kai, help!\r\n')
    await settle()
    await until(() => answers.length === 1)
    k.stream.serve(':bo!u@h PRIVMSG #hut :nice weather\r\n')
    await settle()
    await k.wakes.update()
    answers[0](status)
    await until(() => answers.length === 2)
    answers[1](201)
    await until(() => k.wakes.pending.length === 0)
    const last = k.opened().at(-1)
    if (status === 201) t.deepStrictEqual([last.text, last.count], ['nice weather', 1])
    else t.deepStrictEqual([last.text, last.count], ['kai, help!', 2])
    k.wakes.close()
    k.recorder.close()
  }
})

test('what waits is dropped once the user no longer wants it', async (t) => {
  const k = keeper({ status: [503, 503], retry: [60_000] })
  const all = { ...k.setup, channels: { '#hut': 'all' } } as const
  k.wakes.set('phone', 'pixel', all)
  k.stream.serve(':ana!u@h PRIVMSG #hut :soup is on\r\n')
  await settle()
  await until(() => k.wakes.states.get('phone') === 'failing')
  k.wakes.set('phone', 'pixel', { ...all, muted: ['bo'] })
  t.equal(k.wakes.pending.length, 1, 'still wanted')
  k.wakes.set('phone', 'pixel', { ...all, muted: ['ana'] })
  t.equal(k.wakes.pending.length, 0, 'muted since')
  k.stream.serve(':ana!u@h PRIVMSG #hut :bread too\r\n')
  await settle()
  await until(() => k.wakes.pending.length === 1)
  k.wakes.set('phone', 'pixel', k.setup)
  t.equal(k.wakes.pending.length, 0, 'only our name again')
  k.wakes.close()
  k.recorder.close()
})

test('a line naming us that comes while another is on its way is still told', async (t) => {
  const k = keeper({ retry: [5] })
  let answer = () => {}
  const { post } = k.wakes
  k.wakes.post = async (url, init) => {
    const result = await post(url, init)
    if (k.posts.length === 1) await new Promise<void>((resolve) => (answer = resolve))
    return result
  }
  k.wakes.set('phone', 'pixel', { ...k.setup, channels: { '#hut': 'all' } })
  k.stream.serve(':ana!u@h PRIVMSG #hut :soup is on\r\n')
  await settle()
  await until(() => k.posts.length === 1)
  k.stream.serve(':ana!u@h PRIVMSG #hut :kai, help!\r\n')
  k.stream.serve(':bo!u@h PRIVMSG #hut :nice weather\r\n')
  await settle()
  await k.wakes.update()
  answer()
  await until(() => k.posts.length === 2 && k.wakes.pending.length === 0)
  t.deepStrictEqual(
    k.opened().map((w) => [w.text, w.count]),
    [
      ['soup is on', 1],
      ['kai, help!', 2]
    ]
  )
  k.wakes.close()
  k.recorder.close()
})
