import tap from 'bare-tap'
import b4a from 'b4a'
import EventEmitter from 'bare-events'
import Rooms from 'anypath/rooms'
import os from 'bare-os'
import path from 'bare-path'
import native from 'bare-native'
import Messenger from '../lib/messenger.ts'
import Profiling from '../lib/profiling.ts'
import Profiles, { NewerError, PICTURE, encode, roomKey } from '../lib/profiles.ts'
import Sharing, { roomGroup, roomSecret } from '../lib/rooms.ts'
import type { Room } from '../lib/rooms.ts'
import Ui from '../lib/ui/index.ts'
import { clock, noisePair } from './helpers.ts'
import { jpegOf } from './crop.ts'

const { test } = tap
const { Window, Image } = native

const KEY = b4a.alloc(32, 5)
const HOME: Room = ['radio:private:home', roomSecret('Home', KEY), roomGroup(KEY)]
const ANA = b4a.alloc(32, 1)
const BOYAN = b4a.alloc(32, 2)
const NEW = b4a.alloc(32, 6)
// The same conversation, its key changed since.
const CHANGED: Room = [HOME[0], roomSecret('Home', NEW), roomGroup(NEW)]
const DAY = 24 * 60 * 60 * 1000
const WHO = { name: 'Ana', about: 'hills', picture: null as Uint8Array | null }

// A JPEG's headers, then filler.
function picture(fill = 7, size = 2000): Uint8Array {
  const data = b4a.alloc(size, fill)
  data.set(jpegOf(160, 160, 0))
  return data
}

// One that shows: 8 pixels of grey.
const GREY = b4a.from(
  '/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDABsSFBcUERsXFhceHBsgKEIrKCUlKFE6PTBCYFVlZF9VXVtqeJmBanGQc1tdhbWGkJ6jq62rZ4C8ybqmx5moq6T/wAALCAAIAAgBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAAAv/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AL//Z',
  'base64'
)

function phone(author: Uint8Array, rooms = [HOME], saved: any = null) {
  const c = clock(Date.now())
  const profiles = new Profiles({ now: c.now })
  const sharing = new Sharing(profiles, author, { now: c.now, saved })
  sharing.set(rooms)
  const shown = (id = HOME[0]) => profiles.get(roomKey(id))?.picture ?? null
  return { c, profiles, sharing, shown }
}

// Two phones close by, linked over Bluetooth.
function link(t: any, a: { sharing: Sharing }, b: { sharing: Sharing }) {
  const conns = noisePair()
  conns.a.on('open', () => a.sharing.links.add(conns.a))
  conns.b.on('open', () => b.sharing.links.add(conns.b))
  t.teardown(() => {
    conns.a.destroy()
    conns.b.destroy()
  })
}

async function until(check: () => boolean): Promise<boolean> {
  for (let i = 0; i < 60 && !check(); i++) await new Promise((resolve) => setTimeout(resolve, 50))
  return check()
}

const quiet = () => new Promise((resolve) => setTimeout(resolve, 400))

test('a room’s secret comes from its name and its key, the same in every version', (t) => {
  t.equal(
    b4a.toString(roomSecret('Home', KEY), 'hex'),
    '973c364244b74f091a5efa0e4615bb8c02d94f4cc5c9843db657806e10112482'
  )
  t.notOk(b4a.equals(roomSecret('home', KEY), roomSecret('Home', KEY)))
  t.notOk(b4a.equals(roomSecret('Home', b4a.alloc(32, 6)), roomSecret('Home', KEY)))
})

test('a picture set for a room reaches the others in it, and nobody else', async (t) => {
  const ana = phone(ANA)
  const boyan = phone(BOYAN)
  // The same name with another key is another room.
  const other = phone(b4a.alloc(32, 3), [CHANGED])
  link(t, ana, boyan)
  link(t, ana, other)

  ana.sharing.setPicture(HOME[0], picture())
  t.deepStrictEqual(ana.shown(), picture(), 'your own at once')
  t.ok(await until(() => boyan.shown() !== null))
  t.deepStrictEqual(boyan.shown(), picture())
  t.equal(
    boyan.profiles.get(roomKey(HOME[0]))!.about,
    ana.sharing.rooms.publicKey,
    'and who set it'
  )

  // Anyone in it can change it, or take it away.
  boyan.sharing.setPicture(HOME[0], picture(9))
  t.ok(await until(() => b4a.equals(ana.shown()!, picture(9))))
  ana.sharing.setPicture(HOME[0], null)
  t.ok(await until(() => boyan.shown() === null))
  await quiet()
  t.equal(other.shown(), null)
})

