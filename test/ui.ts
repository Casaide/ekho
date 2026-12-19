import tap from 'bare-tap'
import native from 'bare-native'
import Messenger from '../lib/messenger.ts'
import Irc from '../lib/irc.ts'
import Ui from '../lib/ui/index.ts'
import { addPerson } from '../lib/ui/people.ts'
import { press, view } from '../lib/ui/kit.ts'
import showCrash from '../lib/crash.ts'
import { fresh } from '../lib/setup.ts'
import type { Server } from '../lib/setup.ts'
import Link, { FatalError } from '../lib/link.ts'
import EventEmitter from 'bare-events'
import { FakeRadio, FakeStream } from './helpers.ts'

const { test } = tap
const { Window } = native

// Actions that do nothing, with any overridden.
function actions(own = {}) {
  return {
    connectRadio() {},
    disconnectRadio() {},
    connectIrc() {},
    logOutIrc() {},
    setPaths() {},
    setMesh() {},
    finishOnboarding() {},
    toggleChannel() {},
    addRelay() {},
    removeRelay() {},
    followTopic() {},
    unfollowTopic() {},
    openLink() {},
    closeLink() {},
    joinLink() {},
    unlink() {},
    forgetDevice() {},
    openUrl() {},
    ...own
  }
}

// Renders on the real bare-native, which throws on any style a node doesn't
// accept, so this catches layout mistakes before they crash the app.
test('every screen renders: chats, thread, contact info, join, compact', (t) => {
  const messenger = new Messenger({ mesh: true, ircChannel: '#sofia' })
  const ui = new Ui(messenger, actions(), { compact: true })

  const window = new Window(380, 800)
  window.content(ui.root)
  window.show()
  t.teardown(() => window.hide())

  const radio = new FakeRadio()
  messenger.setRadio(radio as never)
  const stream = new FakeStream()
  messenger.setIrc(new Irc(stream as never, { nick: 'dom' }))
  stream.serve(':irc.motaba.net 001 dom :Welcome\r\n')

  radio.emit('message', {
    from: '!a1b2c3d4',
    name: 'ivan',
    text: 'hello',
    snr: 1,
    rssi: -90,
    hops: 2,
    direct: true
  })
  stream.serve(':georgi!u@host PRIVMSG dom :over irc\r\n')

  const [ivan, georgi] = messenger.contacts.all().filter((c) => !c.channel)

  ui.select(ivan)
  messenger.send(ivan, 'reply')
  radio.emit('ack', { id: radio.sent[0].opts.id, delivered: false, reason: 'MAX_RETRANSMIT' })

  ui.toggleInfo()
  ui.render()
  messenger.rename(ivan, 'Ivan P')
  messenger.join(ivan, georgi)
  ui.toggleInfo()

  // Every tab, then side by side, then with the contact beside.
  ui.open('contacts')
  ui.open('radio')
  ui.open('setup')
  ui.back()
  ui.open('chats')
  ui.setWidth(900)
  ui.select(ivan)
  ui.setWidth(1200)
  ui.select(null)

  t.equal(messenger.contacts.get(ivan.id)!.alias, 'Ivan P')
  t.equal(messenger.contacts.get(georgi.id), null)
})

test('errors show as a banner, NickServ notices show, and the log copies', (t) => {
  const messenger = new Messenger()
  const ui = new Ui(messenger, actions())

  const window = new Window(380, 800)
  window.content(ui.root)
  window.show()
  t.teardown(() => window.hide())

  ui.setIrcNotice('You are now logged in as dom')
  ui.setChannels(
    [
      { name: '#bulgaria', users: 140, topic: '' },
      { name: '#sofia', users: 12, topic: 'Sofia mesh' },
      { name: '#varna', users: 3, topic: '' }
    ],
    ['#sofia']
  )
  ui.showError('Error: boom')
  ui.hideError()
  ui.showError('Error: again')

  ui.log.warn('something odd')
  ui.show('radio')
  ui.show('log')
  ui.log.error('while the log is open')
  ui.copyLog()
  ui.show('chats')

  t.equal(ui.log.entries.at(-1)!.text, 'log copied to the clipboard')
})

test('the crash screen renders an error', (t) => {
  const window = showCrash('Error: boom')
  t.teardown(() => window.hide())
  t.ok(window.contentView)
})

