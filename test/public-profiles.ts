import 'anypath/nostr'
import tap from 'bare-tap'
import EventEmitter from 'bare-events'
import b4a from 'b4a'
import os from 'bare-os'
import path from 'bare-path'
import native from 'bare-native'
import * as pure from 'nostr-tools/pure'
import type { Event } from 'nostr-tools/pure'
import PublicProfiles from '../lib/public-profiles.ts'
import { keyIn, read, realname, write } from '../lib/public-profile.ts'
import type { PublicProfile } from '../lib/public-profile.ts'
import Messenger from '../lib/messenger.ts'
import Presence from '../lib/presence.ts'
import Heard from '../lib/heard.ts'
import Profiling from '../lib/profiling.ts'
import Ui from '../lib/ui/index.ts'
import { fresh } from '../lib/setup.ts'
import { clean } from '../lib/saved.ts'
import { clock, press } from './helpers.ts'
import { jpegOf } from './crop.ts'
import { low } from './low.ts'

const { test } = tap
const { Window, Image } = native

const secret = (n: number) => b4a.alloc(32, n)
const ME = secret(1)
const ANA = secret(2)
const EVE = secret(3)
const keyOf = pure.getPublicKey
const HOST = 'irc.example.net'

function picture(): Uint8Array {
  const data = b4a.alloc(3000, 7)
  data.set(jpegOf(160, 160, 0))
  return data
}

const profile = (name: string, more: Partial<PublicProfile> = {}): PublicProfile => ({
  name,
  about: 'radios and hills',
  picture: null,
  irc: [],
  ...more
})

function signed(by: Uint8Array, content: string, at = 1000, tags: string[][] = []): Event {
  return pure.finalizeEvent({ kind: 0, created_at: at, tags, content }, by)
}

// A relay holding the newest profile of each key.
class Relay {
  events: Map<string, Event>
  frames: any[][]
  refuse: string | null
  silent: boolean
  // Refuses every question.
  closes: boolean

  constructor(events: Event[] = []) {
    this.events = new Map(events.map((e) => [e.pubkey, e]))
    this.frames = []
    this.refuse = null
    this.silent = false
    this.closes = false
  }

  connect(): any {
    const socket: any = new EventEmitter()
    const say = (...msg: unknown[]) => socket.emit('data', JSON.stringify(msg))
    socket.end = () => {}
    socket.write = (frame: string) => {
      const msg = JSON.parse(frame)
      this.frames.push(msg)
      if (this.silent) return
      const [type, id, filter] = msg
      queueMicrotask(() => {
        if (type === 'REQ' && this.closes) return say('CLOSED', id, 'restricted: no')
        if (type === 'REQ') {
          for (const key of filter.authors) {
            if (this.events.has(key)) say('EVENT', id, this.events.get(key))
          }
          say('EOSE', id)
        }
        if (type !== 'EVENT') return
        if (this.refuse !== null) return say('OK', id.id, false, this.refuse)
        if (id.kind === 0) this.events.set(id.pubkey, id)
        say('OK', id.id, true, '')
      })
    }
    return socket
  }

  of(type: string): any[][] {
    return this.frames.filter((f) => f[0] === type)
  }

  // What it says of a key, or null.
  says(key: string): any {
    const event = this.events.get(key)
    return event === undefined ? null : JSON.parse(event.content)
  }
}

const settle = (ms = 20) => new Promise((resolve) => setTimeout(resolve, ms))
// Longer than those wanted together wait.
const asked = () => settle(150)

test('nothing of yours is asked for or sent until your profile is public', async (t) => {
  const relay = new Relay()
  const publics = new PublicProfiles(ME)
  publics.attach('wss://a', relay.connect())
  publics.publish(null)
  publics.check()
  await settle()
  t.deepStrictEqual(relay.frames, [])
  t.deepStrictEqual(publics.toJSON(), { event: null })
})

