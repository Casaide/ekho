import tap from 'bare-tap'
import EventEmitter from 'bare-events'
import native from 'bare-native'
import Irc from '../lib/irc.ts'
import Messenger from '../lib/messenger.ts'
import Notes, { LONGEST, backedUp, length } from '../lib/notes.ts'
import { fresh } from '../lib/setup.ts'
import Ui from '../lib/ui/index.ts'
import { invite, newChannel } from '../lib/channel-link.ts'
import first from './notes-saved.ts'
import { FakeStream, clock, press, settle, texts } from './helpers.ts'

const { test } = tap
const { Window } = native

const URL = 'wss://relay.example.test'
const OTHER = 'wss://other.example.test'

// A relay that keeps the newest under each name, and its socket.
class Relay extends EventEmitter {
  events: any[]
  sockets: Set<any>
  refuse: string | null

  constructor() {
    super()
    this.events = []
    this.sockets = new Set()
    this.refuse = null
  }

  connect(): any {
    const socket = new EventEmitter() as any
    const say = (frame: unknown) =>
      queueMicrotask(() => {
        if (this.sockets.has(socket)) socket.emit('data', JSON.stringify(frame))
      })
    this.sockets.add(socket)
    socket.write = (data: string) => {
      const [type, a, b] = JSON.parse(data)
      if (type === 'REQ') {
        for (const event of this.events) {
          if (b.authors.includes(event.pubkey) && event.created_at >= (b.since ?? 0)) {
            say(['EVENT', a, event])
          }
        }
        say(['EOSE', a])
      }
      if (type === 'EVENT' && this.refuse !== null) say(['OK', a.id, false, this.refuse])
      else if (type === 'EVENT') {
        const name = (e: any) => e.pubkey + e.tags[0][1]
        this.events = this.events.filter((e) => name(e) !== name(a))
        this.events.push(a)
        say(['OK', a.id, true, ''])
      }
    }
    socket.close = () => {
      this.sockets.delete(socket)
      socket.emit('close')
    }
    return socket
  }
}

const again = (notes: Notes, now: () => number) =>
  new Notes({ now, saved: JSON.parse(JSON.stringify(notes)) })
const said = (notes: Notes) => notes.list().map((note) => note.text)

test('notes: written, changed, taken away and put back, and there after a restart', (t) => {
  const c = clock(Date.now())
  const notes = new Notes({ now: c.now })
  let changes = 0
  notes.on('change', () => changes++)
  const stove = notes.add('open the damper')
  c.tick(5000)
  const aerial = notes.add('868 MHz\n5 dBi')
  t.deepStrictEqual(said(notes), ['open the damper', '868 MHz\n5 dBi'])
  t.equal(changes, 2)

  c.tick(5000)
  notes.edit(stove.id, 'open the damper first')
  t.deepStrictEqual(said(notes), ['open the damper first', '868 MHz\n5 dBi'], 'it keeps its place')
  t.equal(notes.get(stove.id)!.edited, c.now())
  t.equal(notes.get(aerial.id)!.edited, null)

  const gone = notes.remove(aerial.id)
  t.deepStrictEqual(said(again(notes, c.now)), ['open the damper first'])
  notes.putBack(gone)
  t.deepStrictEqual(said(again(notes, c.now)), ['open the damper first', '868 MHz\n5 dBi'])
})

test('notes: what was deleted is gone from what is saved', (t) => {
  const notes = new Notes()
  const { id } = notes.add('a')
  const size = JSON.stringify(notes).length
  notes.edit(id, 'x'.repeat(LONGEST))
  t.ok(JSON.stringify(notes).length > size + LONGEST, 'the longest fits')
  notes.remove(id)
  t.ok(JSON.stringify(notes).length <= size)
})

test('notes: found by every word, whatever the case', (t) => {
  const notes = new Notes()
  notes.add('Hut stove: open the damper')
  notes.add('Hut wifi is on the fridge')
  const found = (words: string) => notes.find(words).map((note) => note.text)
  t.equal(found('hut').length, 2)
  t.deepStrictEqual(found('DAMPER hut'), ['Hut stove: open the damper'])
  t.deepStrictEqual(found('hut boat'), [])
})

