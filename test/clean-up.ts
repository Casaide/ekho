import tap from 'bare-tap'
import fs from 'bare-fs'
import os from 'bare-os'
import path from 'bare-path'
import b4a from 'b4a'
import Corestore from 'corestore'
import Irc from '../lib/irc.ts'
import Hub from '../lib/hub.ts'
import { drawnFile } from '../lib/drawn-file.ts'
import type { Command } from '../lib/types.ts'
import Messenger, { PARTED } from '../lib/messenger.ts'
import Cleaner from '../lib/cleaner.ts'
import Kept from '../lib/kept.ts'
import Pictures from '../lib/pictures.ts'
import Previews from '../lib/previews.ts'
import type { KeptPreview } from '../lib/previews.ts'
import { dropAside, dropDrawn } from '../lib/leftovers.ts'
import { wanted } from '../lib/wanted.ts'
import { goes } from '../lib/ui/left.ts'
import { FakeStream } from './helpers.ts'

const { test } = tap

const DAY = 24 * 60 * 60 * 1000

function dir(t: any): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ekho-clean-up-'))
  t.teardown(() => fs.rmSync(root, { recursive: true, force: true }))
  return root
}

function inHiking(opts = {}) {
  const clock = { at: Date.now() }
  const stream = new FakeStream()
  const messenger = new Messenger({ ircChannels: ['#hiking'], now: () => clock.at, ...opts })
  messenger.setIrc(new Irc(stream as never, { nick: 'kai' }))
  stream.serve(':irc.example.net 001 kai :Welcome\r\n')
  stream.serve(':ana!u@h PRIVMSG #hiking :the hut has power https://example.com/hut\r\n')
  return { clock, stream, messenger }
}

test('a channel joined again within a week has all it had', (t) => {
  const { clock, messenger } = inHiking()
  const hiking = messenger.contacts.get('#hiking')!
  messenger.setNotify(hiking, 'all')
  messenger.removeChannel('#hiking')
  t.equal(messenger.contacts.get('#hiking'), null)
  t.deepStrictEqual(
    messenger.parted().map(({ id, messages }) => [id, messages]),
    [['#hiking', 1]]
  )

  clock.at += PARTED - 1000
  messenger.dropOld()
  const back = messenger.addChannel('#hiking')
  t.equal(messenger.thread(back).length, 1)
  t.equal(back.notify, 'all')
  t.deepStrictEqual(messenger.parted(), [])

  // Left no longer: nothing goes, however long after.
  clock.at += PARTED * 2
  messenger.dropOld()
  t.equal(messenger.thread(back).length, 1)
})

test('a week after a channel is left its messages go, ekho closed meanwhile or not', (t) => {
  const { clock, messenger } = inHiking()
  messenger.removeChannel('#hiking')
  const saved = JSON.parse(JSON.stringify(messenger))

  const later = new Messenger({ state: saved, now: () => clock.at })
  t.equal(later.parted().length, 1)
  clock.at += PARTED
  later.dropOld()
  t.deepStrictEqual(later.parted(), [])
  t.deepStrictEqual(later.toJSON().threads, {})
})

test('one saved wrong costs no chat, and is never gone by itself', (t) => {
  const { clock, messenger } = inHiking()
  messenger.removeChannel('#hiking')
  const saved = JSON.parse(JSON.stringify(messenger))
  for (const parted of [{ '#hiking': null }, { '#hiking': { at: 'then' } }, 5, null]) {
    const state = JSON.parse(JSON.stringify({ ...saved, parted }))
    const later = new Messenger({ state, now: () => clock.at + PARTED * 2 })
    later.dropOld()
    t.deepStrictEqual(
      later.strays().map(({ id }) => id),
      ['#hiking']
    )
  }
})

