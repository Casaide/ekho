import tap from 'bare-tap'
import jpeg from 'bare-jpeg'
import b4a from 'b4a'
import os from 'bare-os'
import fs from 'bare-fs'
import path from 'bare-path'
import native from 'bare-native'
import Ui from '../lib/ui/index.ts'
import { colors } from '../lib/ui/kit.ts'
import Pictures from '../lib/cards/pictures.ts'
import letters from '../lib/cards/letters.bin' with { type: 'binary' }
import Profiling from '../lib/profiling.ts'
import Heard from '../lib/heard.ts'
import Messenger from '../lib/messenger.ts'
import { fresh } from '../lib/setup.ts'
import Profiles, {
  AHEAD,
  FRAME,
  HAVE,
  PICTURE,
  TYPE,
  decode,
  encode,
  fleetKey,
  machineKey,
  topicKey
} from '../lib/profiles.ts'
import ProfileLinks from '../lib/profile-link.ts'
import ProfileNostr from '../lib/profile-nostr.ts'
import { FakeNostr, FakeNtfy, clock, noisePair } from './helpers.ts'
import { jpegOf } from './crop.ts'
import { grey } from './filters.ts'
import type { Square } from '../lib/crop.ts'
import type { Profile } from '../lib/profiles.ts'
import { low } from './low.ts'

const { test } = tap
const { Window, Image } = native

const ANA = 'a'.repeat(64)
const IVAN = 'b'.repeat(64)

// A tiny JPEG: its headers, then filler.
function picture(size = 2000): Uint8Array {
  const data = b4a.alloc(size, 7)
  data.set(jpegOf(160, 160, 0))
  return data
}

function profile(v: number, name = 'Ana'): Profile {
  return { v, name, about: 'radios and hills', picture: picture() }
}

const tick = () => new Promise((resolve) => setTimeout(resolve, 20))

test('a profile goes over the wire and back', (t) => {
  const p = profile(5)
  t.deepStrictEqual(decode(encode(p)), p)
  t.deepStrictEqual(decode(encode({ ...p, picture: null })), { ...p, picture: null })
})

test('a profile breaking a limit is refused before or as it is decoded', (t) => {
  t.equal(decode(b4a.alloc(FRAME + 1)), null, 'too big, not decoded')
  t.equal(decode(b4a.from([1, 2, 3])), null, "doesn't decode")
  t.equal(decode(encode({ ...profile(1), name: 'x'.repeat(65) })), null, 'long name')
  t.equal(decode(encode({ ...profile(1), about: 'é'.repeat(141) })), null, 'long about')
  t.ok(decode(encode({ ...profile(1), about: 'é'.repeat(140) })), 'about counts letters')
  t.equal(decode(encode({ ...profile(1), picture: picture(PICTURE + 1) })), null, 'big picture')
  t.equal(decode(encode({ ...profile(1), picture: b4a.alloc(100, 1) })), null, 'not a JPEG')
  t.equal(decode(encode({ ...profile(1), picture: jpegOf(8000, 8000) })), null, 'huge once drawn')
  t.equal(decode(encode(profile(0))), null, 'no version')
  t.equal(decode(encode({ ...profile(1), name: 'Ana\u202e' })), null, 'text turned around')
})

test('your version is the time, and never goes back', (t) => {
  const c = clock()
  const profiles = new Profiles({ now: c.now })
  const first = profiles.set({ name: 'Ana', about: '', picture: null })
  t.equal(first.v, c.now())
  const second = profiles.set({ name: 'Ana P', about: '', picture: null })
  t.equal(second.v, first.v + 1, 'same millisecond: one more')

  // Lost the saved one, and a clock that went back: still higher than
  // what a contact holds, as long as the clock is near.
  const fresh = new Profiles({ now: () => c.now() - 10 })
  t.ok(fresh.set({ name: 'Ana', about: '', picture: null }).v > 0)
})

test('the newest profile wins, per key', (t) => {
  const c = clock()
  const profiles = new Profiles({ now: c.now })
  const updates: string[] = []
  profiles.on('update', (key) => updates.push(key))

  t.ok(profiles.accept(ANA, profile(10)))
  t.notOk(profiles.accept(ANA, profile(10)), 'the same again')
  t.notOk(profiles.accept(ANA, profile(9)), 'an older one, replayed')
  t.ok(profiles.accept(ANA, profile(11, 'Ana P')))
  t.equal(profiles.get(ANA)!.name, 'Ana P')
  t.notOk(profiles.accept(ANA, profile(c.now() + AHEAD + 1)), 'from the future')

  // A new phone is a new key: it starts fresh.
  t.ok(profiles.accept(IVAN, profile(1, 'Ana, new phone')))
  t.equal(profiles.of([ANA, IVAN])!.name, 'Ana P', 'the newest of their keys')
  t.deepStrictEqual(updates, [ANA, ANA, IVAN])
})

test('only kept keys stay', (t) => {
  const profiles = new Profiles()
  profiles.accept(ANA, profile(3))
  profiles.accept(IVAN, profile(3))
  profiles.held(IVAN, 1)
  profiles.keep(new Set([ANA]))
  t.ok(profiles.get(ANA))
  t.equal(profiles.get(IVAN), null)
  t.ok(profiles.toJSON().held.length === 0)
})

test('profiles are saved and come back', (t) => {
  const c = clock()
  const profiles = new Profiles({ now: c.now })
  profiles.set({ name: 'Me', about: 'hi', picture: picture() })
  profiles.accept(ANA, profile(3))
  profiles.held(ANA, 2)
  profiles.sent(IVAN, profiles.mine!.v)

  const back = Profiles.from(JSON.parse(JSON.stringify(profiles)), { now: c.now })
  t.deepStrictEqual(back.mine, profiles.mine)
  t.deepStrictEqual(back.get(ANA), profile(3))
  t.ok(back.behind(ANA))
  t.notOk(back.due(IVAN), 'already sent')
  t.throws(() => Profiles.from({ ...profiles.toJSON(), format: 2 as 1 }), 'a newer format')
})