test('someone who joins later gets it, from whoever has it', async (t) => {
  const ana = phone(ANA)
  ana.sharing.setPicture(HOME[0], picture())
  const boyan = phone(BOYAN)
  link(t, ana, boyan)
  t.ok(await until(() => boyan.shown() !== null))

  const vera = phone(b4a.alloc(32, 3), [])
  link(t, boyan, vera)
  await quiet()
  t.equal(vera.shown(), null)
  vera.sharing.set([HOME])
  t.ok(await until(() => vera.shown() !== null), 'without the one who set it')
})

test('it is there again after a restart, before the radio connects', (t) => {
  const ana = phone(ANA)
  ana.sharing.setPicture(HOME[0], picture())
  const saved = JSON.parse(JSON.stringify(ana.sharing))

  const profiles = new Profiles()
  const again = new Sharing(profiles, ANA, { saved })
  t.ok(again.has(HOME[0]))
  t.deepStrictEqual(profiles.get(roomKey(HOME[0]))!.picture, picture())
  t.throws(() => new Sharing(profiles, ANA, { saved: { ...saved, format: 2 } }), NewerError)
})

test('a new key is a new room, with no picture until someone sets one there', async (t) => {
  const ana = phone(ANA)
  const boyan = phone(BOYAN)
  link(t, ana, boyan)
  ana.sharing.setPicture(HOME[0], picture())
  t.ok(await until(() => boyan.shown() !== null))

  // The radio's first channel is the same conversation whatever it is, so
  // this could be another group's.
  const changed: Room = [HOME[0], roomSecret('Club', NEW), roomGroup(NEW)]
  boyan.sharing.set([changed])
  boyan.sharing.setPicture(HOME[0], picture(9))
  ana.sharing.set([changed])
  t.equal(ana.shown(), null, 'yours stays behind')
  t.ok(await until(() => ana.shown() !== null))
  t.deepStrictEqual(ana.shown(), picture(9))
})

test('a channel that is no longer private keeps no picture, whatever was saved', (t) => {
  const ana = phone(ANA)
  ana.sharing.setPicture(HOME[0], picture())
  // What it shared was lost, and its key changed to a published one since.
  const again = new Sharing(ana.profiles, ANA)
  again.set([])
  t.equal(ana.shown(), null)
  t.throws(() => new Sharing(ana.profiles, ANA, { saved: {} as never }), 'not ones it saved')
})

test('the same room under another conversation keeps its picture; one left does not', (t) => {
  const ana = phone(ANA)
  ana.sharing.setPicture(HOME[0], picture())
  ana.sharing.set([['mesh', HOME[1], HOME[2]]])
  t.deepStrictEqual(ana.shown('mesh'), picture())
  t.equal(ana.shown(), null)
  t.notOk(ana.sharing.has(HOME[0]))

  ana.sharing.set([
    ['mesh', HOME[1], HOME[2]],
    ['radio:private:home:3', HOME[1], HOME[2]]
  ])
  t.ok(ana.sharing.has('mesh'), 'two channels alike are one room')
  t.notOk(ana.sharing.has('radio:private:home:3'))
})

test('only a picture as ekho makes them is shown', (t) => {
  const ana = phone(ANA)
  ana.sharing.rooms.put(HOME[0], 'picture', b4a.from('<svg>'), { shared: true })
  t.equal(ana.shown(), null)
  ana.sharing.setPicture(HOME[0], picture(7, PICTURE + 1))
  t.equal(ana.shown(), null, 'too big')
  ana.sharing.setPicture(HOME[0], jpegOf(8000, 8000))
  t.equal(ana.shown(), null, 'a few bytes that would draw as hundreds of MB')
})