test('first run opens on onboarding, then chats; the radio tab and setup follow', (t) => {
  let finished = false
  const ui = new Ui(
    new Messenger(),
    actions({
      finishOnboarding() {
        finished = true
      }
    }),
    { onboarded: false }
  )

  const window = new Window(380, 800)
  window.content(ui.root)
  window.show()
  t.teardown(() => window.hide())

  t.equal(ui.page, 'onboarding')
  ui.show('log')
  ui.back()
  t.equal(ui.page, 'onboarding', 'the log closes back to onboarding')
  ui.finishOnboarding()
  t.ok(finished)
  t.equal(ui.page, 'chats')
  ui.show('radio')
  t.equal(ui.page, 'radio')
  ui.open('setup')
  ui.back()
  t.equal(ui.page, 'radio', 'setup goes back to the radio tab')
  ui.show('chats')
})

test('the radio and IRC sections follow their links through every state', async (t) => {
  const pending: {
    detail: (text: string) => void
    resolve: (c: unknown) => void
    reject: (e: Error) => void
  }[] = []
  const connect = (detail: (text: string) => void) =>
    new Promise<any>((resolve, reject) => pending.push({ detail, resolve, reject }))
  const radio = new Link('radio', connect)
  const irc = new Link('irc', connect, { retry: [10] })

  const messenger = new Messenger()
  const ui = new Ui(messenger, actions(), { radio, irc })

  const window = new Window(380, 800)
  window.content(ui.root)
  window.show()
  t.teardown(() => {
    radio.stop()
    irc.stop()
    window.hide()
  })
  ui.show('radio')

  radio.start()
  pending[0].detail('syncing: 37 nodes so far')
  pending[0].reject(new FatalError('turn Bluetooth on, then connect'))
  await new Promise((resolve) => setTimeout(resolve, 0))
  t.equal(radio.state, 'failed')

  irc.start()
  const connection = new EventEmitter() as EventEmitter & { close(): void }
  connection.close = () => {}
  pending[1].resolve(connection)
  await new Promise((resolve) => setTimeout(resolve, 0))
  t.equal(irc.state, 'on')

  connection.emit('close')
  t.equal(irc.state, 'waiting')

  irc.pause()
  t.equal(irc.detail, 'paused')
  ui.show('chats')
})

test('a conversation is read once open, and the chats tab counts what is not', (t) => {
  const messenger = new Messenger()
  const ui = new Ui(messenger, actions(), { compact: true })
  const window = new Window(380, 800)
  window.content(ui.root)
  window.show()
  t.teardown(() => window.hide())

  const radio = new FakeRadio()
  messenger.setRadio(radio as never)
  const hello = { from: '!a1b2c3d4', name: 'ivan', snr: 1, rssi: -90, hops: 0, direct: true }
  radio.emit('message', { ...hello, text: 'one' })
  radio.emit('message', { ...hello, text: 'two' })
  const ivan = messenger.contacts.byNode('!a1b2c3d4')!
  t.equal(messenger.unread(ivan), 2)

  ui.select(ivan)
  t.equal(messenger.unread(ivan), 0)

  // Arriving while open: read straight away.
  radio.emit('message', { ...hello, text: 'three' })
  t.equal(messenger.unread(ivan), 0)

  ui.back()
  radio.emit('message', { ...hello, text: 'four' })
  t.equal(messenger.unread(ivan), 1)
})

test('contacts shows who is around on every transport, and tapping makes a contact', (t) => {
  const messenger = new Messenger()
  const ui = new Ui(messenger, actions(), { compact: true })
  const window = new Window(380, 800)
  window.content(ui.root)
  window.show()
  t.teardown(() => window.hide())

  ui.presence.node({ id: '!a7c3e91f', longName: 'Ivan Petrov', shortName: 'IP' })
  messenger.heard.mark('!a7c3e91f')
  ui.presence.names('#bulgaria', ['Ivan_Petrov|mt', 'georgi'])
  ui.open('contacts')

  const people = ui.presence.people()
  t.deepStrictEqual(
    people.map((p) => p.name),
    ['georgi', 'Ivan Petrov']
  )
  ui.select(addPerson(ui, people[1]))
  const ivan = messenger.contacts.byNode('!a7c3e91f')!
  t.deepStrictEqual(ivan.nicks, ['Ivan_Petrov|mt'])
  t.equal(ui.page, 'thread')
})