// Two phones over a proved link, each knowing whether the other is saved.
async function linked(t: any, saved = { a: true, b: true }) {
  const c = clock()
  const a = new Profiles({ now: c.now })
  const b = new Profiles({ now: c.now })
  const allowed = { a: saved.a, b: saved.b }
  const linksA = new ProfileLinks(a, { allowed: () => allowed.a })
  const linksB = new ProfileLinks(b, { allowed: () => allowed.b })
  const { a: x, b: y } = noisePair()
  t.teardown(() => x.destroy())
  linksA.add(x, IVAN)
  linksB.add(y, ANA)
  return { c, a, b, linksA, linksB, allowed }
}

test('linked phones swap profiles both ways', async (t) => {
  const { a, b } = await linked(t)
  a.set({ name: 'Ana', about: '', picture: picture() })
  b.set({ name: 'Ivan', about: '', picture: null })
  await tick()
  t.equal(a.get(IVAN)!.name, 'Ivan')
  t.equal(b.get(ANA)!.name, 'Ana')
  t.notOk(a.behind(IVAN), 'they said they hold ours')
})

test('a profile set before linking arrives on link, a change while linked follows', async (t) => {
  const c = clock()
  const a = new Profiles({ now: c.now })
  const b = new Profiles({ now: c.now })
  a.set({ name: 'Ana', about: '', picture: null })
  const linksA = new ProfileLinks(a, { allowed: () => true })
  const linksB = new ProfileLinks(b, { allowed: () => true })
  const { a: x, b: y } = noisePair()
  t.teardown(() => x.destroy())
  linksA.add(x, IVAN)
  linksB.add(y, ANA)
  await tick()
  t.equal(b.get(ANA)!.name, 'Ana')

  c.tick(1000)
  a.set({ name: 'Ana P', about: '', picture: null })
  await tick()
  t.equal(b.get(ANA)!.name, 'Ana P')
})

test('nobody but a saved contact gets or gives a profile on a link', async (t) => {
  const { a, b, allowed, linksA, linksB } = await linked(t, { a: true, b: false })
  a.set({ name: 'Ana', about: '', picture: null })
  b.set({ name: 'Ivan', about: '', picture: null })
  await tick()
  t.equal(b.get(ANA), null, "b hasn't saved a: takes nothing")
  t.equal(a.get(IVAN), null, 'and sends nothing')

  // b saves a, as on meeting: both say again what they hold.
  allowed.b = true
  linksB.announce()
  linksA.announce()
  await tick()
  t.equal(b.get(ANA)!.name, 'Ana')
  t.equal(a.get(IVAN)!.name, 'Ivan')
})

function nostrPair() {
  const c = clock()
  const a = new Profiles({ now: c.now })
  const b = new Profiles({ now: c.now })
  const wire: { to: string; type: string }[] = []
  const relay = { on: true }
  // a is ANA, b is IVAN: what one sends, the other hears from that key.
  const na: ProfileNostr = new ProfileNostr(
    a,
    (to, data) => {
      wire.push({ to, type: data.type })
      if (relay.on) nb.ondata(ANA, data)
      return relay.on
    },
    { allowed: () => true, now: c.now }
  )
  const nb: ProfileNostr = new ProfileNostr(
    b,
    (to, data) => {
      wire.push({ to, type: data.type })
      if (relay.on) na.ondata(IVAN, data)
      return relay.on
    },
    { allowed: () => true, now: c.now }
  )
  return { c, a, b, na, nb, wire, relay }
}

test('over Nostr a profile goes once, and they answer with what they hold', async (t) => {
  const { a, b, na, wire } = nostrPair()
  a.set({ name: 'Ana', about: '', picture: picture() })
  await na.sync([IVAN])
  await tick()
  t.equal(b.get(ANA)!.name, 'Ana')
  t.deepStrictEqual(
    wire.map((w) => w.type),
    [TYPE, HAVE]
  )
  await na.sync([IVAN])
  t.equal(wire.length, 2, 'not sent again')
})

test('over Nostr, sent but lost: their answer asks again', async (t) => {
  const { a, b, na, wire, relay, c } = nostrPair()
  a.set({ name: 'Ana', about: '', picture: null })
  await na.sync([IVAN])
  t.equal(b.get(ANA)!.name, 'Ana')

  // b lost everything and says it holds nothing of a's.
  wire.length = 0
  await na.ondata(IVAN, { type: HAVE, body: '0:' + (Date.now() + 5) })
  // (Here b still has it, so it takes it as a replay and doesn't answer.)
  t.deepStrictEqual(
    wire.map((w) => w.type),
    [TYPE],
    'sent again'
  )

  // A relay that took nothing leaves it due.
  relay.on = false
  a.set({ name: 'Ana P', about: '', picture: null })
  await na.sync([IVAN])
  t.ok(a.due(IVAN))
  relay.on = true
  c.tick(61_000)
  await na.sync([IVAN])
  t.notOk(a.due(IVAN))
  t.equal(b.get(ANA)!.name, 'Ana P')
})

test('over Nostr, replays change nothing and send nothing', async (t) => {
  const { a, b, na, nb, wire } = nostrPair()
  a.set({ name: 'Ana', about: '', picture: null })
  await na.sync([IVAN])
  wire.length = 0

  // The relay replays a's profile to b: already held, so no answer.
  const body = b4a.toString(encode(a.mine!), 'base64')
  await nb.ondata(ANA, { type: TYPE, body })
  t.equal(wire.length, 0, 'no answer to a replay')

  // And replays an answer older than the last from b: not asked again.
  await na.ondata(IVAN, { type: HAVE, body: '0:1' })
  t.equal(wire.length, 0, 'an old answer asks for nothing')
  t.notOk(a.behind(IVAN))
  t.equal(b.get(ANA)!.name, 'Ana')
})