test('a room’s picture goes to linked devices as a person’s does, and stays', (t) => {
  const ana = phone(ANA)
  ana.sharing.setPicture(HOME[0], picture())
  const [entry] = ana.profiles.unfed()
  t.equal(entry.key, roomKey(HOME[0]))

  const mac = new Profiles()
  t.ok(mac.mirror(entry.key, entry.profile))
  mac.keep(new Set())
  t.deepStrictEqual(mac.get(roomKey(HOME[0]))!.picture, picture())
})

test('becoming a linked device, the pictures are the phone’s', (t) => {
  const ana = phone(ANA)
  ana.sharing.setPicture(HOME[0], picture())
  const [{ key, profile }] = ana.profiles.unfed()

  // It had the same one, then lost the channel.
  const mac = phone(BOYAN)
  mac.profiles.mirror(key, profile)
  mac.sharing.set([])
  t.equal(mac.shown(), null)
  mac.sharing.set([HOME])
  mac.sharing.setPicture(HOME[0], picture(9))
  mac.sharing.close()
  t.equal(mac.shown(), null)
  t.notOk(mac.sharing.has(HOME[0]))
  t.ok(mac.profiles.mirror(key, profile), 'however old it is')
  t.deepStrictEqual(mac.shown(), picture())
})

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

function screen(t: any) {
  const messenger = new Messenger({ mesh: true })
  messenger.setRadioChannels([
    { index: 0, name: '', role: 1, private: false },
    { index: 1, name: 'Home', role: 2, private: true }
  ])
  const ui = new Ui(
    messenger,
    {
      async pickPicture() {
        return jpegOf(640, 480)
      },
      async cropPicture() {
        return GREY
      }
    } as never,
    { compact: true }
  )
  const dir = path.join(os.tmpdir(), 'ekho-rooms-' + Math.random().toString(16).slice(2))
  const profiling = new Profiling(messenger, { dir })
  ui.setProfiles(profiling)
  const window = new Window(380, 800)
  window.content(ui.root)
  window.show()
  t.teardown(() => window.hide())
  return { messenger, ui, profiling }
}

// The link or button with these words, tapped, and what it starts let run.
async function press(ui: any, words: string): Promise<void> {
  const find = (node: any, tapped: any = null): any => {
    if (node.text === words) return tapped
    const over = node.listenerCount?.('pointerdown') > 0 ? node : tapped
    for (const child of node.children ?? []) {
      const found = find(child, over)
      if (found !== null) return found
    }
    return null
  }
  const node = find(ui.root)
  if (node === null) throw new Error('Not on the screen: ' + words)
  node.emit('pointerdown', { x: 2, y: 2 })
  node.emit('pointerup', { x: 2, y: 2 })
  await new Promise((resolve) => setTimeout(resolve, 50))
  ui.render()
}

// A picture picked, once it's there to cut.
async function addPicture(ui: any): Promise<void> {
  if (!ui._contact._editing) await press(ui, 'Edit')
  await press(ui, 'Add picture')
  await until(() => ui._contact.pick.cropping)
  ui.render()
}