test('contacts lists only people saved, then everyone around; saving is on their page', (t) => {
  const messenger = new Messenger()
  const ui = new Ui(messenger, actions(), { compact: true })
  const window = new Window(380, 800)
  window.content(ui.root)
  window.show()
  t.teardown(() => window.hide())

  ui.presence.node({ id: '!a7c3e91f', longName: 'Ivan Petrov', shortName: 'IP' })
  messenger.heard.mark('!a7c3e91f')
  ui.presence.names('#general', ['georgi'])
  ui.open('contacts')
  const list = () => texts(ui._people._list.content)

  t.deepStrictEqual(list().slice(0, 3), [
    '// saved · 0',
    'nobody saved yet: open someone and tap save to contacts',
    '// around now · 2'
  ])

  // Opening a chat with someone doesn't save them.
  ui.select(addPerson(ui, ui.presence.people()[1]))
  const ivan = messenger.contacts.byNode('!a7c3e91f')!
  t.equal(ivan.saved, false)
  ui.toggleInfo()
  t.ok(texts(ui._contact.root).includes('save to contacts'))

  messenger.save(ivan, true)
  ui.render()
  t.ok(texts(ui._contact.root).includes('remove from contacts'))

  ui.open('contacts')
  ui.render()
  const shown = list()
  const around = shown.indexOf('// around now · 1')
  t.equal(shown[0], '// saved · 1')
  t.ok(shown.indexOf('Ivan Petrov') > 0 && shown.indexOf('Ivan Petrov') < around, 'Ivan saved')
  t.ok(shown.indexOf('georgi') > around, 'georgi around')
})

test('a stranger writing first waits in requests: back returns, reply accepts, delete drops', (t) => {
  const messenger = new Messenger()
  const ui = new Ui(messenger, actions(), { compact: true })
  const window = new Window(380, 800)
  window.content(ui.root)
  window.show()
  t.teardown(() => window.hide())
  let opened = 0
  ui.on('requests', () => opened++)

  const radio = new FakeRadio()
  messenger.setRadio(radio as never)
  const from = (node: string, name: string, text: string) =>
    radio.emit('message', { from: node, name, text, snr: 1, rssi: -90, hops: 0, direct: true })
  from('!a1b2c3d4', 'kestrel', 'is this the repeater owner?')
  from('!b1b2c3d4', 'sparrow', 'hello')
  ui.render()
  const chats = () => texts(ui._chats._list.content)

  t.deepStrictEqual(chats(), ['message requests · 2', '›', 'no chats yet: start one from contacts'])
  t.equal(ui._tabs[0].label.text, 'chats', 'requests are not unread chats')

  ui.showRequests(true)
  t.equal(opened, 1)
  t.ok(chats().includes('kestrel') && chats().includes('sparrow'))

  // Opening one shows what can be done with it.
  const kestrel = messenger.contacts.byNode('!a1b2c3d4')!
  ui.select(kestrel)
  t.ok(texts(ui._thread.root).includes('save to contacts'))
  messenger.send(kestrel, 'yes, it is')
  ui.render()
  t.equal(texts(ui._thread.root).includes('save to contacts'), false, 'replying accepts')

  ui.goBack()
  t.equal(ui.page, 'chats')
  t.ok(ui._chats.requests, 'back to the requests it came from')
  t.deepStrictEqual(chats().slice(0, 2), ['‹ chats', '· message requests · 1'])

  messenger.forget(messenger.contacts.byNode('!b1b2c3d4')!)
  ui.render()
  t.ok(chats().includes('no message requests'))
  t.equal(ui.goBack(), true)
  t.equal(ui._chats.requests, false)
  t.ok(chats().includes('kestrel'))
  t.equal(ui.goBack(), false, 'chats is the bottom')
})