test('the chat near by, brought back by a backup without it, can be deleted', (t) => {
  const { messenger } = inHiking()
  const saved = JSON.parse(JSON.stringify(messenger))
  const { ['#hiking']: lines } = saved.threads
  saved.threads = { nearby: lines.map((m: object) => ({ ...m, contact: 'nearby' })) }
  const later = new Messenger({ state: saved })
  t.deepStrictEqual(later.strays(), [{ id: 'nearby', name: 'nearby' }])
  t.ok(later.dropParted('nearby'))
  t.deepStrictEqual(later.strays(), [])
})

test('a chat kept, and one with nothing in it, are never counted as left', (t) => {
  const { clock, messenger } = inHiking()
  messenger.addChannel('#quiet')
  messenger.removeChannel('#quiet')
  t.deepStrictEqual(messenger.parted(), [])
  clock.at += PARTED * 5
  messenger.dropOld()
  t.equal(messenger.thread(messenger.contacts.get('#hiking')!).length, 1)
})

test('a linked device lets go of what was left on the phone, and has it back', (t) => {
  const { clock, messenger: phone } = inHiking()
  const mac = new Messenger({ now: () => clock.at })
  mac.adopt(JSON.parse(JSON.stringify(phone)))
  phone.followPlace('sx8dc')
  const said: unknown[] = []
  mac.on('parted', (id) => said.push(id))
  // What the feed says (lib/hub.ts).
  const dropped: string[] = []
  phone.on('dropped', (id: any) => dropped.push(id))
  phone.on('contacts', () => {
    const [contacts, parted] = [phone.contacts.all(), phone.savedParted()]
    const told = JSON.parse(JSON.stringify([contacts, parted, dropped.splice(0)]))
    mac.setContacts(told[0], told[1], told[2])
  })

  // A place that goes into a channel isn't left.
  phone.addChannel('#huts')
  phone.linkPlace(phone.contacts.get('#huts')!, 'sx8dc')
  t.equal(mac.contacts.get('geo:sx8dc'), null)
  t.deepStrictEqual(said, [])

  phone.removeChannel('#hiking')
  t.equal(mac.parted().length, 1)
  t.deepStrictEqual(said, ['#hiking'])
  phone.addChannel('#hiking')
  t.deepStrictEqual(mac.parted(), [])
  t.equal(mac.thread(mac.contacts.get('#hiking')!).length, 1)

  phone.removeChannel('#hiking')
  clock.at += PARTED
  mac.dropOld()
  t.equal(mac.parted().length, 1, 'the phone says when')
  phone.dropOld()
  t.deepStrictEqual(mac.toJSON().threads, {})
})

test('a channel only missing on the phone is not taken as left', (t) => {
  const { clock, messenger: phone } = inHiking()
  const mac = new Messenger({ now: () => clock.at })
  mac.adopt(JSON.parse(JSON.stringify(phone)))
  mac.setContacts([], {})
  mac.setContacts([])
  // Nor one left, once the phone says nothing of it any more.
  const at = clock.at
  mac.setContacts([], { '#hiking': { at, name: '#hiking', alias: null, notify: null } })
  mac.setContacts([], {})
  clock.at += PARTED * 2
  mac.dropOld()
  t.equal(mac.toJSON().threads['#hiking'].length, 1)
})

test('deleted now on a linked device, it goes on the phone too', (t) => {
  const { clock, messenger: phone } = inHiking()
  phone.removeChannel('#hiking')
  const mac = new Messenger()
  const asked: Command[] = []
  mac.relay = (command) => asked.push(command)
  mac.adopt(JSON.parse(JSON.stringify(phone)))
  mac.dropParted('#hiking')
  const { at } = phone.parted()[0]
  t.deepStrictEqual(asked, [{ type: 'drop', contact: '#hiking', at }])
  t.deepStrictEqual(mac.toJSON().threads, {})

  let whole = 0
  const hub = new Hub(phone, null)
  hub.snapshot = () => void whole++
  // Joined again before it came: kept, and the one that asked has it back.
  phone.addChannel('#hiking')
  hub.run(asked[0])
  t.equal(phone.thread(phone.contacts.get('#hiking')!).length, 1)
  t.equal(whole, 1)
  // Left anew since: another week.
  clock.at += 1000
  phone.removeChannel('#hiking')
  hub.run(asked[0])
  t.equal(phone.parted().length, 1)
  t.equal(whole, 2)

  hub.run({ type: 'drop', contact: '#hiking', at: clock.at })
  t.deepStrictEqual(phone.toJSON().threads, {})
  t.equal(whole, 2)
})