test('notes: copied to the relay picked, and to no other', async (t) => {
  const c = clock(Date.now())
  const notes = new Notes({ now: c.now })
  notes.add('before')
  t.equal(notes.waiting, 0, 'nothing waits for a relay that is not there')
  const relay = new Relay()
  const other = new Relay()
  notes.attach(OTHER, other.connect())
  notes.setRelay(URL)
  t.equal(notes.waiting, 1)
  notes.attach(OTHER, other.connect())
  const socket = relay.connect()
  notes.attach(URL, socket)
  notes.add('after')
  await settle()
  await settle()
  t.equal(relay.events.length, 2)
  t.equal(notes.waiting, 0)
  t.equal(other.events.length, 0)
  t.notOk(/before|after/.test(JSON.stringify(relay.events)), 'sealed')

  socket.close()
  notes.detach(URL)
  notes.add('offline')
  t.equal(notes.waiting, 1)
  const later = again(notes, c.now)
  t.equal(later.waiting, 1, 'known after a restart, with no connection')
  later.attach(URL, relay.connect())
  await settle()
  await settle()
  t.equal(later.waiting, 0)

  later.setRelay(null)
  later.add('not for it')
  await settle()
  t.equal(relay.events.length, 3)
  t.equal(later.waiting, 0)
})

test('notes: a backup is enough, however old, to have them all back from the relay', async (t) => {
  const c = clock(Date.now())
  const notes = new Notes({ now: c.now })
  notes.setRelay(URL)
  const first = notes.add('first')
  const backup = JSON.parse(JSON.stringify(backedUp(notes.toJSON())))
  t.notOk(notes.backed, 'not until it is made')
  notes.setBacked(URL)

  const relay = new Relay()
  notes.attach(URL, relay.connect())
  c.tick(90 * 24 * 60 * 60 * 1000)
  notes.edit(first.id, 'first, changed')
  const gone = notes.add('gone')
  for (let i = 0; i < 30; i++) notes.add('note ' + i)
  notes.remove(gone.id)
  for (let i = 0; i < 40 && notes.waiting > 0; i++) await settle()

  const restored = new Notes({ now: c.now, saved: backup })
  t.ok(restored.backed)
  t.deepStrictEqual(said(restored), ['first'])
  restored.attach(URL, relay.connect())
  for (let i = 0; i < 20 && restored.list().length < 31; i++) await settle()
  t.deepStrictEqual(said(restored).sort(), said(notes).sort())
})

test('notes: those the first ekho to have them saved open, and change in place', async (t) => {
  const c = clock(Date.parse('2026-01-06T09:00:00Z'))
  const notes = new Notes({ now: c.now, saved: first as never })
  t.deepStrictEqual(said(notes), [
    'Hut stove: open the damper first',
    'Antenna is 868 MHz\n5 dBi 📡'
  ])
  const [stove, antenna] = notes.list()
  t.equal(stove.edited! - stove.at, 180_000)
  const names = () =>
    notes
      .toJSON()
      .rooms.notes.map((e) => e.pubkey + e.tags[0][1])
      .sort()
  const before = names()
  notes.edit(stove.id, 'changed')
  notes.remove(antenna.id)
  t.deepStrictEqual(names(), before, 'under the same names, on a relay too')
})

test('notes: a start with the clock behind undoes nothing on the relay', async (t) => {
  const c = clock(Date.now())
  const notes = new Notes({ now: c.now })
  notes.setRelay(URL)
  const stove = notes.add('v1')
  const loft = notes.add('to delete')
  const relay = new Relay()
  const socket = relay.connect()
  notes.attach(URL, socket)
  for (let i = 0; i < 10 && notes.waiting > 0; i++) await settle()
  socket.close()
  notes.detach(URL)
  c.tick(60_000)
  notes.edit(stove.id, 'v2')
  notes.remove(loft.id)

  const behind = clock(c.now() - 2 * 24 * 60 * 60 * 1000)
  const late = again(again(notes, behind.now), c.now)
  late.attach(URL, relay.connect())
  for (let i = 0; i < 10 && late.waiting > 0; i++) await settle()
  t.deepStrictEqual(said(late), ['v2'])
  t.equal(late.waiting, 0)
})