test('swiping right goes back: to the list from a conversation, to chats from a tab', (t) => {
  const messenger = new Messenger()
  const ui = new Ui(messenger, actions(), { compact: true })
  const window = new Window(380, 800)
  window.content(ui.root)
  window.show()
  t.teardown(() => window.hide())

  ui.open('radio')
  ui.open('setup')
  ui.swipeBack()
  t.equal(ui.page, 'radio')
  ui.swipeBack()
  t.equal(ui.page, 'chats')

  ui.select(messenger.channel)
  ui.swipeBack()
  t.equal(ui.page, 'chats')
})

test('a channel opens from contacts, joining it first if need be', (t) => {
  const messenger = new Messenger({ mesh: true, ircChannel: '#bulgaria' })
  const joined: string[] = []
  const ui = new Ui(
    messenger,
    actions({
      toggleChannel(name: string) {
        joined.push(name)
        messenger.addChannel(name)
      }
    }),
    { compact: true }
  )
  const window = new Window(380, 800)
  window.content(ui.root)
  window.show()
  t.teardown(() => window.hide())

  ui.setChannels(
    [
      { name: '#bulgaria', users: 146, topic: '' },
      { name: '#sofia', users: 31, topic: '' }
    ],
    []
  )
  t.deepStrictEqual(ui.channels(), [
    { name: '#bulgaria', users: 146, joined: true },
    { name: '#sofia', users: 31, joined: false }
  ])

  ui.openChannel('#sofia')
  t.deepStrictEqual(joined, ['#sofia'])
  t.equal(ui.selected!.id, '#sofia')
  t.equal(ui.page, 'thread')

  ui.openChannel('#bulgaria')
  t.deepStrictEqual(joined, ['#sofia'], 'the mesh channel is joined already')
})

test("a failed message's details offer a retry, which puts them away", (t) => {
  const messenger = new Messenger()
  const ui = new Ui(messenger, actions(), { compact: true })
  const window = new Window(380, 800)
  window.content(ui.root)
  window.show()
  t.teardown(() => window.hide())

  const radio = new FakeRadio()
  messenger.setRadio(radio as never)
  radio.emit('message', {
    from: '!a1b2c3d4',
    name: 'ivan',
    text: 'hi',
    snr: 1,
    rssi: -90,
    hops: 0,
    direct: true
  })
  const ivan = messenger.contacts.byNode('!a1b2c3d4')!
  ui.select(ivan)

  const msg = messenger.send(ivan, 'hello')
  radio.emit('ack', { id: radio.sent.at(-1)!.opts.id, delivered: false, reason: 'MAX_RETRANSMIT' })
  t.equal(msg.state, 'failed')

  ui._thread._toggle(msg)
  t.equal(ui._thread._open, msg)
  ui._thread._act(() => messenger.retry(msg))
  t.equal(ui._thread._open, null)
  t.equal(msg.state, 'sending')
})

test('back goes to the screen below, or to chats, and says when there is nowhere left', (t) => {
  const messenger = new Messenger()
  const ui = new Ui(messenger, actions(), { compact: true })
  const window = new Window(380, 800)
  window.content(ui.root)
  window.show()
  t.teardown(() => window.hide())

  ui.open('radio')
  ui.open('log')
  t.ok(ui.goBack())
  t.equal(ui.page, 'radio')
  t.ok(ui.goBack())
  t.equal(ui.page, 'chats')
  t.notOk(ui.goBack(), 'from chats, Android may leave the app')
})

test('any emoji reacts to a received message, and the conversation can say which is open', (t) => {
  const messenger = new Messenger()
  const ui = new Ui(messenger, actions(), { compact: true })
  const window = new Window(380, 800)
  window.content(ui.root)
  window.show()
  t.teardown(() => window.hide())

  const selected: unknown[] = []
  ui.on('select', (contact: unknown) => selected.push(contact))

  const radio = new FakeRadio()
  messenger.setRadio(radio as never)
  radio.emit('message', {
    from: '!a1b2c3d4',
    name: 'ivan',
    text: 'hi',
    snr: 1,
    rssi: -90,
    hops: 0,
    direct: true
  })
  const ivan = messenger.contacts.byNode('!a1b2c3d4')!
  ui.select(ivan)
  t.deepStrictEqual(selected, [ivan])

  const [received] = messenger.thread(ivan)
  ui._thread._toggle(received)
  ui._thread._act(() => messenger.react(received, '🔥'))
  t.equal(radio.sent.at(-1)!.text, '↩️ "ivan: hi": 🔥')
})