test('a mesh channel left, then shown again and used, is left no more', (t) => {
  const clock = { at: Date.now() }
  const opts = { ircChannel: '#meadow', now: () => clock.at }
  const stream = new FakeStream()
  const messenger = new Messenger({ ...opts, mesh: false, ircChannels: ['#meadow'] })
  messenger.setIrc(new Irc(stream as never, { nick: 'kai' }))
  stream.serve(':irc.example.net 001 kai :Welcome\r\n')
  stream.serve(':ana!u@h PRIVMSG #meadow :the hut has power\r\n')
  messenger.removeChannel('#meadow')
  t.equal(messenger.parted().length, 1)
  messenger.setMesh(true)
  t.deepStrictEqual(messenger.savedParted(), {})

  clock.at += PARTED * 5
  const state = JSON.parse(JSON.stringify(messenger))
  const later = new Messenger({ ...opts, mesh: false, state })
  later.dropOld()
  t.equal(later.toJSON().threads['#meadow'].length, 1)
})

// A channel heard on IRC and by radio, as one conversation.
function onBoth(opts = {}) {
  const all = inHiking({ mesh: true, ...opts })
  const { messenger } = all
  messenger.thread(messenger.contacts.get('#hiking')!)[0].via = 'lora'
  const said = (id: string) => messenger.toJSON().threads[id]?.length ?? 0
  const channels = (index: number) =>
    messenger.setRadioChannels([
      { index, name: 'Hiking', role: index === 0 ? 1 : 2, private: false }
    ])
  return { ...all, said, channels }
}

test('leaving a radio channel’s side on IRC deletes nothing heard by radio', (t) => {
  const { clock, messenger, said, channels } = onBoth()
  channels(1)
  messenger.removeChannel('#hiking')
  t.deepStrictEqual(messenger.parted(), [])
  clock.at += PARTED * 2
  messenger.dropOld()
  t.equal(said('radio:hiking'), 1)
  messenger.addChannel('#hiking')
  t.equal(said('#hiking'), 1, 'and back')
})

test('left before the radio says its channels, what it heard moves once it does', (t) => {
  const { messenger, said, channels } = onBoth()
  messenger.removeChannel('#hiking')
  t.equal(said('#hiking'), 1)
  channels(1)
  messenger.showRoom('none', true)
  t.equal(said('radio:hiking'), 1)
  t.equal(said('#hiking'), 0)
})

test('left with the radio’s first channel of its name, it all goes to the chat that shows', (t) => {
  const { messenger, said, channels } = onBoth()
  channels(0)
  messenger.removeChannel('#hiking')
  t.equal(messenger.thread(messenger.channel!).length, 1)
  t.equal(said('radio:hiking'), 0)
})

test('left with the radio’s channels hidden, it’s all there once joined again', (t) => {
  const { messenger, said, channels } = onBoth({ mesh: false })
  channels(1)
  messenger.removeChannel('#hiking')
  messenger.addChannel('#hiking')
  t.equal(said('#hiking'), 1)
})

test('it says when the messages go', (t) => {
  const left = { at: 0, name: '#hiking', alias: null, notify: null }
  t.equal(goes(left, 60_000), 'in a week')
  t.equal(goes(left, 2 * DAY + 60_000), 'in 5 days')
  t.equal(goes(left, 6 * DAY + 60_000), 'today')
})