test('a room’s picture is set in its details, shown there and in chats', async (t) => {
  const { messenger, ui, profiling } = screen(t)
  const sharing = new Sharing(profiling.profiles, ANA)
  ui.sharing = sharing
  const id = messenger.roomId(1)!
  sharing.set([[id, HOME[1], HOME[2]]])
  const home = messenger.contacts.get(id)!
  // In chats already, with its signal, before a picture is set.
  const lena = messenger.addContact({ name: 'Lena', nostr: 'c'.repeat(64), saved: true })
  ui.show('chats')
  ui.render()
  t.deepStrictEqual(pictures(ui.root), [])

  ui.select(home)
  ui.open('contact')
  ui.render()
  await addPicture(ui)
  t.ok(texts(ui.root).includes('Drag to choose what shows'))
  t.ok(texts(ui.root).includes('everyone in Home who uses ekho will see it'))
  // Back while choosing stays in its details.
  t.ok(ui.goBack())
  ui.render()
  t.equal(ui.page, 'contact')
  t.equal(profiling.room(home), null)

  await addPicture(ui)
  await press(ui, 'Use this')
  t.deepStrictEqual(sharing.rooms.get(id, 'picture', { shared: true })!.data, GREY)
  t.deepStrictEqual(pictures((ui as any)._contact.root), [profiling.room(home)])
  t.ok(texts(ui.root).some((s) => s.startsWith('Picture set by you')))
  ui.show('chats')
  ui.render()
  t.ok(pictures(ui.root).includes(profiling.room(home)!), 'and in chats')
  profiling.profiles.accept('c'.repeat(64), {
    v: Date.now(),
    name: 'Lena',
    about: '',
    picture: GREY
  })
  ui.render()
  t.ok(pictures(ui.root).includes(profiling.picture(lena)!), 'as someone’s who sent theirs since')

  ui.select(home)
  ui.open('contact')
  ui.render()
  await press(ui, 'Edit')
  await press(ui, 'Remove')
  t.equal(profiling.room(home), null)
  t.ok(texts(ui.root).includes('Add picture'))
})

test('a room says who set its picture, by name only for someone you saved', (t) => {
  const { messenger, ui, profiling } = screen(t)
  const home = messenger.contacts.get(messenger.roomId(1)!)!
  const boyan = 'b'.repeat(64)
  profiling.profiles.room(roomKey(home.id), picture(), boyan, Date.now())
  ui.select(home)
  ui.open('contact')
  ui.render()
  // Its picture is among what can be changed.
  ;(ui as any)._contact._edit()
  const by = () => texts(ui.root).find((s) => s.startsWith('Picture set by'))
  t.ok(by()!.includes('someone in this channel'))
  // Not by the name on their card, which could be a saved contact's.
  const sharing = new Sharing(profiling.profiles, ANA)
  sharing.set([[home.id, HOME[1], HOME[2]]])
  const cards = new Rooms(BOYAN)
  cards.follow('home', HOME[1])
  cards.put('home', 'card', encode({ v: 1, name: 'Boyan', about: '', picture: null }))
  for (const e of cards.events('home')) sharing.rooms.take(e)
  profiling.profiles.room(roomKey(home.id), picture(9), cards.publicKey, Date.now())
  ui.sharing = sharing
  ui.render()
  t.ok(by()!.includes('someone in this channel'))
  ui.sharing = null
  profiling.profiles.room(roomKey(home.id), picture(), boyan, Date.now())
  ui.render()
  // On a linked device, set on the phone: you.
  messenger.phone = boyan
  ui.render()
  t.ok(by()!.includes('set by you'))
  messenger.phone = null
  ui.render()
  // A linked device shows it, and leaves setting it to the phone.
  t.notOk(texts(ui.root).includes('Change picture'))

  messenger.addContact({ name: 'Boyan', nostr: boyan, saved: true })
  ui.render()
  t.ok(by()!.includes('Boyan'))
})

test('a channel anyone can read has no picture to share', (t) => {
  const { messenger, ui, profiling } = screen(t)
  ui.sharing = new Sharing(profiling.profiles, ANA)
  ui.sharing.set([[messenger.roomId(1)!, HOME[1], HOME[2]]])
  ui.select(messenger.contacts.get(messenger.roomId(0)!)!)
  ui.open('contact')
  ;(ui as any)._contact._edit()
  t.notOk(texts(ui.root).includes('Add picture'))
})

test('a channel lost while its picture is being cut says so', async (t) => {
  const { messenger, ui, profiling } = screen(t)
  const sharing = new Sharing(profiling.profiles, ANA)
  ui.sharing = sharing
  const id = messenger.roomId(1)!
  sharing.set([[id, HOME[1], HOME[2]]])
  ui.select(messenger.contacts.get(id)!)
  ui.open('contact')
  ui.render()
  await addPicture(ui)
  sharing.set([])
  await press(ui, 'Use this')
  t.ok(texts(ui.root).includes("This channel isn't a private one on your radio now"))
})