test('over Nostr, a relay that takes nothing is tried again later, not at once', async (t) => {
  const { a, na, wire, relay, c } = nostrPair()
  relay.on = false
  a.set({ name: 'Ana', about: '', picture: null })
  await na.sync([IVAN])
  await na.sync([IVAN])
  t.equal(wire.length, 1, 'once, then waits')
  relay.on = true
  c.tick(61_000)
  await na.sync([IVAN])
  t.notOk(a.due(IVAN), 'sent once the wait is over')
})

test('over Nostr, one sent before they had you saved comes when they ask', async (t) => {
  const { a, b, na, nb } = nostrPair()
  a.set({ name: 'Ana', about: '', picture: null })
  a.sent(IVAN, a.mine!.v) // Taken by a relay, and dropped at the other end.
  await na.sync([IVAN])
  t.equal(b.get(ANA), null)
  await nb.ask(ANA)
  await tick()
  t.equal(b.get(ANA)!.name, 'Ana')
})

test('over Nostr, no relay up holds nothing back for when one is', async (t) => {
  const c = clock()
  const a = new Profiles({ now: c.now })
  let live = false
  const sent: string[] = []
  const na = new ProfileNostr(
    a,
    (to) => {
      if (!live) return null
      sent.push(to)
      return true
    },
    { allowed: () => true, now: c.now }
  )
  a.set({ name: 'Ana', about: '', picture: null })
  await na.sync([IVAN])
  live = true
  await na.sync([IVAN])
  t.deepStrictEqual(sent, [IVAN], 'sent as soon as a relay is up')
})

test('what went to your own devices is saved, and only newer goes again', (t) => {
  const profiles = new Profiles()
  profiles.set({ name: 'Ana', about: '', picture: null })
  profiles.accept(IVAN, profile(5, 'Ivan'))
  t.deepStrictEqual(
    profiles.unfed().map((u) => u.key),
    [null, IVAN]
  )
  for (const { key, profile: p } of profiles.unfed()) profiles.fed(key, p.v)
  const loaded = Profiles.from(JSON.parse(JSON.stringify(profiles.toJSON())))
  t.deepStrictEqual(loaded.unfed(), [], 'nothing left after a restart')
  loaded.accept(IVAN, profile(6, 'Ivan'))
  t.deepStrictEqual(
    loaded.unfed().map((u) => u.key),
    [IVAN]
  )
  // A contact removed: forgotten, ours kept.
  loaded.keep(new Set())
  t.deepStrictEqual(loaded.unfed(), [])
})

test('older saved profiles still load', (t) => {
  const json = new Profiles().toJSON() as any
  delete json.heard
  delete json.said
  t.ok(Profiles.from(json))
})

test('over Nostr, a body too long or broken is dropped', async (t) => {
  const { b, nb } = nostrPair()
  await nb.ondata(ANA, { type: TYPE, body: 'A'.repeat(20_000) })
  await nb.ondata(ANA, { type: TYPE, body: '!!!' })
  await nb.ondata(ANA, { type: HAVE, body: 'lots' })
  await nb.ondata(ANA, { type: HAVE, body: '-1:5' })
  t.equal(b.get(ANA), null)
})

test('data from a stranger makes no contact; from a saved contact it is passed on', (t) => {
  const c = clock()
  const nostr = new FakeNostr()
  const messenger = new Messenger({
    heard: new Heard({ window: 60_000, now: c.now }),
    now: c.now,
    nostr: nostr as never
  })
  const data: string[] = []
  messenger.on('data', (m: any, contact: any) => data.push(contact.name + ' ' + m.data.type))

  nostr.hearData(IVAN, { type: TYPE, body: 'x' })
  t.equal(messenger.contacts.byNostr(IVAN), null, 'no contact, no request')

  const ana = messenger.addContact({ name: 'Ana', nostr: ANA, saved: true })
  nostr.hearData(ANA, { type: TYPE, body: 'x' })
  t.deepStrictEqual(data, ['Ana ' + TYPE])
  t.equal(messenger.thread(ana).length, 0, 'never an empty message')
})

// Every piece of text under a node, and every picture file shown.
function texts(node: any): string[] {
  const found: string[] = []
  if (typeof node.text === 'string') found.push(node.text)
  for (const child of node.children ?? []) found.push(...texts(child))
  return found
}

function pictures(node: any): string[] {
  const found: string[] = []
  if (node instanceof Image && node.source) found.push(node.source)
  for (const child of node.children ?? []) found.push(...pictures(child))
  return found
}

// Waits for something that takes a moment, two seconds at most.
async function until(done: () => boolean): Promise<void> {
  for (let i = 0; i < 200 && !done(); i++) await new Promise((resolve) => setTimeout(resolve, 10))
}

// The innermost thing to press that says `label`, pressed.
function touch(node: any, label: string): boolean {
  for (const child of node.children ?? []) if (touch(child, label)) return true
  if (!(node.listenerCount?.('pointerdown') > 0) || !texts(node).includes(label)) return false
  node.emit('pointerdown', { x: 1, y: 1 })
  node.emit('pointerup', { x: 1, y: 1 })
  return true
}