test('a public profile goes to each relay once, picture and all, and changes with yours', async (t) => {
  const c = clock()
  const [a, b] = [new Relay(), new Relay()]
  const publics = new PublicProfiles(ME, { now: c.now })
  publics.attach('wss://a', a.connect())
  publics.publish(profile('Dom', { picture: picture(), irc: ['dom@' + HOST] }))
  await settle()
  t.equal(a.says(keyOf(ME)).name, 'Dom')
  t.deepStrictEqual(read(a.events.get(keyOf(ME))!.content)!.picture, picture())

  publics.attach('wss://b', b.connect())
  await settle()
  t.equal(b.events.get(keyOf(ME))!.id, a.events.get(keyOf(ME))!.id, 'the same one')

  publics.publish(profile('Dom', { picture: picture(), irc: ['dom@' + HOST] }))
  publics.check()
  await settle()
  t.equal(a.of('EVENT').length, 1, 'nothing new, nothing sent')

  publics.publish(profile('Dominic'))
  await settle()
  t.equal(b.says(keyOf(ME)).name, 'Dominic', 'though the clock stood still')
  t.equal(b.says(keyOf(ME)).picture, undefined, 'the picture went with it')
})

test('what another app put in your profile stays, and is left by turning yours off', async (t) => {
  const theirs = signed(ME, JSON.stringify({ name: 'old', website: 'x.example' }), 50, [['i', 'y']])
  const relay = new Relay([theirs])
  const publics = new PublicProfiles(ME)
  publics.attach('wss://a', relay.connect())
  publics.publish(profile('Dom', { picture: picture(), irc: ['dom@' + HOST] }))
  await settle()
  const event = relay.events.get(keyOf(ME))!
  t.equal(relay.says(keyOf(ME)).name, 'Dom')
  t.equal(relay.says(keyOf(ME)).website, 'x.example')
  t.deepStrictEqual(event.tags, [['i', 'y']])

  publics.publish(null)
  await settle()
  t.deepStrictEqual(relay.says(keyOf(ME)), { website: 'x.example' }, 'nothing of yours left')
  const gone = relay.of('EVENT').map(([, e]) => e as Event)
  t.ok(
    gone.some((e) => e.kind === 5 && e.tags[0][1] === event.id),
    'and the relay is asked to delete it'
  )
})

test('turned off while a relay was away, it is taken down there once back, after a restart too', async (t) => {
  const [a, b] = [new Relay(), new Relay()]
  const first = new PublicProfiles(ME)
  first.attach('wss://a', a.connect())
  first.attach('wss://b', b.connect())
  first.publish(profile('Dom'))
  await settle()
  first.detach('wss://b')
  first.publish(null)
  await settle()
  t.equal(b.says(keyOf(ME)).name, 'Dom')

  const { state, dropped } = clean({ public: JSON.parse(JSON.stringify(first)) })
  t.deepStrictEqual(dropped, [])
  const next = new PublicProfiles(ME, { saved: state.public })
  next.publish(null)
  next.attach('wss://b', b.connect())
  await settle()
  t.deepStrictEqual(b.says(keyOf(ME)), {})
})

test('a relay that never answers holds up the others only until the next check', async (t) => {
  const [a, b] = [new Relay(), new Relay()]
  b.silent = true
  const c = clock()
  const publics = new PublicProfiles(ME, { now: c.now })
  publics.attach('wss://a', a.connect())
  publics.attach('wss://b', b.connect())
  publics.publish(profile('Dom'))
  publics.check()
  await settle()
  t.equal(a.says(keyOf(ME)), null, 'b may hold what another app wrote')
  c.tick(60_000)
  publics.check()
  await settle()
  t.equal(a.says(keyOf(ME)).name, 'Dom')
})

test('a relay that refuses it for good is not asked again; one that puts it off is', async (t) => {
  const [a, b] = [new Relay(), new Relay()]
  a.refuse = 'blocked: not here'
  b.refuse = 'rate-limited: later'
  const publics = new PublicProfiles(ME)
  publics.attach('wss://a', a.connect())
  publics.attach('wss://b', b.connect())
  publics.publish(profile('Dom'))
  await settle()
  b.refuse = null
  publics.check()
  await settle()
  t.equal(a.of('EVENT').length, 1)
  t.equal(b.says(keyOf(ME)).name, 'Dom')
})