test('notes: what a newer ekho saved beside them is kept', (t) => {
  const notes = new Notes()
  const { id } = notes.add('a')
  const saved = JSON.parse(JSON.stringify(notes))
  const newer = new Notes({ saved: { ...saved, vault: { public: 'aa' } } as never })
  newer.putBack({ ...newer.get(id)!, from: 'Lena' })
  const older = again(newer, Date.now)
  older.edit(id, 'b')
  t.equal(older.get(id)!.from, 'Lena')
  older.putBack(older.remove(id))
  const last = again(older, Date.now)
  t.equal(last.get(id)!.from, 'Lena')
  t.equal((last.toJSON() as any).vault.public, 'aa')
})

test('notes: a newer file is left for the ekho that wrote it, a wrong one refused', (t) => {
  t.throws(() => new Notes({ saved: { format: 2 } as never }), /newer/)
  t.throws(() => new Notes({ saved: { format: 1, secret: 'ab' } as never }))
  t.throws(() => new Notes({ saved: [] as never }))
})

function screen(t: any, relays: string[] = []) {
  const messenger = new Messenger()
  const notes = new Notes()
  const opened: string[] = []
  const actions = {
    openUrl: (url: string) => opened.push(url),
    copyNotes: (url: string | null) => notes.setRelay(url)
  }
  const setup = { ...fresh(), relays }
  const ui = new Ui(messenger, actions as never, { compact: true, setup, look: 'calm' })
  const window = new Window(380, 800)
  window.content(ui.root)
  window.show()
  t.teardown(() => window.hide())
  return { messenger, notes, ui, opened }
}

function type(ui: Ui, words: string): void {
  ui._notes._input.value = words
  ui._notes._input.emit('change', words)
}

const shown = (ui: Ui) => texts(ui.root).join('\n')

test('notes: the way in shows once they load, and never on a linked device', (t) => {
  const { ui, notes } = screen(t)
  const display = () => ui._chats._notes.style.display
  ui.render()
  t.equal(display(), 'none')
  ui.setNotes(notes)
  ui.render()
  t.equal(display(), 'flex')
  ui.showNotes()
  t.equal(ui.page, 'notes')
  ui.setLinking({ ...ui.linking, role: 'linked' })
  ui.render()
  t.equal(ui.page, 'chats', 'linked while they are open')
  t.equal(display(), 'none')
})

test('notes: written, changed, deleted and put back on the screen', async (t) => {
  const { ui, notes } = screen(t)
  ui.setNotes(notes)
  ui.showNotes()
  t.ok(/nobody else sees it/i.test(shown(ui)))
  type(ui, '  Ask Lena about the solar controller \n')
  await press(ui, 'Save')
  t.deepStrictEqual(said(notes), ['Ask Lena about the solar controller'])
  t.equal(ui._notes._input.value, '')
  t.notOk(/nobody else sees it/i.test(shown(ui)))
  await press(ui, 'Save')
  t.equal(notes.list().length, 1, 'nothing typed, nothing saved')

  ui._notes._open = notes.list()[0].id
  ui.render()
  await press(ui, 'Edit')
  t.equal(ui._notes._input.value, 'Ask Lena about the solar controller')
  type(ui, 'Ask Lena')
  await press(ui, 'Save')
  t.deepStrictEqual(said(notes), ['Ask Lena'])
  t.ok(/edited/i.test(shown(ui)))

  ui._notes._open = notes.list()[0].id
  ui.render()
  await press(ui, 'Delete')
  t.deepStrictEqual(said(notes), [])
  await press(ui, 'Undo')
  t.deepStrictEqual(said(notes), ['Ask Lena'])
})

test('notes: back closes what is open on them first, and what is typed stays', (t) => {
  const { ui, notes } = screen(t)
  ui.setNotes(notes)
  const { id } = notes.add('one')
  ui.showNotes()
  ui._notes._open = id
  ui.goBack()
  t.equal(ui.page, 'notes')
  type(ui, 'half a')
  ui.goBack()
  t.equal(ui.page, 'chats')
  ui.showNotes()
  t.equal(ui._notes._input.value, 'half a')
  ui.setLook('signal')
  t.equal(ui._notes._input.value, 'half a', 'and through another look')
  t.ok(shown(ui).includes('SAVE'))
})

