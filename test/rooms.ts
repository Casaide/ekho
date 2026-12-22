import tap from 'bare-tap'
import b4a from 'b4a'
import os from 'bare-os'
import path from 'bare-path'
import native from 'bare-native'
import Messenger from '../lib/messenger.ts'
import Profiling from '../lib/profiling.ts'
import Profiles, { NewerError, PICTURE, roomKey } from '../lib/profiles.ts'
import Sharing, { roomSecret } from '../lib/rooms.ts'
import Ui from '../lib/ui/index.ts'
import { clock, noisePair } from './helpers.ts'
import { jpegOf } from './crop.ts'

const { test } = tap
const { Window, Image } = native

const KEY = b4a.alloc(32, 5)
const HOME: [string, Uint8Array] = ['radio:private:home', roomSecret('Home', KEY)]
const ANA = b4a.alloc(32, 1)
const BOYAN = b4a.alloc(32, 2)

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
  const other = phone(b4a.alloc(32, 3), [[HOME[0], roomSecret('Home', b4a.alloc(32, 6))]])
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
  const changed: [string, Uint8Array] = [HOME[0], roomSecret('Club', b4a.alloc(32, 6))]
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
  ana.sharing.set([['mesh', HOME[1]]])
  t.deepStrictEqual(ana.shown('mesh'), picture())
  t.equal(ana.shown(), null)
  t.notOk(ana.sharing.has(HOME[0]))

  ana.sharing.set([
    ['mesh', HOME[1]],
    ['radio:private:home:3', HOME[1]]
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
  const find = (node: any): any => {
    for (const child of node.children ?? []) {
      if (child.text === words) return node
      const found = find(child)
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

test('a room’s picture is set in its details, shown there and in chats', async (t) => {
  const { messenger, ui, profiling } = screen(t)
  const sharing = new Sharing(profiling.profiles, ANA)
  ui.sharing = sharing
  const id = messenger.roomId(1)!
  sharing.set([[id, HOME[1]]])
  const home = messenger.contacts.get(id)!
  // In chats already, with its signal, before a picture is set.
  const lena = messenger.addContact({ name: 'Lena', nostr: 'c'.repeat(64), saved: true })
  ui.show('chats')
  ui.render()
  t.deepStrictEqual(pictures(ui.root), [])

  ui.select(home)
  ui.open('contact')
  ui.render()
  await press(ui, 'add picture')
  t.ok(texts(ui.root).includes('drag to choose what shows'))
  t.ok(texts(ui.root).includes('everyone in Home who uses ekho will see it'))
  // Back while choosing stays in its details.
  t.ok(ui.goBack())
  ui.render()
  t.equal(ui.page, 'contact')
  t.equal(profiling.room(home), null)

  await press(ui, 'add picture')
  await press(ui, 'use this')
  t.deepStrictEqual(sharing.rooms.get(id, 'picture', { shared: true })!.data, GREY)
  t.deepStrictEqual(pictures((ui as any)._contact.root), [profiling.room(home)])
  t.ok(texts(ui.root).some((s) => s.startsWith('picture set by you')))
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
  await press(ui, 'remove')
  t.equal(profiling.room(home), null)
  t.ok(texts(ui.root).includes('add picture'))
})

test('a room says who set its picture, by name only for someone you saved', (t) => {
  const { messenger, ui, profiling } = screen(t)
  const home = messenger.contacts.get(messenger.roomId(1)!)!
  const boyan = 'b'.repeat(64)
  profiling.profiles.room(roomKey(home.id), picture(), boyan, Date.now())
  ui.select(home)
  ui.open('contact')
  ui.render()
  const by = () => texts(ui.root).find((s) => s.startsWith('picture set by'))
  t.ok(by()!.includes('someone in this channel'))
  // A linked device shows it, and leaves setting it to the phone.
  t.notOk(texts(ui.root).includes('change picture'))

  messenger.addContact({ name: 'Boyan', nostr: boyan, saved: true })
  ui.render()
  t.ok(by()!.includes('Boyan'))
})

test('a channel anyone can read has no picture to share', (t) => {
  const { messenger, ui, profiling } = screen(t)
  ui.sharing = new Sharing(profiling.profiles, ANA)
  ui.sharing.set([[messenger.roomId(1)!, HOME[1]]])
  ui.select(messenger.contacts.get(messenger.roomId(0)!)!)
  ui.open('contact')
  ui.render()
  t.notOk(texts(ui.root).includes('add picture'))
})

test('a channel lost while its picture is being cut says so', async (t) => {
  const { messenger, ui, profiling } = screen(t)
  const sharing = new Sharing(profiling.profiles, ANA)
  ui.sharing = sharing
  const id = messenger.roomId(1)!
  sharing.set([[id, HOME[1]]])
  ui.select(messenger.contacts.get(id)!)
  ui.open('contact')
  ui.render()
  await press(ui, 'add picture')
  sharing.set([])
  await press(ui, 'use this')
  t.ok(texts(ui.root).includes("this channel isn't a private one on your radio now"))
})

test('with paths off, it says who a picture still reaches', (t) => {
  const { messenger, ui, profiling } = screen(t)
  ui.sharing = new Sharing(profiling.profiles, ANA)
  ui.sharing.set([[messenger.roomId(1)!, HOME[1]]])
  ui.select(messenger.contacts.get(messenger.roomId(1)!)!)
  ui.open('contact')
  const says = (words: string) => {
    ui.render()
    return texts(ui.root).some((s) => s.includes(words))
  }
  Object.assign(ui.setup, { nostr: true, bluetooth: true })
  t.notOk(says('is off'))
  ui.setup.nostr = false
  t.ok(says('people you saved, close by over bluetooth'))
  ui.setup.bluetooth = false
  t.ok(says('goes out once you turn one on'))
})