test('until ekho knows your profile, what is out there is left as it is', async (t) => {
  const relay = new Relay()
  const first = new PublicProfiles(ME)
  first.attach('wss://a', relay.connect())
  first.publish(profile('Dom'))
  await settle()
  const next = new PublicProfiles(ME, { saved: JSON.parse(JSON.stringify(first)) })
  const sent = relay.frames.length
  next.attach('wss://a', relay.connect())
  next.check()
  await settle()
  t.equal(relay.frames.length, sent)
})

test("a relay that won't say what it holds keeps nothing from the others", async (t) => {
  const c = clock()
  const [a, b] = [new Relay(), new Relay()]
  b.closes = true
  const publics = new PublicProfiles(ME, { now: c.now })
  publics.attach('wss://a', a.connect())
  publics.attach('wss://b', b.connect())
  publics.publish(profile('Dom'))
  await settle()
  t.equal(a.says(keyOf(ME)).name, 'Dom')
  publics.publish(null)
  await settle()
  t.deepStrictEqual(a.says(keyOf(ME)), {})
  for (let i = 0; i < 8; i++) {
    c.tick(60_000)
    publics.check()
    await settle(5)
  }
  t.equal(b.of('REQ').length, 4, 'and is asked only a few times')
})

test('a relay that says it has a newer one, and shows none, is left alone', async (t) => {
  const relay = new Relay()
  relay.refuse = 'replaced: have newer event'
  const publics = new PublicProfiles(ME)
  publics.attach('wss://a', relay.connect())
  publics.publish(profile('Dom'))
  for (let i = 0; i < 8; i++) {
    await settle(5)
    publics.check()
  }
  t.equal(relay.of('EVENT').length, 4)
})

test('a relay that never takes it is left alone after a few tries', async (t) => {
  const relay = new Relay()
  relay.refuse = 'error: too large'
  const publics = new PublicProfiles(ME)
  publics.attach('wss://a', relay.connect())
  publics.publish(profile('Dom'))
  for (let i = 0; i < 8; i++) {
    await settle(5)
    publics.check()
  }
  t.equal(relay.of('EVENT').length, 4)
  relay.refuse = null
  publics.publish(profile('Dominic'))
  await settle()
  t.equal(relay.says(keyOf(ME)).name, 'Dominic', 'a new one is offered')
})

test('a relay that hangs up on it keeps bringing messages', async (t) => {
  const relay = new Relay()
  const publics = new PublicProfiles(ME)
  publics.publish(profile('Dom'))
  let sent = 0
  for (let i = 0; i < 8; i++) {
    const socket = relay.connect()
    const write = socket.write
    socket.write = (frame: string) => {
      if (!frame.startsWith('["EVENT"')) return write(frame)
      sent++
      socket.emit('close')
    }
    publics.attach('wss://a', socket)
    await settle(5)
  }
  t.equal(sent, 4)
})

test('leaving a relay takes it down there, and nowhere else', async (t) => {
  const [a, b] = [new Relay(), new Relay()]
  const publics = new PublicProfiles(ME)
  publics.attach('wss://a', a.connect())
  publics.attach('wss://b', b.connect())
  publics.publish(profile('Dom'))
  await settle()
  publics.leave('wss://a')
  publics.check()
  await settle()
  t.deepStrictEqual(a.says(keyOf(ME)), {})
  t.equal(b.says(keyOf(ME)).name, 'Dom')
  const at = (relay: Relay) => relay.events.get(keyOf(ME))!.created_at
  t.ok(at(b) > at(a), 'someone reading both still sees it')
  publics.attach('wss://a', a.connect())
  await settle()
  t.equal(a.says(keyOf(ME)).name, 'Dom', 'back, once it is one of yours again')
})