test('with paths off, it says who a picture still reaches', (t) => {
  const { messenger, ui, profiling } = screen(t)
  ui.sharing = new Sharing(profiling.profiles, ANA)
  ui.sharing.set([[messenger.roomId(1)!, HOME[1], HOME[2]]])
  ui.select(messenger.contacts.get(messenger.roomId(1)!)!)
  ui.open('contact')
  ;(ui as any)._contact._edit()
  const says = (words: string) => {
    ui.render()
    return texts(ui.root).some((s) => s.includes(words))
  }
  Object.assign(ui.setup, { nostr: true, bluetooth: true })
  t.notOk(says('is off'))
  ui.setup.nostr = false
  t.ok(says('people you saved, close by over bluetooth'))
  ui.setup.bluetooth = false
  t.ok(says('turn on nostr or bluetooth'))
})

test('everyone in a room sees your name and picture, and not your line', async (t) => {
  const ana = phone(ANA)
  const boyan = phone(BOYAN)
  const other = phone(b4a.alloc(32, 3), [CHANGED])
  link(t, ana, boyan)
  link(t, ana, other)
  await quiet()
  t.deepStrictEqual(boyan.sharing.members(HOME[0]), [], 'nothing to show without a profile')

  ana.profiles.set({ ...WHO, picture: picture() })
  t.ok(await until(() => boyan.sharing.members(HOME[0]).length === 1))
  const [seen] = boyan.sharing.members(HOME[0])
  t.equal(seen.name, 'Ana')
  t.equal(seen.key, ana.sharing.rooms.publicKey)
  t.deepStrictEqual(seen.picture, picture())
  const sent = boyan.sharing.rooms.get(HOME[0], 'card', { author: seen.key })!.data
  t.notOk(b4a.toString(sent).includes('hills'))
  t.deepStrictEqual(ana.sharing.members(HOME[0]), [], 'you are not among the others')
  t.deepStrictEqual(boyan.sharing.member(seen.key), { member: seen, id: HOME[0] })
  t.equal(boyan.sharing.member('e'.repeat(64)), null)

  ana.profiles.set({ ...WHO, name: 'Ani' })
  t.ok(await until(() => boyan.sharing.members(HOME[0])[0].name === 'Ani'))
  t.deepStrictEqual(other.sharing.members(HOME[0]), [])
})

test('turned off for a room, your card is taken away there, and stays off', async (t) => {
  const ana = phone(ANA)
  const boyan = phone(BOYAN)
  link(t, ana, boyan)
  ana.profiles.set(WHO)
  t.ok(await until(() => boyan.sharing.members(HOME[0]).length === 1))
  ana.sharing.show(HOME[0], false)
  t.ok(await until(() => boyan.sharing.members(HOME[0]).length === 0))
  ana.profiles.set({ ...WHO, name: 'Ani' })

  // After a restart, with a new key, and as another conversation.
  const profiles = new Profiles()
  const again = new Sharing(profiles, ANA, { saved: JSON.parse(JSON.stringify(ana.sharing)) })
  const card = (id: string) => again.rooms.get(id, 'card')?.data.byteLength ?? 0
  profiles.set(WHO)
  t.equal(card(HOME[0]), 0)
  again.set([CHANGED])
  t.equal(card(HOME[0]), 0)
  again.set([])
  again.set([['radio:private:base', roomSecret('Base', NEW), roomGroup(NEW)]])
  t.equal(card('radio:private:base'), 0, 'the same people under a new name')
  again.set([['mesh', CHANGED[1], CHANGED[2]]])
  t.equal(card('mesh'), 0)
  again.show('mesh', true)
  t.ok(card('mesh') > 0)
})

test('a card is put again now and then, and one that stops being is gone', async (t) => {
  const ana = phone(ANA)
  const boyan = phone(BOYAN)
  ana.profiles.set(WHO)
  const at = () => ana.sharing.rooms.get(HOME[0], 'card')!.at
  const first = at()
  const give = () => {
    for (const e of ana.sharing.rooms.events(HOME[0])) boyan.sharing.rooms.take(e)
  }
  give()
  ana.c.tick(6 * DAY)
  ana.sharing.refresh()
  t.equal(at(), first)
  ana.c.tick(2 * DAY)
  ana.sharing.refresh()
  t.ok(at() > first)

  boyan.c.tick(59 * DAY)
  t.equal(boyan.sharing.members(HOME[0]).length, 1)
  boyan.c.tick(2 * DAY)
  t.deepStrictEqual(boyan.sharing.members(HOME[0]), [])
  ana.c.tick(53 * DAY)
  ana.sharing.refresh()
  give()
  t.equal(boyan.sharing.members(HOME[0]).length, 1, 'back once they put it again')
})