function screens(t: any, opts: { linked?: boolean; width?: number; height?: number } = {}) {
  const c = clock(Date.now())
  const nostr = new FakeNostr()
  const messenger = new Messenger({
    heard: new Heard({ window: 60_000, now: c.now }),
    now: c.now,
    nostr: nostr as never,
    ntfy: new FakeNtfy() as never
  })
  const picked: (Uint8Array | Error | null)[] = []
  const cropped: Square[] = []
  // The pictures they were cut from.
  const given: Uint8Array[] = []
  // What cropping makes: null to say it wouldn't go small enough.
  const small: { picture: Uint8Array | null } = { picture: picture() }
  const ui = new Ui(
    messenger,
    {
      async pickPicture() {
        const next = picked.shift() ?? null
        if (next instanceof Error) throw next
        return next
      },
      async cropPicture(whole: Uint8Array, square: Square) {
        given.push(whole)
        cropped.push(square)
        return small.picture
      }
    } as never,
    { compact: true }
  )
  const dir = path.join(os.tmpdir(), 'ekho-pictures-' + Math.random().toString(16).slice(2))
  const profiling = new Profiling(messenger, { nostr, dir, now: c.now, linked: opts.linked })
  ui.setProfiles(profiling)
  const window = new Window(opts.width ?? 380, opts.height ?? 800)
  window.content(ui.root)
  window.show()
  t.teardown(() => window.hide())
  return { c, nostr, messenger, ui, profiling, picked, cropped, given, small }
}

test('a saved contact shows the picture and words they sent; a stranger shows their signal', (t) => {
  const { c, messenger, ui, profiling } = screens(t)
  const ana = messenger.addContact({ name: 'Ana', nostr: ANA, saved: true })
  const stranger = messenger.addContact({ name: 'Ivan', nostr: IVAN })
  profiling.profiles.accept(ANA, { ...profile(c.now()), name: 'Ana Petrova' })
  profiling.profiles.accept(IVAN, profile(c.now(), 'Ivan'))

  ui.select(ana)
  ui.open('contact')
  ui.render()
  const page = texts(ui.root)
  t.ok(page.includes('Their name: Ana Petrova'), 'a key not met in person names nobody')
  t.equal(ana.name, 'Ana')
  t.equal(stranger.name, 'Ivan', "nor does a stranger's")
  t.ok(page.includes('radios and hills'))
  t.ok(
    page.some((s) => s.includes('from them over Nostr')) &&
      !page.some((s) => s.includes('not met')),
    'says where it came from, and nothing against them'
  )
  t.equal(pictures(ui.root).length, 1, 'their picture')
  t.ok(profiling.picture(ana)!.endsWith('.jpg'))
  t.equal(profiling.picture(stranger), null, "a stranger's isn't shown")
})

test('pictures from the last run go as ekho starts, and what it drew for its pages stays', (t) => {
  const dir = path.join(os.tmpdir(), 'ekho-pictures-' + Math.random().toString(16).slice(2))
  t.teardown(() => fs.rmSync(dir, { recursive: true }))
  const cards = new Pictures(dir, letters)
  const drawn = path.basename(cards.icon('find', 16, '#ffffff', '#000000')!)
  for (const name of ['mine-1.jpg', 'code-0a.bmp']) fs.writeFileSync(path.join(dir, name), 'old')

  new Profiling(new Messenger(), { dir })
  t.equal(fs.readdirSync(dir).join(), drawn)

  const next = new Pictures(dir, letters, '2.0.0')
  t.notEqual(
    next.icon('find', 16, '#ffffff', '#000000'),
    path.join(dir, drawn),
    'a new version its own'
  )
})

test('your profile is set on its screen, with a picked picture', async (t) => {
  const { ui, profiling, picked, cropped } = screens(t)
  ui.show('settings')
  ui.render()
  t.ok(texts(ui.root).includes('Add a photo and a few words'))

  ui.open('profile')
  ui.render()
  const screen = (ui as any)._profile.form
  // About is a few lines tall, not a sliver, and lights its own border.
  t.ok(screen._about.style.height >= 60, 'about has room for lines')
  t.equal(screen._about.focusRing, false, 'no system focus ring')
  screen._about.emit('focus')
  t.equal(screen._about.style.borderColor, colors.accent, 'lit while typing')
  screen._about.emit('blur')
  t.equal(screen._about.style.borderColor, colors.edge)
  picked.push(jpegOf(640, 480))
  await screen.pick.open()
  ui.render()
  t.ok(texts(ui.root).includes('Drag to choose what shows'), 'choosing the square')
  await screen.pick.use()
  t.deepStrictEqual(cropped, [{ x: 80, y: 0, side: 480 }], 'the middle square, untouched')
  ui.render()
  t.notOk(low(texts(ui.root)).includes('drag to choose what shows'))
  screen._name.value = 'Ana'
  screen._about.value = 'out walking'
  screen.save()
  t.equal(profiling.profiles.mine!.name, 'Ana')
  t.equal(profiling.profiles.mine!.about, 'out walking')
  t.deepStrictEqual(profiling.profiles.mine!.picture, picture())
  ui.render()
  t.equal(pictures(ui.root).length, 1, 'shown')

  // Cancelled: the picture stays.
  await screen.pick.open()
  screen.save()
  t.deepStrictEqual(profiling.profiles.mine!.picture, picture())
})

test('a picked picture can be put in a colour, its square kept', async (t) => {
  const { ui, picked, cropped, given } = screens(t)
  ui.open('profile')
  ui.render()
  const screen = (ui as any)._profile.form
  const photo = grey(64, 48)
  picked.push(photo)
  await screen.pick.open()
  ui.render()
  for (const name of ['None', 'Yours', 'Yellow', 'Red', 'Blue', 'Rose', 'Cream']) {
    t.ok(texts(ui.root).includes(name), name + ' to choose')
  }
  t.equal(pictures(ui.root).length, 8, 'each as the picture would look, under the picture')

  screen.pick._picked.crop.move(-100, 0)
  const before = pictures(ui.root)[0]
  t.ok(touch(ui.root, 'Blue'))
  await new Promise((resolve) => setTimeout(resolve, 10))
  t.ok(pictures(ui.root)[0] !== before, 'shown in it at once')
  await screen.pick.use()
  t.deepStrictEqual(cropped, [{ x: 0, y: 0, side: 48 }], 'the square as it was')
  const { data } = jpeg.decode(given[0])
  t.ok(data[2] > data[1], 'cut from the blue one')

  // Back to how it was picked.
  picked.push(photo)
  await screen.pick.open()
  ui.render()
  screen.pick.choose('blue')
  screen.pick.choose('none')
  await screen.pick.use()
  t.deepStrictEqual(given[1], photo, 'untouched')
})