test("someone's is asked for when shown, together with others, and not again for a while", async (t) => {
  const c = clock()
  const relay = new Relay([
    signed(ANA, write(profile('Ana', { picture: picture() }))),
    signed(EVE, 'not json')
  ])
  const publics = new PublicProfiles(ME, { now: c.now })
  let updates = 0
  publics.on('update', () => updates++)
  publics.attach('wss://a', relay.connect())
  t.equal(publics.of(keyOf(ANA)), null, 'not here yet')
  publics.of(keyOf(EVE))
  await asked()
  t.equal(relay.of('REQ').length, 1, 'one question for both')
  t.equal(relay.of('CLOSE').length, 1, 'and closed once answered')
  t.equal(publics.of(keyOf(ANA))!.name, 'Ana')
  t.deepStrictEqual(publics.of(keyOf(ANA))!.picture, picture())
  t.equal(publics.of(keyOf(EVE)), null, 'says nothing')
  t.ok(updates > 0)

  relay.events.set(keyOf(ANA), signed(ANA, write(profile('Ana P')), 2000))
  await asked()
  t.equal(relay.of('REQ').length, 1)
  c.tick(61 * 60_000)
  publics.of(keyOf(ANA))
  await asked()
  t.equal(publics.of(keyOf(ANA))!.name, 'Ana P')
})

test("a relay can't make up someone's profile, or bring back an older one", async (t) => {
  const real = signed(ANA, write(profile('Ana')), 2000)
  const older = signed(ANA, write(profile('Old')), 1000)
  const forged = { ...signed(EVE, write(profile('Forged')), 3000), pubkey: keyOf(ANA) }
  const publics = new PublicProfiles(ME)
  for (const [i, event] of [real, older, forged].entries()) {
    publics.attach('wss://' + i, new Relay([event as Event]).connect())
  }
  const shapes: any[] = [
    { kind: 0, pubkey: keyOf(ANA) },
    { ...real, created_at: 9000, tags: undefined },
    { ...real, created_at: 9000, tags: [5] },
    { ...real, created_at: 9000, sig: 5 },
    { ...real, created_at: 9000, id: 'zz' },
    null
  ]
  for (const [i, shape] of shapes.entries()) {
    const odd = new Relay()
    odd.events.set(keyOf(ANA), shape)
    publics.attach('wss://odd' + i, odd.connect())
  }
  const odd = new Relay().connect()
  publics.attach('wss://frames', odd)
  for (const frame of [
    '["OK","public-",false,{"toString":1,"valueOf":1}]',
    '["public-"]',
    '"public-"'
  ]) {
    odd.emit('data', frame)
  }
  publics.of(keyOf(ANA))
  await asked()
  t.equal(publics.of(keyOf(ANA))!.name, 'Ana')
})

test('a profile from another app is made fit to show, and its picture link never fetched', (t) => {
  const said = read(
    JSON.stringify({
      name: 'Ana\n\u202eevil ' + 'я'.repeat(80),
      about: 'one\ntwo ' + 'é'.repeat(300),
      picture: 'https://example.net/me.jpg'
    })
  )!
  t.equal(said.picture, null)
  t.ok(said.name.startsWith('Ana evil '))
  t.ok(b4a.byteLength(said.name) <= 64)
  t.ok(said.about.startsWith('one two '))
  t.equal([...said.about].length, 140)
  for (const odd of [
    '',
    '[]',
    'null',
    '{"name":5,"ekho":7}',
    '{"picture":"data:image/jpeg;base64,!"}'
  ]) {
    t.equal(read(odd), null, odd)
  }
})

test('your key fits a real name on servers that keep 50 letters', (t) => {
  const real = realname(keyOf(ANA))
  t.ok(real.length <= 50)
  t.equal(keyIn(real), keyOf(ANA))
  t.equal(keyIn('Ana'), null)
  t.equal(keyIn(real.slice(0, -1)), null, 'cut short')
  // Anyone can write anything there: none may throw.
  for (const odd of ['_', '-', 'B', '9']) keyIn('ekho:' + odd.repeat(43))
})