test('linking: the phone shows a code, another device types one in', (t) => {
  const messenger = new Messenger({ mesh: true, ircChannel: '#bulgaria' })
  const asked: string[] = []
  const ui = new Ui(
    messenger,
    actions({
      openLink: () => asked.push('open'),
      joinLink: (code: string) => asked.push('join ' + code)
    }),
    { compact: true }
  )
  const window = new Window(380, 800)
  window.content(ui.root)
  ui.open('radio')

  ui.setLinking({ ...ui.linking, role: 'hub', code: 'abcde-fghjk', devices: ['mac'] })
  ui.render()
  ui.setLinking({ ...ui.linking, role: 'alone', code: null, devices: [] })
  ui.render()

  ui.linkCard._code.value = 'ABCDE FGHJK'
  ui.linkCard._join()
  t.deepStrictEqual(asked, ['join abcdefghjk'])

  ui.linkCard._code.value = 'nope'
  ui.linkCard._join()
  t.equal(ui.linking.error, 'a code is ten letters and numbers')

  ui.setLinking({ ...ui.linking, role: 'linked', error: null })
  ui.render()
})

test('on a desktop, info opens a pane beside the conversation, and × closes it', (t) => {
  const messenger = new Messenger({ mesh: true, ircChannel: '#bulgaria' })
  const ui = new Ui(messenger, actions())
  const window = new Window(900, 700)
  window.content(ui.root)
  ui.setWidth(900)

  const ivan = messenger.addContact({ name: 'ivan', nick: 'ivanp' })
  ui.select(ivan)
  t.equal(ui._right.style.display, 'none', 'narrow: no pane at first')

  ui.toggleInfo()
  t.equal(ui.page, 'thread', 'the conversation stays')
  t.equal(ui._right.style.display, 'flex')

  ui.toggleInfo()
  t.equal(ui._right.style.display, 'none')
})

test('a view taken away mid-touch ignores the rest of the touch', async (t) => {
  const window = new Window(380, 800)
  const root = view({ flex: 1 })
  window.content(root)
  window.show()
  t.teardown(() => window.hide())

  let pressed = 0
  let held = 0
  const row = press(
    view({ height: 60 }),
    () => pressed++,
    () => held++
  )
  root.appendChild(row)

  // A finger comes down, then a busy list rebuilds under it: Android cancels
  // the touch on the view as it's removed, and the finger may rest on.
  row.emit('pointerdown', { x: 10, y: 10 })
  row.destroy()
  row.emit('pointercancel', { x: 10, y: 10 })
  row.emit('pointerup', { x: 10, y: 10 })

  // Elsewhere the view just goes, with no cancel, while the finger rests.
  const other = press(
    view({ height: 60 }),
    () => pressed++,
    () => held++
  )
  root.appendChild(other)
  other.emit('pointerdown', { x: 10, y: 10 })
  other.destroy()
  await new Promise((r) => setTimeout(r, 600))

  t.equal(row.style.opacity, 0.5, 'not restyled once destroyed')
  t.equal(pressed, 0, 'no tap')
  t.equal(held, 0, 'no hold')
})

test('a sound link with a stray % opens its conversation', (t) => {
  const messenger = new Messenger()
  const ui = new Ui(messenger, actions(), { compact: true })
  const window = new Window(380, 800)
  window.content(ui.root)
  window.show()
  t.teardown(() => window.hide())

  const radio = new FakeRadio()
  messenger.setRadio(radio as never)
  radio.emit('message', {
    from: '!a1b2c3d4',
    name: 'ivan',
    text: 'listen https://example.com/100%.mp3',
    snr: 1,
    rssi: -90,
    hops: 0,
    direct: true
  })
  const ivan = messenger.contacts.byNode('!a1b2c3d4')!
  ui.select(ivan)
  t.equal(ui.page, 'thread')
})