test('notes: too long for one is said, and not saved', (t) => {
  const { ui, notes } = screen(t)
  ui.setNotes(notes)
  ui.showNotes()
  type(ui, 'x'.repeat(LONGEST + 1))
  t.ok(/too long for one note/i.test(shown(ui)))
  ui._notes.save()
  t.equal(notes.list().length, 0)
  t.equal(ui._notes._input.value.length, LONGEST + 1)
})

test('notes: many are shown some at a time, and search looks through all', async (t) => {
  const { ui, notes } = screen(t)
  ui.setNotes(notes)
  notes.add('the oldest one')
  for (let i = 0; i < 60; i++) notes.add('note number ' + i)
  ui.showNotes()
  t.notOk(shown(ui).includes('the oldest one'))
  await press(ui, 'Show earlier')
  t.ok(shown(ui).includes('the oldest one'))
  ui._notes.search(true)
  ui._notes._find.value = 'oldest'
  ui._notes._find.emit('change', 'oldest')
  t.ok(shown(ui).includes('the oldest one'))
  t.notOk(shown(ui).includes('note number 5'))
})

test('notes: a relay is offered once there is a backup, and only your own', async (t) => {
  const { ui, notes } = screen(t, ['wss://nos.lol', URL])
  ui.setNotes(notes)
  ui.backups = { on() {}, cancel() {}, shown: '' } as never
  ui.showNotes()
  t.ok(shown(ui).includes('Only on this device'))
  ui.open('notes-info')
  t.ok(/make a backup first/i.test(shown(ui)))
  t.notOk(shown(ui).includes('relay.example.test'))
  notes.setBacked(null)
  ui.render()
  t.ok(shown(ui).includes('relay.example.test'))
  t.notOk(shown(ui).includes('nos.lol'))
  notes.add('one')
  ui._notes.render()
  await press(ui, 'relay.example.test')
  t.equal(notes.relay, URL)
  ui.back()
  t.ok(shown(ui).includes('Copying to your relay'), 'not copied until it is')
})

test('notes: words shared from another app go in the box', (t) => {
  const { ui, notes } = screen(t)
  ui.setNotes(notes)
  ui.receive({ text: 'from a page', cut: false, files: [], left: 0 } as never)
  t.equal(ui.page, 'share')
  ui.shareToNotes()
  t.equal(ui.page, 'notes')
  t.equal(ui._notes._input.value, 'from a page')
  t.equal(notes.list().length, 0, 'saved only with a tap')
})

test('notes: a backup from before the relay asks for it, and brings them back', async (t) => {
  const { ui, notes } = screen(t, [URL])
  ui.setNotes(notes)
  ui.backups = { on() {}, cancel() {}, shown: '' } as never
  notes.add('first')
  const backup = JSON.parse(JSON.stringify(backedUp(notes.toJSON())))
  notes.setBacked(null)
  notes.setRelay(URL)
  ui.open('notes-info')
  t.ok(/make a new one, so it knows where/i.test(shown(ui)), 'a new one is suggested')
  const relay = new Relay()
  notes.attach(URL, relay.connect())
  notes.add('second')
  for (let i = 0; i < 20 && notes.waiting > 0; i++) await settle()

  const phone = screen(t, [URL])
  const restored = new Notes({ saved: backup })
  phone.ui.setNotes(restored)
  phone.ui.showNotes()
  t.ok(/copied to a relay before/i.test(texts(phone.ui._notes._list).at(-3)!), 'last, as it opens')
  t.ok(/copied to a relay before/i.test(shown(phone.ui)))
  restored.setRelay(URL)
  restored.attach(URL, relay.connect())
  for (let i = 0; i < 20 && restored.list().length < 2; i++) await settle()
  t.deepStrictEqual(said(restored), ['first', 'second'])
  phone.ui.render()
  t.notOk(/copied to a relay before/i.test(shown(phone.ui)))

  const never = new Notes({ saved: backup })
  never.settle()
  t.notOk(again(never, Date.now).astray, 'asked once')
})