test('a nick shows a profile only when each names the other, on that server', async (t) => {
  let server = HOST
  const relay = new Relay([
    signed(
      ANA,
      write(profile('Ana', { irc: ['ana[m]@' + HOST].map((s) => s.replace('[m]', '{m}')) }))
    ),
    signed(EVE, write(profile('Eve', { irc: [] })))
  ])
  const publics = new PublicProfiles(ME, { server: () => server })
  publics.attach('wss://a', relay.connect())
  publics.seen('Ana[m]', realname(keyOf(ANA)))
  publics.seen('eve', realname(keyOf(ANA)))
  publics.seen('ivan', realname(keyOf(EVE)))
  publics.seen('petar', 'Petar')
  for (const nick of ['Ana[m]', 'eve', 'ivan', 'petar']) publics.ofNick(nick)
  await asked()
  t.equal(publics.ofNick('ana{m}')!.name, 'Ana', 'as IRC compares nicks')
  t.equal(publics.ofNick('eve'), null, "somebody else's key in their real name")
  t.equal(publics.ofNick('ivan'), null, 'a profile that names no nick')
  t.equal(publics.ofNick('petar'), null)

  server = 'other.example.net'
  t.equal(publics.ofNick('Ana[m]'), null, 'the nick is somebody else there')
  server = HOST
  publics.renamed('Ana[m]', 'walker')
  t.equal(publics.ofNick('walker'), null)
  t.equal(publics.ofNick('Ana[m]'), null)
  publics.seen('Ana[m]', realname(keyOf(ANA)))
  publics.around(() => ['ana{m}', 'petar'])
  t.equal(publics.ofNick('Ana[m]')!.name, 'Ana', 'still around')
  publics.around(() => ['petar'])
  t.equal(publics.ofNick('Ana[m]'), null, 'left')
})

test('a damaged saved one is dropped', (t) => {
  t.deepStrictEqual(clean({ public: { event: { id: 1 } } }).dropped, ['public'])
  t.deepStrictEqual(clean({ public: { event: null } }).dropped, [])
})

function texts(node: any): string[] {
  const own = typeof node.text === 'string' ? [node.text] : []
  return [
    ...own,
    ...(node.children ?? []).flatMap(texts),
    ...(node.content ? texts(node.content) : [])
  ]
}

function pictures(node: any): any[] {
  const own = node instanceof Image ? [node] : []
  return [...own, ...(node.children ?? []).flatMap(pictures)]
}

function screens(t: any, relay: Relay, actions = {}) {
  const messenger = new Messenger()
  const presence = new Presence(new Heard())
  const setup = { ...fresh(), nick: 'dom' }
  const ui = new Ui(messenger, actions as never, { compact: true, setup, presence })
  const dir = path.join(os.tmpdir(), 'ekho-public-' + Math.random().toString(16).slice(2))
  const profiling = new Profiling(messenger, { dir })
  ui.setProfiles(profiling)
  const publics = new PublicProfiles(ME, { server: () => HOST })
  publics.attach('wss://a', relay.connect())
  ui.setPublics(publics)
  const window = new Window(380, 800)
  window.content(ui.root)
  window.show()
  t.teardown(() => window.hide())
  return { messenger, presence, setup, ui, profiling, publics }
}

test("someone you haven't connected with shows by their public profile", async (t) => {
  const irc = ['ana@' + HOST]
  const relay = new Relay([
    signed(ANA, write(profile('Ana Petrova', { picture: picture(), irc }))),
    signed(EVE, write(profile('Eve', { picture: picture() })))
  ])
  const { messenger, ui, profiling, publics } = screens(t, relay)
  const ana = messenger.addContact({ name: 'ana', nick: 'ana' })
  const eve = messenger.addContact({ name: 'eve', nostr: keyOf(EVE) })
  publics.seen('ana', realname(keyOf(ANA)))
  ui.picture(ana)
  ui.picture(eve)
  await asked()
  t.ok(ui.picture(eve)!.endsWith('.jpg'), 'by their Nostr key')

  ui.select(ana)
  ui.open('contact')
  ui.render()
  const page = texts(ui.root)
  t.ok(page.includes('Their name: Ana Petrova'), 'by their nick')
  t.ok(page.includes('radios and hills'))
  t.ok(page.some((s) => s.startsWith('From their public profile')))
  t.ok(ui.picture(ana)!.endsWith('.jpg'))
  t.equal(ana.name, 'ana', 'still the nick everywhere else')

  // Their own, sent to you, comes first.
  messenger.link(ana, { nostr: keyOf(ANA) })
  messenger.save(ana, true)
  profiling.profiles.accept(keyOf(ANA), { v: 5, name: 'Ana', about: 'for friends', picture: null })
  ui.render()
  t.ok(texts(ui.root).includes('for friends'))
  t.notOk(texts(ui.root).some((s) => s.startsWith('From their public profile')))
  t.equal(ui.picture(ana), null, 'without a picture too')
})