test('on the smallest phone, every colour and the button under them still show', async (t) => {
  const { ui, picked } = screens(t, { width: 320, height: 568 })
  ui.open('profile')
  ui.render()
  const { pick } = (ui as any)._profile.form
  pick.note = 'who sees it, said in words that take up two whole lines here'
  // Big enough to zoom, so the slider is there too.
  picked.push(grey(640, 480))
  await pick.open()
  pick.error = "couldn't make that picture small enough"
  ui.render()
  const row = pick._boxes.get('cream').box.parent.parent
  // Laid out when the window next draws.
  await until(() => row.measure().width > 0)
  t.ok(
    row.children.every((c: any) => c.measure().width >= 44),
    'wide enough to tap'
  )
  t.ok(row.measure().width <= 320, 'none past the edge')
  const layout = (node: any) => node._layout.layout
  const last = layout(pick.root.children[pick.root.children.length - 1])
  t.ok(
    last.top + last.height <= layout(pick.root).height,
    'the buttons are on the screen: ' + (last.top + last.height) + ' of ' + layout(pick.root).height
  )
})

test('a picture the filters cannot read is still used, with none offered', async (t) => {
  const { ui, picked, cropped } = screens(t)
  ui.open('profile')
  ui.render()
  const screen = (ui as any)._profile.form
  picked.push(jpegOf(640, 480))
  await screen.pick.open()
  ui.render()
  t.notOk(low(texts(ui.root)).includes('yellow'))
  await screen.pick.use()
  t.equal(cropped.length, 1)
})

test('choosing the square: drag to move it, the slider to zoom, cancel to keep yours', async (t) => {
  const { ui, profiling, picked, cropped, small } = screens(t)
  ui.open('profile')
  ui.render()
  const screen = (ui as any)._profile.form
  picked.push(jpegOf(640, 480))
  await screen.pick.open()
  ui.render()

  // A picture 640 wide shows 216 wide: dragging 30 points left moves the
  // square 89 pixels, past the left edge.
  const stage = screen.pick._frame.parent
  const touch = stage.children[stage.children.length - 1]
  touch.emit('pointerdown', { x: 100, y: 100 })
  touch.emit('pointermove', { x: 70, y: 100 })
  touch.emit('pointerup', { x: 70, y: 100 })
  t.deepStrictEqual(screen.pick._picked.crop.square(), { x: 0, y: 0, side: 480 })
  t.equal(Math.round(screen.pick._frame.style.left), 0, 'the square shown where it is')

  // The slider all the way right: zoomed in as far as it goes.
  const track = screen.pick._knob.parent
  track.emit('pointerdown', { x: 0, y: 10 })
  track.emit('pointermove', { x: 400, y: 10 })
  track.emit('pointerup', { x: 400, y: 10 })
  t.equal(screen.pick._picked.crop.square().side, 160)

  // Too big to send: said, and still choosing.
  small.picture = null
  await screen.pick.use()
  ui.render()
  t.ok(texts(ui.root).includes("Couldn't make that picture small enough"))
  t.ok(texts(ui.root).includes('Drag to choose what shows'))
  t.equal(cropped.length, 1)

  screen.pick.cancel()
  ui.render()
  t.notOk(low(texts(ui.root)).includes('drag to choose what shows'))
  t.equal(screen._picture, undefined, 'nothing picked')
  t.equal(profiling.profiles.mine, null)

  // Back while choosing goes back to the profile, not out of it.
  picked.push(jpegOf(640, 480))
  await screen.pick.open()
  t.ok(ui.goBack())
  t.equal(ui.page, 'profile')
  t.notOk(screen.pick.cropping)
})

test('a square picked and not saved keeps showing when another pick is cancelled', async (t) => {
  const { ui, picked } = screens(t)
  ui.open('profile')
  ui.render()
  const screen = (ui as any)._profile.form
  picked.push(jpegOf(640, 480))
  await screen.pick.open()
  await screen.pick.use()
  const shown = screen._preview
  picked.push(jpegOf(640, 480))
  await screen.pick.open()
  screen.pick.cancel()
  t.equal(screen._preview, shown)
  t.ok(fs.existsSync(shown), 'its file is still there')
})

test('a picture that is not a JPEG is said, not cropped', async (t) => {
  const { ui, picked } = screens(t)
  ui.open('profile')
  ui.render()
  const screen = (ui as any)._profile.form
  picked.push(new Uint8Array([1, 2, 3, 4]))
  await screen.pick.open()
  ui.render()
  t.ok(texts(ui.root).includes("That picture couldn't be read"))
  t.notOk(low(texts(ui.root)).includes('drag to choose what shows'))
})

test('a photo the system could not read is said, and another can be picked', async (t) => {
  const { ui, picked } = screens(t)
  ui.open('profile')
  ui.render()
  const screen = (ui as any)._profile.form
  picked.push(Object.assign(new Error('no such codec'), { code: 'UNREADABLE' }))
  await screen.pick.open()
  ui.render()
  t.ok(texts(ui.root).includes("That picture couldn't be read"))

  picked.push(jpegOf(640, 480))
  await screen.pick.open()
  ui.render()
  t.ok(screen.pick.cropping)
  t.notOk(low(texts(ui.root)).includes("that picture couldn't be read"))
})