test('notes: a relay that takes none is said, with its reason', async (t) => {
  const { ui, notes } = screen(t, [URL])
  ui.setNotes(notes)
  notes.setBacked(null)
  notes.setRelay(URL)
  notes.add('one')
  const relay = new Relay()
  relay.refuse = 'blocked: not on the list'
  notes.attach(URL, relay.connect())
  for (let i = 0; i < 20 && notes.refusal === null; i++) await settle()
  ui.showNotes()
  ui.render()
  t.ok(/your relay won't take them/i.test(shown(ui)))
  ui.open('notes-info')
  t.ok(shown(ui).includes('not on the list'))
})

test('notes: a new one half written waits while another is changed', (t) => {
  const { ui, notes } = screen(t)
  ui.setNotes(notes)
  const note = notes.add('old')
  ui.showNotes()
  type(ui, 'half a')
  ui._notes._edit(note)
  t.equal(ui._notes._input.value, 'old')
  ui._notes.addWords('from a page')
  t.equal(ui._notes._input.value, 'old', 'shared words are not put in the old one')
  ui.setLook('signal')
  type(ui, 'old, changed')
  ui._notes.save()
  t.deepStrictEqual(said(notes), ['old, changed'])
  t.equal(ui._notes._input.value, 'half a\nfrom a page')
})

test('notes: one of control characters is measured as it is kept', (t) => {
  const notes = new Notes()
  t.ok(length('\u001b'.repeat(LONGEST / 6 + 1)) > LONGEST)
  const words = '\u001b'.repeat(Math.floor(LONGEST / 6))
  t.ok(length(words) <= LONGEST)
  notes.add(words)
  t.deepStrictEqual(said(notes), [words])
})

test('notes: a relay no longer in the settings is named, to add again', (t) => {
  const { ui, notes } = screen(t)
  ui.setNotes(notes)
  notes.setRelay(URL)
  ui.showNotes()
  t.ok(/not copied now: the relay was removed/i.test(shown(ui)))
  ui.open('notes-info')
  t.ok(shown(ui).includes(URL))
  ui.setup.relays = [URL]
  ui.back()
  t.notOk(/not copied now/i.test(shown(ui)), 'back, it goes on')
})

test('notes: a message kept from a chat, once, with whose it was', async (t) => {
  const { ui, messenger, notes } = screen(t)
  const lena = messenger.addContact({ name: 'Lena', nicks: ['lena'] })
  const hut = messenger.addContact({ name: '#hut', nicks: ['#hut'], channel: true })
  ui.setNotes(notes)
  ui.select(lena)
  const stream = new FakeStream()
  messenger.setIrc(new Irc(stream as never, { nick: 'maya' }))
  stream.serve(':irc.example.net 001 maya :Welcome\r\n')
  stream.serve(':lena!u@h PRIVMSG maya :the key is under the pot\r\n')
  stream.serve(':aiko!u@h PRIVMSG #hut :back at 9\r\n')
  const [msg] = messenger.thread(lena)
  ui._thread._toggle(msg)
  await press(ui, 'Keep')
  ui._thread._toggle(msg)
  await press(ui, 'Keep')
  t.equal(notes.list().length, 1, 'once')
  t.deepStrictEqual(
    [notes.list()[0].text, notes.list()[0].from],
    ['the key is under the pot', 'Lena']
  )
  t.ok(/saved to your notes/i.test(shown(ui)))
  ui.select(hut)
  ui.keepMessage(messenger.thread(hut)[0], 'back at 9')
  t.equal(again(notes, Date.now).list()[1].from, 'aiko in #hut')
  notes.edit(notes.list()[0].id, 'under the pot')
  t.equal(notes.list()[0].from, 'Lena', 'kept as it is changed')

  ui.showNotes()
  t.ok(shown(ui).includes('From Lena'))
  ui.setLinking({ ...ui.linking, role: 'linked' })
  ui.select(lena)
  ui._thread._toggle(msg)
  t.notOk(shown(ui).includes('Keep'), 'a linked device has no notes')
})

test('notes: one sent to a chat only gets as far as its message box', async (t) => {
  const { ui, messenger, notes } = screen(t)
  messenger.addContact({ name: 'Lena', nicks: ['lena'] })
  const hut = messenger.addContact({ name: '#hut', nicks: ['#hut'], channel: true })
  messenger.followPlace('u4pru')
  messenger.followTopic('https://ntfy.example.test/hut')
  ui.setNotes(notes)
  const note = notes.add('back at 9\nwith the van')
  ui.showNotes()
  ui._notes._open = note.id
  ui.render()
  await press(ui, 'Share')
  t.equal(ui.page, 'share')
  t.ok(/the irc server can read it/i.test(shown(ui)), 'who can read it there, before it goes')
  t.ok(/everyone in the channel can read it/i.test(shown(ui)))
  t.ok(/anyone following this place can read it/i.test(shown(ui)), 'before it is connected too')
  t.ok(/anyone following this topic can read it/i.test(shown(ui)))
  t.notOk(/only you can read them/i.test(shown(ui)), 'not offered to itself')
  ui.goBack()
  t.equal(ui.page, 'notes')
  t.equal(ui.incoming, null)

  ui._notes._open = note.id
  ui.render()
  await press(ui, 'Share')
  ui.shareWith(hut)
  t.equal(ui.page, 'thread')
  t.equal(ui._thread.drafts().get(hut.id)!.text, 'back at 9 with the van')
  t.equal(messenger.thread(hut).length, 0, 'nothing is sent by itself')
  t.equal(notes.list().length, 1)
})

test('notes: what a kept message says, and what is too long to keep', (t) => {
  const { ui, messenger, notes } = screen(t)
  const hut = messenger.addContact({ name: '#hut', nicks: ['#hut'], channel: true })
  const lena = messenger.addContact({ name: 'Lena', nicks: ['lena77'] })
  messenger.save(lena, true)
  ui.setNotes(notes)
  const stream = new FakeStream()
  messenger.setIrc(new Irc(stream as never, { nick: 'maya' }))
  stream.serve(':irc.example.net 001 maya :Welcome\r\n')
  stream.serve(':lena77!u@h PRIVMSG #hut :back at 9\r\n')
  ui.select(hut)
  const [msg] = messenger.thread(hut)
  ui.keepMessage(msg, msg.text)
  t.equal(notes.list()[0].from, 'Lena in #hut', 'by the name the chat shows')

  ui.keepMessage(msg, '\n'.repeat(LONGEST))
  ui.keepMessage(msg, 'x'.repeat(20_000))
  t.equal(notes.list().length, 1)
  t.ok(/too long for a note/i.test(shown(ui)))
})

test('notes: who could read one is said whole, and a channel key goes nowhere public', async (t) => {
  const { ui, messenger, notes } = screen(t)
  const hut = messenger.addContact({ name: '#hut', nicks: ['#hut'], channel: true })
  hut.places = ['u4pru']
  messenger.addContact({ name: 'irc boris', nicks: ['boris'] })
  const topic = messenger.followTopic('https://ntfy.example.test/hut')
  ui.setNotes(notes)
  const send = async (words: string) => {
    ui._notes._share(notes.add(words))
    await settle()
  }
  await send('back at 9')
  t.ok(/and so can the server\. the gateway passes it on to bitchat/i.test(shown(ui)))
  t.ok(shown(ui).includes('irc boris'))
  ui.shareWith(topic)
  await send('with the van')
  ui.shareWith(topic)
  t.equal(ui._contact._post.value, 'back at 9 with the van', 'after what is half written')

  await send(invite(newChannel('trail crew')))
  t.ok(/it has a private channel in it/i.test(shown(ui)))
  t.notOk(/can't take files/i.test(shown(ui)))
  t.notOk(/the irc server can read it/i.test(shown(ui)))
  ui.setLinking({ ...ui.linking, role: 'linked' })
  ui.render()
  t.notEqual(ui.page, 'share', 'not once it is a linked device')
  t.equal(ui.incoming, null)
})