test("opening ekho doesn't ask relays about your contacts, only opening one's info does", async (t) => {
  const relay = new Relay([signed(ANA, write(profile('Ana'))), signed(EVE, write(profile('Eve')))])
  const { messenger, ui } = screens(t, relay)
  const ana = messenger.addContact({ name: 'ana', nostr: keyOf(ANA), saved: true })
  const eve = messenger.addContact({ name: 'eve', nostr: keyOf(EVE), saved: true })
  eve.onlyRelay = { url: 'wss://x' } as never
  ui.picture(ana)
  ui.picture(eve)
  await asked()
  t.equal(relay.of('REQ').length, 0)
  t.equal(ui.publicOf(eve, { ask: true }), null)
  ui.publicOf(ana, { ask: true })
  await asked()
  t.deepStrictEqual(
    relay.of('REQ').map((f) => f[2].authors),
    [[keyOf(ANA)]],
    'never one kept to one relay'
  )
  t.equal(ui.publicOf(ana)!.name, 'Ana')
})

test('a nick says nothing of somebody whose key you know', async (t) => {
  const relay = new Relay([
    signed(EVE, write(profile('Eve', { picture: picture(), irc: ['ana@' + HOST] })))
  ])
  const { messenger, ui, publics } = screens(t, relay)
  const ana = messenger.addContact({ name: 'ana', nick: 'ana', nostr: keyOf(ANA), saved: true })
  publics.seen('ana', realname(keyOf(EVE)))
  publics.ofNick('ana')
  await asked()
  t.equal(publics.ofNick('ana')!.name, 'Eve')
  t.equal(ui.publicOf(ana), null)
  t.equal(ui.picture(ana), null)
})

test("whoever takes a contact's nick isn't shown with their own picture as them", async (t) => {
  const relay = new Relay([
    signed(EVE, write(profile('Eve', { picture: picture(), irc: ['ana@' + HOST] })))
  ])
  const { messenger, ui, publics } = screens(t, relay)
  const ana = messenger.addContact({ name: 'ana', nick: 'ana', saved: false })
  publics.seen('ana', realname(keyOf(EVE)))
  publics.ofNick('ana')
  await asked()
  t.ok(ui.picture(ana), 'a stranger is who their nick says')
  messenger.save(ana, true)
  t.equal(ui.picture(ana), null)
})

test('making your profile public is a switch, off, that says what it gives away', async (t) => {
  const made: boolean[] = []
  const { ui, setup, profiling } = screens(t, new Relay(), {
    setPublicProfile: (on: boolean) => {
      made.push(on)
      setup.publicProfile = on
      ui.render()
    }
  })
  ui.open('profile')
  ui.render()
  t.equal(setup.publicProfile, false)
  t.ok(texts(ui.root).includes('Show my card to everyone'))
  t.ok(texts(ui.root).some((s) => s.includes('your IRC nick and Nostr key are both you')))
  t.ok(texts(ui.root).some((s) => s.startsWith('Who sees this · your contacts and private')))

  ;(ui as any)._profile.form._name.value = 'Dom W'
  await press(ui, 'Show my card to everyone')
  t.deepStrictEqual(made, [true])
  t.equal(profiling.profiles.mine!.name, 'Dom W', 'what is typed is what goes out')
  t.ok(texts(ui.root).includes('Who sees this · everyone'))
  await press(ui, 'Show my card to everyone')
  t.deepStrictEqual(made, [true, false])

  ui.publics = null
  ui.render()
  t.notOk(low(texts(ui.root)).includes('show my card to everyone'), 'not on a linked device')
})