test('a long conversation opens on its latest, and shows earlier ones on asking', (t) => {
  const messenger = new Messenger()
  const ui = new Ui(messenger, actions(), { compact: true })
  const window = new Window(380, 800)
  window.content(ui.root)
  window.show()
  t.teardown(() => window.hide())

  const radio = new FakeRadio()
  messenger.setRadio(radio as never)
  for (let i = 0; i < 120; i++) {
    radio.emit('message', {
      from: '!a1b2c3d4',
      name: 'ivan',
      text: 'message ' + i,
      snr: 1,
      rssi: -90,
      hops: 0,
      direct: true
    })
  }
  const ivan = messenger.contacts.byNode('!a1b2c3d4')!
  const thread = ui._thread
  const shown = () => messenger.thread(ivan).filter((m) => thread._built.has(thread._key(ivan, m)))

  ui.select(ivan)
  t.equal(shown().length, 40, 'the latest 40 on opening')
  t.equal(shown()[0].text, 'message 80')

  thread.earlier()
  t.equal(shown().length, 80, '40 more on asking')
  thread.earlier()
  t.equal(shown().length, 120, 'then the rest')

  // Another conversation, and back: the latest again.
  ui.back()
  ui.select(ivan)
  t.equal(shown().length, 40)

  // A message in keeps the ones built and builds one more.
  const before = thread._built.get(thread._key(ivan, shown().at(-1)!))
  radio.emit('message', {
    from: '!a1b2c3d4',
    name: 'ivan',
    text: 'one more',
    snr: 1,
    rssi: -90,
    hops: 0,
    direct: true
  })
  ui.render()
  t.equal(thread._built.get(thread._key(ivan, messenger.thread(ivan).at(-2)!)), before, 'reused')
  t.equal(shown().at(-1)!.text, 'one more')
})

test('a message in rebuilds its own row on chats, not the others', (t) => {
  const messenger = new Messenger()
  const ui = new Ui(messenger, actions(), { compact: true })
  const window = new Window(380, 800)
  window.content(ui.root)
  window.show()
  t.teardown(() => window.hide())

  const radio = new FakeRadio()
  messenger.setRadio(radio as never)
  const from = (node: string, name: string, text: string) =>
    radio.emit('message', { from: node, name, text, snr: 1, rssi: -90, hops: 0, direct: true })
  // Saved, so their chats show rather than a requests row.
  messenger.addContact({ name: 'ivan', node: '!a1b2c3d4', saved: true })
  messenger.addContact({ name: 'maria', node: '!b1b2c3d4', saved: true })
  from('!a1b2c3d4', 'ivan', 'hi')
  from('!b1b2c3d4', 'maria', 'hello')
  ui.render()
  const rows = () => [...ui._chats._list.content.children]
  const before = rows()

  from('!a1b2c3d4', 'ivan', 'again')
  ui.render()
  const after = rows()
  t.equal(after.length, before.length)
  t.equal(after.filter((row) => before.includes(row)).length, before.length - 1, 'others kept')
  t.equal(before.filter((row) => row.destroyed).length, 1, 'his rebuilt')
})

test('the status line follows the route, and paths say which is in use', (t) => {
  const radio = new Link('radio', () => new Promise(() => {}))
  const irc = new Link('irc', () => new Promise(() => {}))
  const messenger = new Messenger()
  const ui = new Ui(messenger, actions(), { radio, irc, compact: true })
  const window = new Window(380, 800)
  window.content(ui.root)
  window.show()
  t.teardown(() => window.hide())

  t.deepStrictEqual(ui.overview(), {
    tone: 'off',
    head: 'offline',
    why: 'no radio, irc off',
    action: 'radio'
  })
  t.equal(ui.role('lora'), 'off')

  // Logged in to IRC, no radio: IRC is in use, and the radio is offered.
  const stream = new FakeStream()
  messenger.setIrc(new Irc(stream as never, { nick: 'dom' }))
  stream.serve(':irc.motaba.net 001 dom :Welcome\r\n')
  t.equal(ui.overview().why, 'radio off')
  t.equal(ui.role('irc'), 'in use')
  ui.open('radio')

  // A node heard: LoRa takes over, IRC stands ready.
  const fake = new FakeRadio()
  messenger.setRadio(fake as never)
  fake.emit('message', {
    from: '!a1b2c3d4',
    name: 'ivan',
    text: 'hello',
    snr: 1,
    rssi: -90,
    hops: 0,
    direct: true
  })
  t.equal(ui.overview().tone, 'lora')
  t.equal(ui.overview().why, '1 node heard')
  t.equal(ui.role('lora'), 'in use')
  t.equal(ui.role('irc'), 'ready')
  ui.render()

  // Under a name: whether they're around, not their addresses.
  const ivan = messenger.contacts.byNode('!a1b2c3d4')!
  t.equal(ui.reachLine(ivan), 'heard just now on lora')
  ui.select(ivan)
  ui.open('chats')
})