test('someone left behind by a new key is no longer in the room', (t) => {
  const ana = phone(ANA)
  const eve = phone(BOYAN)
  eve.profiles.set({ ...WHO, name: 'Eve' })
  for (const e of eve.sharing.rooms.events(HOME[0])) ana.sharing.rooms.take(e)
  const key = eve.sharing.rooms.publicKey
  t.equal(ana.sharing.member(key)?.member.name, 'Eve')
  const messenger = new Messenger()
  messenger.roommate = (from) => {
    const found = ana.sharing.member(from)
    return found === null ? null : { name: found.member.name, room: 'Home' }
  }
  ana.sharing.on('left', (keys: string[]) => messenger.leftRooms(keys))
  const chat = messenger.addRoommate(key)!
  t.equal(chat.room, 'Home')
  // Saving them doesn't keep them known by the channel.
  chat.saved = true
  // The same people under another name are all still there.
  ana.sharing.set([['radio:private:base', HOME[1], HOME[2]]])
  t.equal(chat.room, 'Home')
  ana.sharing.set([HOME])
  ana.sharing.set([CHANGED])
  t.equal(chat.room, null)
  t.deepStrictEqual(ana.sharing.members(HOME[0]), [])
  t.equal(ana.sharing.member(key), null)
})

test('a card that breaks a limit, or in another slot, is not shown', (t) => {
  const ana = phone(ANA)
  const eve = new Rooms(b4a.alloc(32, 9))
  eve.follow('home', HOME[1])
  const give = () => eve.events('home').map((e) => ana.sharing.rooms.take(e))
  eve.put('home', 'card', b4a.from('not a card'))
  eve.put('home', 'junk', b4a.alloc(100))
  t.deepStrictEqual(give(), [true, false])
  t.deepStrictEqual(ana.sharing.members(HOME[0]), [])
  eve.put('home', 'card', encode({ v: 1, name: 'A\u202eb', about: '', picture: null }))
  give()
  t.deepStrictEqual(ana.sharing.members(HOME[0]), [])
  eve.put('home', 'card', encode({ v: 1, name: 'Eve', about: '', picture: null }))
  give()
  t.equal(ana.sharing.members(HOME[0])[0].name, 'Eve')
})

test('people in a private room are listed in its details, a tap from a chat', async (t) => {
  const { messenger, ui, profiling } = screen(t)
  const sharing = new Sharing(profiling.profiles, ANA)
  ui.sharing = sharing
  const id = messenger.roomId(1)!
  sharing.set([[id, HOME[1], HOME[2]]])
  messenger.roommate = (key) => {
    const found = sharing.member(key)
    return found === null ? null : { name: found.member.name, room: 'Home' }
  }
  const boyan = new Rooms(BOYAN)
  boyan.follow('home', HOME[1])
  boyan.put('home', 'card', encode({ v: 1, name: 'Boyan', about: '', picture: GREY }))

  const home = messenger.contacts.get(id)!
  ui.select(home)
  ui.open('contact')
  ui.render()
  t.ok(texts(ui.root).some((s) => s.includes('on ekho in this channel · nobody yet')))
  t.ok(texts(ui.root).includes('Add your name and picture'))
  profiling.profiles.set(WHO)
  for (const e of boyan.events('home')) sharing.rooms.take(e)
  ui.render()
  t.ok(texts(ui.root).includes('Show my name and picture here'))
  t.equal(pictures((ui as any)._contact.root).length, 1)
  await press(ui, 'Show my name and picture here')
  t.notOk(sharing.shows(id))
  t.equal(sharing.rooms.get(id, 'card')!.data.byteLength, 0)

  await press(ui, 'Boyan')
  t.equal(ui.page, 'thread')
  const them = ui.selected!
  t.deepStrictEqual(them.nostr, [boyan.publicKey])
  t.notOk(them.saved)
  t.ok(ui.picture(them) !== null, 'with their picture')
  ui.open('contact')
  ui.render()
  t.ok(texts(ui.root).some((s) => s.includes('in Home with you')))
})