test('previews and pictures stay while a chat has the link, one you left too', async (t) => {
  const root = dir(t)
  const store = new Corestore(path.join(root, 'store'))
  t.teardown(() => store.close())
  const kept = new Kept<KeptPreview>(store.get({ name: 'previews' }))
  const pictures = new Pictures(path.join(root, 'pictures'))
  const previews = new Previews(() => Promise.reject(new Error('offline')), { kept })
  const old = Date.now() - 30 * DAY
  const entry = (url: string, more = {}): KeptPreview => ({
    at: old,
    preview: {
      url,
      site: 'example.com',
      title: 'x',
      description: null,
      imageUrl: null,
      image: null
    },
    file: null,
    ...more
  })
  const keep = async (url: string, file: string, at = old) => {
    await kept.put(url, entry(url, { file, at }))
    fs.utimesSync(await pictures.save(file, b4a.from('p')), old / 1000, old / 1000)
  }
  await keep('https://example.com/hut', 'hut.png')
  await keep('https://example.com/gone', 'gone.png')
  await keep('https://example.com/new', 'new.png', Date.now())

  const { messenger } = inHiking()
  messenger.removeChannel('#hiking')
  const { links, pictures: named } = await wanted(messenger.everything())
  await pictures.prune(await previews.prune(links, named))

  t.ok(await kept.get('https://example.com/hut'))
  t.equal(await kept.get('https://example.com/gone'), null)
  t.ok(await kept.get('https://example.com/new'), 'its message may have come since')
  t.deepStrictEqual(fs.readdirSync(pictures.dir).sort(), ['hut.png', 'new.png'])
})

test('what was pruned or written over takes no room, and the rest can be read', async (t) => {
  const store = new Corestore(dir(t))
  t.teardown(() => store.close())
  const core = store.get({ name: 'kept' })
  const kept = new Kept<string>(core)
  for (let i = 0; i < 50; i++) await kept.put('k' + (i % 10), 'v' + i)
  await kept.prune((key) => key === 'k3')

  t.equal(await kept.get('k3'), 'v43')
  t.equal(await kept.get('k4'), null)
  let blocks = 0
  for (let i = 0; i < core.length; i++) if (await core.has(i)) blocks++
  t.ok(blocks < 10, blocks + ' blocks left')
  await kept.put('k4', 'again')
  t.equal(await kept.get('k4'), 'again')
  t.deepStrictEqual(await new Kept(store.get({ name: 'none' })).prune(() => true), [])
})

test('drawn pictures go after a week, copies put aside after a month, and nothing else', async (t) => {
  const root = dir(t)
  const now = Date.now()
  const put = (name: string, at = now) => {
    fs.writeFileSync(path.join(root, name), 'x')
    fs.utimesSync(path.join(root, name), at / 1000, at / 1000)
  }
  const old = now - 40 * DAY
  put('signal-a.bmp', old)
  put('code-b.bmp', old)
  put('signal-c.bmp')
  put('mine.bmp', old)
  const face = path.basename(drawnFile(root, 'card-held.bmp', () => new Uint8Array(1)))
  fs.utimesSync(path.join(root, face), old / 1000, old / 1000)
  // The only key to someone's notes may be in it.
  put('notes.json', old)
  put('notes.json.damaged-' + old, old)
  put('unheard.json.damaged-' + old, old)
  put('state.json', old)
  put('state.json.damaged-' + old, old)
  put('state.json.dropped-' + (now - 2 * DAY))
  fs.mkdirSync(path.join(root, 'photos.damaged-' + old))
  fs.mkdirSync(path.join(root, 'voice.damaged-' + old))
  put(path.join('photos.damaged-' + old, 'p.jpg'))

  await dropDrawn(root, now)
  await dropAside(root, now)
  t.deepStrictEqual(
    fs.readdirSync(root).sort(),
    [
      face,
      'mine.bmp',
      'notes.json',
      'notes.json.damaged-' + old,
      'signal-c.bmp',
      'state.json',
      'state.json.dropped-' + (now - 2 * DAY),
      'unheard.json.damaged-' + old
    ].sort()
  )
  await dropAside(path.join(root, 'nowhere'), now)

  // Past what they may take together, the oldest go first; those held stay.
  put('card-old.bmp', now - 2000)
  put('card-new.bmp', now - 1000)
  const { size } = fs.statSync(path.join(root, 'card-new.bmp'))
  await dropDrawn(root, now, size)
  const left = fs.readdirSync(root).filter((name: string) => name.endsWith('.bmp'))
  t.deepStrictEqual(left.sort(), [face, 'mine.bmp', 'signal-c.bmp'].sort())
})