test('onboarding: the paths chosen decide the steps, and nothing is joined unless chosen', (t) => {
  const setup = fresh()
  const asked: { server: Server; nick: string; password: string; register: boolean }[] = []
  const toggled: string[] = []
  let finished = false
  const ui = new Ui(
    new Messenger(),
    actions({
      setPaths(paths: { lora: boolean; irc: boolean }) {
        setup.lora = paths.lora
        setup.irc = paths.irc
      },
      connectIrc(opts: { server: Server; nick: string; password: string; register: boolean }) {
        asked.push(opts)
      },
      toggleChannel(name: string) {
        toggled.push(name)
      },
      finishOnboarding() {
        finished = true
      }
    }),
    { onboarded: false, setup }
  )
  const onboarding = ui.onboarding

  const window = new Window(380, 800)
  window.content(ui.root)
  window.show()
  t.teardown(() => window.hide())

  t.equal(onboarding.step, 'welcome')
  t.equal(ui.goBack(), false, 'back on the first step leaves the app')
  onboarding.next()
  t.equal(onboarding.step, 'paths')

  // Radio only: no IRC steps.
  onboarding.togglePath('irc')
  t.equal(setup.irc, false)
  t.deepStrictEqual(onboarding.steps(), ['welcome', 'paths', 'radio', 'ready'])
  onboarding.next()
  onboarding.next()
  t.equal(onboarding.step, 'ready')

  // Back, and IRC on again: the server and channels follow the radio.
  t.equal(ui.goBack(), true)
  t.equal(ui.goBack(), true)
  t.equal(onboarding.step, 'paths')
  onboarding.togglePath('irc')
  t.deepStrictEqual(onboarding.steps(), ['welcome', 'paths', 'radio', 'irc', 'channels', 'ready'])
  onboarding.next()
  onboarding.next()
  t.equal(onboarding.step, 'irc')

  // No server suggested: logging in without one says what's missing.
  t.equal(ui.form.host.value, '', 'no server filled in')
  ui.form.nick.value = 'ana'
  ui.form.connect(false)
  t.equal(asked.length, 0)
  t.ok(ui.form.problem.length > 0, 'says a server is needed')

  ui.form.host.value = 'irc.example.net'
  ui.form.connect(false)
  t.deepStrictEqual(asked[0], {
    server: { host: 'irc.example.net', port: 6697, tls: true },
    nick: 'ana',
    password: '',
    register: false
  })

  // The server's channels show, and none is joined on our behalf.
  onboarding.next()
  t.equal(onboarding.step, 'channels')
  ui.setChannels(
    [
      { name: '#general', users: 214, topic: '' },
      { name: '#city', users: 38, topic: '' }
    ],
    []
  )
  ui.render()
  t.deepStrictEqual(toggled, [])

  onboarding.next()
  t.equal(onboarding.step, 'ready')
  onboarding.next()
  t.ok(finished)
  t.equal(ui.page, 'chats')
  t.deepStrictEqual(toggled, [], 'still nothing joined')
})

test('the radio tab shows or hides the radio channels', (t) => {
  const setup = fresh()
  const ui = new Ui(
    new Messenger(),
    actions({
      setMesh(on: boolean) {
        setup.mesh = on
      }
    }),
    { setup }
  )

  const window = new Window(380, 800)
  window.content(ui.root)
  window.show()
  t.teardown(() => window.hide())

  ui.show('radio')
  ui.toggleMesh()
  t.equal(setup.mesh, true)
  ui.toggleMesh()
  t.equal(setup.mesh, false)
  ui.show('chats')
})

// Every piece of text under a node, in order.
function texts(node: any): string[] {
  const found: string[] = []
  if (typeof node.text === 'string') found.push(node.text)
  for (const child of node.children ?? []) found.push(...texts(child))
  return found
}