test('someone in a private room with you writes as anyone you know does', (t) => {
  const messenger = new Messenger()
  const nostr = Object.assign(new EventEmitter(), { name: 'nostr', known: (_: string) => false })
  messenger.addPaths({ nostr: nostr as never, ntfy: null, geo: null })
  const [boyan, eve] = ['b'.repeat(64), 'e'.repeat(64)]
  const rooms = new Map([[boyan, { name: 'Boyan', room: 'Home' }]])
  messenger.roommate = (key) => rooms.get(key) ?? null
  const write = (from: string) =>
    nostr.emit('message', { via: 'nostr', from, text: 'hi', proof: { key: from, by: 'key' } })

  t.deepStrictEqual([nostr.known(boyan), nostr.known(eve)], [true, false])
  write(boyan)
  write(eve)
  t.equal(messenger.contacts.byNostr(boyan)!.name, 'Boyan')
  t.deepStrictEqual(messenger.requests(), [messenger.contacts.byNostr(eve)])
  // Turned their card off since: still who they were.
  rooms.clear()
  write(boyan)
  t.equal(messenger.requests().length, 1)

  // Any name can be on a card, a saved contact's too.
  messenger.addContact({ name: 'Lena', saved: true })
  rooms.set('d'.repeat(64), { name: 'Lena', room: 'Home' })
  t.equal(messenger.addRoommate('d'.repeat(64))!.name, 'Lena (Home)')
  t.equal(messenger.addRoommate('c'.repeat(64)), null)
})

test('someone from a private room can be muted, and floods of them are strangers', (t) => {
  const c = clock(Date.now())
  const messenger = new Messenger({ now: c.now })
  const nostr = Object.assign(new EventEmitter(), { name: 'nostr', known: (_: string) => false })
  messenger.addPaths({ nostr: nostr as never, ntfy: null, geo: null })
  messenger.roommate = () => ({ name: 'Mira', room: 'Home' })
  const key = (i: number) => i.toString(16).padStart(64, '0')
  const write = (i: number) => {
    const from = key(i)
    nostr.emit('message', { via: 'nostr', from, text: 'hi', proof: { key: from, by: 'key' } })
  }
  write(1)
  messenger.muteRoommate(messenger.contacts.byNostr(key(1))!)
  write(1)
  t.equal(messenger.contacts.byNostr(key(1)), null)
  t.deepStrictEqual(
    messenger.muted().map((s) => s.name),
    ['Mira']
  )
  messenger.unmute('nostr:' + key(1))
  write(1)
  t.ok(messenger.contacts.byNostr(key(1)) !== null)

  for (let i = 2; i < 20; i++) write(i)
  t.notOk(nostr.known(key(30)))
  t.ok(nostr.known(key(2)), 'those already in go on')
  t.equal(messenger.requests().length, 12)
  c.tick(61 * 60_000)
  t.ok(nostr.known(key(30)))
})

test('showing yourself again holds for every channel with the same people', (t) => {
  const { sharing } = phone(ANA)
  const base: Room = ['radio:private:base', roomSecret('Base', KEY), roomGroup(KEY)]
  sharing.set([HOME, base])
  sharing.show(HOME[0], false)
  t.notOk(sharing.shows(base[0]))
  sharing.show(HOME[0], true)
  sharing.set([HOME, base])
  t.ok(sharing.shows(HOME[0]) && sharing.shows(base[0]))

  // Hidden under one name, shown under the next, and back.
  sharing.set([HOME])
  sharing.show(HOME[0], false)
  sharing.set([base])
  t.notOk(sharing.shows(base[0]))
  sharing.show(base[0], true)
  sharing.set([HOME])
  t.ok(sharing.shows(HOME[0]))
})