test('a linked device shows your profile as the phone has it, set there', (t) => {
  const { ui, profiling } = screens(t, { linked: true })
  profiling.profiles.mirror(null, { v: 5, name: 'Ana', about: 'out walking', picture: picture() })
  ui.open('profile')
  ui.render()
  const page = texts(ui.root)
  t.ok(page.includes('Ana'))
  t.ok(page.includes('out walking'))
  t.ok(page.includes('Your profile is set on your phone.'))
  t.equal(pictures(ui.root).length, 1, 'your picture')
})

test('onboarding: you set your picture and name, or skip it', async (t) => {
  const c = clock(Date.now())
  const nostr = new FakeNostr()
  const messenger = new Messenger({ now: c.now, nostr: nostr as never })
  const setup = fresh()
  const picked: (Uint8Array | null)[] = []
  const ui = new Ui(
    messenger,
    {
      async pickPicture() {
        return picked.shift() ?? null
      },
      async cropPicture() {
        return picture()
      },
      setPaths() {},
      setNostr() {},
      finishOnboarding() {}
    } as never,
    { compact: true, onboarded: false, setup }
  )
  const dir = path.join(os.tmpdir(), 'ekho-pictures-' + Math.random().toString(16).slice(2))
  const profiling = new Profiling(messenger, { nostr, dir, now: c.now })
  ui.setProfiles(profiling)
  const window = new Window(380, 800)
  window.content(ui.root)
  window.show()
  t.teardown(() => window.hide())

  const onboarding = ui.onboarding
  t.deepStrictEqual(onboarding.steps(), ['welcome', 'you'])
  onboarding.next()
  t.equal(onboarding.step, 'you')
  ui.render()
  let shown = texts(ui.root)
  t.ok(shown.includes('Add a photo'))
  t.notOk(low(shown).includes('a line about you'), 'just a picture and a name')

  // Nothing put in: next saves nothing.
  onboarding.saveProfile()
  t.ok(ui.onboarded, 'the last step here')
  t.equal(profiling.profiles.mine, null, 'nothing saved')

  ui.page = 'onboarding'
  onboarding.goTo('you')
  const form = (onboarding as any)._profile
  picked.push(jpegOf(640, 480))
  await form.pick.open()
  ui.render()
  t.ok(texts(ui.root).includes('Drag to choose what shows'), 'choosing its square')
  // Back while choosing stays on this step.
  t.ok(ui.goBack())
  t.equal(onboarding.step, 'you')
  picked.push(jpegOf(640, 480))
  await form.pick.open()
  await form.pick.use()
  form._name.value = 'Ana'
  onboarding.saveProfile()
  t.equal(profiling.profiles.mine!.name, 'Ana')
  t.deepStrictEqual(profiling.profiles.mine!.picture, picture())

  // Too long: it stays, and says what to fix.
  ui.page = 'onboarding'
  onboarding.goTo('you')
  form._name.value = 'A'.repeat(200)
  onboarding.saveProfile()
  t.equal(onboarding.step, 'you', 'stays to fix it')
  ui.render()
  shown = texts(ui.root)
  t.ok(shown.includes('Shorten your name'))

  // A saved profile cleared is saved cleared.
  form._name.value = ''
  form._remove()
  onboarding.saveProfile()
  t.equal(profiling.profiles.mine!.name, '')
  t.equal(profiling.profiles.mine!.picture, null)
})

test('your name starts as your radio or nick has it, and is yours to change', (t) => {
  const messenger = new Messenger()
  const setup = fresh()
  const ui = new Ui(messenger, {} as never, { compact: true, setup })
  const dir = path.join(os.tmpdir(), 'ekho-pictures-' + Math.random().toString(16).slice(2))
  const profiling = new Profiling(messenger, { dir })
  ui.setProfiles(profiling)
  const radio = (longName: string | null) =>
    ui.setRadioInfo({ longName, shortName: null, region: null, preset: null, channels: [] })
  ui.open('profile')
  const name = (ui as any)._profile.form._name
  t.equal(name.value, '', 'neither known yet')

  setup.nick = 'ana_'
  ui.render()
  t.equal(name.value, 'ana_')
  t.ok(texts(ui.root).includes('Your IRC nick · change it if you like'))
  radio('Meshtastic a910')
  t.equal(name.value, 'ana_', 'a radio nobody named has none to give')
  radio('Ana walks')
  t.equal(name.value, 'Ana walks', 'the radio first')
  t.ok(texts(ui.root).includes("Your radio's name · change it if you like"))
  t.equal(profiling.profiles.mine, null, 'sent to nobody until saved')

  name.value = 'Ana'
  radio('Other')
  t.equal(name.value, 'Ana', 'typed: never replaced')
  name.value = ''
  radio('Another')
  t.equal(name.value, '', 'cleared: left empty')
})

test('a name you saved is yours: a radio connecting later never replaces it', (t) => {
  const messenger = new Messenger()
  const setup = { ...fresh(), nick: 'ana_' }
  const ui = new Ui(messenger, {} as never, { compact: true, setup })
  const dir = path.join(os.tmpdir(), 'ekho-pictures-' + Math.random().toString(16).slice(2))
  const profiling = new Profiling(messenger, { dir })
  ui.setProfiles(profiling)
  ui.open('profile')
  const form = (ui as any)._profile.form
  t.equal(form._name.value, 'ana_')
  form.save()
  ui.setRadioInfo({
    longName: 'Base',
    shortName: null,
    region: null,
    preset: null,
    channels: []
  })
  t.equal(form._name.value, 'ana_')
  form.save()
  t.equal(profiling.profiles.mine!.name, 'ana_')
  form._name.value = ''
  form.save()
  ui.render()
  t.equal(form._name.value, '', 'cleared and saved: left empty')
})