test('a drawn picture still wanted stays however old, and an empty one is drawn again', async (t) => {
  const root = dir(t)
  const now = Date.now()
  const draw = () => new Uint8Array(3)
  const old = (now - 9 * DAY) / 1000
  for (const name of ['card-a.bmp', 'card-b.bmp']) {
    fs.utimesSync(drawnFile(root, name, draw, false), old, old)
  }
  drawnFile(root, 'card-a.bmp', draw, false)
  await dropDrawn(root, now)
  t.deepStrictEqual(fs.readdirSync(root), ['card-a.bmp'])

  fs.writeFileSync(path.join(root, 'card-a.bmp'), '')
  t.equal(fs.statSync(drawnFile(root, 'card-a.bmp', draw, false)).size, 3)
})

test('a copy put aside of your notes is never let go', async (t) => {
  const root = dir(t)
  const now = Date.now()
  const old = now - 400 * DAY
  const notes = ['notes.json', 'notes.json.damaged-' + old]
  for (const name of [...notes, 'state.json.damaged-' + old]) {
    fs.writeFileSync(path.join(root, name), '{}')
  }

  await dropAside(root, now)
  t.deepStrictEqual(fs.readdirSync(root).sort(), notes)
})

test('one kind that can’t be cleaned costs only that, and one asked for meanwhile runs after', async (t) => {
  const ran: string[] = []
  const failed: string[] = []
  const cleaner: Cleaner = new Cleaner({
    broken() {
      throw new Error('no')
    },
    async fine() {
      ran.push('fine')
      if (ran.length === 1) cleaner.run()
    }
  })
  cleaner.on('failed', (name: any) => failed.push(name))
  await cleaner.run()
  t.deepStrictEqual(ran, ['fine', 'fine'])
  t.deepStrictEqual(failed, ['broken', 'broken'])
  await cleaner.close()
})

test('a job that asks for another run never has two at once', async (t) => {
  let running = 0
  let runs = 0
  const cleaner: Cleaner = new Cleaner({
    asks() {
      if (runs === 0) for (let i = 0; i < 3; i++) cleaner.run()
    },
    async slow() {
      t.equal(++running, 1)
      await new Promise((resolve) => setTimeout(resolve, 5))
      running--
      runs++
    }
  })
  await cleaner.run()
  t.equal(runs, 2)
  await cleaner.close()
})

test('it runs a while after start, then again and again until closed', async (t) => {
  let runs = 0
  const cleaner = new Cleaner({ count: () => runs++ }, { first: 10, every: 10 })
  cleaner.start()
  await new Promise((resolve) => setTimeout(resolve, 300))
  t.ok(runs > 1)
  await cleaner.close()
  const then = runs
  await new Promise((resolve) => setTimeout(resolve, 50))
  t.equal(runs, then)
})

test('the words of a line without what it names for a bridge stay wanted', async (t) => {
  const messenger = new Messenger({ ircChannels: ['#hills'] })
  const stream = new FakeStream()
  messenger.setIrc(new Irc(stream as never, { nick: 'dom' }))
  stream.serve(':irc.example.net 001 dom :Welcome\r\n:dom!u@h JOIN #hills\r\n')
  stream.serve(':ivo!u@h PRIVMSG #hills :!mc!mt! добър ден\r\n')
  t.ok((await wanted(messenger.everything())).words.has('добър ден'), 'translated as that')
})