test('onboarding skips the profile step on a linked device', (t) => {
  const messenger = new Messenger()
  const ui = new Ui(messenger, {} as never, { compact: true, onboarded: false, setup: fresh() })
  const dir = path.join(os.tmpdir(), 'ekho-pictures-' + Math.random().toString(16).slice(2))
  ui.setProfiles(new Profiling(messenger, { dir, linked: true }))
  t.notOk(ui.onboarding.steps().includes('you'))
})

test('your profile goes once to each saved contact over Nostr', async (t) => {
  const { nostr, messenger, profiling } = screens(t)
  nostr.relay(true)
  messenger.addContact({ name: 'Ana', nostr: ANA, saved: true })
  messenger.addContact({ name: 'Ivan', nostr: IVAN })
  profiling.profiles.set({ name: 'Me', about: '', picture: null })
  await tick()
  const sent = nostr.sends.filter((s: any) => s.out.data?.type === TYPE)
  t.deepStrictEqual(
    sent.map((s: any) => s.peer.addresses.nostr[0]),
    [ANA],
    'only the saved contact'
  )
  profiling.sync()
  await tick()
  t.equal(nostr.sends.filter((s: any) => s.out.data?.type === TYPE).length, 1, 'once')
})

test('a contact met in person goes by the name their profile gives, unless you named them', (t) => {
  const { c, messenger, ui, profiling } = screens(t)
  const ana = messenger.addContact({ name: 'ekho', nostr: ANA, saved: true })
  messenger.met(ana, { nostr: ANA })
  profiling.profiles.accept(ANA, { ...profile(c.now()), name: 'Ana Petrova' })
  t.equal(ana.name, 'Ana Petrova')

  ui.select(ana)
  ui.open('contact')
  ui.render()
  t.notOk(
    texts(ui.root).some((s) => s.startsWith('Their name')),
    'said once'
  )
  messenger.rename(ana, 'Annie')
  ui.render()
  t.ok(texts(ui.root).includes('Their name: Ana Petrova'), 'beside the name you gave them')
})

const NAS = '7'.repeat(64)

// The picture on the screen that a tap changes, if one can be.
function changing(node: any): any {
  if (node.changes === true) return node
  for (const child of node.children ?? []) {
    const found = changing(child)
    if (found !== null) return found
  }
  return null
}

function tapPicture(root: any): void {
  const node = changing(root)
  node.emit('pointerdown', { x: 2, y: 2 })
  node.emit('pointerup', { x: 2, y: 2 })
}

test("a machine's picture is kept with it, for you and your linked devices", (t) => {
  const { c, nostr, messenger, ui, profiling } = screens(t)
  const nas = messenger.addMachine({ key: NAS, inbox: 'https://ntfy.example/in', name: 'nas' })
  messenger.addContact({ name: 'Ana', nostr: ANA, saved: true })
  profiling.profiles.give(machineKey(NAS), picture())
  const file = ui.picture(nas)!
  t.ok(fs.existsSync(file))
  t.equal(nostr.sends.length, 0, 'sent to nobody')

  // What a linked device is told, and a restart.
  const [entry] = profiling.profiles.unfed()
  t.equal(entry.key, machineKey(NAS))
  const mac = screens(t, { linked: true })
  const there = mac.messenger.addMachine({
    key: NAS,
    inbox: 'https://ntfy.example/in',
    name: 'nas'
  })
  t.ok(mac.profiling.profiles.mirror(entry.key, entry.profile))
  t.ok(mac.ui.picture(there) !== null, 'shown on a linked device')
  const again = Profiles.from(JSON.parse(JSON.stringify(profiling)), { now: c.now })
  t.deepStrictEqual(again.get(machineKey(NAS))!.picture, picture())

  // Someone else changing leaves it; removing the machine takes it.
  messenger.addContact({ name: 'Ivan', nostr: IVAN, saved: true })
  t.equal(ui.picture(nas), file)
  messenger.save(nas, false)
  t.equal(ui.picture(nas), null)
  t.equal(profiling.profiles.get(machineKey(NAS)), null)
})

test('a machine is given a picture on its info, changed and removed', async (t) => {
  const { messenger, ui, profiling, picked } = screens(t)
  const nas = messenger.addMachine({ key: NAS, inbox: 'https://ntfy.example/in', name: 'nas' })
  ui.showInfo(nas)
  t.notOk(low(texts(ui.root)).includes('remove picture'), 'none to remove')

  picked.push(jpegOf(640, 480))
  const { pick } = (ui as any)._contact
  // On its card, with nothing opened first.
  tapPicture(ui.root)
  await until(() => pick.cropping)
  ui.render()
  t.ok(texts(pick.root).includes('Only you will see it'))
  await pick.use()
  ui.render()
  t.deepStrictEqual(profiling.profiles.get(machineKey(NAS))!.picture, picture())
  t.ok(pictures((ui as any)._contact.root).includes(ui.picture(nas)!), 'on its info')

  ;(ui as any)._contact._edit()
  ui.render()
  touch(ui.root, 'Remove picture')
  await tick()
  ui.render()
  t.equal(ui.picture(nas), null)
  t.notOk(low(texts(ui.root)).includes('remove picture'))

  // Removed on a linked device while the square was being chosen.
  picked.push(jpegOf(640, 480))
  await pick.open()
  nas.saved = false
  await pick.use()
  t.equal(pick.error, "this machine isn't in your contacts now")
  t.equal(profiling.profiles.get(machineKey(NAS))!.picture, null)
  nas.saved = true

  // Said there, and gone once the page is left.
  ui.render()
  t.ok(texts(ui.root).includes("This machine isn't in your contacts now"))
  ui.open('chats')
  ui.render()
  t.equal(pick.error, null)
  ui.showInfo(nas)

  // Linked, it's the phone's to set.
  ui.linking = { role: 'linked' } as never
  ui.render()
  t.equal(changing(ui.root), null)
})

test('a room you control has a picture of its own, yours alone', (t) => {
  const { nostr, messenger, ui, profiling } = screens(t)
  const room = messenger.addFleet(NAS, 'the workshop')
  ui.showInfo(room)
  t.ok(changing(ui.root) !== null)
  profiling.profiles.give(fleetKey(NAS), picture())
  t.ok(fs.existsSync(ui.picture(room)!))
  t.equal(nostr.sends.length, 0, 'sent to nobody')

  // On a linked device too, which leaves its own behind as it's linked.
  const [entry] = profiling.profiles.unfed()
  const mac = screens(t, { linked: true })
  const there = mac.messenger.addFleet(NAS, 'the workshop')
  t.ok(mac.profiling.profiles.mirror(entry.key, entry.profile))
  t.ok(mac.ui.picture(there) !== null)
  mac.profiling.profiles.leaveGiven()
  t.equal(mac.ui.picture(there), null)

  messenger.forget(room)
  t.equal(profiling.profiles.get(fleetKey(NAS)), null, 'removed with it')
})

const ALERTS = 'https://ntfy.example.org/alerts'

test("a topic's picture is kept while it's followed, for you and your linked devices", (t) => {
  const { c, nostr, messenger, ui, profiling } = screens(t)
  const alerts = messenger.followTopic(ALERTS)
  const builds = messenger.followTopic('https://ntfy.example.org/builds')
  messenger.addContact({ name: 'Ana', nostr: ANA, saved: true })
  profiling.profiles.give(topicKey(ALERTS), picture())
  const file = ui.picture(alerts)!
  t.ok(fs.existsSync(file))
  t.equal(ui.picture(builds), null, 'on that topic alone')
  t.equal(nostr.sends.length, 0, 'sent to nobody')
  t.equal((messenger.ntfy as never as FakeNtfy).sends.length, 0, 'nor to the topic')

  ui.show('chats')
  ui.render()
  t.ok(pictures(ui.root).includes(file), 'in chats')

  // What a linked device is told, and a restart.
  const [entry] = profiling.profiles.unfed()
  t.equal(entry.key, topicKey(ALERTS))
  const mac = screens(t, { linked: true })
  const there = mac.messenger.followTopic(ALERTS)
  t.ok(mac.profiling.profiles.mirror(entry.key, entry.profile))
  t.ok(mac.ui.picture(there) !== null, 'shown on a linked device')
  const again = Profiles.from(JSON.parse(JSON.stringify(profiling)), { now: c.now })
  t.deepStrictEqual(again.get(topicKey(ALERTS))!.picture, picture())

  // Leaving another topic keeps it; leaving this one takes it.
  messenger.unfollowTopic(builds.id)
  t.equal(ui.picture(alerts), file)
  messenger.unfollowTopic(ALERTS)
  t.equal(profiling.profiles.get(topicKey(ALERTS)), null)
  t.equal(ui.picture(messenger.followTopic(ALERTS)), null, 'followed again, it starts with none')
})

test('a topic is given a picture on its info, changed and removed', async (t) => {
  const { messenger, ui, profiling, picked } = screens(t)
  const alerts = messenger.followTopic(ALERTS)
  ui.showInfo(alerts)
  t.ok(texts(ui.root).includes('Add picture'))
  t.notOk(low(texts(ui.root)).includes('remove picture'))
  t.ok(texts(ui.root).includes('ntfy topic'), 'its server is further down')

  const { pick } = (ui as any)._contact
  picked.push(jpegOf(640, 480))
  tapPicture(ui.root)
  await until(() => pick.cropping)
  ui.render()
  t.ok(texts(pick.root).includes('Only you will see it'))
  await pick.use()
  ui.render()
  t.ok(pictures((ui as any)._contact.root).includes(ui.picture(alerts)!), 'on its info')
  t.ok(texts(ui.root).includes('Change picture'))

  ;(ui as any)._contact._edit()
  ui.render()
  touch(ui.root, 'Remove picture')
  await tick()
  ui.render()
  t.equal(ui.picture(alerts), null)
  t.ok(texts(ui.root).includes('Add picture'))

  // Linked, it's the phone's to set.
  const role = ui.linking
  ui.linking = { role: 'linked' } as never
  ui.render()
  t.notOk(low(texts(ui.root)).includes('add picture'))
  ui.linking = role

  // Unfollowed on a linked device while the square was being chosen.
  picked.push(jpegOf(640, 480))
  await pick.open()
  messenger.unfollowTopic(ALERTS)
  await pick.use()
  t.equal(pick.error, "you don't follow this topic now")
  t.equal(profiling.profiles.get(topicKey(ALERTS)), null)
})

test('linking, a device drops the pictures it gave, for the older ones of the phone', (t) => {
  const phone = screens(t)
  phone.messenger.followTopic(ALERTS)
  phone.profiling.profiles.give(topicKey(ALERTS), picture())
  const [entry] = phone.profiling.profiles.unfed()

  const { c, messenger, ui, profiling } = screens(t)
  const { profiles } = profiling
  c.tick(60_000)
  const alerts = messenger.followTopic(ALERTS)
  const nas = messenger.addMachine({ key: NAS, inbox: 'https://ntfy.example/in', name: 'nas' })
  messenger.addContact({ name: 'Ana', nostr: ANA, saved: true })
  profiles.accept(ANA, profile(c.now(), 'Ana'))
  profiles.give(topicKey(ALERTS), picture())
  profiles.give(machineKey(NAS), picture())

  profiles.leaveGiven()
  t.equal(ui.picture(alerts), null)
  t.equal(ui.picture(nas), null)
  t.ok(profiles.get(ANA) !== null, "a contact's own stays")
  t.ok(profiles.mirror(entry.key, entry.profile), "the phone's is taken, though older")
  t.ok(ui.picture(alerts) !== null)
})
