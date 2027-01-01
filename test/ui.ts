import { test } from './part.ts'
import native from 'bare-native'
import Messenger from '../lib/messenger.ts'
import Irc from '../lib/irc.ts'
import Ui from '../lib/ui/index.ts'
import RadioChoice from '../lib/radio-choice.ts'
import type { Found } from '../lib/radio-choice.ts'
import Languages from '../lib/languages.ts'
import { displayName } from '../lib/contacts.ts'
import { roomOf } from '../lib/ui/room.ts'
import { allPrivate, privacy, privacyOf, lineLock } from '../lib/ui/privacy.ts'
import { addPerson, personRow } from '../lib/ui/people.ts'
import { meaning, wrapped } from '../lib/ui/thread.ts'
import { PRIVACY } from '../lib/ui/about.ts'
import Marks from '../lib/ui/marks.ts'
import appMenu from '#app-menu'
import command from '#app-menu-command'
import {
  press,
  view,
  scroll,
  drag,
  input,
  colors,
  when,
  dayLabel,
  setHoldTouch
} from '../lib/ui/kit.ts'
import { under } from '../lib/ui/swipe.ts'
import { toEarth, toScreen, townsIn } from '../lib/map.ts'
import { center, encode } from 'anypath/geohash'
import { nameSeed } from '../lib/sigil.ts'
import theme, { apply, nameColor } from '../lib/theme.ts'
import style from '../lib/ui/style.ts'
import showCrash from '../lib/crash.ts'
import { fresh } from '../lib/setup.ts'
import type { Server } from '../lib/setup.ts'
import Link, { FatalError } from '../lib/link.ts'
import Steady from '../lib/steady.ts'
import type { WayState } from '../lib/steady.ts'
import Presence from '../lib/presence.ts'
import EventEmitter from 'bare-events'
import {
  FakeGeo,
  FakeNostr,
  FakeNtfy,
  FakeRadio,
  FakeStream,
  clock,
  noisePair,
  press as pressOn,
  settle,
  typing,
  texts
} from './helpers.ts'
import Meeting from '../lib/meet.ts'
import Watching from '../lib/watching.ts'
import Towns from '../lib/towns.ts'
import townList from '../lib/towns.txt' with { type: 'binary' }
import { schnorr } from '@noble/curves/secp256k1.js'
import os from 'bare-os'
import path from 'bare-path'
import fs from 'bare-fs'
import Backups from '../lib/backups.ts'
import BackupFolder from '../lib/backup-folder.ts'
import Trimmer from '../lib/trimmer.ts'
import { Folder, Shelf, pickedAt } from '../lib/downloads.ts'
import b4a from 'b4a'
import Corestore from 'corestore'
import LogCarrier from 'anypath/log'
import { invite } from 'anypath/ways'
import { shortNpub } from '../lib/npub.ts'
import { contactLink } from '../lib/radio-link.ts'
import { channelLink, invite as inviteTo } from '../lib/channel-link.ts'
import { radioChannel } from '../lib/psk.ts'
import { low } from './low.ts'

const { Window, Clipboard } = native

// Conversations as logs, as every device that isn't linked has them.
function logs(t: any): LogCarrier {
  const dir = path.join(os.tmpdir(), 'ekho-ui-' + Math.random().toString(16).slice(2))
  const store = new Corestore(dir)
  t.teardown(() => store.close())
  return new LogCarrier(store, b4a.alloc(32, 'ui'))
}

// Actions that do nothing, with any overridden.
function actions(own = {}) {
  return {
    connectRadio() {},
    disconnectRadio() {},
    chooseRadio() {},
    pickRadio() {},
    keepRadio() {},
    connectIrc() {},
    logOutIrc() {},
    setPaths() {},
    setMesh() {},
    showRoom() {},
    finishOnboarding() {},
    toggleChannel() {},
    listChannels() {},
    setNostr() {},
    addRelay() {},
    removeRelay() {},
    followTopic() {},
    unfollowTopic() {},
    followPlace() {},
    setMapPeople() {},
    setPublicProfile() {},
    unfollowPlace() {},
    linkPlace() {},
    unlinkPlace() {},
    keepApart() {},
    openLink() {},
    closeLink() {},
    joinLink() {},
    unlink() {},
    forgetDevice() {},
    openUrl() {},
    openMaps() {},
    setBluetooth() {},
    setBitchat() {},
    nameBitchat() {},
    quit() {},
    wore() {},
    async pickPicture() {
      return null
    },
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
  ui._chats.search(true)
  ui._chats.search(false)
  ui.open('settings')
  ui.open('radio')
  ui.back()
  ui.open('setup')
  ui.back()
  ui.open('devices')
  ui.back()
  ui.open('chats')
  ui.setWidth(900)
  ui.select(ivan)
  ui.setWidth(1200)
  ui.select(null)

  t.equal(messenger.contacts.get(ivan.id)!.alias, 'Ivan P')
  t.equal(messenger.contacts.get(georgi.id), null)
})

test('errors show as a banner, NickServ notices show, and the log copies', async (t) => {
  const messenger = new Messenger()
  const ui = new Ui(messenger, actions())

  const window = new Window(380, 800)
  window.content(ui.root)
  window.show()
  t.teardown(() => window.hide())

  ui.setIrcNotice('You are now logged in as dom')
  ui.setServerChannels([
    { name: '#bulgaria', users: 140, topic: '' },
    { name: '#sofia', users: 12, topic: 'Sofia mesh' },
    { name: '#varna', users: 3, topic: '' }
  ])
  ui.showError('Error: boom')
  ui.hideError()
  ui.showError('Error: again')
  t.deepStrictEqual(texts(ui._banner), ['Error: again', 'Ok'], 'one line and a way to dismiss it')
  const ok = ui._banner.children[1]
  ok.emit('pointerdown', { x: 2, y: 2 })
  ok.emit('pointerup', { x: 2, y: 2 })
  await new Promise((r) => setTimeout(r, 50))
  t.equal(ui._banner.style.display, 'none', 'ok hides it')

  ui.log.warn('something odd')
  ui.show('settings')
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

test('first run opens on onboarding, then chats; settings and its screens follow', (t) => {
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
  t.notOk(low(texts(ui.root)).includes('view log'), 'no log in onboarding')
  ui.finishOnboarding()
  t.ok(finished)
  t.equal(ui.page, 'chats')
  ui.show('settings')
  t.equal(ui.page, 'settings')
  ui.open('setup')
  ui.back()
  t.equal(ui.page, 'settings', 'IRC goes back to settings')
  ui.open('radio')
  ui.back()
  t.equal(ui.page, 'settings', 'the radio goes back to settings')
  ui.show('chats')
})

test('settings open the privacy policy', async (t) => {
  const opened: string[] = []
  const ui = new Ui(new Messenger(), actions({ openUrl: (url: string) => opened.push(url) }), {
    compact: true
  })
  const window = new Window(380, 800)
  window.content(ui.root)
  window.show()
  t.teardown(() => window.hide())

  ui.open('settings')
  ui.open('about')
  const row = pressable(ui.root, 'What ekho sends, and who sees it')
  row.emit('pointerdown', { x: 5, y: 5 })
  row.emit('pointerup', { x: 5, y: 5 })
  await new Promise((r) => setTimeout(r, 50))
  t.deepStrictEqual(opened, [PRIVACY])
})

test('the log is for developers: seven taps on the name show it, seven more hide it', (t) => {
  const saved: boolean[] = []
  const ui = new Ui(new Messenger(), actions(), { compact: true })
  ui.on('developer', (on: boolean) => saved.push(on))
  const window = new Window(380, 800)
  window.content(ui.root)
  window.show()
  t.teardown(() => window.hide())

  ui.open('settings')
  ui.open('about')
  t.notOk(low(texts(ui.root)).includes('connection log'))
  ui.open('setup')
  t.notOk(low(texts(ui.root)).includes('log'), 'no IRC log either')
  ui.goBack()

  for (let i = 0; i < 6; i++) ui.tapName()
  t.notOk(ui.developer, 'six taps do nothing')
  ui.tapName()
  t.ok(ui.developer)
  t.deepStrictEqual(saved, [true], 'kept')
  const shown = texts(ui.root)
  t.ok(shown.includes('Connection log'))
  t.ok(shown.includes('ekho test build · developer options on'))
  ui.open('setup')
  t.ok(texts(ui.root).includes('Log'))
  ui.goBack()

  ui.open('log')
  for (let i = 0; i < 7; i++) ui.tapName()
  t.notOk(ui.developer)
  t.deepStrictEqual(saved, [true, false])
  t.ok(ui.page !== 'log', 'the log closes')

  // Nor is there a way back to it.
  for (let i = 0; i < 7; i++) ui.tapName()
  ui.open('log')
  ui.open('about')
  for (let i = 0; i < 7; i++) ui.tapName()
  ui.goBack()
  t.notEqual(ui.page, 'log')
})

test('developer options come back as saved', (t) => {
  const ui = new Ui(new Messenger(), actions(), { compact: true, developer: true })
  const window = new Window(380, 800)
  window.content(ui.root)
  window.show()
  t.teardown(() => window.hide())
  ui.open('settings')
  ui.open('about')
  t.ok(texts(ui.root).includes('Connection log'))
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
  ui.show('settings')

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

test('a radio sending its list: settings says loading, and is not drawn again for each one', async (t) => {
  let say = (_text: string) => {}
  let open = (_connection: unknown) => {}
  const radio = new Link('radio', (detail) => {
    say = detail
    return new Promise<any>((resolve) => (open = resolve))
  })
  const messenger = new Messenger()
  const ui = new Ui(messenger, actions(), { radio, compact: true })
  const window = new Window(380, 800)
  window.content(ui.root)
  window.show()
  t.teardown(() => {
    radio.stop()
    window.hide()
  })
  ui.open('settings')
  t.notOk(low(texts(ui.root)).includes('loading'), 'off until it is wanted')

  radio.start()
  // Each drawing builds the rows anew, so a new row is a new drawing.
  const seen = new Set<unknown>()
  for (let i = 1; i <= 50; i++) {
    say('getting its list of radios: ' + i + ' so far')
    await new Promise((r) => setTimeout(r, 60))
    seen.add(pressable(ui.root, 'Radio'))
  }
  await until(() => texts(ui.root).includes('Getting its list of radios: 50 so far'))
  t.ok(
    texts(ui.root).includes('Getting its list of radios: 50 so far'),
    'the radio is loading, not off'
  )
  t.ok(seen.size > 1 && seen.size <= 9, seen.size + ' drawings for 50 radios in 3 seconds')

  // A button tapped meanwhile shows at once.
  say('getting its list of radios: 51 so far')
  radio.stop()
  t.notOk(
    texts(ui.root).some((s) => s.startsWith('Getting')),
    'turned off, it says so at once'
  )
  radio.start()
  t.ok(texts(ui.root).includes('Connecting'))
  say('getting its list of radios: 50 so far')

  // What came last still shows, a moment after.
  await new Promise((r) => setTimeout(r, 1100))
  t.ok(texts(ui.root).some((v) => v.includes('50 so far')))

  const connection = new EventEmitter() as EventEmitter & { close(): void }
  connection.close = () => {}
  open(connection)
  await new Promise((r) => setTimeout(r, 1100))
  t.notOk(low(texts(ui.root)).includes('loading'), 'not once it has connected')
})

test('the irc screen is not drawn again for every line the server says', async (t) => {
  const messenger = new Messenger()
  const ui = new Ui(messenger, actions(), { compact: true, developer: true })
  const window = new Window(380, 800)
  window.content(ui.root)
  window.show()
  t.teardown(() => window.hide())
  ui.open('setup')
  const count = (developer: boolean) => {
    ui.developer = developer
    let drawn = 0
    const render = ui._setup.render
    ui._setup.render = function () {
      drawn++
      render.call(this)
    }
    for (let i = 0; i < 200; i++) ui.log.info('irc: < :irc.example.net 322 dom #room' + i)
    return new Promise<number>((resolve) =>
      setTimeout(() => {
        ui._setup.render = render
        resolve(drawn)
      }, 300)
    )
  }
  t.equal(await count(true), 1, 'once for 200 lines, where the log shows')
  t.ok(
    texts(ui.root).some((v) => v.includes('#room199')),
    'with the last of them'
  )
  t.equal(await count(false), 0, 'not at all where it does not')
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

test('tapping search on chats shows who is close by first; tapping someone opens a chat', (t) => {
  const messenger = new Messenger()
  const ui = new Ui(messenger, actions(), { compact: true })
  const window = new Window(380, 800)
  window.content(ui.root)
  window.show()
  t.teardown(() => window.hide())

  ui.presence.node({ id: '!a7c3e91f', longName: 'Ivan Petrov', shortName: 'IP' })
  messenger.heard.mark('!a7c3e91f')
  messenger.heard.came('!a7c3e91f', { hops: 0, internet: false })
  ui.presence.node({ id: '!0badcafe', longName: 'Hut on the ridge', shortName: 'HUT' })
  messenger.heard.mark('!0badcafe')
  messenger.heard.came('!0badcafe', { hops: 2, internet: false })
  ui.where.own = '!00000001'
  ui.where.set('!00000001', { lat: 42.7, lon: 23.3, about: 0, at: 1 })
  ui.where.set('!0badcafe', { lat: 42.8, lon: 23.3, about: 0, at: 1 })
  ui.presence.names('#general', ['Ivan_Petrov|mt', 'georgi'])
  const results = () => texts(ui._chats._find.root.content)

  ui._chats.search(true)
  t.equal(ui._chats.searching, true)
  const shown = results()
  t.equal(shown[0], 'People and public chats on the map')
  t.ok(shown.includes('Close by now'))
  t.ok(shown.indexOf('Ivan Petrov') > 0, 'heard on the radio: close by')
  t.notOk(low(shown).includes('georgi'), 'only on IRC: found by typing, not close by')
  const rest = shown.slice(shown.indexOf('Also heard by your radio'))
  t.deepStrictEqual(rest.slice(1, 3), ['Hut on the ridge', 'Through 2 radios · 11 km away'])
  t.ok(shown.includes('Heard directly'))

  const people = ui.presence.people()
  t.deepStrictEqual(
    people.map((p) => p.name),
    ['georgi', 'Ivan Petrov', 'Hut on the ridge']
  )
  ui.select(addPerson(ui, people[1]))
  const ivan = messenger.contacts.byNode('!a7c3e91f')!
  t.deepStrictEqual(ivan.nicks, ['Ivan_Petrov|mt'])
  t.equal(ivan.saved, false, 'opening a chat does not save them')
  t.equal(ui.page, 'thread')
})

test('typing searches rooms and people on every path; back leaves search', (t) => {
  const messenger = new Messenger()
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

  ui.presence.names('#general', ['georgi'])
  ui.setServerChannels([
    { name: '#general', users: 140, topic: '' },
    { name: '#geology', users: 9, topic: '' }
  ])
  const results = () => texts(ui._chats._find.root.content)
  const type = (query: string) => {
    ui._chats._search.value = query
    ui.render()
  }

  ui._chats.search(true)
  type('ge')
  const shown = results()
  t.equal(shown[0], 'Rooms')
  t.ok(shown.includes('#general') && shown.includes('#geology'))
  t.ok(shown.indexOf('People') > shown.indexOf('#geology'), 'rooms, then people')
  t.ok(shown.includes('georgi'))

  type('zzz')
  t.ok(results().includes('Nobody and nowhere by that name'))

  // One on no list here, by its name: only with IRC in use.
  type('#zebra')
  t.notOk(results().includes('#zebra'))
  ui.setup.irc = true
  type('#zebra ')
  t.ok(results().includes('#zebra') && results().includes('Join'))
  ui.setup.irc = false

  // One you're in that the server's busiest leave out.
  messenger.addChannel('#zoo')
  type('#zoo')
  t.ok(results().includes('#zoo'))
  t.notOk(results().includes('Join'))
  messenger.removeChannel('#zoo')

  // A room you're not in is joined on opening.
  type('geol')
  t.ok(results().includes('Join'))
  ui.openChannel('#geology')
  t.deepStrictEqual(joined, ['#geology'])
  t.equal(ui.page, 'thread')

  ui.goBack()
  t.equal(ui.page, 'chats')
  t.equal(ui._chats.searching, true, 'back from the room returns to the search')
  t.ok(ui.goBack())
  t.equal(ui._chats.searching, false, 'back leaves search')
  t.equal(ui._chats._search.value, '')
  t.notOk(ui.goBack(), 'chats is the bottom')
})

test('saved contacts show in search, before typing and by name, seen or not', (t) => {
  const messenger = new Messenger()
  const ui = new Ui(messenger, actions(), { compact: true })
  const window = new Window(380, 800)
  window.content(ui.root)
  window.show()
  t.teardown(() => window.hide())

  ui.presence.node({ id: '!a7c3e91f', longName: 'Ivan Petrov', shortName: 'IP' })
  messenger.heard.mark('!a7c3e91f')
  messenger.heard.came('!a7c3e91f', { hops: 0, internet: false })
  const ana = messenger.addContact({ name: 'ana', nick: 'ana_b' })
  messenger.save(ana, true)
  const results = () => texts(ui._chats._find.root.content)

  ui._chats.search(true)
  const shown = results()
  t.ok(shown.indexOf('Your people') > shown.indexOf('Ivan Petrov'), 'close by first')
  t.ok(shown.indexOf('ana') > shown.indexOf('Your people'), 'then saved, not seen')

  ui._chats._search.value = 'an'
  ui.render()
  t.ok(results().includes('ana'), 'found by name though nobody sees them now')
})

test('a place in search shows its town and its code', (t) => {
  const messenger = new Messenger({
    geo: new FakeGeo() as never,
    places: ['sx2ty'],
    towns: new Towns(townList)
  })
  const ui = new Ui(messenger, actions(), { compact: true })
  const window = new Window(380, 800)
  window.content(ui.root)
  window.show()
  t.teardown(() => window.hide())

  ui._chats.search(true)
  ui._chats._search.value = 'sx2ty'
  ui.render()
  const shown = texts(ui._chats._find.root.content).join(' | ')
  t.ok(shown.includes('#sx2ty'), shown)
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

  t.deepStrictEqual(chats().slice(0, 3), ['Message requests · 2', '›', 'Find people near you'])

  ui.showRequests(true)
  t.equal(opened, 1)
  t.ok(chats().includes('kestrel') && chats().includes('sparrow'))

  // Opening one shows what can be done with it.
  const kestrel = messenger.contacts.byNode('!a1b2c3d4')!
  ui.select(kestrel)
  t.ok(texts(ui._thread.root).includes('Save to contacts'))
  messenger.send(kestrel, 'yes, it is')
  ui.render()
  t.equal(texts(ui._thread.root).includes('Save to contacts'), false, 'replying accepts')

  ui.goBack()
  t.equal(ui.page, 'chats')
  t.ok(ui._chats.requests, 'back to the requests it came from')
  t.deepStrictEqual(chats().slice(0, 2), ['‹ Chats', '· Message requests · 1'])

  messenger.forget(messenger.contacts.byNode('!b1b2c3d4')!)
  ui.render()
  t.ok(chats().includes('No message requests'))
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

  ui.open('settings')
  ui.open('radio')
  ui.swipeBack()
  t.equal(ui.page, 'settings')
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

  ui.setServerChannels([
    { name: '#bulgaria', users: 146, topic: '' },
    { name: '#sofia', users: 31, topic: '' }
  ])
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

  ui.open('settings')
  ui.open('log')
  t.ok(ui.goBack())
  t.equal(ui.page, 'settings')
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
  ui.open('settings')
  ui.open('devices')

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
  ui.setWidth(1300)

  const ivan = messenger.addContact({ name: 'ivan', nick: 'ivanp' })
  ui.select(ivan)
  t.equal(ui._right.style.display, 'none', 'no pane until asked for')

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

test('a redraw waits while a finger is down, so the tap still lands', async (t) => {
  const ntfy = new FakeNtfy()
  const messenger = new Messenger({ ntfy: ntfy as never })
  const ui = new Ui(messenger, actions(), { compact: true, setup: fresh() })
  const window = new Window(380, 800)
  window.content(ui.root)
  window.show()
  t.teardown(() => window.hide())

  ui.open('settings')
  const row = pressable(ui.root, 'Alerts')!
  row.emit('pointerdown', { x: 10, y: 10 })
  // Something connecting redraws the screen meanwhile, again and again.
  ui.render()
  ui.render()
  t.notOk(row.destroyed, 'the row under the finger stays')
  row.emit('pointerup', { x: 10, y: 10 })
  await new Promise((r) => setTimeout(r, 50))
  t.equal(ui.page, 'ntfy', 'the tap opened it')
})

test('a busy channel: one name over what someone says in one go', (t) => {
  let now = Date.UTC(2026, 0, 5, 12, 0)
  const messenger = new Messenger({ ircChannels: ['#sofia'], now: () => now })
  const ui = new Ui(messenger, actions(), { compact: true })
  const stream = new FakeStream()
  messenger.setIrc(new Irc(stream as never, { nick: 'dom' }))
  stream.serve(':irc.example.net 001 dom :Welcome\r\n')
  const say = (nick: string, words: string, later = 0) => {
    now += later
    stream.serve(':' + nick + '!u@host PRIVMSG #sofia :' + words + '\r\n')
  }
  const names = (name: string) => {
    ui.select(messenger.contacts.get('#sofia')!)
    ui.render()
    return texts(ui._thread.root).filter((s: string) => s === name).length
  }
  say('mira', 'the path is open')
  say('mira', 'bring poles', 60_000)
  t.equal(names('mira'), 1, 'soon after, under the same name')
  say('ivo', 'see you there', 60_000)
  say('mira', 'at nine', 60_000)
  t.equal(names('mira'), 2, 'named again once someone else spoke')
  say('mira', 'or ten', 6 * 60_000)
  t.equal(names('mira'), 3, 'and after a while')

  say('ivo', '↩️ 👍', 1000)
  say('ivo', 'good', 1000)
  const shown = texts(ui._thread.root)
  t.ok(names('ivo') === 3, 'a reaction to something not here never names what comes next')
  t.ok(texts(ui._thread.root).includes('Reacted 👍'), 'and is a line of its own')
  t.ok(shown.includes('bring poles'))

  // From another device's history, long before what's over it.
  say('eva', 'now', 1000)
  const sofia = messenger.contacts.get('#sofia')!
  const late = { ...messenger.thread(sofia).at(-1)!, id: 9_000_001, time: now - 3 * 3600_000 }
  messenger.thread(sofia).push({ ...late, text: 'hours ago' })
  t.equal(names('eva'), 2, 'an old line says when it was')

  // Saving someone whose name a stranger has: said of all their lines.
  stream.serve(':petra!u@host PRIVMSG dom :hi\r\n')
  const petra = messenger.contacts.byNick('petra')!
  petra.alias = 'eva'
  messenger.save(petra, true)
  say('eva', 'me again', 1000)
  names('eva')
  t.ok(
    texts(ui._thread.root).some((s: string) => s.startsWith('Not your')),
    'a warning is never lost to the name over it'
  )
})

test('with one person, each message says when it came, theirs and yours', (t) => {
  const start = new Date(2026, 5, 1, 16, 19).getTime()
  const clock = { now: start }
  const messenger = new Messenger({ now: () => clock.now })
  const ui = new Ui(messenger, actions(), { compact: true })
  const stream = new FakeStream()
  messenger.setIrc(new Irc(stream as never, { nick: 'dom' }))
  stream.serve(':irc.example.net 001 dom :Welcome\r\n')
  stream.serve(':sam!u@host PRIVMSG dom :got it\r\n')
  clock.now = start + 11 * 60_000
  stream.serve(':sam!u@host PRIVMSG dom :should I wait?\r\n')
  const sam = messenger.contacts.byNick('sam')!
  clock.now = start + 14 * 60_000
  messenger.send(sam, 'go ahead')
  ui.select(sam)
  const seen = (node: any): string[] => {
    if (node.style?.display === 'none') return []
    const own = typeof node.text === 'string' ? [node.text] : []
    return [...own, ...(node.children ?? []).flatMap(seen)]
  }
  const drawn = () => seen(ui._thread._list.content)
  const times = () => drawn().filter((s) => /^\d\d:\d\d$/.test(s))
  t.equal(times().join(' '), '16:19 16:30 16:33')
  t.ok(drawn().indexOf('16:19') > drawn().indexOf('got it'), 'under what was said')

  ui._thread._toggle(messenger.thread(sam)[0])
  t.equal(times().join(' '), '16:19 16:30 16:33', 'and a tap says it no second time')
  ui._thread._toggle(messenger.thread(sam)[0])

  // Several in a minute say it once, under the last, with none drawn anew.
  const before = ui._thread._views.get(messenger.thread(sam)[2].id)
  messenger.send(sam, 'I have the key')
  ui.render()
  t.equal(times().join(' '), '16:19 16:30 16:33')
  t.ok(drawn().indexOf('16:33') > drawn().indexOf('I have the key'), 'under the last of them')
  t.equal(ui._thread._views.get(messenger.thread(sam)[2].id), before, 'the same view')

  stream.serve(':sam!u@host PRIVMSG dom :great\r\n')
  // Too long after it for one paste.
  clock.now += 20_000
  stream.serve(':sam!u@host PRIVMSG dom :see you there\r\n')
  ui.render()
  t.equal(messenger.thread(sam).length, 6)
  t.equal(times().join(' '), '16:19 16:30 16:33 16:33', 'theirs apart from yours')
  ui._thread._toggle(messenger.thread(sam)[4])
  t.equal(times().join(' '), '16:19 16:30 16:33 16:33 16:33', 'and a tap says when it was')
})

test('someone from a place, by their copy on IRC, looks the same once opened', (t) => {
  const messenger = new Messenger({ ircChannels: ['#sofia'] })
  const ui = new Ui(messenger, actions(), { compact: true })
  const stream = new FakeStream()
  messenger.setIrc(new Irc(stream as never, { nick: 'dom' }))
  stream.serve(':irc.example.net 001 dom :Welcome\r\n')
  stream.serve(':ivo|ns!u@host PRIVMSG #sofia :hello\r\n')
  const sofia = messenger.contacts.get('#sofia')!
  const [msg] = messenger.thread(sofia)
  msg.place = { cell: 'sx8df', key: 'ab'.repeat(32), name: 'ivo#abab' }
  ui.select(sofia)
  const every = (node: any): any[] => [node, ...(node.children ?? []).flatMap(every)]
  const drawn = () => {
    const face = every(ui._thread._list).find(
      (n) => n.icon === undefined && n.style?.position === 'absolute' && n.children?.length === 1
    )
    return JSON.stringify(every(face).map((n) => n.style))
  }
  const before = drawn()
  messenger.placePerson(msg)
  ui.render()
  t.equal(drawn(), before)
})

test('two with one name in a channel are never shown as one', (t) => {
  const messenger = new Messenger({ ircChannels: ['#sofia'] })
  const ui = new Ui(messenger, actions(), { compact: true })
  const stream = new FakeStream()
  messenger.setIrc(new Irc(stream as never, { nick: 'dom' }))
  stream.serve(':irc.example.net 001 dom :Welcome\r\n')
  stream.serve(':mira!u@host PRIVMSG #sofia :hello\r\n')
  const room = messenger.contacts.get('#sofia')!
  const [first] = messenger.thread(room)
  for (const [i, address] of ['!11111111', '!22222222'].entries()) {
    messenger
      .thread(room)
      .push({ ...first, id: 9_000_000 + i, via: 'lora', from: 'Base', address, text: 'from ' + i })
  }
  ui.select(room)
  t.equal(texts(ui._thread.root).filter((s: string) => s === 'Base').length, 2)
})

test('sentences, with what people wrote as it was', async (t) => {
  const messenger = new Messenger({ ircChannels: ['#sofia'] })
  const ui = new Ui(messenger, actions(), { compact: true })
  const window = new Window(380, 800)
  window.content(ui.root)
  window.show()
  t.teardown(() => {
    window.hide()
  })
  const stream = new FakeStream()
  messenger.setIrc(new Irc(stream as never, { nick: 'dom' }))
  stream.serve(':irc.example.net 001 dom :Welcome\r\n')
  stream.serve(':georgi!u@host PRIVMSG dom :over irc. see https://example.com/a\r\n')
  stream.serve(':mira!u@host PRIVMSG #sofia :hello all\r\n')
  const georgi = messenger.contacts.byNick('georgi')!
  messenger.send(georgi, 'got it')

  ui.open('settings')
  let shown = texts(ui.root)
  t.ok(shown.includes('Settings'))
  t.ok(shown.includes('IRC'))
  t.notOk(shown.some((s) => s.startsWith('//')))

  ui.goBack()
  shown = texts(ui.root)
  t.notOk(shown.some((s) => s.startsWith('~/')))
  t.ok(shown.includes('Find'))
  t.notOk(low(shown).includes('g'), 'a signal for a face, not a letter')
  t.ok(shown.includes('georgi'), 'a name as it is')

  ui.select(georgi)
  shown = texts(ui.root)
  t.ok(
    shown.some((s) => s.startsWith('over irc. see')),
    'words as they came'
  )
  t.ok(shown.includes('got it'))
  const said = shown.indexOf('got it')
  t.ok(shown.indexOf('Sent') > said, 'how it went is under it')

  ui.select(messenger.contacts.get('#sofia')!)
  shown = texts(ui.root)
  t.ok(shown.indexOf('mira') < shown.indexOf('hello all'), 'who said it is over it')
  for (const page of ['contact', 'radio', 'nostr', 'setup', 'devices', 'places', 'ntfy', 'map']) {
    ui.open(page as never)
    t.equal(ui.page, page)
  }
})

// Every line that shows, from what's hidden down.
function seen(node: any): string[] {
  if (node.style?.display === 'none') return []
  const own = typeof node.text === 'string' && node.text !== '' ? [node.text] : []
  return [...own, ...(node.children ?? []).flatMap(seen)]
}

test('every line of the app begins as a sentence', (t) => {
  const messenger = new Messenger({ ircChannels: ['#hills'] })
  const ui = new Ui(messenger, actions(), { compact: true, setup: fresh() })
  const stream = new FakeStream()
  messenger.setIrc(new Irc(stream as never, { nick: 'dom' }))
  stream.serve(':irc.example.net 001 dom :Welcome\r\n')
  stream.serve(':Mira!u@h PRIVMSG dom :Hello\r\n')
  stream.serve(':Mira!u@h PRIVMSG #hills :Hello all\r\n')
  const radio = new FakeRadio()
  messenger.setRadio(radio as never)
  const lena = messenger.contacts.add({ node: '!a7c3e91f', nick: 'Lena', name: 'Lena' })
  const sent = messenger.send(lena, 'On my way')
  ui.radioInfo = { ...ui.radioInfo, longName: 'Ridge' }

  // What isn't the app's to write: names, addresses and what was typed. Then the `i` in its
  // circle, a word as it stands on the channels it's about, and what's said in the look's pictures.
  const theirs = /^(i$|mia$|on my way$|see you!$|"radio"|ekho|ntfy|dom|irc\.|[\w-]+\.[\w.]+)/
  const small = (page: string) => {
    ui.render()
    for (const line of seen(ui.root)) {
      const first = /^[^\p{L}\p{N}#@!/]*(\p{L})/u.exec(line)?.[1] ?? ''
      if (first === '' || first === first.toUpperCase() || theirs.test(line)) continue
      t.fail(page + ': ' + line)
    }
    t.pass(page)
  }

  small('chats')
  ui.select(messenger.contacts.byNick('Mira')!)
  small('a message request')
  ui.select(lena)
  small('a chat')
  ui._thread._toggle(sent)
  ui._thread._sheet.facts = true
  ui._thread._renderDetail(lena)
  small('the details of a message')
  ui._thread.dismiss()
  ui.showInfo(lena)
  small('a contact')
  stream.serve(':Mira!u@h PRIVMSG dom :https://example.test/hut\r\n')
  ui.showInfo(messenger.contacts.byNick('Mira')!)
  ui.showGallery()
  small('what was shared')
  ui.showInfo(messenger.contacts.get('#hills')!)
  small('a channel')
  const taken = { photos: 5_000_000, previews: 2_000_000, messages: 90_000 }
  ui.storage = sized({ [lena.id]: taken }) as never
  ui.trimmer = new Trimmer(messenger)
  ui.openKept(lena)
  small('how long a chat is kept')
  ui.showStorage()
  small('storage')
  ui._storage.look(lena.id)
  small('what a chat takes')
  for (const page of [
    'radio',
    'setup',
    'devices',
    'places',
    'muted',
    'machines',
    'map',
    'settings',
    'messages',
    'kept',
    'look',
    'about',
    'nostr',
    'bluetooth'
  ]) {
    ui.open(page as never)
    small(page)
  }
})

test('what people call themselves, and what they wrote, stays as it was', (t) => {
  const messenger = new Messenger({ ircChannels: ['#hills'] })
  const ui = new Ui(messenger, actions(), { compact: true, setup: fresh() })
  const stream = new FakeStream()
  messenger.setIrc(new Irc(stream as never, { nick: 'dom' }))
  stream.serve(':irc.example.net 001 dom :Welcome\r\n')
  stream.serve(':kuku!u@h PRIVMSG dom :hello. see you\r\n')
  const kuku = messenger.contacts.byNick('kuku')!
  const got = messenger.thread(kuku).at(-1)!
  const shows = (line: string) => {
    ui.render()
    t.ok(seen(ui.root).includes(line), line)
  }

  ui.select(kuku)
  shows('kuku')
  shows('hello. see you')
  ui._thread._toggle(got)
  ui._thread._sheet.facts = true
  ui._thread._renderDetail(kuku)
  shows('kuku')
  ui._thread.dismiss()

  let answer: (info: null) => void
  ui.whois = (_nick: string, then: (info: null) => void) => {
    answer = then
    return true
  }
  ui._thread._input.value = '/whois kuku'
  ui._thread._send()
  answer!(null)
  shows("kuku isn't on IRC now")

  ui.showInfo(kuku)
  shows('How ekho reaches kuku')
  ui._contact._edit()
  shows('Add another way to reach kuku')
  stream.serve(':kuku!u@h PRIVMSG #hills :hello all\r\n')
  messenger.mute(messenger.thread(messenger.contacts.get('#hills')!).at(-1)!)
  ui.open('muted')
  shows('kuku  on IRC')
})

test('a contact with one way to reach them has no order to it; with two, it says so', (t) => {
  const messenger = new Messenger()
  const ui = new Ui(messenger, actions(), { compact: true })
  const lena = messenger.contacts.add({ node: '!a7c3e91f', name: 'lena' })
  ui.showInfo(lena)
  t.ok(texts(ui.root).includes('How ekho reaches lena'))
  t.notOk(low(texts(ui.root)).includes('1'))
  t.notOk(low(texts(ui.root)).includes('add another way to reach lena'), 'only once editing')
  const shown = texts(ui.root)
  for (const first of ['Message', 'Save', 'Edit']) {
    const at = shown.indexOf(first)
    t.ok(at !== -1 && at < shown.indexOf('How ekho reaches lena'), first + ' comes first')
  }
  ui._contact._edit()
  t.ok(texts(ui.root).includes('Add another way to reach lena'), 'what the field is for')

  lena.nicks.push('lena')
  ui.render()
  t.ok(texts(ui.root).includes('How ekho reaches lena · first that works'))
})

test('someone added in person is reached over bluetooth first, and their info says how it stands', (t) => {
  const messenger = new Messenger()
  const setup = { ...fresh(), bluetooth: true }
  const phone = 'c'.repeat(64)
  let linked: string[] = []
  const nearby = { radio: 'on', bt: {}, linked: () => linked, glance() {}, look() {}, stop() {} }
  const ui = new Ui(messenger, actions(), { compact: true, setup, nearby: nearby as never })
  const log = { key: 'd'.repeat(64), encryptionKey: 'e'.repeat(64) }
  const lena = messenger.addContact({
    name: 'lena',
    nostr: 'a'.repeat(64),
    ble: [phone],
    conversations: [{ id: 'one', logs: [log] }] as never,
    saved: true
  })
  ui.showInfo(lena)
  const shown = () => texts(ui.root)
  t.ok(shown().includes('How ekho reaches lena · first that works'))
  t.ok(
    shown().indexOf('Bluetooth') !== -1 &&
      shown().indexOf('Bluetooth') < shown().indexOf('Internet')
  )
  t.ok(shown().includes("When you're close by"))
  const direct = shown().indexOf('Direct')
  t.ok(direct > shown().indexOf('Bluetooth') && direct < shown().indexOf('Internet'))
  t.equal(shown()[direct + 1], 'Phone to phone', 'messages go that way too')

  linked = [phone]
  ui.render()
  t.ok(shown().includes('Close by now'))

  linked = []
  nearby.radio = 'waiting'
  ui.render()
  t.ok(shown().includes("Your phone's Bluetooth is off"))

  nearby.radio = 'unsupported'
  ui.render()
  t.ok(shown().includes("This device can't"))

  setup.bluetooth = false
  ui.render()
  t.ok(shown().includes('Off in settings'))

  ui.setLinking({ ...ui.linking, role: 'linked', online: true, error: null })
  ui.nearby = null
  messenger.near = new Set([lena.id])
  ui.render()
  t.ok(shown().includes('Close to your phone now'), 'a linked device says how its phone stands')
  ui.setLinking({ ...ui.linking, online: false })
  ui.render()
  t.ok(shown().includes('Through your phone'), 'the phone is away: not known now')
  ui.setLinking({ ...ui.linking, online: true })
  messenger.near = new Set()
  ui.render()
  t.ok(shown().includes('Through your phone'))
})

test('bluetooth is not listed for someone it never reaches, nor where there is none', (t) => {
  const messenger = new Messenger()
  const setup = { ...fresh(), bluetooth: true }
  const nearby = { radio: 'on', bt: {}, linked: () => [], glance() {}, look() {}, stop() {} }
  const ui = new Ui(messenger, actions(), { compact: true, setup, nearby: nearby as never })
  const kuku = messenger.addContact({ name: 'kuku', nostr: 'a'.repeat(64), saved: true })
  ui.showInfo(kuku)
  t.notOk(low(texts(ui.root)).includes('bluetooth'), 'not met in person')

  const log = { key: 'd'.repeat(64), encryptionKey: 'e'.repeat(64) }
  kuku.conversations = [{ id: 'one', logs: [log] }] as never
  ui.nearby = null
  ui.render()
  t.notOk(low(texts(ui.root)).includes('bluetooth'), 'a device without bluetooth')
})

test('days in lists and chats are words, never numbers to guess at', (t) => {
  const at = (...when: [number, number, number, number, number]) => new Date(...when).getTime()
  const now = at(2026, 11, 24, 12, 0)
  t.equal(when(at(2026, 11, 24, 9, 5), now), '09:05')
  t.equal(when(at(2026, 11, 23, 9, 5), now), 'yesterday')
  t.equal(when(at(2026, 11, 3, 9, 5), now), '3 Dec')
  t.equal(when(at(2025, 2, 12, 9, 5), now), '12 Mar 2025', 'the year, when not this one')
  t.equal(dayLabel(at(2026, 11, 24, 9, 5), now), 'today')
  t.equal(dayLabel(at(2026, 11, 22, 9, 5), now), 'Tue 22 Dec')
  t.equal(dayLabel(at(2025, 11, 22, 9, 5), now), 'Mon 22 Dec 2025')
})

test('a name in the first run and in settings is as it is', (t) => {
  const messenger = new Messenger({ ircChannels: [] })
  const ui = new Ui(messenger, actions(), { compact: true, onboarded: false, setup: fresh() })
  ui.setup = {
    ...ui.setup,
    irc: true,
    nick: 'mira',
    server: { ...ui.setup.server, host: 'irc.example.net' }
  }
  ui.irc.state = 'on'
  ui.onboarding.goTo('ways')
  t.ok(texts(ui.root).includes('mira on irc.example.net'))
  ui.finishOnboarding()
  ui.open('settings')
  t.ok(texts(ui.root).includes('irc.example.net · as mira'))
})

// Until `done`, or two seconds: a window is laid out when its platform gets
// to it, which on a busy machine takes longer than any wait picked here.
async function until(done: () => boolean): Promise<void> {
  for (let i = 0; i < 40 && !done(); i++) await new Promise((r) => setTimeout(r, 50))
}

test('a long list has a bar to show where you are, and a mouse can drag it', async (t) => {
  const list = scroll({ gap: 0 })
  const window = new Window(380, 400)
  window.content(view({ flex: 1 }, [list]))
  window.show()
  t.teardown(() => window.hide())

  for (let i = 0; i < 40; i++) list.content.appendChild(view({ height: 40 }))
  const [, rail] = list.children
  const [bar] = rail.children
  await until(() => bar.style.display === 'flex')
  t.equal(bar.style.display, 'flex', 'shown when there is more than fits')
  t.ok(bar.style.height < 400 / 2, 'as long as the share shown')

  rail.emit('pointerdown', { x: 5, y: 380 })
  t.ok(list.contentOffset.y > 0, 'a click near the bottom scrolls down')
  rail.emit('pointermove', { x: 5, y: 0 })
  rail.emit('pointerup', { x: 5, y: 0 })
  t.equal(list.contentOffset.y, 0, 'dragged to the top, it is at the top')

  for (const child of [...list.content.children].slice(2)) child.destroy()
  await until(() => bar.style.display === 'none')
  t.equal(bar.style.display, 'none', 'gone once it all fits')
})

test('the bar lights when the reader scrolls, not when a chat is put at its end', async (t) => {
  const list = scroll({ gap: 0 })
  const window = new Window(380, 400)
  window.content(view({ flex: 1 }, [list]))
  window.show()
  t.teardown(() => window.hide())

  for (let i = 0; i < 12; i++) list.content.appendChild(view({ height: 40 }))
  const [, rail] = list.children
  const [bar] = rail.children
  await until(() => bar.style.display === 'flex')
  const resting = bar.style.opacity

  list.contentOffset = { y: Number.MAX_SAFE_INTEGER }
  await new Promise((r) => setTimeout(r, 100))
  t.ok(list.contentOffset.y > 0, 'at the end')
  t.equal(bar.style.opacity, resting, 'unlit: a long bar there reads as a line down the chat')

  await new Promise((r) => setTimeout(r, 300))
  const [inner] = list.children
  inner.emit('scroll', list.contentOffset)
  t.equal(bar.style.opacity, resting, 'a late scroll landing where it was put is still unlit')
  inner.emit('scroll', { x: 0, y: 10 })
  t.ok(bar.style.opacity > resting, 'lit once the reader scrolls')
})

// Whether the text saying `label` is put away.
function hidden(node: any, label: string): boolean {
  if (node.style?.display === 'none') return texts(node).some((v) => v.includes(label))
  if (typeof node.text === 'string' && node.text.includes(label)) {
    return false
  }
  return (node.children ?? []).some((child: any) => hidden(child, label))
}

// The innermost view that reacts to touch with `label` in it.
function withIcon(node: any, kind: string): any {
  if (node.icon === kind) return node
  for (const child of node.children ?? []) {
    const found = withIcon(child, kind)
    if (found !== null) return found
  }
  return null
}

function icons(node: any, kind: string): any[] {
  const within = (node.children ?? []).flatMap((child: any) => icons(child, kind))
  return node.icon === kind ? [node, ...within] : within
}

function pressable(node: any, label: string): any {
  for (const child of node.children ?? []) {
    const found = pressable(child, label)
    if (found !== null) return found
  }
  return node.listenerCount?.('pointerdown') > 0 && texts(node).includes(label) ? node : null
}

test('a chat pinned from its info stays at the top of chats, swiped or not', async (t) => {
  const messenger = new Messenger({ ircChannels: ['#sofia', '#varna'] })
  const ui = new Ui(messenger, actions(), { compact: true, pinned: [] })
  const saved: string[][] = []
  ui.on('pin', () => saved.push([...ui.pinned]))
  const window = new Window(380, 800)
  window.content(ui.root)
  window.show()
  t.teardown(() => window.hide())
  const varna = messenger.contacts.get('#varna')!
  messenger.send(varna, 'older')
  messenger.send(messenger.contacts.get('#sofia')!, 'newer')
  const order = () => {
    ui.open('chats')
    ui.render()
    const shown = texts(ui.root)
    return shown.indexOf('#varna') < shown.indexOf('#sofia') ? 'varna first' : 'sofia first'
  }
  t.equal(order(), 'sofia first', 'newest first')

  ui.select(varna)
  ui.open('contact')
  ui.render()
  await pressOn(ui, 'Pin to top')
  t.deepStrictEqual(saved, [['#varna']], 'saved')
  t.equal(order(), 'varna first', 'pinned goes to the top')

  ui.clear(varna)
  t.equal(order(), 'varna first', 'a swipe leaves a pinned chat where it is')

  ui.pin(varna, false)
  t.deepStrictEqual(saved.at(-1), [], 'unpinned')
  t.equal(order(), 'sofia first')
})

test('a chat swiped away comes back with a message sent before the last one', async (t) => {
  const ntfy = new FakeNtfy()
  const alerts = 'https://ntfy.example.org/alerts'
  const messenger = new Messenger({ ntfy: ntfy as never, topics: [alerts] })
  const ui = new Ui(messenger, actions(), { compact: true })
  const window = new Window(380, 800)
  window.content(ui.root)
  window.show()
  t.teardown(() => window.hide())
  ntfy.hear(alerts, 'door opened')
  ui.clear(messenger.contacts.get(alerts)!)
  ui.render()
  t.notOk(low(texts(ui.root)).includes('alerts'))

  ntfy.hear(alerts, 'sent while ekho was closed', Date.now() - 60_000)
  ui.render()
  t.ok(texts(ui.root).includes('alerts'))
})

// A chat's row, and a finger on it: where it is on the screen, though a touch
// is reported where it lands on the row, which moves with it.
function swiping(t: any, opts: object = {}) {
  const messenger = new Messenger({ ircChannels: ['#sofia', '#varna'] })
  const ui = new Ui(messenger, actions(), { compact: true, ...opts })
  const cleared: string[] = []
  // Kept, not cleared, so a test swipes the same row again.
  ui.clear = (contact: any) => cleared.push(contact.id)
  const window = new Window(380, 800)
  window.content(ui.root)
  window.show()
  t.teardown(() => {
    window.hide()
    setHoldTouch(() => {})
  })
  const held: boolean[] = []
  setHoldTouch((_node, on) => held.push(on))
  ui.render()

  const row = (name = '#sofia') => pressable(ui._chats.root, name)!
  const at = (name?: string) => row(name)?.style.transform?.[0]?.translateX ?? 0
  // Until nothing slides, however slow the machine.
  const settled = async () => {
    const places = () => [at(), at('#varna')].join()
    for (let was = '', same = 0; same < 4; was = places()) {
      await new Promise((r) => setTimeout(r, 100))
      same = places() === was ? same + 1 : 0
    }
  }
  // From 200, 100 by each step in turn, then let go.
  const touch = async (
    moves: [number, number][],
    end: 'pointerup' | 'pointercancel' = 'pointerup',
    name?: string
  ) => {
    const node = row(name)
    const from = at(name)
    const shift = () => (node.style.transform?.[0]?.translateX ?? 0) - from
    const on = (x: number, y: number) => ({ x: x - shift(), y, pointerType: 'touch' })
    node.emit('pointerdown', on(200, 100))
    for (const [x, y] of moves) node.emit('pointermove', on(x, y))
    const [x, y] = moves.at(-1) ?? [200, 100]
    node.emit(end, on(x, y))
    await settled()
  }
  // What's behind a row swiped open.
  const button = (name: string) => pressable(ui._chats.root, name)
  return { messenger, ui, cleared, held, row, at, touch, button, settled }
}

test('a chat swiped sideways keeps the finger, up or down gives it to the list', async (t) => {
  const { held, at, touch, cleared } = swiping(t)
  await touch([
    [199, 92],
    [150, 95],
    [40, 96]
  ])
  t.deepStrictEqual(held, [true, false], 'held as it lands, given back once it goes up')
  t.equal(at(), 0, 'and the row never moved, sideways as it went after')
  t.deepStrictEqual(cleared, [])

  held.length = 0
  await touch([
    [192, 109],
    [150, 140],
    [110, 190]
  ])
  t.deepStrictEqual(held, [true], 'a slanted swipe is the row to its end')
  t.equal(at(), -160, 'open')
})

test('a chat swiped left opens pin and remove, and only a long swipe removes by itself', async (t) => {
  const { ui, at, touch, button, cleared } = swiping(t)
  await touch([
    [180, 101],
    [165, 102]
  ])
  t.equal(at(), 0, 'let go short: back in its place')

  await touch([
    [180, 101],
    [120, 104]
  ])
  t.equal(at(), -160, 'open on two')
  t.deepStrictEqual(cleared, [], 'with nothing removed')
  await tapped(button('Remove'))
  await until(() => cleared.length === 1)
  t.deepStrictEqual(cleared, ['#sofia'])

  await touch(
    [
      [180, 101],
      [120, 104]
    ],
    'pointerup',
    '#varna'
  )
  await tapped(button('Pin'))
  await until(() => ui.pinned.length === 1)
  t.deepStrictEqual(ui.pinned, ['#varna'])
})

test('a long swipe left removes a chat, though not one the list took', async (t) => {
  const { touch, cleared, at } = swiping(t)
  const far: [number, number][] = [
    [150, 101],
    [-80, 120]
  ]
  await touch(far, 'pointercancel')
  t.deepStrictEqual(cleared, [])
  t.equal(at(), -160, 'open, to say')
  await touch([], 'pointerup')
  t.equal(at(), 0, 'a tap shuts it')
  await touch(far)
  t.deepStrictEqual(cleared, ['#sofia'])
})

test('a chat swiped off the list can be put back', async (t) => {
  const messenger = new Messenger({ ircChannels: ['#sofia'] })
  const ui = new Ui(messenger, actions(), { compact: true })
  t.teardown(() => clearTimeout(ui._chats._forget!))
  let saved = 0
  ui.on('clear', () => saved++)
  ui.render()
  const sofia = messenger.contacts.get('#sofia')!
  const listed = () => texts(ui._chats._list).includes('#sofia')
  ui._chats._remove(sofia)
  t.notOk(listed())
  t.ok(texts(ui._chats._removed).includes('Removed #sofia. Nothing in it is deleted.'))
  await tapped(pressable(ui._chats._removed, 'Undo'))
  t.ok(listed())
  t.equal(saved, 2, 'and saved both times')
  t.equal(ui._chats._removed.style.display, 'none')
})

// What ekho takes, counted already, and what was asked of it.
function sized(chats: object) {
  const did: string[] = []
  return {
    did,
    sizes: {
      total: 64_000_000,
      free: 12_000_000_000,
      photos: 20_000_000,
      pictured: 12,
      previews: 9_000_000,
      languages: { 'bg-en': 31_000_000 },
      files: 0,
      chats
    },
    count: async () => {},
    clearPreviews: async () => void did.push('previews'),
    clearChat: async (id: string) => void did.push('chat ' + id),
    removeLanguage: async (pair: string) => void did.push('language ' + pair),
    dropChat: async (id: string) => void did.push('drop ' + id)
  }
}

test('storage says what ekho takes, chat by chat, and clears only what is tapped', async (t) => {
  const messenger = new Messenger({ ircChannels: ['#hut'] })
  const ui = new Ui(messenger, actions(), { compact: true })
  const ana = messenger.contacts.add({ nick: 'ana', name: 'ana', saved: true })
  ui.open('settings')
  t.notOk(low(texts(ui.root)).includes('storage'), 'nothing to say yet')

  const small = { photos: 0, previews: 0, messages: 900 }
  const storage = sized({
    [ana.id]: { photos: 20_000_000, previews: 1_000_000, messages: 40_000 },
    '#hut': small
  })
  ui.storage = storage as never
  ui.render()
  t.ok(texts(ui.root).includes('64 MB'))
  ui.showStorage()
  const shown = texts(ui._storage.root)
  for (const words of ['64 MB', '12 GB free on this device', '12 photos', 'Bulgarian to English']) {
    t.ok(shown.includes(words), words)
  }
  t.ok(shown.includes('ana'))
  t.notOk(low(shown).includes('#hut'), 'not worth listing')
  t.notOk(low(shown).includes('for linked devices'), 'none kept')
  await tapped(pressable(ui._storage.root, 'Clear'))
  await tapped(pressable(ui._storage.root, 'Remove'))
  t.deepStrictEqual(storage.did, ['previews', 'language bg-en'])

  // Yours to say twice: photos you sent are nowhere else.
  await tapped(pressable(ui._storage._body, 'ana'))
  t.ok(texts(ui._storage.root).includes('21 MB'))
  await tapped(pressable(ui._storage.root, 'Clear photos and previews'))
  t.equal(storage.did.length, 2)
  await tapped(pressable(ui._storage.root, 'Yes, clear them'))
  t.equal(storage.did.at(-1), 'chat ' + ana.id)

  t.ok(ui.goBack())
  t.equal(ui.page, 'storage')
  t.ok(texts(ui._storage.root).includes('64 MB'), 'back to all of it')
  t.ok(ui.goBack())
  t.equal(ui.page, 'settings')
})

test('how long chats are kept is asked once, and nothing goes before a yes', async (t) => {
  const messenger = new Messenger({ ircChannels: ['#hut'] })
  const ui = new Ui(messenger, actions(), { compact: true })
  const old = Date.now() - 40 * 24 * 60 * 60_000
  const chat = (name: string) => {
    const contact = messenger.contacts.add({ nick: name, name, saved: true })
    for (const text of ['long ago', 'today']) messenger.send(contact, text).state = 'sent'
    messenger.thread(contact)[0].time = old
    return contact
  }
  const [ana, mia] = [chat('ana'), chat('mia')]
  ui.render()
  const has = (words: string) => seen(ui.root).some((line) => low(line).includes(low(words)))
  t.notOk(has('keep older private messages'), 'nothing to choose with yet')
  ui.trimmer = new Trimmer(messenger)
  ui.render()
  await tapped(pressable(ui._chats.root, 'Keep older private messages? ›'))
  t.equal(ui.page, 'kept')

  await tapped(pressable(ui._kept.root, 'A month'))
  t.ok(has('Delete 2 messages older than a month?'))
  t.equal(ui.trimmer.kept, null)
  await tapped(pressable(ui._kept.root, 'Not now'))
  t.notOk(has('2 messages are older'))
  t.equal(messenger.thread(ana).length, 2)

  // Asked and left: it isn't half agreed to when back.
  await tapped(pressable(ui._kept.root, 'A month'))
  ui.open('chats')
  t.ok(has('Keep older private messages'), 'asked until they say')
  ui.open('kept')
  t.notOk(has('2 messages are older'))

  // One chat kept its own way first.
  ui.showInfo(ana)
  await tapped(pressable(ui._contact.root, 'Older messages'))
  t.equal(ui.page, 'chat-kept')
  await tapped(pressable(ui._chatKept.root, 'Everything'))
  t.equal(ana.kept, 'all')
  ui.open('kept')
  await tapped(pressable(ui._kept.root, 'A month'))
  t.ok(has('Delete 1 message older than a month?'))
  await tapped(pressable(ui._kept.root, 'Yes, delete them'))
  t.equal(ui.trimmer.kept, 'month')
  t.equal(messenger.thread(mia).length, 1)
  t.equal(messenger.thread(ana).length, 2, 'its own way')
  ui.open('chats')
  t.notOk(has('keep older private messages'))

  ui.openKept(ana)
  await tapped(pressable(ui._chatKept.root, 'Delete the messages'))
  t.equal(messenger.thread(ana).length, 2)
  await tapped(pressable(ui._chatKept.root, 'Yes, delete them'))
  t.equal(messenger.thread(ana).length, 0)
  t.notEqual(messenger.contacts.get(ana.id), null, 'still someone')
})

test('storage says what is kept for linked devices, never more than there is', (t) => {
  const messenger = new Messenger({ ircChannels: ['#hut'] })
  const ui = new Ui(messenger, actions(), { compact: true })
  const storage: any = sized({ '#hut': { photos: 0, previews: 0, messages: 900_000 } })
  storage.sizes.linked = 2_000_000
  ui.storage = storage
  ui.showStorage()
  const shown = () => texts(ui._storage.root)
  for (const words of [
    '900 KB',
    'For linked devices',
    '2 MB',
    'What this device shares with them',
    '1.1 MB'
  ]) {
    t.ok(shown().includes(words), words)
  }
  storage.sizes = { ...storage.sizes, linked: 90_000_000 }
  ui.render()
  t.ok(shown().includes('3.1 MB'), 'never more than there is')
})

test('a topic you left stays where it was in the list, to undo, and in storage to delete', async (t) => {
  const ntfy = new FakeNtfy()
  const [alerts, builds] = ['https://ntfy.example.org/alerts', 'https://ntfy.example.org/builds']
  const setup = { ...fresh(), ntfy: [alerts, builds] }
  const messenger = new Messenger({ ntfy: ntfy as never, topics: [alerts, builds] })
  const ui: any = new Ui(
    messenger,
    actions({
      unfollowTopic(url: string) {
        setup.ntfy = setup.ntfy.filter((one) => one !== url)
        messenger.unfollowTopic(url)
        ui.render()
      },
      followTopic(url: string) {
        messenger.followTopic(url)
        setup.ntfy = [...setup.ntfy, url]
        ui.render()
      }
    }),
    { compact: true, setup }
  )
  t.teardown(() => clearTimeout(ui._chats._forget!))
  ntfy.hear(alerts, 'front door: opened')
  ui.open('ntfy')

  await tapped(pressable(ui._ntfy._body, 'Unfollow'))
  const left = 'You left alerts. Its messages go in a week.'
  const listed = () =>
    texts(ui._ntfy._body).filter((words) => [left, alerts, builds].includes(words))
  t.deepStrictEqual(listed(), [left, builds])
  t.ok(texts(ui._chats._removed).includes(left), 'said under chats too')

  const storage = sized({})
  ui.storage = storage
  ui.showStorage()
  await tapped(pressable(ui._storage.root, 'Delete now'))
  t.deepStrictEqual(storage.did, [])
  await tapped(pressable(ui._storage.root, 'Yes, delete'))
  t.deepStrictEqual(storage.did, ['drop ' + alerts])

  ui.open('ntfy')
  await tapped(pressable(ui._ntfy._body, 'Undo'))
  t.deepStrictEqual(listed(), [alerts, builds])
  t.equal(messenger.thread(messenger.contacts.get(alerts)!).length, 1)
})

test('a request swiped open and dragged shut stays shut', async (t) => {
  const { messenger, ui, touch, at } = swiping(t)
  const stream = new FakeStream()
  messenger.setIrc(new Irc(stream as never, { nick: 'ana' }))
  stream.serve(':irc.example.net 001 ana :Welcome\r\n')
  stream.serve(':mira!u@h PRIVMSG ana :hello\r\n')
  ui.showRequests(true)
  ui.render()
  await touch(
    [
      [180, 101],
      [120, 104]
    ],
    'pointerup',
    'mira'
  )
  t.equal(at('mira'), -80)
  await touch(
    [
      [220, 101],
      [330, 104]
    ],
    'pointerup',
    'mira'
  )
  stream.serve(':mira!u@h PRIVMSG ana :again\r\n')
  ui.render()
  t.equal(at('mira'), 0, 'drawn anew as it was left')
})

test('a click beside a row moved aside, on a Mac, is on the button there', (t) => {
  const act = (name: string) => ({ name, icon: 'pin' as const, run: () => {} })
  const acts = [act('pin'), act('remove')]
  t.equal(under(100, 380, -160, acts), null, 'on the row')
  t.equal(under(230, 380, -160, acts)!.name, 'pin')
  t.equal(under(370, 380, -160, acts)!.name, 'remove')
  t.equal(under(370, 380, 0, acts), null, 'in its place')
  t.equal(under(290, 380, -200, acts)!.name, 'pin', 'still sliding: the buttons stay put')
})

test('the scrollbar is out of the way of a chat swiped open', async (t) => {
  const { ui, touch } = swiping(t)
  const rail = () => ui._chats._list._rail.style.display
  await touch([
    [180, 101],
    [120, 104]
  ])
  t.equal(rail(), 'none')
  await touch([])
  t.equal(rail(), 'flex')
})

test('a tap that slips a little sideways still opens the chat', async (t) => {
  const { ui, touch, at } = swiping(t)
  const picked: string[] = []
  ui.pick = (contact: any) => picked.push(contact.id)
  for (const x of [189, 211]) await touch([[x, 101]])
  t.deepStrictEqual(picked, ['#sofia', '#sofia'])
  t.equal(at(), 0)
})

test('a second finger put on a chat moves nothing', async (t) => {
  const { row, at, cleared, settled } = swiping(t)
  const node = row()
  const on = (x: number, pointerId: number) => ({ x, y: 100, pointerId, pointerType: 'touch' })
  node.emit('pointerdown', on(40, 0))
  node.emit('pointerdown', on(330, 1))
  node.emit('pointermove', on(41, 0))
  node.emit('pointermove', on(330, 1))
  node.emit('pointerup', on(330, 1))
  node.emit('pointerup', on(41, 0))
  await settled()
  t.equal(at(), 0)
  t.deepStrictEqual(cleared, [])
})

test('a chat swiped open stays open as a line comes in', async (t) => {
  const { messenger, ui, touch, row, at } = swiping(t)
  await touch([
    [180, 101],
    [120, 104]
  ])
  const before = row()
  messenger.send(messenger.contacts.get('#sofia')!, 'a line')
  ui.render()
  t.ok(row() !== before, 'drawn anew')
  t.equal(at(), -160)
})

test('undoing the removal of the chat open beside the list opens it again', async (t) => {
  const messenger = new Messenger({ ircChannels: ['#sofia', '#varna'] })
  const ui = new Ui(messenger, actions(), { compact: false })
  t.teardown(() => clearTimeout(ui._chats._forget!))
  const sofia = messenger.contacts.get('#sofia')!
  ui.select(sofia)
  ui.render()
  ui._chats._remove(sofia)
  t.equal(ui.selected, null)
  await tapped(pressable(ui._chats._removed, 'Undo'))
  t.equal(ui.selected, sofia)

  ui._chats._remove(sofia)
  const varna = messenger.contacts.get('#varna')!
  ui.select(varna)
  await tapped(pressable(ui._chats._removed, 'Undo'))
  t.equal(ui.selected, varna, 'but not over one opened since')
})

test('a message request swiped right goes back to chats', async (t) => {
  const { messenger, ui, touch, button } = swiping(t)
  const stream = new FakeStream()
  messenger.setIrc(new Irc(stream as never, { nick: 'ana' }))
  stream.serve(':irc.example.net 001 ana :Welcome\r\n')
  stream.serve(':mira!u@h PRIVMSG ana :hello\r\n')
  let back = 0
  ui.swipeBack = () => back++
  ui.showRequests(true)
  ui.render()
  await touch(
    [
      [220, 101],
      [290, 104]
    ],
    'pointerup',
    'mira'
  )
  t.equal(back, 1)
  await touch(
    [
      [180, 101],
      [120, 104]
    ],
    'pointerup',
    'mira'
  )
  t.ok(button('Remove'))
  t.notOk(button('pin'), 'one thing to do with it')
})

test('a pinned chat swiped left is only unpinned, however far it goes', async (t) => {
  const { ui, touch, cleared, at, button } = swiping(t, { pinned: ['#sofia'] })
  await touch([
    [150, 101],
    [-80, 120]
  ])
  t.deepStrictEqual(cleared, [])
  t.equal(at(), -80, 'room for one')
  t.equal(button('remove'), null)
  await tapped(button('Unpin'))
  await until(() => ui.pinned.length === 0)
  t.deepStrictEqual(ui.pinned, [])
})

test('one chat is open at a time, and scrolling shuts it', async (t) => {
  const { ui, touch, at, settled } = swiping(t)
  const open: [number, number][] = [
    [180, 101],
    [120, 104]
  ]
  await touch(open)
  await touch(open, 'pointerup', '#varna')
  t.equal(at(), 0, 'the other opened')
  t.equal(at('#varna'), -160)
  ui._chats._list.emit('scroll', { x: 0, y: 0 })
  await settled()
  t.equal(at('#varna'), -160, 'not by the list being drawn')
  ui._chats._list.emit('scroll', { x: 0, y: 40 })
  await settled()
  t.equal(at('#varna'), 0)
})

test('a chat swiped right is read, and swiped again is unread', async (t) => {
  const { messenger, touch, at } = swiping(t)
  const stream = new FakeStream()
  messenger.setIrc(new Irc(stream as never, { nick: 'ana' }))
  stream.serve(':irc.example.net 001 ana :Welcome\r\n')
  const sofia = messenger.contacts.get('#sofia')!
  const right: [number, number][] = [
    [220, 101],
    [290, 110]
  ]
  await touch(right)
  t.equal(messenger.unread(sofia), 0, 'nothing in it to read')

  stream.serve(':mira!u@h PRIVMSG #sofia :one\r\n')
  stream.serve(':mira!u@h PRIVMSG #sofia :two\r\n')
  await until(() => messenger.unread(sofia) === 2)
  await touch(right)
  t.equal(messenger.unread(sofia), 0, 'read')
  t.equal(at(), 0, 'and back in its place')
  await touch(right)
  t.equal(messenger.unread(sofia), 1, 'unread, to come back to')
  await touch([
    [220, 101],
    [235, 102]
  ])
  t.equal(messenger.unread(sofia), 1, 'let go short: as it was')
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

test('a paste over irc shows as one message, growing as its lines come', (t) => {
  const messenger = new Messenger({ ircChannels: ['#hills'] })
  const stream = new FakeStream()
  messenger.setIrc(new Irc(stream as never, { nick: 'ana' }))
  stream.serve(':irc.example.net 001 ana :Welcome\r\n')
  const georgi = messenger.addContact({ nicks: ['georgi'], saved: true })
  const ui = new Ui(messenger, actions(), { compact: true })
  const window = new Window(380, 800)
  window.content(ui.root)
  window.show()
  t.teardown(() => window.hide())
  ui.select(georgi)

  const say = (line: string) => stream.serve(':georgi!u@h PRIVMSG ana :' + line + '\r\n')
  say('Packing list:')
  ui.render()
  t.ok(texts(ui.root).includes('Packing list:'))
  say('    rope, 30 m')
  say('    two lamps')
  ui.render()
  t.ok(texts(ui.root).includes('Packing list:\n    rope, 30 m\n    two lamps'))
  t.notOk(low(texts(ui.root)).includes('packing list:'), 'not beside its first line alone')
})

test('a long conversation opens on its latest, and shows earlier ones on asking', async (t) => {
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
  const first = shown().length
  t.ok(first > 5 && first < 30, 'as many as fill the screen at once, on opening')
  t.equal(shown().at(-1)!.text, 'message 119', 'the latest')
  await until(() => shown().length === 40)
  t.equal(shown().length, 40, 'then the latest 40')
  t.equal(shown()[0].text, 'message 80')

  thread.earlier()
  t.equal(shown().length, 80, '40 more on asking')
  thread.earlier()
  t.equal(shown().length, 120, 'then the rest')

  // Another screen, and back: the latest again, still drawn.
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

test('a tapped chat shows its page first, and its messages once they fill it', async (t) => {
  const messenger = new Messenger()
  const ui = new Ui(messenger, actions(), { compact: true })
  const window = new Window(380, 800)
  window.content(ui.root)
  window.show()
  t.teardown(() => window.hide())

  const radio = new FakeRadio()
  messenger.setRadio(radio as never)
  const hear = (from: string, name: string, words: string) =>
    radio.emit('message', { from, name, text: words, snr: 1, rssi: -90, hops: 0, direct: true })
  for (let i = 0; i < 60; i++) hear('!a1b2c3d4', 'ivan', 'message ' + i)
  hear('!0b0b0b0b', 'bo', 'just one')
  const ivan = messenger.contacts.byNode('!a1b2c3d4')!
  const bo = messenger.contacts.byNode('!0b0b0b0b')!
  const nobody = messenger.addContact({ alias: 'ana', nicks: ['ana'] })
  const thread = ui._thread as any
  const covered = () => thread._cover.style.display !== 'none'
  const shown = () => texts(thread._list)

  ui.pick(bo)
  t.equal(ui.page, 'thread')
  t.ok(texts(thread.root).includes('bo'), 'whose it is, at once')
  t.ok(covered(), 'with nothing in it yet')
  t.notOk(low(shown()).includes('just one'), 'not waited for')
  ui.render()
  t.notOk(low(shown()).includes('just one'), 'a redraw meanwhile waits for it too')
  await until(() => !covered())
  t.ok(shown().includes('just one'))

  // Over the last chat, which is neither seen nor tapped.
  ui.back()
  ui.pick(ivan)
  t.ok(texts(thread.root).includes('ivan'))
  t.ok(covered())
  await until(() => !covered())
  t.ok(shown().includes('message 59'), 'the latest')
  t.ok(thread._views.size >= thread._screenful(ivan, messenger.thread(ivan)), 'a screenful')
  t.notOk(low(shown()).includes('just one'))
  await until(() => thread._views.size === 40)

  // The one last here is still drawn.
  ui.back()
  ui.pick(ivan)
  t.notOk(covered(), 'nothing to wait for')
  t.ok(shown().includes('message 59'))

  // Left before it came, and back to it; then gone to from a notification.
  ui.back()
  ui.pick(bo)
  ui.back()
  ui.pick(bo)
  await until(() => !covered())
  t.ok(shown().includes('just one'))
  ui.pick(ivan)
  ui.arrive(ivan)
  t.notOk(covered(), 'all there at once from a notification')
  t.ok(shown().includes('message 59'))

  // One of its messages gone to before any of it came.
  ui.back()
  ui.pick(bo)
  ui.pick(ivan)
  thread.goTo(messenger.thread(ivan)[2])
  t.notOk(covered())
  await new Promise((resolve) => setTimeout(resolve, 60))
  t.ok(shown().includes('message 2'), 'it, not the end')

  ui.back()
  ui.pick(nobody)
  await until(() => !covered())
  t.equal(thread._views.size, 0, 'one with nothing in it')
})

test('a chat gone to from a notification is there at once, and one tapped slides in', (t) => {
  const messenger = new Messenger()
  const ana = messenger.addContact({ name: 'Ana', nicks: ['ana'], saved: true })
  const ui = new Ui(messenger, actions(), { compact: true, setup: fresh() })
  const window = new Window(380, 800)
  window.content(ui.root)
  window.show()
  t.teardown(() => window.hide())
  const aside = () => ui._thread.root.style.transform?.[0].translateX ?? 0

  ui.arrive(ana)
  t.equal(ui.selected, ana)
  t.equal(aside(), 0, 'in its place')
  ui.back()
  ui.select(ana)
  t.ok(aside() > 0, 'on its way in')
})

test('a chat left while it fills in goes on once back, and keeps its place over a feed', async (t) => {
  const topic = 'https://ntfy.example.net/alerts'
  const messenger = new Messenger({
    ircChannels: ['#hills'],
    ntfy: new FakeNtfy() as never,
    topics: [topic],
    now: typing()
  })
  const stream = new FakeStream()
  messenger.setIrc(new Irc(stream as never, { nick: 'ana' }))
  stream.serve(':irc.example.net 001 ana :Welcome\r\n')
  for (let i = 0; i < 60; i++) stream.serve(':ivo!u@h PRIVMSG #hills :line ' + i + '\r\n')
  const feed = messenger.contacts.get(topic)!
  const ui = new Ui(messenger, actions(), { compact: true, setup: fresh() })
  const window = new Window(380, 800)
  window.content(ui.root)
  window.show()
  t.teardown(() => window.hide())
  const hills = messenger.contacts.get('#hills')!
  const thread = ui._thread as any
  ui.select(hills)
  t.ok(thread._views.size < 40)
  ui.toggleInfo()
  await new Promise((resolve) => setTimeout(resolve, 100))
  ui.goBack()
  await until(() => thread._views.size === 40)
  t.equal(thread._views.size, 40, 'all of its page')

  await laid(ui)
  thread._list.contentOffset = { y: 900 }
  await new Promise((resolve) => setTimeout(resolve, 200))
  ui.select(feed)
  ui.goBack()
  ui.select(hills)
  t.equal(thread._views.size, 40, 'as it was')
})

test('a list that can not be scrolled far enough yet is drawn where it is going', (t) => {
  const messenger = new Messenger({ ircChannels: ['#hills'] })
  const ui = new Ui(messenger, actions(), { compact: true, setup: fresh() })
  const { _list: list } = ui._thread as any
  const drawn = () => list.content.style.transform?.[0]?.translateY ?? 0
  list.nudge(120)
  t.equal(drawn(), -120)
  list.nudge(0)
  t.equal(drawn(), 0)
})

test('a chat with nothing said yet is its name and what it is, with no empty line under it', (t) => {
  const messenger = new Messenger({ ircChannels: ['#sofia', '#varna'] })
  const ui = new Ui(messenger, actions(), { compact: true })
  const [said, quiet] = ['#sofia', '#varna'].map((id) => messenger.contacts.get(id)!)
  messenger._push(said, {
    id: 1,
    contact: said.id,
    from: 'ivan',
    text: 'going up',
    via: 'irc',
    state: 'received',
    reason: null,
    address: 'ivan'
  } as never)
  ui.render()
  // The name's line, and the one under it if there is one.
  const under = (contact: any) => {
    const walk = (node: any): number | null => {
      const kids = node.children ?? []
      const at = kids.findIndex((k: any) =>
        (k.children ?? []).some((c: any) => c.text === contact.name)
      )
      if (at !== -1) return kids.length - at - 1
      for (const kid of kids) {
        const found = walk(kid)
        if (found !== null) return found
      }
      return null
    }
    return walk(ui._chats._row(contact))
  }
  // Its name and what it is; the line that's there is for what they wrote.
  t.equal(texts(ui._chats._row(quiet)).filter((words) => words !== '').length, 2)
  t.ok(texts(ui._chats._row(said)).length > 1)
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

test('a reaction reads as one on chats, with who from in a channel', (t) => {
  const messenger = new Messenger({ mesh: true })
  const ui = new Ui(messenger, actions(), { compact: true })
  const radio = new FakeRadio()
  messenger.setRadio(radio as never)
  messenger.setRadioChannels([{ index: 0, name: '', role: 1, private: false }])
  radio.emit('message', {
    from: '!a1b2c3d4',
    name: 'ivan',
    text: '↩️ "maria|mt: anyone around...": 👍',
    snr: 1,
    rssi: -90,
    hops: 0,
    direct: false,
    channel: 0
  })
  ui.render()
  const lines = () => texts(ui._chats._list.content)
  t.ok(lines().includes('ivan reacted 👍 to “anyone around…”'))
  const heard = { snr: 1, rssi: -90, hops: 0, direct: false, channel: 0 }
  const more = { from: '!a1b2c3d4', name: 'ivan', text: '😅', id: 9, reply: 8, emoji: true }
  radio.emit('message', { ...heard, ...more })
  ui.render()
  t.ok(lines().includes('ivan reacted 😅'), 'on a message not here')
  messenger.send(messenger.channel!, '↩️ "ivan: see you": ✅')
  ui.render()
  t.ok(lines().includes('you reacted ✅ to “see you”'))
  ui.select(messenger.channel!)
  t.ok(texts(ui.root).includes('Reacted 😅'), 'and in the chat')
})

test('opening ekho shows who was around and the way it sent, until it is sure', async (t) => {
  const ways: Record<string, WayState> = { lora: 'coming', irc: 'coming' }
  const time = clock()
  const messenger = new Messenger()
  const ana = messenger.addContact({ name: 'ana', nicks: ['ana'] })
  const ivo = messenger.addContact({ name: 'ivo', nodes: ['!a1b2c3d4'] })
  const bo = messenger.addContact({ name: 'bo', nicks: ['bo'] })
  const steady = new Steady({
    state: (way) => ways[way] ?? 'down',
    now: time.now,
    shown: ['way lora', 'way irc', 'here ' + ana.id, 'here ' + ivo.id, 'here gone']
  })
  t.teardown(() => steady.stop())
  const radio = new Link('radio', () => new Promise(() => {}))
  radio.start()
  const presence = new Presence(messenger.heard)
  const ui = new Ui(messenger, actions(), { radio, steady, presence, compact: true })
  const said = () => [ana, ivo, bo].map((c) => ui.reachLine(c))

  t.deepStrictEqual(said(), ['online', 'online', 'offline'])
  t.equal(ui.overview().head, 'radio')
  steady.begin()

  // IRC first, as it often is: neither the line nor the radio's people move.
  const stream = new FakeStream()
  messenger.setIrc(new Irc(stream as never, { nick: 'dom' }))
  stream.serve(':irc.example.net 001 dom :Welcome\r\n')
  ways.irc = 'up'
  steady.check()
  t.equal(ui.overview().head, 'radio')
  t.deepStrictEqual(said(), ['online', 'online', 'offline'])
  t.equal(ui.role('lora'), 'loading')
  // Which way a message really goes is never the old one.
  t.equal(messenger.routeFor(ana), 'irc')

  presence.names('#sofia', ['bo'])
  time.tick(10_000)
  t.deepStrictEqual(said(), ['offline', 'online', 'online'], 'irc has said who is there')

  // The radio can't be found.
  ways.lora = 'down'
  t.deepStrictEqual(said(), ['offline', 'offline', 'online'])
  t.equal(ui.overview().head, 'irc')
  t.deepStrictEqual(ui.shown().sort(), ['here ' + bo.id, 'nick bo', 'way irc'].sort())
})

test('a linked mac keeps showing what the phone last said, until it says otherwise', (t) => {
  const time = clock()
  const messenger = new Messenger()
  const ana = messenger.addContact({ name: 'ana', nicks: ['ana'] })
  const status = {
    radio: true,
    irc: true,
    heard: 2,
    route: 'lora' as const,
    live: ['lora', 'irc'] as never[]
  }
  const linking = { role: 'linked' as const, online: false, error: null }
  const steady = new Steady({
    state: (way): WayState => {
      if (!ui.linking.online || messenger.remote === null) return 'coming'
      return messenger.remote.coming?.includes(way) ? 'coming' : 'up'
    },
    now: time.now,
    ways: ['phone', 'lora', 'irc'],
    shown: ['phone', 'way lora', 'way irc', 'here ' + ana.id]
  })
  t.teardown(() => steady.stop())
  const ui = new Ui(messenger, actions(), {
    steady,
    phone: { status, near: [ana.id] },
    compact: true
  })
  ui.setLinking({ ...ui.linking, ...linking })
  steady.begin()
  t.equal(ui.overview().head, 'radio')
  t.equal(ui.overview().loading, 'finding your phone')
  t.equal(ui.reachLine(ana), 'online')
  t.deepStrictEqual(ui.phoneNow(), { status, near: [ana.id] }, 'kept for the next start')

  // Found, with nothing new to say: nobody goes.
  ui.setLinking({ ...ui.linking, online: true })
  time.tick(120_000)
  t.equal(ui.reachLine(ana), 'online')
  t.equal(ui.overview().head, 'radio')
  t.equal(ui.overview().loading, undefined, 'the phone is there')

  // Its radio drops and is coming back: the line stays, and what a message
  // would take is as the phone says.
  const without = { ...status, radio: false, route: 'irc' as const, live: ['irc'] as never[] }
  messenger.setRemote({ ...status })
  steady.check()
  messenger.setRemote({ ...without, coming: ['lora'] })
  t.equal(ui.overview().head, 'radio')
  t.equal(ui.overview().loading, 'radio loading', 'and never said to be sending over it')
  t.equal(messenger.route(), 'irc')
  time.tick(60_000)
  t.equal(ui.overview().head, 'irc', 'not back after a minute')

  // The phone goes for good: nobody can be seen from here.
  ui.setLinking({ ...ui.linking, online: false })
  steady.check()
  t.equal(ui.reachLine(ana), 'online')
  time.tick(60_000)
  t.equal(ui.reachLine(ana), 'offline')
  t.equal(ui.overview().head, 'offline')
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
  ui.open('settings')

  // Connected, with nobody in range: not off.
  const fake = new FakeRadio()
  messenger.setRadio(fake as never)
  t.equal(ui.role('lora'), 'no radios nearby')
  ui.render()
  t.ok(texts(ui.root).includes('Not connected'), 'on settings')
  ui.open('radio')
  t.ok(texts(ui.root).includes('No radios nearby'), 'and on its own screen')
  ui.open('settings')

  // A node heard: LoRa takes over, IRC stands ready.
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
  t.equal(ui.overview().why, '1 radio heard')
  t.equal(ui.role('lora'), 'in use')
  t.equal(ui.role('irc'), 'ready')
  ui.render()

  // Under a name: whether they're around, not their addresses.
  const ivan = messenger.contacts.byNode('!a1b2c3d4')!
  t.equal(ui.reachLine(ivan), 'online', 'heard on the radio: online')
  ui.select(ivan)
  ui.open('chats')
})

test('onboarding: radio and IRC start off, each set up from the ways page, nothing joined unless chosen', (t) => {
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
  t.equal(setup.lora, false, 'the radio is off')
  t.equal(setup.irc, false, 'IRC is off')
  onboarding.next()
  t.equal(onboarding.step, 'ways')
  t.deepStrictEqual(onboarding.steps(), ['welcome', 'ways'])
  let shown = texts(ui.root)
  t.ok(shown.includes('A Meshtastic radio · off'))
  t.ok(shown.includes('A server you choose · off'))

  // The radio set up, then turned off again: back on the ways page.
  onboarding.setUp('lora')
  t.equal(onboarding.step, 'radio')
  t.equal(setup.lora, true)
  onboarding.turnOff('lora')
  t.equal(onboarding.step, 'ways')
  t.equal(setup.lora, false)

  // IRC: no server suggested; logging in without one says what's missing.
  onboarding.setUp('irc')
  t.equal(onboarding.step, 'irc')
  t.equal(setup.irc, true)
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
  onboarding.goTo('channels')
  ui.setServerChannels([
    { name: '#general', users: 214, topic: '' },
    { name: '#city', users: 38, topic: '' }
  ])
  ui.render()
  t.deepStrictEqual(toggled, [])
  t.equal(ui.goBack(), true)
  t.equal(onboarding.step, 'irc', 'back from channels to IRC')
  onboarding.goTo('channels')
  onboarding.next()
  t.equal(onboarding.step, 'ways', 'done comes back to the ways page')
  shown = texts(ui.root)
  t.ok(shown.includes('Not logged in yet'))
  const next = pressable(ui.root, 'Done')!
  t.equal(next.style.alignItems, 'center', 'with its word in the middle')

  onboarding.next()
  t.ok(finished)
  t.equal(ui.page, 'chats')
  t.deepStrictEqual(toggled, [], 'still nothing joined')
})

test('onboarding: a device links to one set up already instead, and setup is done', (t) => {
  const asked: string[] = []
  let finished = false
  const ui = new Ui(
    new Messenger(),
    actions({
      joinLink: (code: string) => asked.push(code),
      finishOnboarding() {
        finished = true
      }
    }),
    { onboarded: false, setup: fresh() }
  )
  const onboarding = ui.onboarding
  const window = new Window(380, 800)
  window.content(ui.root)

  onboarding.goTo('link')
  t.equal(onboarding.step, 'link')
  onboarding._code.value = 'nope'
  onboarding.join()
  t.equal(ui.linking.error, 'a code is ten letters and numbers')
  onboarding._code.value = 'ABCDE-FGHJK'
  onboarding.join()
  t.deepStrictEqual(asked, ['abcdefghjk'])

  t.ok(ui.goBack(), 'back to the welcome')
  t.equal(onboarding.step, 'welcome')

  onboarding.goTo('link')
  ui.setLinking({ ...ui.linking, role: 'linked', online: true, error: null })
  t.ok(finished, 'linked: setup is done')
  t.equal(ui.page, 'chats')
})

test('linked: settings shows what the phone can send on, and places and topics to follow', (t) => {
  const messenger = new Messenger({ mesh: true, ircChannel: '#bulgaria' })
  const ui = new Ui(messenger, actions(), { compact: true })
  const window = new Window(380, 800)
  window.content(ui.root)
  ui.setLinking({ ...ui.linking, role: 'linked', online: true, error: null })
  messenger.setRemote({
    radio: true,
    irc: true,
    heard: 2,
    route: 'lora',
    live: ['lora', 'nostr', 'irc']
  })

  t.equal(ui.proxied()!.state, 'radio + nostr + irc')
  ui.open('settings')
  ui.open('places')
  ui.open('ntfy')

  const ivan = messenger.addContact({ name: 'ivan', nick: 'ivanp', saved: true })
  messenger.near = new Set([ivan.id])
  t.deepStrictEqual(
    ui.closeBy().map((c) => c.name),
    ['ivan'],
    "the phone's contacts close by"
  )
})

test('bluetooth off on the phone, or not allowed, is said where bluetooth is', (t) => {
  const nearby = { radio: 'waiting', linked: () => [], look() {}, stop() {} }
  const ui = new Ui(new Messenger(), actions(), {
    compact: true,
    onboarded: false,
    setup: fresh(),
    nearby: nearby as never
  })
  const window = new Window(380, 800)
  window.content(ui.root)
  window.show()
  t.teardown(() => window.hide())

  ui.onboarding.goTo('ways')
  t.ok(texts(ui.root).some((s) => s.startsWith("Your phone's Bluetooth is off")))
  nearby.radio = 'unauthorized'
  ui.render()
  t.ok(texts(ui.root).some((s) => s.startsWith("ekho isn't allowed to use Bluetooth")))
  nearby.radio = 'on'
  ui.render()
  t.notOk(texts(ui.root).some((s: string) => low(s).includes('bluetooth is off')))
})

test('onboarding: nostr and bluetooth are on from the start, and turning nostr off says what is lost', (t) => {
  const nostr = new FakeNostr() as FakeNostr & { publicKey: string }
  nostr.publicKey = 'b'.repeat(64)
  const setup = fresh()
  let ui: Ui | null = null
  ui = new Ui(
    new Messenger({ nostr: nostr as never }),
    actions({
      setNostr(on: boolean) {
        setup.nostr = on
        ui!.render()
      }
    }),
    { onboarded: false, setup }
  )
  const window = new Window(380, 800)
  window.content(ui.root)
  window.show()
  t.teardown(() => window.hide())

  const onboarding = ui.onboarding
  t.equal(setup.bluetooth, true, 'bluetooth is on')
  onboarding.goTo('ways')
  t.equal(onboarding.step, 'ways')
  let shown = texts(ui.root)
  t.ok(shown.includes('Internet'))
  t.ok(shown.includes('Private messages · Nostr'))
  t.notOk(shown.some((s) => s.startsWith('Off:')))

  ui.actions.setNostr(false)
  shown = texts(ui.root)
  t.ok(
    shown.some((s) => s.includes('wait until')),
    'messages to you wait'
  )
  t.deepStrictEqual(setup.relays.length, 4, 'the relays are kept, to turn back on')

  ui.actions.setNostr(true)
  t.notOk(texts(ui.root).some((s) => s.startsWith('Off:')))
})

test('settings: nostr turned off shows off, and its screen turns it back on', (t) => {
  const nostr = new FakeNostr() as FakeNostr & { publicKey: string }
  nostr.publicKey = 'b'.repeat(64)
  const setup = fresh()
  setup.nostr = false
  const turned: boolean[] = []
  const ui = new Ui(
    new Messenger({ nostr: nostr as never, logs: logs(t) as never }),
    actions({ setNostr: (on: boolean) => turned.push(on) }),
    { compact: true, setup }
  )
  const window = new Window(380, 800)
  window.content(ui.root)
  window.show()
  t.teardown(() => window.hide())

  ui.open('nostr')
  t.ok(
    texts(ui.root).some((s) => s.startsWith('Messages sent to you over Nostr wait')),
    'says what waits'
  )
  t.deepStrictEqual(turned, [])

  ui.open('settings')
  t.ok(texts(ui.root).includes('Messages to you wait'), 'off, and what that does')
})

test('the radio card lists the radios around, takes the one tapped, and offers another later', async (t) => {
  const choice = new RadioChoice()
  const calls: string[] = []
  const ui = new Ui(
    new Messenger(),
    actions({
      chooseRadio: () => calls.push('choose'),
      pickRadio: (radio: Found) => calls.push('pick ' + radio.id),
      keepRadio: () => calls.push('keep')
    }),
    { compact: true, choice }
  )
  choice.on('change', () => ui.render())
  const window = new Window(380, 800)
  window.content(ui.root)
  window.show()
  t.teardown(() => window.hide())

  ui.open('radio')
  t.notOk(low(texts(ui.root)).includes('use another radio'), 'nothing to change yet')

  choice.ask()
  t.ok(texts(ui.root).includes('Which radio?'))
  choice.look(() => t.fail('taken without asking'))
  choice.hear('aa', 'hill_1f2e')
  choice.hear('bb', null)
  choice.plugged(['/dev/ttyACM0'])
  const shown = texts(ui.root)
  for (const name of ['hill_1f2e', 'Radio with no name', 'ttyACM0']) t.ok(shown.includes(name))
  await pressOn(ui, 'hill_1f2e')
  await pressOn(ui, 'Cancel')
  t.deepStrictEqual(calls, ['pick aa', 'keep'])

  choice.pick(choice.found[0])
  choice.connected({ node: '!00001f2e', name: 'Hilltop', ble: 'aa', via: 'bluetooth' })
  t.ok(texts(ui.root).includes('Hilltop'), 'which one it is, connected or not')
  await pressOn(ui, 'Use another radio')
  t.equal(calls.at(-1), 'choose')

  choice.ask()
  choice.hear('aa', 'hill_1f2e')
  t.ok(texts(ui.root).includes('Bluetooth · used last'))
  ui.open('settings')
  t.ok(texts(ui.root).includes('Choose your radio'), 'on settings')
})

test('the radio screen shows or hides the radio channels', (t) => {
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

  ui.show('settings')
  ui.open('radio')
  ui.toggleMesh()
  t.equal(setup.mesh, true)
  ui.toggleMesh()
  t.equal(setup.mesh, false)
  ui.show('chats')
})

test('a screen that scrolls keeps its padding below the last row', async (t) => {
  const messenger = new Messenger({ mesh: true })
  const ui = new Ui(messenger, actions(), { compact: true, setup: fresh() })
  const window = new Window(380, 300)
  window.content(ui.root)
  window.show()
  t.teardown(() => window.hide())

  ui.open('settings')
  const body = ui._settings._body
  await new Promise((r) => setTimeout(r, 300))
  body.contentOffset = { y: Number.MAX_SAFE_INTEGER }
  await new Promise((r) => setTimeout(r, 100))
  const viewport = body._layout.layout.height
  const content = body.content._layout.layout.height
  t.ok(content > viewport, 'settings is taller than a short window')
  t.equal(body.contentOffset.y, content - viewport, 'scrolls to the very end, padding included')
})

test('settings lists every path in the order tried, then a row for each other screen', async (t) => {
  const messenger = new Messenger({ logs: logs(t) as never })
  const ui = new Ui(messenger, actions(), { compact: true })
  const window = new Window(380, 800)
  window.content(ui.root)
  window.show()
  t.teardown(() => window.hide())

  const home = texts(ui.root)
  t.ok(withIcon(ui.root, 'settings'), 'settings opens from chats')
  for (const tab of ['channels', 'contacts', 'radio']) {
    t.notOk(low(home).includes(tab.toLowerCase()), 'no ' + tab + ' tab')
  }
  ui.open('settings')

  const shown = texts(ui.root)
  t.ok(shown.indexOf('Radio') < shown.indexOf('IRC'), 'radio, then irc, in the order tried')
  t.notOk(low(shown).includes('coming'), 'nothing shown as coming')
  t.notOk(low(shown).includes('bluetooth'), 'no bluetooth row on a device without Bluetooth')
  for (const section of ['How your messages go, in order', 'ekho']) {
    t.ok(shown.includes(section), section)
  }
  t.notOk(low(shown).includes('connection log'), 'the log is hidden')
  t.notOk(low(shown).includes('radio channel messages'), 'nor what is on a screen of its own')

  // Each row opens its own.
  for (const [page, has] of [
    ['messages', 'Load links'],
    ['look', 'As the phone'],
    ['about', 'What ekho sends, and who sees it']
  ]) {
    const row = page === 'look' ? 'Day and night' : page[0].toUpperCase() + page.slice(1)
    await tapped(pressable(ui.root, row))
    t.equal(ui.page, page)
    t.ok(texts(ui.root).includes(has), has)
    t.ok(ui.goBack())
    t.equal(ui.page, 'settings', page + ' goes back to settings')
  }

  // Each path's own screen, back to settings.
  for (const page of ['radio', 'setup', 'devices'] as const) {
    ui.open(page)
    t.equal(ui.page, page)
    t.ok(ui.goBack())
    t.equal(ui.page, 'settings', page + ' goes back to settings')
  }
  t.ok(ui.goBack())
  t.equal(ui.page, 'chats')
})

test('a contact connected directly shows with bluetooth, as both are one way', (t) => {
  const messenger = new Messenger({ logs: logs(t) as never })
  const ui = new Ui(messenger, actions(), { compact: true })
  const window = new Window(380, 800)
  window.content(ui.root)
  window.show()
  t.teardown(() => window.hide())
  const lena = messenger.addContact({ name: 'Lena', ble: ['a1'.repeat(32)], saved: true })
  ui.open('settings')
  t.notOk(low(texts(ui.root)).includes('direct'), 'no bluetooth here, and nobody direct')

  messenger.across = new Set([lena.id])
  ui.render()
  const shown = texts(ui.root)
  const at = shown.indexOf('Direct')
  t.ok(at !== -1 && at < shown.indexOf('Radio'), 'tried first')
  t.equal(shown[at + 1], 'Lena connected directly')
  ui.open('bluetooth')
  t.ok(texts(ui.root).includes('Lena'))
  t.notOk(low(texts(ui.root)).includes('phones close by'), 'no switch for what it lacks')

  // With Bluetooth, but the phone's is off: said still.
  ui.nearby = { linked: () => [], radio: 'waiting', bt: { state: 'waiting' }, stop() {} } as never
  ui.setup.bluetooth = true
  ui.open('settings')
  t.ok(texts(ui.root).includes("Your phone's Bluetooth is off · Lena connected directly"))
})

test('the nostr screen says relays have no order, once there are two', (t) => {
  const nostr = new FakeNostr() as FakeNostr & { publicKey: string }
  nostr.publicKey = 'b'.repeat(64)
  const messenger = new Messenger({ nostr: nostr as never })
  const setup = { ...fresh(), relays: ['wss://one.example'] }
  const ui = new Ui(messenger, actions(), { compact: true, setup })
  const window = new Window(380, 800)
  window.content(ui.root)
  window.show()
  t.teardown(() => window.hide())
  const says = 'Each message goes to all of these, except to someone you keep to one relay.'
  ui.open('nostr')
  t.notOk(texts(ui.root).includes(says))
  ui.setup.relays = ['wss://one.example', 'wss://two.example']
  ui.render()
  t.ok(texts(ui.root).includes(says))
})

test('an always-on device is linked with a code of its own, and says what it can read', async (t) => {
  const asked: unknown[] = []
  const messenger = new Messenger()
  const openLink = (keeper = false) => asked.push(keeper)
  const ui = new Ui(messenger, actions({ openLink }), { compact: true })
  const window = new Window(380, 800)
  window.content(ui.root)
  ui.open('settings')
  ui.open('devices')
  const tap = (label: string) => {
    const button = pressable(ui.root, label)
    button.emit('pointerdown', { x: 2, y: 2 })
    button.emit('pointerup', { x: 2, y: 2 })
  }

  tap('Link a device ›')
  tap('Link an always-on device ›')
  await new Promise((r) => setTimeout(r, 50))
  t.deepStrictEqual(asked, [false, true])

  ui.setLinking({ ...ui.linking, code: 'abcde-fghjk', codeKeeps: true })
  ui.render()
  t.ok(texts(ui.root).some((value) => value.startsWith('For your always-on device')))

  ui.setLinking({ ...ui.linking, role: 'hub', code: null, devices: ['pi'], keeper: 'pi' })
  ui.render()
  t.ok(texts(ui.root).some((value) => value.includes('including direct messages there')))
  t.notOk(low(texts(ui.root)).includes('link an always-on device ›'), 'there is one')
})

test('an always-on device keeping IRC shows on the IRC path and under devices', (t) => {
  const messenger = new Messenger()
  const ui = new Ui(messenger, actions(), { compact: true })
  const window = new Window(380, 800)
  window.content(ui.root)
  window.show()
  t.teardown(() => window.hide())

  ui.open('settings')
  t.notOk(
    texts(ui.root).some((value) => value.includes('via ')),
    'no keeper, no via'
  )

  // The always-on device's IRC, as the linker adds it.
  const pi = new FakeNostr() as FakeNostr & { network: string }
  pi.name = 'irc via pi'
  pi.network = 'irc'
  pi.relay(true)
  messenger.paths.add(pi as never)
  ui.setLinking({ ...ui.linking, role: 'hub', devices: ['laptop', 'pi'], keeper: 'pi' })
  ui.render()
  const settings = texts(ui.root)
  t.ok(
    settings.some((value) => value.startsWith('Via pi')),
    'the IRC path goes via the always-on device'
  )
  t.notOk(low(settings).includes('pi'), 'not a path of its own')
  t.notOk(low(settings).includes('irc via pi'), 'its carrier is not listed apart')
  t.equal(settings.indexOf('irc'), settings.lastIndexOf('irc'), 'one irc row')

  ui.open('devices')
  const devices = texts(ui.root)
  t.ok(
    devices.some((value) => value.includes('always-on')),
    'devices says it is always on'
  )
  t.ok(devices.some((value) => value.includes('stays on IRC while this phone sleeps')))

  ui.open('setup')
  const setup = texts(ui.root)
  t.ok(setup.some((value) => value.includes('Kept by pi')))
  t.ok(
    setup.some((value) => value.startsWith('Logged in via pi')),
    'logged in through it, not "not logged in"'
  )
  t.notOk(low(setup).includes('log in'), 'and no log in to fight it with')
  t.ok(setup.includes('Find channels'), "and the server's channels asked through it")

  const line = ui.overview()
  t.equal(line.head, 'irc', 'the status line counts it as a path')
  t.ok(line.why.startsWith('via pi'))
})

test('devices: being woken when ekho is closed, through a push app', (t) => {
  const messenger = new Messenger()
  const used: string[] = []
  const ui = new Ui(messenger, actions({ usePushApp: (id: string) => used.push(id) }), {
    compact: true
  })
  const window = new Window(380, 800)
  window.content(ui.root)
  window.show()
  t.teardown(() => window.hide())

  ui.setLinking({ ...ui.linking, role: 'hub', devices: ['pi'], keeper: 'pi' })
  ui.open('devices')
  t.notOk(
    texts(ui.root).some((value) => value.includes('when ekho is closed')),
    'nothing where push is not offered'
  )

  ui.setWaking({ status: 'app', app: null, apps: [] })
  ui.render()
  t.ok(texts(ui.root).some((value) => value.includes('Install a push app')))
  t.ok(texts(ui.root).includes('Find a push app'))

  const apps = [
    { id: 'io.heckel.ntfy', name: 'ntfy' },
    { id: 'org.example.sunup', name: 'Sunup' }
  ]
  ui.setWaking({ status: 'choose', app: null, apps })
  ui.render()
  t.ok(texts(ui.root).includes('Which push app should wake ekho?'))
  t.ok(texts(ui.root).includes('Sunup'))

  ui.setWaking({ status: 'starting', app: 'io.heckel.ntfy', apps })
  ui.render()
  t.ok(texts(ui.root).some((value) => value.startsWith('Waiting for ntfy to answer')))
  t.ok(texts(ui.root).includes('Use Sunup'), 'another one here can be used instead')
  t.ok(texts(ui.root).includes('Turn off'), 'a way out while it waits')

  ui.setWaking({ status: 'starting', app: 'io.heckel.ntfy', apps: apps.slice(0, 1) })
  ui.render()
  t.ok(texts(ui.root).includes('Find a push app'), 'with no other, where to get one')
  t.notOk(
    texts(ui.root).some((value) => value.includes('pi to')),
    'the always-on device has no part in it yet'
  )

  ui.setWaking({ status: 'telling', app: 'io.heckel.ntfy', apps })
  ui.render()
  t.ok(texts(ui.root).some((value) => value.startsWith('Waiting for pi to confirm')))

  ui.setWaking({ status: 'on', app: 'io.heckel.ntfy', apps })
  ui.render()
  t.ok(texts(ui.root).some((value) => value.startsWith('On · pi wakes this phone through ntfy')))
  t.ok(texts(ui.root).includes('Turn off'))

  ui.setWaking({ status: 'stopped', app: 'io.heckel.ntfy', apps })
  ui.render()
  t.ok(
    texts(ui.root).some((value) => value.startsWith('Stopped:')),
    'says it stopped, and how to fix it'
  )
  t.ok(texts(ui.root).includes('ntfy'))

  ui.setWaking({ status: 'refused', app: 'io.heckel.ntfy', apps, reason: 'ACTION_REQUIRED' })
  ui.render()
  t.ok(texts(ui.root).some((value) => value.startsWith('ntfy isn’t ready')))
  t.ok(texts(ui.root).includes('Use Sunup'), 'or another push app')
  t.ok(texts(ui.root).includes('Try again'))

  ui.setWaking({ status: 'refused', app: 'io.heckel.ntfy', apps: [], reason: 'NETWORK' })
  ui.render()
  t.ok(texts(ui.root).some((value) => value.startsWith('your push app is offline')))

  ui.setWaking({ status: 'insecure', app: 'io.heckel.ntfy', apps })
  ui.render()
  t.ok(texts(ui.root).some((value) => value.includes('ekho needs https')))

  ui.setWaking({ status: 'off', app: null, apps: [] })
  ui.render()
  t.ok(texts(ui.root).includes('Turn on'), 'off until the user turns it on')

  ui.setWaking({ status: 'broken', app: null, apps: [] })
  ui.render()
  t.ok(
    texts(ui.root).some((value) => value.startsWith('Couldn’t set up notifications')),
    'one that failed says so in plain words'
  )
  t.ok(texts(ui.root).includes('Try again'))
})

test('the radio screen: private channels stay on the radio, public ones name their IRC channel', (t) => {
  const messenger = new Messenger()
  const ui = new Ui(messenger, actions(), { compact: true })
  const window = new Window(380, 800)
  window.content(ui.root)
  window.show()
  t.teardown(() => window.hide())

  ui.open('settings')
  ui.open('radio')
  ui.setRadioInfo({
    longName: 'Hilltop',
    shortName: 'HILL',
    region: 'EU_868',
    preset: 'LONG_FAST',
    channels: [
      { index: 0, name: 'LongFast', role: 1, private: false },
      { index: 1, name: 'Home', role: 2, private: true },
      { index: 2, name: '', role: 0, private: false }
    ]
  })
  const shown = texts(ui.root)
  t.ok(shown.includes('Show radio channel messages'), 'the mesh switch in plain words')
  t.ok(shown.includes('Private · only on the radio'))
  t.notOk(
    shown.some((value) => value.includes('#home')),
    'a private channel never offers IRC'
  )
  t.ok(shown.includes('Only on the radio'))
  t.notOk(low(shown).includes('irc setup ›'), 'IRC has its own screen')
  t.notOk(low(shown).includes('eu_868'))

  ui.radio.state = 'on'
  ui.render()
  const says = texts(ui.root).filter((value) => value.includes('EU_868'))
  t.deepStrictEqual(says, ['EU_868 · LONG_FAST'], 'its settings once it is connected, said once')
})

test('nostr is a path in settings, tried before irc, with its own screen for the key and relays', (t) => {
  const nostr = new FakeNostr() as FakeNostr & { publicKey: string }
  nostr.publicKey = 'b'.repeat(64)
  const messenger = new Messenger({ nostr: nostr as never, logs: logs(t) as never })
  const setup = fresh()
  setup.bluetooth = false
  setup.relays = ['wss://relay.example.net']
  const added: string[] = []
  const ui = new Ui(messenger, actions({ addRelay: (url: string) => added.push(url) }), {
    compact: true,
    setup,
    nearby: { linked: () => [], look() {}, stop() {} } as never
  })
  const window = new Window(380, 800)
  window.content(ui.root)
  window.show()
  t.teardown(() => window.hide())

  ui.open('settings')
  const shown = texts(ui.root)
  const order = ['Bluetooth', 'Radio', 'Internet', 'IRC'].map((name) => shown.indexOf(name))
  t.ok(
    order.every((at, i) => at >= 0 && (i === 0 || at > order[i - 1])),
    'bluetooth, radio, nostr, then irc'
  )
  t.ok(shown.includes('Not connected · 1 relay'))
  t.notOk(low(shown).includes('coming'), 'nothing shown as coming')
  t.ok(shown.includes('Phones close by, no radio or internet'), 'bluetooth is off, to turn on')

  ui.open('nostr')
  const screen = texts(ui.root)
  t.ok(
    screen.some((value) => value.startsWith('npub1')),
    'the key to share'
  )
  t.ok(screen.includes('wss://relay.example.net'))
  ui._nostr._relay.value = 'relay.other.net'
  ui._nostr._addRelay()
  t.deepStrictEqual(added, ['wss://relay.other.net'])
  t.ok(ui.goBack())
  t.equal(ui.page, 'settings')
})

test('with no chats, chats offers finding people, near or beside you', (t) => {
  const turned: boolean[] = []
  let looked = 0
  const ui = new Ui(new Messenger(), actions({ setBluetooth: (on: boolean) => turned.push(on) }), {
    compact: true,
    nearby: { linked: () => [], look: () => looked++, stop() {} } as never
  })
  const window = new Window(380, 800)
  window.content(ui.root)
  window.show()
  t.teardown(() => window.hide())

  ui.render()
  const offered = texts(ui._chats._list.content)
  t.equal(offered[0], 'Find people near you')
  t.ok(offered.includes('Someone beside you'))
  ui.lookNearby() // what the button does
  t.deepStrictEqual(turned, [true], 'bluetooth on, asking if need be')
  t.equal(looked, 1)
  t.equal(ui.page, 'meet')
})

test('adding someone in person: both see the words, both confirm, and they are saved', async (t) => {
  const messenger = new Messenger()
  const ui = new Ui(messenger, actions(), { compact: true })
  const window = new Window(380, 800)
  window.content(ui.root)
  window.show()
  t.teardown(() => window.hide())

  // Their radio was heard already. A card only claims a node, so it stays
  // where it was: "same person as" joins them, as the user decides.
  const heard = messenger.addContact({ name: 'MO01', node: '!a1b2c3d4' })

  const { a, b } = noisePair()
  const secret = schnorr.utils.randomSecretKey()
  const key = b4a.toString(schnorr.getPublicKey(secret), 'hex')
  const me = { name: 'Sam', node: null, nick: 'sam', nostr: null }
  const mo = { name: 'Mo', node: '!a1b2c3d4', nick: 'mo', nostr: key }
  const theirs = new Meeting(b, mo, { nostr: secret })
  const meeting = new Meeting(a, me)
  // Started from settings: once met, settings isn't behind their chat.
  ui.open('settings')
  ui.meet(meeting)
  t.equal(ui.page, 'meet')

  await new Promise((resolve) => meeting.once('card', resolve))
  ui.render()
  const shown = texts(ui.root)
  t.ok(shown.includes('Mo'), 'their name')
  for (const word of meeting.words!) t.ok(shown.includes(word), 'the word ' + word)
  t.ok(shown.includes('They match') && shown.includes("They don't match"))

  ui._meet.confirm(meeting)
  t.ok(texts(ui.root).some((value) => value.startsWith('Waiting for Mo')))
  const met = new Promise((resolve) => meeting.once('met', resolve))
  theirs.confirm()
  await met

  const contact = messenger.contacts.byNostr(key)!
  t.equal(contact.saved, true, 'saved')
  t.ok(contact.nicks.includes('mo'), 'with the addresses on their card nobody else has')
  t.notEqual(contact.verified, null, 'verified: met in person')
  t.deepStrictEqual(
    contact.proofs.map((p) => p.path),
    ['nostr'],
    'the key that signed the meeting proves their messages; the nick and node do not'
  )
  t.equal(messenger.contacts.byNode('!a1b2c3d4'), heard, 'the radio heard stays its own')
  t.equal(heard.verified, null)
  t.equal(ui.selected, contact)
  t.equal(ui.page, 'thread', 'their conversation opens')
  t.equal(ui.meeting, null)
  t.equal(ui.goBack(), true)
  t.equal(ui.page, 'chats', 'chats behind it, not settings')
  t.equal(ui.goBack(), false, 'and nothing behind chats')
  meeting.close()
  theirs.close()
})

test("a card claiming someone's nick or Nostr key doesn't make them verified", (t) => {
  const messenger = new Messenger()
  const ui = new Ui(messenger, actions(), { compact: true })
  const maya = messenger.addContact({ name: 'Maya', nicks: ['maya'], nostr: ['a'.repeat(64)] })

  const card = {
    name: 'Maya',
    node: null,
    nick: 'maya',
    nostr: 'a'.repeat(64),
    ble: 'c'.repeat(64)
  }
  const met = ui.saveMet(card, null, { nostrProven: false })

  t.notEqual(met, maya, 'someone new')
  t.equal(maya.verified, null, 'the real one is untouched')
  t.deepStrictEqual(maya.proofs, [])
  t.equal(messenger.contacts.byNick('maya'), maya, 'her nick stays hers')
  t.deepStrictEqual(
    met.proofs.map((p) => p.path),
    ['ble'],
    'only what the meeting proved'
  )
})

test('a Nostr key that signed the meeting joins whoever had it, typed in before', (t) => {
  const messenger = new Messenger()
  const ui = new Ui(messenger, actions(), { compact: true })
  const typed = messenger.addContact({ name: 'npub…', nostr: ['a'.repeat(64)] })

  const card = { name: 'Maya', node: null, nick: null, nostr: 'a'.repeat(64), ble: 'c'.repeat(64) }
  const met = ui.saveMet(card, null, { nostrProven: true })

  t.equal(messenger.contacts.byNostr('a'.repeat(64)), met, 'her Nostr messages land with her')
  t.equal(messenger.contacts.get(typed.id) === null || met === typed, true, 'one person now')
  t.deepStrictEqual(met.proofs.map((p) => p.path).sort(), ['ble', 'nostr'])
})

test('their IRC login from the card is kept to warn of someone else under their nick', (t) => {
  const messenger = new Messenger()
  const ui = new Ui(messenger, actions(), { compact: true })
  const card = {
    name: 'Maya',
    node: null,
    nick: 'maya',
    nostr: null,
    ble: 'c'.repeat(64),
    irc: { server: 'irc.example.net', account: 'maya' }
  }
  const met = ui.saveMet(card)
  t.deepStrictEqual(
    met.logins.map((l) => [l.account, l.server]),
    [['maya', 'irc.example.net']]
  )
})

test('back while adding someone in person ends it, with nothing saved', async (t) => {
  const messenger = new Messenger()
  const ui = new Ui(messenger, actions(), { compact: true })
  const window = new Window(380, 800)
  window.content(ui.root)
  window.show()
  t.teardown(() => window.hide())

  const { a, b } = noisePair()
  const theirs = new Meeting(b, { name: 'Mo', node: '!a1b2c3d4', nick: null, nostr: null })
  const meeting = new Meeting(a, { name: 'Sam', node: null, nick: 'sam', nostr: null })
  ui.meet(meeting)
  await new Promise((resolve) => meeting.once('card', resolve))

  const closed = new Promise((resolve) => theirs.once('close', resolve))
  t.ok(ui.goBack())
  t.equal(ui.page, 'chats')
  await closed
  t.equal(theirs.state, 'closed', 'their phone sees it end')
  t.equal(messenger.contacts.all().filter((c) => !c.channel).length, 0, 'nothing saved')
})

test('the nostr screen suggests well-known public relays, each added with one tap', (t) => {
  const nostr = new FakeNostr() as FakeNostr & { publicKey: string }
  nostr.publicKey = 'b'.repeat(64)
  const messenger = new Messenger({ nostr: nostr as never })
  const setup = fresh()
  setup.relays = ['wss://nos.lol']
  const added: string[] = []
  const ui = new Ui(messenger, actions({ addRelay: (url: string) => added.push(url) }), {
    compact: true,
    setup
  })
  const window = new Window(380, 800)
  window.content(ui.root)
  window.show()
  t.teardown(() => window.hide())

  ui.open('nostr')
  const shown = texts(ui.root)
  t.ok(shown.includes('wss://relay.damus.io'), 'suggested')
  t.equal(
    shown.filter((value) => value === 'wss://nos.lol').length,
    1,
    'one added is not suggested'
  )
  t.ok(shown.includes('Add all'))

  t.deepStrictEqual(
    ui._nostr._suggested(),
    ['wss://relay.damus.io', 'wss://relay.primal.net', 'wss://offchain.pub'],
    'those not added yet'
  )
  ui._nostr._addAll()
  t.deepStrictEqual(added, ['wss://relay.damus.io', 'wss://relay.primal.net', 'wss://offchain.pub'])
})

test('ntfy is a path in settings, last, with its own screen for the topics followed', (t) => {
  const ntfy = new FakeNtfy()
  const messenger = new Messenger({ ntfy: ntfy as never })
  const setup = fresh()
  setup.ntfy = ['https://ntfy.example.org/alerts']
  const followed: string[] = []
  const ui = new Ui(messenger, actions({ followTopic: (url: string) => followed.push(url) }), {
    compact: true,
    setup
  })
  const window = new Window(380, 800)
  window.content(ui.root)
  window.show()
  t.teardown(() => window.hide())

  ui.open('settings')
  const shown = texts(ui.root)
  t.ok(shown.indexOf('Alerts') > shown.indexOf('IRC'), 'after irc')
  t.ok(shown.includes('1 topic'))

  ui.open('ntfy')
  t.ok(texts(ui.root).includes('https://ntfy.example.org/alerts'))
  ui._ntfy._topic.value = 'ntfy.example.org/builds'
  ui._ntfy._addTopic()
  ui._ntfy._topic.value = 'not a topic'
  ui._ntfy._addTopic()
  t.deepStrictEqual(followed, ['https://ntfy.example.org/builds'], 'a typed topic, made a URL')
  t.ok(ui.goBack())
  t.equal(ui.page, 'settings')
})

test('places are a path in settings, last, with a screen for the places followed', (t) => {
  const geo = new FakeGeo()
  const messenger = new Messenger({ geo: geo as never, places: ['sx8dc'] })
  const setup = fresh()
  setup.places = ['sx8dc']
  const followed: string[] = []
  const ui = new Ui(messenger, actions({ followPlace: (cell: string) => followed.push(cell) }), {
    compact: true,
    setup
  })
  const window = new Window(380, 800)
  window.content(ui.root)
  window.show()
  t.teardown(() => window.hide())

  ui.open('settings')
  const shown = texts(ui.root)
  t.ok(shown.includes('Places'))
  t.ok(shown.includes('1 place'))

  ui.open('places')
  const screen = texts(ui.root)
  t.ok(screen.includes('#sx8dc'))
  t.ok(screen.includes('About 3.6 km across'), 'its size, as a distance')
  ui._places._cell.value = 'https://geohash.org/sx8d'
  ui._places._add()
  ui._places._cell.value = 'sofia'
  ui._places._add()
  t.deepStrictEqual(followed, ['sx8d'])
  t.ok(ui.goBack())
  t.equal(ui.page, 'settings')
})

test('a place and an ntfy topic are marked with their own path in chats, not irc', (t) => {
  const geo = new FakeGeo()
  const ntfy = new FakeNtfy()
  const messenger = new Messenger({
    geo: geo as never,
    ntfy: ntfy as never,
    places: ['sx2ty'],
    topics: ['https://ntfy.example.org/alerts'],
    ircChannels: ['#sofia']
  })
  const ui = new Ui(messenger, actions(), { compact: true, setup: fresh() })
  const window = new Window(380, 800)
  window.content(ui.root)
  window.show()
  t.teardown(() => window.hide())

  ui.open('chats')
  const shown = texts(ui.root)
  const after = (name: string) => shown[shown.indexOf(name) + 2]
  t.equal(after('#sofia'), 'IRC channel')
  t.equal(after('#sx2ty'), 'Public chat for this area')
  t.equal(after('alerts'), 'Alerts')

  ui.select(messenger.contacts.get('geo:sx2ty')!)
  t.ok(texts(ui.root).some((v) => v === 'Over Bitchat'))
})

test('a place shows by its town and its code', (t) => {
  const geo = new FakeGeo()
  const messenger = new Messenger({
    geo: geo as never,
    places: ['sx2ty'],
    towns: new Towns(townList)
  })
  const setup = fresh()
  setup.places = ['sx2ty']
  const ui = new Ui(messenger, actions(), { compact: true, setup })
  const window = new Window(380, 800)
  window.content(ui.root)
  window.show()
  t.teardown(() => window.hide())

  ui.open('chats')
  const shown = texts(ui.root)
  const named = shown.indexOf('near Bansko')
  t.deepStrictEqual(
    shown.slice(named, named + 2),
    ['near Bansko', '#sx2ty'],
    'in chats, by its town and its code'
  )
  t.notOk(low(shown).includes('bitchat'), 'which keeps the room for its name')

  const place = messenger.contacts.get('geo:sx2ty')!
  t.equal(
    roomOf(messenger, place).info,
    'Blagoevgrad region, BG · about 3.6 km across · #sx2ty in bitchat · public chat for this area · anyone can read it'
  )

  ui.open('places')
  const listed = texts(ui._places.root)
  t.ok(listed.includes('near Bansko'))
  t.ok(listed.includes('About 3.6 km across · #sx2ty in Bitchat'))
  t.ok(listed.includes('Town names adapted from geonames.org (cc by 4.0)'))
})

test('a place says who is there and when someone last wrote', (t) => {
  const geo = new FakeGeo()
  const now = 10 * 3_600_000
  const messenger = new Messenger({
    geo: geo as never,
    places: ['sx2ty'],
    towns: new Towns(townList),
    now: () => now
  })
  const ui = new Ui(messenger, actions(), { compact: true, setup: fresh() })
  const window = new Window(380, 800)
  window.content(ui.root)
  window.show()
  t.teardown(() => window.hide())
  ui.select(messenger.contacts.get('geo:sx2ty')!)

  const under = () => {
    ui.render()
    return ui.reachLine(messenger.contacts.get('geo:sx2ty')!)
  }
  t.equal(ui._thread._title.text, 'near Bansko')
  t.equal(ui._thread._code.text, '#sx2ty', 'its code beside its town')
  t.equal(under(), 'bitchat place', 'nobody counted is not said to be nobody')

  geo.busy.sx2ty = { here: 5, messages: 9, last: now - 3 * 60_000 }
  t.equal(under(), '5 people here · last message 3m ago')
  geo.busy.sx2ty = { here: 1, messages: 0, last: null }
  t.equal(under(), '1 person here')
  geo.busy.sx2ty = { here: 0, messages: 1, last: now - 45 * 60_000 }
  t.equal(under(), 'last message 45m ago')
  messenger.send(messenger.contacts.get('geo:sx2ty')!, 'hello')
  t.equal(under(), 'last message just now', 'your own counts too')
})

test('leaving the map stops watching its places', async (t) => {
  let watched: string[] = []
  const watching = new Watching((cells) => (watched = cells), { wait: 1 })
  const setup = fresh()
  setup.mapPeople = true
  const messenger = new Messenger()
  const ui = new Ui(messenger, actions(), { compact: true, setup, watching })
  const window = new Window(380, 800)
  window.content(ui.root)
  window.show()
  t.teardown(() => window.hide())
  ui.open('map')
  await laidOut(ui._map)
  ui._map.look = { ...center('u24q4'), scale: 2000 }
  ui.render()
  await new Promise((r) => setTimeout(r, 50))
  t.ok(watched.includes('u24q4'))

  ui.setVisible(false)
  t.deepStrictEqual(watched, [], 'nor off screen')
  ui.render()
  await new Promise((r) => setTimeout(r, 50))
  t.deepStrictEqual(watched, [], 'whatever is drawn meanwhile')
  ui.setVisible(true)
  await until(() => watched.includes('u24q4'))
  t.ok(watched.includes('u24q4'), 'back on it, asked again')

  // Chats with nothing in it would ask, for what's near.
  messenger.contacts.add({ name: 'ana', nick: 'ana' })
  messenger.send(messenger.contacts.byNick('ana')!, 'hi')
  ui.goBack()
  t.deepStrictEqual(watched, [])
})

test('a place is found by typing its town', (t) => {
  const messenger = new Messenger({ geo: new FakeGeo() as never, towns: new Towns(townList) })
  const followed: string[] = []
  const ui = new Ui(messenger, actions({ followPlace: (cell: string) => followed.push(cell) }), {
    compact: true,
    setup: fresh()
  })
  const window = new Window(380, 800)
  window.content(ui.root)
  window.show()
  t.teardown(() => window.hide())

  ui.open('places')
  ui._places._cell.value = 'bansko'
  ui._places.render()
  const shown = texts(ui._places.root)
  t.equal(shown[shown.indexOf('Bansko') + 1], 'Blagoevgrad region, BG', 'the town, and where it is')
  t.ok(shown.includes('Follow'))

  ui._places._add()
  t.deepStrictEqual(followed, ['sx2wn'], 'done follows the first town found')
  t.equal(ui._places._cell.value, '')

  ui._places._cell.value = 'sx2ty'
  ui._places.render()
  t.notOk(low(texts(ui._places.root)).includes('follow'), 'a code is a code, not a town')

  // Ruse is a town, and also letters a code can be.
  ui._places._cell.value = 'ruse'
  ui._places.render()
  const both = texts(ui._places.root)
  t.ok(both.includes('Ruse'), 'the town')
  t.equal(both[both.indexOf('#ruse') + 1], 'As a Bitchat code', 'and the code, after it')
  ui._places._add()
  t.equal(followed.at(-1), messenger.towns!.find('Ruse')[0].cell, 'done follows the town')

  ui._places._cell.value = 'qaqaqa'
  ui._places.render()
  t.ok(
    texts(ui._places.root).some((line) => line.startsWith('No town called qaqaqa')),
    'nothing found says so'
  )
})

test('following a small town names its place for it, not for a bigger town in it', (t) => {
  const messenger = new Messenger({ geo: new FakeGeo() as never, towns: new Towns(townList) })
  const followed: string[][] = []
  const ui = new Ui(
    messenger,
    actions({ followPlace: (cell: string, name?: string) => followed.push([cell, name ?? '']) }),
    { compact: true, setup: fresh() }
  )
  ui.open('places')
  // Aheloy shares its place with Ravda, which is bigger.
  ui._places._cell.value = 'aheloy'
  ui._places._add()
  t.deepStrictEqual(followed, [['sxedt', 'Aheloy']])
  ui._places._cell.value = 'ravda'
  ui._places._add()
  t.deepStrictEqual(followed[1], ['sxedt', ''], 'the biggest needs no name of its own')
})

test('a place can be named as it is followed: geohash, then a name', (t) => {
  const geo = new FakeGeo()
  const messenger = new Messenger({ geo: geo as never })
  const followed: string[][] = []
  const ui = new Ui(
    messenger,
    actions({ followPlace: (cell: string, name?: string) => followed.push([cell, name ?? '']) }),
    { compact: true, setup: fresh() }
  )
  ui.open('places')
  ui._places._cell.value = 'sx2ty Bansko'
  ui._places._add()
  t.deepStrictEqual(followed, [['sx2ty', 'Bansko']])
  messenger.followPlace('sx2ty', 'Bansko')
  t.equal(messenger.contacts.get('geo:sx2ty')!.alias, 'Bansko')
})

test('every kind of channel says its own paths, the same in chats, its header, its info and the route', (t) => {
  const messenger = new Messenger({
    geo: new FakeGeo() as never,
    ntfy: new FakeNtfy() as never,
    places: ['sx2ty'],
    topics: ['https://ntfy.example.org/alerts'],
    ircChannels: ['#sofia'],
    mesh: true
  })
  messenger.followPlace('sx2ty', 'Bansko')
  const ui = new Ui(messenger, actions(), { compact: true, setup: fresh() })
  const window = new Window(380, 800)
  window.content(ui.root)
  window.show()
  t.teardown(() => window.hide())

  // How it goes is at the top, but for a topic, a feed, which has no message box.
  const kinds: [string, string, string, string | null, string[]][] = [
    ['geo:sx2ty', 'bitchat place', '#sx2ty', 'Over Bitchat', ['Bitchat', '#sx2ty']],
    ['https://ntfy.example.org/alerts', 'ntfy.example.org', 'Alerts', null, ['Internet']],
    ['#sofia', 'irc only', 'IRC channel', 'Over IRC', ['IRC', '#sofia']]
  ]
  for (const [id, reach, tag, route, paths] of kinds) {
    const contact = messenger.contacts.get(id)!
    ui.open('chats')
    const rows = texts(ui.root)
    const name = displayName(contact)
    // After its name: for a place its code, else what it is.
    const after = rows.slice(rows.indexOf(name) + 1).find((words) => words !== '')
    t.equal(after, tag, id + ': beside its name in chats')

    ui.select(contact)
    const thread = texts(ui.root)
    t.equal(ui.reachLine(contact), id.startsWith('https') ? 'ntfy topic' : reach, id)
    t.equal(
      thread.some((v) => route !== null && v === route),
      route !== null,
      id + ': ' + route
    )
    t.notEqual(ui._thread._reads.root.locked, true, id + ': no lock')
    t.notOk(id !== '#sofia' && thread.includes('irc only'), id + ': never irc only')

    ui.open('contact')
    const info = texts(ui.root)
    for (const p of paths) t.ok(info.includes(p), id + ': ' + p + ' in its info')
    t.notOk(
      id !== '#sofia' && info.some((v) => v.includes('irc only')),
      id + ': info never says irc'
    )
  }
  t.equal(
    displayName(messenger.contacts.get('geo:sx2ty')!),
    'Bansko',
    'a named place goes by its name'
  )
})

test('radio channels say radio and irc, radio only, or waiting for the radio', (t) => {
  const paired = new Messenger({ mesh: true, ircChannel: '#sofia' })
  const alone = new Messenger({ mesh: true })
  const ui = new Ui(alone, actions(), { compact: true, setup: fresh() })
  const sofia = paired.contacts.get('#sofia')!
  const mesh = alone.channel!

  t.equal(roomOf(alone, mesh).reach, 'radio only', 'before the radio says its channels')
  t.equal(roomOf(alone, mesh).tag, null, 'and not marked irc')
  t.deepStrictEqual(roomOf(alone, mesh).paths, [])

  const channels = [{ index: 0, name: '', role: 1, private: false }]
  alone.setRadioChannels(channels)
  paired.setRadioChannels(channels)
  t.equal(roomOf(alone, mesh).reach, 'radio only')
  t.deepStrictEqual(
    roomOf(alone, mesh).paths.map((p) => p.network),
    ['lora']
  )
  t.equal(roomOf(paired, sofia).reach, 'radio and irc')
  t.deepStrictEqual(
    roomOf(paired, sofia).paths.map((p) => p.network),
    ['lora', 'irc']
  )
  t.equal(roomOf(paired, sofia).tag, null, 'the radio reaches it: no mark')
  t.equal(ui.reachLine(mesh), 'radio only', 'the same under its name')
})

test('each path says whether it is private: a lock, one word, and who can read it on tap', async (t) => {
  const nostr = new FakeNostr() as FakeNostr & { publicKey: string }
  nostr.publicKey = 'b'.repeat(64)
  const messenger = new Messenger({ nostr: nostr as never, ircChannels: ['#sofia'] })
  const ivan = messenger.contacts.add({ nostr: 'c'.repeat(64), nick: 'ivan', saved: true })
  const sofia = messenger.contacts.get('#sofia')!

  t.equal(privacy(messenger, ivan, 'nostr').locked, true)
  t.equal(privacy(messenger, ivan, 'nostr').word, 'private')
  t.ok(privacy(messenger, ivan, 'nostr').says.includes('only you and ivan'))
  t.equal(privacy(messenger, ivan, 'log').locked, true)
  t.equal(privacy(messenger, ivan, 'irc').locked, false)
  t.equal(privacy(messenger, ivan, 'irc').word, 'not private')
  t.ok(privacy(messenger, sofia, 'irc').says.includes('everyone in the channel'))
  const says = (nick: string) =>
    privacy(messenger, messenger.addContact({ name: nick, nicks: [nick] }), 'irc').says
  t.equal(says('petar'), 'the irc server can read it.', 'no gateway where there is none')
  t.ok(says('hill|mt').endsWith('and so can the gateway between irc and their radio.'))
  t.ok(says('blank|bc').endsWith('and so can the gateway between irc and bitchat.'))
  // With both, by the nick a message was with.
  for (const nicks of [
    ['lena', 'Lena|mt'],
    ['Lena|mt', 'lena']
  ]) {
    const both = { ...messenger.addContact({ name: 'lena' }), nicks }
    const by = (address: string) => privacyOf(messenger, both, { via: 'irc', address }).says
    t.notOk(by('lena').includes('gateway'))
    t.ok(by('Lena|mt').includes('gateway'))
    const also = privacyOf(messenger, both, { via: 'nostr', also: 'irc', address: 'ab' })
    t.ok(also.says.includes('gateway'), 'and where that was not kept, never less than it may be')
  }
  t.equal(privacy(messenger, sofia, 'ntfy').locked, false)
  t.equal(privacy(messenger, sofia, 'geo').locked, false)

  const mesh = new Messenger({ mesh: true })
  mesh.setRadioChannels([{ index: 0, name: '', role: 1, private: false }])
  t.equal(privacy(mesh, mesh.channel!, 'lora').locked, false, 'a public radio channel')
  t.ok(privacy(mesh, mesh.channel!, 'lora').says.includes('anyone with a radio'))
  const node = mesh.contacts.add({ node: '!abcd1234', name: 'Ivo' })
  t.equal(privacy(mesh, node, 'lora').locked, false, 'nor a direct message: no telling')
  t.equal(privacy(mesh, node, 'lora').word, "can't tell yet", 'before the radio says')
  const both = privacyOf(mesh, node, { via: 'nostr', also: 'irc' })
  t.equal(both.locked, false, 'nor one that also came over irc')
  t.ok(both.says.includes('also came over irc'))

  t.equal(lineLock(mesh, node, { via: 'irc' }, 'irc'), null, 'a line as open as its chat: no lock')
  t.equal(lineLock(mesh, node, { via: 'nostr' }, 'irc'), true, 'a private line in an open chat')
  t.equal(lineLock(mesh, node, { via: 'irc' }, 'nostr'), false, 'an open line in a private chat')
  t.equal(lineLock(messenger, sofia, { via: 'irc' }, 'irc'), null)

  mesh.setRadioChannels([{ index: 0, name: 'home', role: 1, private: true }])
  t.equal(privacy(mesh, mesh.channel!, 'lora').locked, true, 'a primary channel with its own key')
  t.ok(privacy(mesh, mesh.channel!, 'lora').says.includes("channel's key"))
  mesh.setRadioChannels([])
  t.equal(privacy(mesh, mesh.channel!, 'lora').locked, false, 'a channel not known: open')
  t.ok(privacy(mesh, mesh.channel!, 'lora').says.includes('may be able'))

  const ui = new Ui(messenger, actions(), { compact: true, setup: fresh() })
  const window = new Window(380, 800)
  window.content(ui.root)
  window.show()
  t.teardown(() => window.hide())

  ui.select(sofia)
  const shown = texts(ui.root)
  t.notEqual(ui._thread._reads.root.locked, true, 'with no lock')
  t.notOk(
    shown.some((v) => v.includes('🔓') || v.includes('🔒')),
    "with ekho's own lock, not an emoji"
  )
  t.ok(hidden(ui.root, 'Everyone in the channel'), 'who can read it waits for a tap')
  const route = pressable(ui._thread.root, '#sofia')!
  route.emit('pointerdown', { x: 10, y: 10 })
  route.emit('pointerup', { x: 10, y: 10 })
  await new Promise((r) => setTimeout(r, 50))
  t.notOk(hidden(ui.root, 'everyone in the channel'), 'and says it on tap')
  t.notOk(hidden(ui.root, "isn't on your radio"), 'with why it goes over irc')

  messenger.send(ivan, 'hi')
  ui.select(ivan)
  t.equal(ui._thread._reads.root.locked, true, 'closed on a private conversation')
  t.ok(hidden(ui.root, 'Only you and ivan'), 'another conversation starts with it put away')
})

test('a person whose radio is not heard goes over irc, and the line says why only on tap', (t) => {
  const messenger = new Messenger({ mesh: true, ircChannel: '#sofia' })
  const ui = new Ui(messenger, actions(), { compact: true, setup: fresh() })
  const window = new Window(380, 800)
  window.content(ui.root)
  window.show()
  t.teardown(() => window.hide())

  messenger.setRadio(new FakeRadio() as never)
  messenger.setIrc(new Irc(new FakeStream() as never, { nick: 'dom' }))
  messenger.heard.mark('!00000001')
  const lena = messenger.contacts.add({ node: '!a7c3e91f', nick: 'lena', name: 'Lena' })
  ui.select(lena)
  const shown = texts(ui.root)
  t.ok(hidden(ui.root, 'Over IRC'))
  t.notOk(
    shown.some((v) => v.includes('node') && !hiddenText(ui.root, v)),
    'no word about nodes on screen'
  )
  t.ok(hidden(ui.root, "Their radio hasn't been heard"), 'why waits for a tap')
  t.equal(ui.reachLine(lena), 'offline')

  ui.presence.names('#sofia', ['Lena'])
  t.equal(ui.reachLine(lena), 'online', 'online once their nick is in a channel, in any case')

  const ivo = messenger.contacts.add({ node: '!0000beef', name: 'Ivo' })
  ui.presence.node({ id: '!0000beef', longName: 'Ivo', shortName: 'IV' })
  t.equal(ui.reachLine(ivo), 'offline')
  ui.presence.names('#sofia', ['Lena', 'Ivo|mt'])
  t.equal(ui.reachLine(ivo), 'online', 'online when the bridge shows their node on irc')
})

test('everyone is online or offline, whichever way they are reached', (t) => {
  const messenger = new Messenger({ nostr: new FakeNostr() as never })
  const setup = fresh()
  const ui = new Ui(messenger, actions(), { compact: true, setup })
  const window = new Window(380, 800)
  window.content(ui.root)
  window.show()
  t.teardown(() => window.hide())

  const maya = messenger.addContact({ name: 'Maya', nostr: 'ab'.repeat(32), saved: true })
  ui.select(maya)
  ui.showInfo(maya)
  t.ok(texts(ui.root).includes('Offline'), 'only nostr: in their info')
  setup.nostr = false
  t.equal(ui.reachLine(maya), 'offline')

  const near: unknown[] = []
  ui.closeBy = () => near as never
  maya.conversations = [{}] as never
  t.equal(ui.reachLine(maya), 'offline', 'met in person, and away')
  near.push(maya)
  t.equal(ui.reachLine(maya), 'online', 'and close by')
  t.deepStrictEqual(
    texts(personRow(ui, { name: 'Maya', nodes: [], nicks: [] }, maya)).slice(-1),
    ['Online'],
    'the same in a list'
  )
})

test("in a channel a contact's name has theirs, everyone else a colour each, or none", async (t) => {
  const messenger = new Messenger({ ircChannels: ['#hills'], ircServer: 'irc.example.net' })
  const ui = new Ui(messenger, actions(), { compact: true, setup: fresh() })
  const window = new Window(380, 800)
  window.content(ui.root)
  window.show()
  t.teardown(() => window.hide())
  const stream = new FakeStream()
  const irc = new Irc(stream as never, { nick: 'dom' })
  messenger.setIrc(irc)
  irc.connect()
  stream.serve(':irc.example.net CAP * LS :account-tag\r\n')
  stream.serve(':irc.example.net CAP * ACK :account-tag\r\n')
  stream.serve(':irc.example.net 001 dom :Welcome\r\n')
  messenger.addContact({ name: 'maya', nicks: ['maya'], saved: true })
  const lena = messenger.addContact({ name: 'lena', nicks: ['lena'], saved: true })
  messenger.met(lena, { irc: { server: 'irc.example.net', account: 'lena' } })
  const say = (nick: string, account: string) =>
    stream.serve('@account=' + account + ' :' + nick + '!u@h PRIVMSG #hills :hi there\r\n')
  say('maya', 'maya')
  say('georgi', 'georgi')
  say('lena', 'other')
  ui.select(messenger.contacts.get('#hills')!)
  const color = (name: string) => styleOf(ui.root, name)?.color
  t.equal(color('maya'), colors.known)
  t.equal(color('georgi'), nameColor(nameSeed('georgi')))
  t.equal(color('lena'), nameColor(nameSeed('lena')), "someone else's account under her nick")

  let saved = 0
  ui.on('nameColors', () => saved++)
  ui.open('look')
  await tapped(pressable(ui.root, 'Colour every name'))
  t.equal(saved, 1)
  ui.back()
  ui.select(messenger.contacts.get('#hills')!)
  t.equal(color('maya'), colors.known)
  t.equal(color('georgi'), colors.soft)
  t.equal(color('lena'), colors.soft)
})

test('search offers adding someone in person, and says a place or topic you follow as itself', (t) => {
  const messenger = new Messenger({
    geo: new FakeGeo() as never,
    places: ['sx2ty'],
    ircChannels: ['#sofia']
  })
  messenger.followPlace('sx2ty', 'Bansko')
  const ui = new Ui(messenger, actions(), {
    compact: true,
    setup: fresh(),
    nearby: { linked: () => [], look() {}, stop() {} } as never
  })
  const window = new Window(380, 800)
  window.content(ui.root)
  window.show()
  t.teardown(() => window.hide())

  ui._chats.search(true)
  const found = (words: string) => {
    ui._chats._search.value = words
    ui.render()
    return texts(ui._chats._find.root.content)
  }
  t.ok(found('').includes('Someone beside you'), 'with nothing typed')
  const after = (name: string, typed = name.slice(1)) => {
    const shown = found(typed)
    return shown[shown.indexOf(name) + 1]
  }
  t.equal(
    after('Bansko', 'sx2ty'),
    '#sx2ty · Bitchat place',
    'a place by its name and code, not irc'
  )
  t.equal(after('#sofia'), 'IRC only')
})

test('a place a bridge copies onto a channel says so in plain words, and joins it in one tap', (t) => {
  const geo = new FakeGeo()
  const stream = new FakeStream()
  const irc = new Irc(stream as never, { nick: 'dom' })
  const messenger = new Messenger({ geo: geo as never, places: ['sx2ty'], ircChannels: ['#town'] })
  messenger.setIrc(irc)
  irc.connect()
  stream.serve(':irc.example.net 001 dom :Welcome\r\n')
  const linked: string[][] = []
  const ui = new Ui(
    messenger,
    actions({
      linkPlace: (channel: string, cell: string) => {
        linked.push([channel, cell])
        messenger.linkPlace(messenger.contacts.get(channel)!, cell)
      }
    }),
    { compact: true, setup: fresh() }
  )
  const window = new Window(380, 800)
  window.content(ui.root)
  window.show()
  t.teardown(() => window.hide())

  const place = messenger.contacts.get('geo:sx2ty')!
  ui.select(place)
  t.notOk(
    texts(ui.root).some((v) => v.includes('a bridge copies')),
    'nothing offered before a copy is seen'
  )

  messenger.send(place, 'Works!')
  stream.serve(':dom|ns!u@h PRIVMSG #town :Works!\r\n')
  ui.render()
  const offer = texts(ui.root)
  t.ok(
    offer.includes('A gateway shares messages between this place and the IRC channel #town.'),
    'what bridged means, where it is offered'
  )
  t.ok(offer.includes('Show as one chat'))
  t.ok(offer.includes('Keep apart'), 'and a way to say no')

  ui.select(messenger.contacts.get('#town')!)
  t.ok(texts(ui.root).includes('Yours · copied from bitchat #sx2ty'), 'your echo is yours')

  ui.actions.linkPlace('#town', 'sx2ty')
  t.deepStrictEqual(linked, [['#town', 'sx2ty']])

  const town = messenger.contacts.get('#town')!
  ui.select(town)
  geo.say('sx2ty', 'b'.repeat(64), 'check one', 'kuku')
  ui.render()
  const room = texts(ui.root)
  t.ok(room.includes('[Bitchat]'), 'each line says where it came from')
  t.ok(
    room.some((v) => v === 'Over IRC'),
    'yours go over irc'
  )
  t.ok(
    room.some((v) => v.includes('The gateway passes it on to Bitchat #sx2ty')),
    'and the gateway passes them on, said on tapping the line'
  )
  t.equal(ui.reachLine(town), 'irc and bitchat', 'both, plainly')

  ui.open('contact')
  const info = texts(ui.root)
  t.ok(info.includes('Bitchat places in this chat'))
  t.ok(info.includes('Split off'))
})

test('who wrote it: nothing on an ordinary line, met or not, and what is known on a tap', (t) => {
  const nostr = new FakeNostr()
  const stream = new FakeStream()
  const messenger = new Messenger({ nostr: nostr as never })
  messenger.setIrc(new Irc(stream as never, { nick: 'dom' }))
  stream.serve(':irc.example.net 001 dom :Welcome\r\n')
  const key = 'a'.repeat(64)
  const maya = messenger.addContact({ name: 'Maya', nicks: ['maya'], nostr: [key], saved: true })
  const ui = new Ui(messenger, actions(), { compact: true })
  const window = new Window(380, 800)
  window.content(ui.root)
  window.show()
  t.teardown(() => window.hide())

  ui.select(maya)
  ui.page = 'contact'
  ui.render()
  t.notOk(
    texts(ui.root).some((s) => /not (verified|proven|met)/.test(s)),
    'not met yet: nothing against them'
  )

  messenger.met(maya, { nostr: key })
  nostr.emit('message', {
    via: 'nostr',
    from: key,
    text: 'leaving now',
    proof: { kind: 'key', key }
  })
  stream.serve(':maya!u@h PRIVMSG dom :send me the code\r\n')
  ui.render()
  const info = texts(ui.root)
  t.ok(
    info.some((s) => s.includes('added in person') || s === 'Met'),
    'a plain fact in their info'
  )
  t.ok(info.includes('Keys of Maya'), 'and the keys ekho knows them by')
  t.notOk(
    info.some((s) => s.includes('✓')),
    'and no mark of it'
  )

  ui.select(maya)
  ui.render()
  const shown = texts(ui.root)
  t.notOk(low(shown).includes('not proven'), 'nothing on one by nick alone')
  t.notOk(low(shown).includes('✓'), 'nothing on the proven one')
  t.equal(shown.filter((s) => s === 'Maya').length, 1, 'named once, at the top')

  const [proven, line] = messenger.thread(maya)
  openDetails(ui, proven)
  t.ok(
    texts(ui.root).some((s) => s.startsWith('From Maya: signed by their Nostr key')),
    'the proven one says so in its details'
  )
  openDetails(ui, line)
  t.ok(
    texts(ui.root).some((s) => s.startsWith('From the nick of Maya')),
    'the other how it is known'
  )
})

test("a contact's line in a channel: its details say whose it is, how that is known, and open them", async (t) => {
  const stream = new FakeStream()
  const messenger = new Messenger()
  messenger.setIrc(new Irc(stream as never, { nick: 'dom' }))
  stream.serve(':irc.example.net 001 dom :Welcome\r\n')
  const town = messenger.addContact({ nicks: ['#town'], channel: true })
  const maya = messenger.addContact({ name: 'Maya', nicks: ['mk_1', 'maya'], saved: true })
  messenger.addContact({ name: 'pat', nicks: ['pat'] })
  stream.serve(':mk_1!u@h PRIVMSG #town :anyone up the hill?\r\n')
  stream.serve(':pat!u@h PRIVMSG #town :me\r\n')
  const ui = new Ui(messenger, actions(), { compact: true })
  const window = new Window(380, 800)
  window.content(ui.root)
  window.show()
  t.teardown(() => window.hide())
  ui.select(town)
  ui.render()

  const [hers, pats] = messenger.thread(town)
  const said = () => texts(ui._thread._detail)
  openDetails(ui, pats)
  t.notOk(
    said().some((s) => /contacts|From the/.test(s)),
    'nothing about a stranger'
  )

  openDetails(ui, hers)
  t.ok(said().includes('mk_1'), 'the nick it came from')
  t.ok(said().includes('maya on irc'), 'what else they go by')
  t.ok(said().includes('From the nick of Maya.'), 'how it is known, though never met')
  const whose = pressable(ui._thread._detail, 'Maya, in your contacts ›')
  whose.emit('pointerdown', { x: 5, y: 5 })
  whose.emit('pointerup', { x: 5, y: 5 })
  await new Promise((r) => setTimeout(r, 50))
  t.equal(ui.page, 'contact')
  t.equal(ui.selected, maya)
  ui.back()
  t.equal(ui.selected, town, 'and back to the channel')

  // The server says someone else sent it, under her nick.
  messenger.met(maya, {})
  maya.logins = [{ server: 'irc', account: 'maya', nick: 'mk_1', since: 0 }]
  hers.proof = { via: 'irc', kind: 'server', key: 'zed', server: 'irc' }
  ui._thread._open = null
  openDetails(ui, hers)
  t.ok(said().includes('Maya ›'), 'whose nick it is')
  t.ok(said().some((s) => s.startsWith('Sent logged in to the server as zed')))
  t.notOk(
    said().some((s) => /in your contacts|on irc$/.test(s)),
    'but not that it is her'
  )
})

test('a radio chat says private when both radios have keys, and only a new key is marked', (t) => {
  const messenger = new Messenger({ mesh: true })
  const radio = new KeepingRadio()
  const node = POCKET.id
  radio.users.set(node, POCKET)
  messenger.setRadio(radio as never)
  const hear = (key: string) =>
    radio.emit('message', { from: node, name: 'Ana', text: 'hi', direct: true, locked: true, key })
  hear(POCKET.key)
  const ana = messenger.contacts.byNode(node)!
  const ui = new Ui(messenger, actions(), { compact: true })
  ui.select(ana)
  t.equal(ui._thread._reads.root.locked, null, 'our radio has not said of itself')

  radio.users.set(radio.id, { ...POCKET, id: radio.id, key: null as never })
  radio.emit('keys')
  ui.render()
  t.equal(ui._thread._reads.root.locked, false)
  t.ok(told(ui._thread).some((line) => line.includes('Your radio has no key')))

  radio.users.set(radio.id, { ...POCKET, id: radio.id, key: '2'.repeat(64) })
  ui.render()
  t.equal(ui._thread._reads.root.locked, true)
  t.ok(told(ui._thread).some((line) => line.startsWith('Only you and Ana can read it')))
  t.notOk(told(ui._thread).join(' ').includes('in person'), 'nothing more to do')
  t.notOk(texts(ui.root).some((s: string) => low(s).includes('⚠')))

  hear('3'.repeat(64))
  ui.render()
  t.ok(texts(ui.root).includes("Their radio's key changed"))
})

test('a canned-looking line: "looks automated", still shown, and why on a tap', (t) => {
  const stream = new FakeStream()
  const messenger = new Messenger({ now: typing() })
  messenger.setIrc(new Irc(stream as never, { nick: 'dom' }))
  stream.serve(':irc.example.net 001 dom :Welcome\r\n')
  for (const line of [
    'Чудесно! Как върви денят ти?',
    'Добре. Как върви денят ти?',
    'Ок! Как върви денят ти?'
  ]) {
    stream.serve(':replier!u@h PRIVMSG dom :' + line + '\r\n')
  }
  const ui = new Ui(messenger, actions(), { compact: true })
  const window = new Window(380, 800)
  window.content(ui.root)
  window.show()
  t.teardown(() => window.hide())

  const them = messenger.contacts.byNick('replier')!
  ui.select(them)
  ui.render()
  const shown = texts(ui.root)
  t.equal(shown.filter((s) => s === 'Looks automated').length, 1, 'only the line that gave it away')
  t.ok(shown.includes('Ок! Как върви денят ти?'), 'still shown')

  openDetails(ui, messenger.thread(them).at(-1)!)
  t.ok(
    texts(ui.root).includes(
      'Looks automated: said "как върви денят ти" 3 times in their last 20 lines'
    ),
    'its details say why, in words'
  )
})

test('a signal report shows as one quiet line, with the numbers and radios on a tap', (t) => {
  const stream = new FakeStream()
  const messenger = new Messenger({ ircChannels: ['#hills'] })
  messenger.setIrc(new Irc(stream as never, { nick: 'dom' }))
  stream.serve(':irc.example.net 001 dom :Welcome\r\n')
  stream.serve(':dom!u@h JOIN #hills\r\n')
  const sent = '@[Ana], ack: SNR -1.0 dB, RSSI -113 dBm, 10 hops via AA01, BB02, CC03'
  stream.serve(':Ivo|mc!u@h PRIVMSG #hills :' + sent + '\r\n')
  stream.serve(':Ivo|mc!u@h PRIVMSG #hills :' + sent + ', nice one\r\n')
  const ui = new Ui(messenger, actions(), { compact: true })
  const window = new Window(320, 800)
  window.content(ui.root)
  window.show()
  t.teardown(() => window.hide())

  const hills = messenger.contacts.get('#hills')!
  ui.select(hills)
  ui.render()
  const line = 'heard Ana · 10 hops · -113 dBm'
  const shown = texts(ui.root).join('\n')
  t.ok(texts(ui.root).includes(line), 'who was heard, how far and how strong')
  t.notOk(shown.includes(sent + '\n'), 'not the numbers as sent')
  t.ok(shown.includes('nice one'), 'one with more to say stays as written')

  openDetails(ui, messenger.thread(hills)[0])
  const about = texts(ui.root)
  t.ok(about.includes('-113 dBm, SNR -1 dB, from the last radio it came through'))
  t.ok(about.includes(sent), 'as it was sent, every radio in it')

  // Another, as the same one again would fold into the first.
  stream.serve(
    ':Ivo|mc!u@h PRIVMSG #hills :@[Bo], ack: SNR 6.5 dB, RSSI -90 dBm, 2 hops via AA01\r\n'
  )
  ui.back()
  ui.render()
  t.ok(
    texts(ui.root).join('\n').includes('heard Bo · 2 hops · -90 dBm'),
    'the list of chats says it the same way'
  )
})

test('networks named for a bridge are left out of a line, and kept in its details', (t) => {
  const stream = new FakeStream()
  const messenger = new Messenger({ ircChannels: ['#hills'] })
  messenger.setIrc(new Irc(stream as never, { nick: 'dom' }))
  stream.serve(':irc.example.net 001 dom :Welcome\r\n')
  stream.serve(':dom!u@h JOIN #hills\r\n')
  const sent = '!mc!mt! good day!'
  stream.serve(':ivo!u@h PRIVMSG #hills :' + sent + '\r\n')
  const ui = new Ui(messenger, actions(), { compact: true })
  const window = new Window(320, 800)
  window.content(ui.root)
  window.show()
  t.teardown(() => window.hide())

  ui.render()
  t.ok(texts(ui.root).includes('ivo: good day!'), 'in the list of chats')

  const hills = messenger.contacts.get('#hills')!
  ui.select(hills)
  ui.render()
  t.ok(texts(ui.root).includes('good day!'), 'in the chat')
  t.notOk(texts(ui.root).includes(sent))

  openDetails(ui, messenger.thread(hills)[0])
  t.ok(texts(ui.root).includes(sent), 'as it was written')
})

// Whether the node showing exactly `value` is hidden.
function hiddenText(node: any, value: string): boolean {
  if (node.text === value) return node.style?.display === 'none'
  return (node.children ?? []).some((child: any) => hiddenText(child, value))
}

// Every node under one that `is`.
function nodes(node: any, is: (node: any) => boolean): any[] {
  const under = (node.children ?? []).flatMap((child: any) => nodes(child, is))
  return is(node) ? [node, ...under] : under
}

// What each line with an arrow to more says.
function arrows(node: any): string[] {
  const lines = nodes(node, (n) => (n.children ?? []).some((c: any) => c.chevron === 'more'))
  return lines.flatMap((line) => texts(line))
}

// Every piece of text under a node, in order.
test('public chats: strangers hidden as a count to tap, links as words, mute and muted', async (t) => {
  const geo = new FakeGeo()
  const messenger = new Messenger({ geo: geo as never, places: ['sx8dc'] })
  const asked: string[] = []
  const fetched: string[] = []
  const previews = {
    get: (url: string) => {
      fetched.push(url)
      return null
    },
    cleared: new Set(),
    tried: () => false,
    on: () => {}
  }
  const ui = new Ui(messenger, actions({ openUrl: (url: string) => asked.push(url) }), {
    compact: true,
    setup: fresh(),
    previews: previews as never
  })
  const window = new Window(380, 800)
  window.content(ui.root)
  window.show()
  t.teardown(() => window.hide())

  const spammer = '1'.repeat(64)
  geo.say('sx8dc', spammer, 'win big at https://spam.example now', 'kuku')
  for (let i = 0; i < 16; i++) geo.say('sx8dc', spammer, 'again ' + i, 'kuku')
  const place = messenger.contacts.get('geo:sx8dc')!
  ui.select(place)
  await laid(ui)

  let shown = texts(ui.root)
  t.ok(shown.includes('2 hidden'), 'too fast: a quiet count')
  t.ok(shown.includes('Show link'))
  t.deepStrictEqual(fetched, [], "a stranger's link fetches nothing")
  const [first] = messenger.thread(place)
  ui._thread._toggle(first)
  t.deepStrictEqual(asked, [], 'and opens nothing')

  ui._thread._unhidden.add(String(messenger.thread(place).at(-1)!.id))
  ui.render()
  shown = texts(ui.root)
  t.ok(
    shown.some((s) => s.includes('again 15') && s.includes('too fast')),
    'opened: why'
  )

  geo.say('sx8dc', '2'.repeat(64), 'Echo !7b53a9d3>!ffffffff p67: 0dcf02f46a')
  ui.render()
  shown = texts(ui.root)
  t.ok(shown.includes('3 hidden · hide'))
  t.ok(
    shown.some((s) => s.includes('p67: 0dcf02f46a') && s.includes('radio data')),
    'a packet written out as text'
  )

  ui._thread._toggle(first)
  ui._thread._hold(first)
  t.notOk(low(texts(ui.root)).includes('mute kuku#1111'), 'not beside reply')
  openDetails(ui, first)
  t.ok(texts(ui.root).includes('Mute kuku#1111'))
  t.ok(texts(ui.root).includes('Always show'))
  ui._thread._act(() => messenger.mute(first))
  t.equal(messenger.thread(place).length, 0)
  ui.render()
  t.ok(texts(ui.root).includes('18 hidden'))

  ui.open('settings')
  ui.open('messages')
  ui.render()
  t.ok(texts(ui.root).includes("People you don't hear from"))
  ui.open('muted')
  ui.render()
  t.ok(texts(ui.root).some((s) => s.startsWith('kuku#1111')))
  t.ok(texts(ui.root).includes('Unmute'))
  messenger.unmute(messenger.muted()[0].key)
  ui.render()
  t.ok(texts(ui.root).includes('Nobody muted. To mute someone, tap their message, then details.'))
})

const ANA = {
  nick: 'ana',
  user: '~ana',
  host: 'x.irc',
  realname: null,
  server: null,
  account: null,
  channels: ['#mesh'],
  idle: null,
  away: null
}

test('whois goes through the always-on device while it holds the nick', async (t) => {
  const messenger = new Messenger()
  const ui = new Ui(messenger, actions(), { compact: true })
  t.notOk(
    ui.whois('ana', () => {}),
    'no IRC anywhere, nothing to ask'
  )

  const asked: string[] = []
  const pi = new FakeNostr() as FakeNostr & { network: string; query: any }
  pi.name = 'irc via pi'
  pi.network = 'irc'
  pi.query = async (name: string, arg: string) => {
    asked.push(name + ' ' + arg)
    return { ok: true, value: ANA }
  }
  pi.relay(true)
  messenger.paths.add(pi as never)

  const info = await new Promise((resolve) => t.ok(ui.whois('ana', resolve)))
  t.deepStrictEqual(asked, ['whois ana'])
  t.deepStrictEqual(info, ANA)

  const told = () =>
    new Promise((resolve) => ui.whois('ana', (info, answered) => resolve([info, answered])))
  pi.query = async () => ({ ok: true, value: null })
  t.deepStrictEqual(await told(), [null, true], 'nobody by that nick')
  pi.query = async () => ({ ok: false, reason: 'TIMEOUT' })
  t.deepStrictEqual(await told(), [null, false], 'no answer is told apart')
})

test('the message box: send lights once there is something to send, the cross clears it, the line fills', async (t) => {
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
    name: 'kestrel',
    text: 'hello',
    snr: 1,
    rssi: -90,
    hops: 0,
    direct: true
  })
  ui.select(messenger.contacts.byNode('!a1b2c3d4')!)
  const thread = ui._thread
  const composer = thread._composer
  const lit = () => composer._disc.style.backgroundColor

  t.equal(composer._clear.style.display, 'none', 'nothing to clear yet')
  const empty = lit()
  t.ok(
    told(thread).some((s) => s.startsWith('Connect your radio')),
    'how it goes is a tap away'
  )
  const wait = () => new Promise((r) => setTimeout(r, 50))
  // A Mac lays out the box and what's in it one after the other.
  const parts = [composer.root, thread._input, composer._send]
  const placed = () => parts.every((part) => part.measure().width > 0)
  for (let i = 0; i < 100 && !placed(); i++) await wait()
  const box = thread._input.measure()
  t.ok(composer._line.measure().height < 65, 'one line')
  t.ok(box.width > 200, 'the text has the room: ' + box.width)
  // By the layout: a Mac's own idea of where they are comes later.
  const left = (node: any): number => (node ? node.measure().x + left(node._parent) : 0)
  t.ok(left(thread._input) + box.width <= left(composer._send), 'then send')

  thread._input.value = 'on my way'
  thread._input.emit('change', 'on my way')
  t.ok(lit() !== empty, 'send lights with something to send')

  const cross = composer._clear
  t.equal(cross.style.display, 'flex', 'a cross to clear it')
  cross.emit('pointerdown', { x: 5, y: 5 })
  cross.emit('pointerup', { x: 5, y: 5 })
  await new Promise((r) => setTimeout(r, 50))
  t.equal(thread._input.value, '', 'the cross clears what was typed')
  t.equal(lit(), empty, 'and send goes quiet')
  t.equal(composer._clear.style.display, 'none', 'nothing left to clear')
})

test('adding someone in person during onboarding comes back to it, and leaving it for a chat finishes it', (t) => {
  let finished = 0
  const messenger = new Messenger()
  const ui = new Ui(messenger, actions({ finishOnboarding: () => finished++ }), {
    compact: true,
    onboarded: false,
    setup: fresh(),
    nearby: { linked: () => [], look() {}, stop() {} } as never
  })
  const window = new Window(380, 800)
  window.content(ui.root)
  window.show()
  t.teardown(() => window.hide())

  ui.lookNearby()
  t.equal(ui.page, 'meet')
  ui.goBack()
  t.equal(ui.page, 'onboarding', 'back from adding someone is onboarding again')
  t.equal(finished, 0, 'not finished by looking')

  // Met: their conversation opens, so onboarding is done and stays done.
  ui.lookNearby()
  const contact = messenger.contacts.add({ node: '!a1b2c3d4', name: 'kestrel', saved: true })
  ui.select(contact)
  t.equal(ui.page, 'thread')
  t.equal(finished, 1, 'finished once a chat opens, so a restart never shows it again')
  ui.goBack()
  ui.select(contact)
  t.equal(finished, 1, 'and only once')
})

test('a swipe still takes a chat off when its row is rebuilt as it slides', async (t) => {
  const messenger = new Messenger({ ircChannels: ['#sofia'] })
  const cleared: string[] = []
  const ui = new Ui(messenger, actions(), { compact: true })
  ui.clear = (contact: any) => cleared.push(contact.id)
  const window = new Window(380, 800)
  window.content(ui.root)
  window.show()
  t.teardown(() => window.hide())
  ui.render()
  await until(() => ui._chats.root.width !== 0)
  await settled()
  const row = pressable(ui.root, '#sofia')!
  row.emit('pointerdown', { x: 200, y: 100 })
  row.emit('pointermove', { x: 150, y: 101 })
  row.emit('pointermove', { x: -40, y: 102 })
  row.emit('pointerup', { x: -40, y: 102 })
  // A redraw that waited for the touch rebuilds the row mid-slide.
  row.destroy()
  for (let i = 0; i < 50 && cleared.length === 0; i++) {
    await new Promise((r) => setTimeout(r, 100))
  }
  t.deepStrictEqual(cleared, ['#sofia'])
})

test('the message box counts a line as soon as a word wraps onto it', (t) => {
  t.equal(wrapped('', 10), 1, 'empty is one line')
  t.equal(wrapped('on my way', 10), 1)
  t.equal(wrapped('on my way to', 10), 2, 'the word that does not fit starts line two')
  t.equal(wrapped('see you at the hut', 10), 2)
  t.equal(wrapped('see you at the hut at 9', 10), 3)
  t.equal(wrapped('on my\nway', 10), 2, 'a new line is a line')
  t.equal(wrapped('on my way to\nthe hut', 10), 3)
  t.equal(wrapped('a'.repeat(25), 10), 3, 'a word longer than a line breaks across lines')
  t.equal(wrapped('hi ' + 'a'.repeat(25), 10), 4)
})

// A translator from English into `code`, as the thread uses it.
class FakeInto extends EventEmitter {
  state = 'off'
  progress = 0
  error: string | null = null
  done = new Map<string, string>()
  code: string
  constructor(code: string) {
    super()
    this.code = code
  }
  stop() {
    this.state = 'off'
  }
  start() {
    this.state = 'on'
    this.emit('change')
  }
  translate(text: string) {
    this.done.set(text, this.code + ':' + text)
    this.emit('translated', [text])
  }
  translation(text: string) {
    return this.done.get(text) ?? null
  }
}

test('both languages show together when asked: the Bulgarian, and the English under it', async (t) => {
  const messenger = new Messenger({ ircChannels: ['#hills'], ircServer: 'irc.example.net' })
  const stream = new FakeStream()
  const irc = new Irc(stream as never, { nick: 'dom' })
  messenger.setIrc(irc)
  irc.connect()
  stream.serve(':irc.example.net 001 dom :Welcome\r\n')
  stream.serve(':nikola!u@h PRIVMSG #hills :Добро утро\r\n')
  const hills = messenger.contacts.get('#hills')!
  const translator = {
    state: 'on',
    progress: 1,
    error: null,
    on() {},
    want() {},
    pending: () => false,
    translation: (text: string) => (text === 'Добро утро' ? 'Good morning' : null)
  }
  const ui = new Ui(messenger, actions(), {
    compact: true,
    setup: fresh(),
    translator: translator as never
  })
  const window = new Window(380, 800)
  window.content(ui.root)
  window.show()
  t.teardown(() => window.hide())
  messenger.send(hills, 'Здравей', { wrote: 'Hello' })

  ui.select(hills)
  let shown = texts(ui.root)
  t.ok(shown.includes('Good morning') && !shown.includes('Добро утро'), 'the English alone')
  t.ok(shown.includes('Hello') && !shown.includes('Здравей'))

  ui.back()
  ui.open('settings')
  let saved = 0
  ui.on('originals', () => saved++)
  ui.open('messages')
  const row = pressable(ui.root, 'Show it above the English')!
  row.emit('pointerdown', { x: 2, y: 2 })
  row.emit('pointerup', { x: 2, y: 2 })
  await new Promise((r) => setTimeout(r, 50))
  t.equal(saved, 1, 'kept')
  t.ok(ui.originals)

  ui.select(hills)
  shown = texts(ui.root)
  t.ok(shown.indexOf('Добро утро') !== -1)
  t.equal(shown.indexOf('Good morning'), shown.indexOf('Добро утро') + 1, 'the English under it')
  t.equal(shown.indexOf('Hello'), shown.indexOf('Здравей') + 1, 'ours too')

  // Seen as it changes, with the conversation open.
  ui.showOriginals(false)
  ui.render()
  t.notOk(low(texts(ui.root)).includes('здравей'))
  ui.showOriginals(true)
  ui.render()
  shown = texts(ui.root)
  t.ok(shown.includes('Добро утро') && shown.includes('Good morning'))
})

test('with loading links off, even your own contacts wait for a tap', async (t) => {
  const messenger = new Messenger({})
  const fetched: string[] = []
  const previews = {
    get: (url: string) => {
      fetched.push(url)
      return null
    },
    cleared: new Set(),
    tried: () => false,
    on: () => {}
  }
  const ui = new Ui(messenger, actions(), {
    compact: true,
    setup: fresh(),
    loadLinks: false,
    previews: previews as never
  })
  const window = new Window(380, 800)
  window.content(ui.root)
  window.show()
  t.teardown(() => window.hide())
  const maya = messenger.addContact({ nick: 'maya' })
  messenger.send(maya, 'see https://a.example/page')

  ui.select(maya)
  ui.render()
  t.ok(texts(ui.root).includes('Show link'))
  t.deepStrictEqual(fetched, [], 'no site is told anything')

  let saved = 0
  ui.on('loadLinks', () => saved++)
  ui.back()
  ui.open('settings')
  ui.open('messages')
  const row = pressable(ui.root, 'Tap to load each one')!
  row.emit('pointerdown', { x: 2, y: 2 })
  row.emit('pointerup', { x: 2, y: 2 })
  await new Promise((r) => setTimeout(r, 50))
  t.equal(saved, 1, 'kept')
  ui.select(maya)
  ui.render()
  t.notOk(low(texts(ui.root)).includes('show link'))
  t.ok(fetched.includes('https://a.example/page'), 'turned on, it loads')

  // Beside the settings on a wide window, the open chat follows at once.
  ui.setWidth(1100)
  ui.open('settings')
  ui.select(maya)
  t.notOk(low(texts(ui.root)).includes('show link'))
  ui.setLoadLinks(false)
  t.ok(texts(ui.root).includes('Show link'))
})

test('options by the text pick the language a chat goes out in, shown before it goes', async (t) => {
  const messenger = new Messenger({ ircChannels: ['#hills', '#travel'] })
  const languages = new Languages((code) => new FakeInto(code) as never, {
    fetch: async () => ['bg', 'de', 'xx']
  })
  const ui = new Ui(messenger, actions(), {
    compact: true,
    setup: fresh(),
    languages
  })
  const window = new Window(380, 800)
  window.content(ui.root)
  window.show()
  t.teardown(() => window.hide())
  const stream = new FakeStream()
  messenger.setIrc(new Irc(stream as never, { nick: 'ana' }))
  stream.serve(':irc.example.net 001 ana :Welcome\r\n')
  const travel = messenger.contacts.get('#travel')!
  const hills = messenger.contacts.get('#hills')!
  const thread = ui._thread
  const { menu } = thread
  const type = (value: string) => {
    thread._input.value = value
    thread._input.emit('change', value)
  }
  const tap = async (label: string, within = ui.root) => {
    const node = pressable(within, label)!
    node.emit('pointerdown', { x: 5, y: 5 })
    node.emit('pointerup', { x: 5, y: 5 })
    await new Promise((r) => setTimeout(r, 50))
  }
  const options = async (page?: string) => {
    const node = withIcon(ui.root, 'attach')
    node.emit('pointerdown', { x: 5, y: 5 })
    node.emit('pointerup', { x: 5, y: 5 })
    await new Promise((r) => setTimeout(r, 50))
    if (page !== undefined) await tap(page, menu.root)
  }
  const rows = () => texts(menu.root).filter((s) => s !== '')
  // Translated once typing pauses (400 ms): waited for, not timed, since a
  // busy runner's timers run late.
  const shows = async (words: string) => {
    for (let i = 0; i < 50 && !texts(ui.root).includes(words); i++) {
      await new Promise((r) => setTimeout(r, 100))
    }
    return texts(ui.root).includes(words)
  }
  const last = (contact: typeof travel) => messenger.thread(contact).at(-1)!

  ui.select(travel)
  type('on my way')
  await new Promise((r) => setTimeout(r, 500))
  t.notOk(
    texts(ui.root).some((s) => s.startsWith('Goes out')),
    'nothing in the way as typed'
  )
  await tapped(thread._composer._send)
  t.equal(last(travel).text, 'on my way')

  let saves = 0
  ui.on('writesIn', () => saves++)
  await options()
  t.ok(menu.open)
  t.deepStrictEqual(
    rows(),
    ['Send a position', 'Translate to'],
    'one line for each option, nothing said of what is off'
  )
  t.deepStrictEqual(arrows(menu.root), ['Translate to'], 'an arrow only where there is a list')
  await tap('Translate to', menu.root)
  t.deepStrictEqual(
    rows(),
    ['Translate to', "Don't translate", '✓', 'Bulgarian', 'German'],
    'its choices, by name'
  )
  // With little room over the message box. Counted from the window's own height:
  // a Mac makes one no taller than its screen.
  const { height } = ui.root.measure()
  const inside = () => {
    const { y, height } = menu._panel.measure()
    return y >= 8 && y + height <= menu.root.measure().height - 8
  }
  menu.show(true, height - 90)
  await new Promise((r) => setTimeout(r, 100))
  t.ok(inside(), 'the options')
  t.ok(menu._frame.measure().height < 2 * 46, 'which scroll')
  menu.show(true, height - 130)
  await tap('Translate to', menu.root)
  await new Promise((r) => setTimeout(r, 100))
  t.equal(menu.root.measure().height, 130)
  t.ok(inside(), 'its way back stays on the screen')
  t.ok(menu._frame.measure().height > 46, 'over its list')
  const sam = messenger.contacts.add({ nick: 'sam' })
  const why = { short: 'no', words: 'why not, at length. '.repeat(20), names: [] }
  const action = { label: 'do this', about: '', done: true, go: () => {} }
  ui.attachments = { takes: false, connects: () => true, offered: () => false } as never
  ui.whyNoFile = () => ({ ...why, action })
  ui.select(sam)
  menu.show(true, height - 170)
  await tap('Send a file', menu.root)
  await new Promise((r) => setTimeout(r, 100))
  t.ok(inside())
  const panel = menu._panel.measure()
  const foot = menu._foot.measure()
  t.ok(foot.height > 30 && foot.y + foot.height <= panel.y + panel.height, 'the button stays in it')
  t.ok(menu._frame.measure().height > 20, 'and the words scroll')
  ui.attachments = null
  ui.select(travel)
  menu.show(true)
  ui.select(hills)
  t.notOk(menu.open, 'another chat puts it away')
  ui.select(travel)
  await options('Translate to')
  thread._input.emit('focus')
  t.notOk(menu.open, 'and so does going back to writing')
  await options('Translate to')
  t.ok(ui.goBack() && menu.open, 'back goes to the options first')
  t.deepStrictEqual(rows(), ['Send a position', 'Translate to'])
  t.ok(ui.goBack() && ui.page === 'thread', 'then puts them away')
  t.notOk(menu.open)

  await options('Translate to')
  await tap('German', menu.root)
  t.notOk(menu.open, 'picked, it closes')
  t.equal(languages.to('de').state, 'on', 'and its translator is fetched')
  t.equal(saves, 1)
  t.deepStrictEqual(ui.writesIn, { '#travel': 'de' }, 'kept by the chat')
  t.equal(thread._input.placeholder, 'Message, in German', 'and said in the empty box')

  type('see you there')
  await tapped(thread._composer._send)
  t.equal(last(travel).text, 'on my way', 'nothing goes before its translation was seen')
  t.ok(await shows('de:see you there'), 'it shows above the box')
  t.ok(texts(ui.root).includes('Goes out in German'))
  await tapped(thread._composer._send)
  t.equal(last(travel).text, 'de:see you there', 'then goes out')
  t.equal(last(travel).wrote, 'see you there', 'keeping what you typed')
  t.equal(thread._input.value, '', 'and the box empties')
  t.notOk(low(texts(ui.root)).includes('goes out in german'))

  ui.select(hills)
  await options('Translate to')
  t.equal(rows()[3], 'German', 'used ones first')
  ui.select(travel)

  type('and you?')
  t.ok(await shows('de:and you?'), 'as you type, with no tap')
  await options()
  t.deepStrictEqual(rows(), ['Send a position', 'Translate to', 'German'])
  await tap('Translate to', menu.root)
  await tap('Bulgarian', menu.root)
  t.ok(await shows('bg:and you?'), 'another language, translated again')
  t.equal(languages.to('de').state, 'off', 'one model loaded at a time')
  for (const as of ['☕', 'https://example.test/hut', 'Добре']) {
    type(as)
    await tapped(thread._composer._send)
    t.equal(last(travel).text, as, 'nothing to translate goes as it is')
  }

  ui.select(hills)
  type('hello')
  await tapped(thread._composer._send)
  t.equal(last(hills).text, 'hello', 'each chat has its own')

  ui.select(travel)
  await options('Translate to')
  await tap("Don't translate", menu.root)
  type('bye')
  await tapped(thread._composer._send)
  t.equal(last(travel).text, 'bye', 'and back to what was typed')
  t.deepStrictEqual(ui.writesIn, {})
  t.equal(thread._input.placeholder, 'Message')
})

test('a page still being fetched shows the shape of its preview', (t) => {
  const messenger = new Messenger({ ircChannels: ['#hills'] })
  let preview: any = null
  const previews = {
    get: () => preview,
    cleared: new Set(),
    tried: () => preview !== null,
    on() {}
  }
  const ui = new Ui(messenger, actions({}), { compact: true, previews: previews as never })
  const window = new Window(380, 800)
  window.content(ui.root)
  window.show()
  t.teardown(() => window.hide())
  const stream = new FakeStream()
  messenger.setIrc(new Irc(stream as never, { nick: 'ana' }))
  stream.serve(':irc.example.net 001 ana :Welcome\r\n')
  const hills = messenger.contacts.get('#hills')!
  messenger.send(hills, 'https://example.test/lamp')
  ui.select(hills)
  ui.render()
  const awaited = () => nodes(ui.root, (node) => node.coming === true)
  t.equal(awaited().length, 3, 'its picture and two lines, as shapes')
  t.ok(texts(ui.root).includes('example.test/lamp'), 'and where it goes')

  preview = { site: 'example.test', title: 'A solar lamp', description: null, image: null }
  ui._thread._shown = ''
  ui.render()
  t.ok(texts(ui.root).includes('A solar lamp'))
  t.equal(awaited().length, 0)

  preview = null
  messenger.send(hills, 'https://example.test/lamp.jpg')
  ui.render()
  t.equal(awaited().length, 4, 'and a picture, as one more')
})

test('a photo taken with the camera turned is stood upright in its preview', (t) => {
  const messenger = new Messenger({ ircChannels: ['#hills'] })
  const turns: Record<string, number | undefined> = { up: undefined, down: 180, side: 90 }
  const previews = {
    get: (url: string) => ({
      site: 'example.test',
      title: null,
      description: null,
      image: '/nowhere/' + url.split('/').pop(),
      turn: turns[url.split('/').pop()!]
    }),
    cleared: new Set(),
    tried: () => true,
    on() {}
  }
  const ui = new Ui(messenger, actions({}), { compact: true, previews: previews as never })
  const window = new Window(380, 800)
  window.content(ui.root)
  window.show()
  t.teardown(() => window.hide())
  const stream = new FakeStream()
  messenger.setIrc(new Irc(stream as never, { nick: 'ana' }))
  stream.serve(':irc.example.net 001 ana :Welcome\r\n')
  const hills = messenger.contacts.get('#hills')!
  for (const name of Object.keys(turns)) messenger.send(hills, 'https://example.test/' + name)
  ui.select(hills)
  ui.render()

  const find = (node: any, file: string): any =>
    node.source === file ? node : (node.children ?? []).map((c: any) => find(c, file)).find(Boolean)
  const style = (name: string) => find(ui.root, '/nowhere/' + name).style
  // Apple's image views turn it themselves.
  const apple = Bare.platform === 'darwin' || Bare.platform === 'ios'
  t.equal(style('up').transform, undefined)
  t.deepStrictEqual(style('down').transform, apple ? undefined : [{ rotate: '180deg' }])
  t.deepStrictEqual(style('side').transform, apple ? undefined : [{ rotate: '90deg' }])
  t.equal(style('side').width, apple ? 232 : 174, 'on its side, it still fits its box')
  t.equal(style('side').height, apple ? 174 : 232)
  t.equal(style('side').left, apple ? undefined : 29, 'and turns about its middle')
  t.equal(style('side').top, apple ? undefined : -29)
})

test('a message that is only a link is held or swiped to answer it, as its tap opens the link', async (t) => {
  const messenger = new Messenger({ ircChannels: ['#hills'] })
  const opened: string[] = []
  const previews = {
    get: () => ({ site: 'example.test', title: 'A hut', description: null, image: null }),
    cleared: new Set(),
    tried: () => true,
    on() {}
  }
  const ui = new Ui(messenger, actions({ openUrl: (url: string) => opened.push(url) }), {
    compact: true,
    previews: previews as never
  })
  const window = new Window(380, 800)
  window.content(ui.root)
  window.show()
  t.teardown(() => window.hide())
  const stream = new FakeStream()
  messenger.setIrc(new Irc(stream as never, { nick: 'ana' }))
  stream.serve(':irc.example.net 001 ana :Welcome\r\n')
  const hills = messenger.contacts.get('#hills')!
  messenger.send(hills, 'https://example.test/hut')
  messenger.send(hills, 'no link here')
  ui.select(hills)

  // A tap lets go at once: a machine busy meanwhile could make any wait a hold.
  const press = async (node: any, ms = 0) => {
    node.emit('pointerdown', { x: 5, y: 5 })
    if (ms > 0) await new Promise((r) => setTimeout(r, ms))
    node.emit('pointerup', { x: 5, y: 5 })
    await new Promise((r) => setTimeout(r, 50))
  }
  messenger.save(messenger.contacts.add({ nick: 'ivo' }), true)
  stream.serve(':ivo!u@h PRIVMSG #hills :https://example.test/ridge\r\n')
  const [ours] = messenger.thread(hills)
  ui.render()
  const details = () => texts(ui._thread._detail).some((s) => s === 'Reply')
  const count = (kind: string) => icons(ui._thread._list, kind)
  t.equal(count('reply').length + count('react').length, 0, 'nothing beside it to do')

  await press(pressable(ui.root, 'A hut'))
  t.deepStrictEqual(opened, ['https://example.test/hut'], 'a tap on the card opens the link')
  await press(pressable(ui.root, 'A hut'), 700)
  t.ok(details(), 'holding it opens the same')
  t.equal(opened.length, 1)
  t.equal(ui._thread._open, ours)
  ui._thread._act(() => {})

  await new Promise((r) => setTimeout(r, 50))
  const card = pressable(ui.root, 'A hut')
  card.emit('pointerdown', { x: 200, y: 10 })
  card.emit('pointermove', { x: 160, y: 10 })
  card.emit('pointermove', { x: 90, y: 10 })
  card.emit('pointerup', { x: 90, y: 10 })
  for (let i = 0; i < 100 && ui._thread._replyTo === null; i++) {
    await new Promise((r) => setTimeout(r, 20))
  }
  t.equal(ui._thread._replyTo, ours, 'swiped, it is answered')
  t.equal(opened.length, 1)
})

// A message's details, behind what to do with it.
function openDetails(ui: any, msg: any): void {
  ui._thread._hold(msg)
  ui._thread._sheet.facts = true
  ui.render()
}

test('a tapped message is there to react and reply to; its details are a tap further', async (t) => {
  const { messenger, ui, hills, stream, tap } = hillside(t)
  stream.serve(':ivo!u@h PRIVMSG #hills :anyone up the hill?\r\n')
  const [msg] = messenger.thread(hills)
  ui._thread._toggle(msg)
  const sheet = () => texts(ui._thread._detail)
  for (const what of ['👍', '🙏', '+', 'Reply', 'Copy', 'Details', 'Close']) {
    t.ok(sheet().includes(what), what)
  }
  for (const what of ['When', 'Path', 'State', 'Mute ivo', '📡']) {
    t.notOk(low(sheet()).includes(what.toLowerCase()), 'no ' + what + ' at once')
  }

  for (let i = 0; i < 100 && !(ui._thread._detail.measure().height > 0); i++) {
    await new Promise((r) => setTimeout(r, 50))
  }
  await tap('Details')
  for (const what of ['When', 'Path', 'State', 'Mute ivo', 'Reply']) t.ok(sheet().includes(what))
  t.ok(
    sheet().indexOf('state') < sheet().indexOf('👍'),
    'over the rest, which stay where they were'
  )
  const height = () => ui._thread._detail.measure().height
  const short = height()
  await tap('Details')
  t.notOk(low(sheet()).includes('state'))

  // A long one's scroll, so the message box stays on the screen.
  msg.text = 'https://example.test/' + 'far/'.repeat(300)
  await tap('Details')
  await new Promise((r) => setTimeout(r, 50))
  const long = height()
  t.ok(short > 200, 'as tall as they are: ' + short)
  t.ok(long > short && long < short + 200, 'little taller for a long one: ' + long)
  t.ok(sheet().includes('State'))
  await tap('Details')
  msg.text = 'anyone up the hill?'

  await tap('+')
  t.ok(sheet().includes('📡'), 'every reaction')
  t.ok(ui._thread._emoji.parent !== null, 'and a field for any other')
  await tap('Details')
  await tap('Close')
  t.equal(ui._thread._open, null)

  ui._thread._toggle(msg)
  t.notOk(low(sheet()).includes('📡'), 'starts afresh')
  t.notOk(low(sheet()).includes('state'))
  await tap('👍')
  t.equal(ui._thread._open, null, 'one tap reacts, and puts it away')
  t.equal(ui._thread._reactions(msg)[0].emoji, '👍')
})

test('sending a message again stands out, where it can be', (t) => {
  const { messenger, thread, lena } = twoWays(t)
  messenger.contacts.link(lena, { node: '!a7c3e91f' })
  // The words of what's filled in, as the message box's send can be.
  const main = () =>
    nodes(thread._detail, (node) => node.style?.backgroundColor === colors.solid).flatMap(texts)
  const sheet = () => texts(thread._detail)
  messenger.send(lena, 'hi')
  const msg = Object.assign(messenger.thread(lena).at(-1)!, { via: 'lora', state: 'delivered' })
  const again = () => {
    thread._open = null
    thread._toggle(msg)
  }
  again()
  t.deepStrictEqual(main(), ['Reply'])

  msg.state = 'failed'
  again()
  t.deepStrictEqual(main(), ['Retry by radio'], 'sending it again comes first')
  const [retry, irc, reply] = ['Retry by radio', 'Send via IRC', 'Reply'].map((what) =>
    sheet().indexOf(what)
  )
  t.ok(retry < irc && irc < reply, 'the other way beside it, answering after')

  msg.via = 'irc'
  again()
  t.deepStrictEqual(main(), ['Retry via IRC'], 'the way it was going')
  t.ok(sheet().includes('Retry by radio'))
  lena.nodes = []
  again()
  t.notOk(low(sheet()).includes('retry by radio'), 'they have no radio')
  const line = () => texts(thread._list).find((s) => s.startsWith('Failed'))
  t.equal(line(), 'Failed · tap to retry', 'the line offers no more than there is')

  Object.assign(msg, { via: 'lora', reason: 'NO_NODE' })
  again()
  t.deepStrictEqual(main(), ['Send via IRC'], 'the only way left')
  t.equal(line(), 'Failed · tap to send via IRC')

  msg.text = 'far '.repeat(200)
  again()
  t.deepStrictEqual(main(), ['Reply'], 'no way to send it again')

  Object.assign(msg, { state: 'received', text: 'hi', from: 'lena' })
  again()
  t.deepStrictEqual(main(), ['Reply'])
  t.equal(sheet().at(-1), 'Close', 'close is always the last')
})

test('a linked device offers the radio for what the phone sent by it', (t) => {
  const { messenger, ui, hills } = hillside(t)
  const msg = Object.assign(messenger.send(hills, 'hello')!, { via: 'lora', state: 'failed' })
  // The phone's radio has a channel this device pairs with nothing.
  Object.defineProperty(messenger, 'channelsKnown', { value: true })
  const sheet = () => texts(ui._thread._detail)
  ui._thread._toggle(msg)
  t.notOk(low(sheet()).includes('retry by radio'))
  messenger.mirrored = true
  ui.render()
  t.ok(sheet().includes('Retry by radio'))
})

test('opening what to do with a message puts the keyboard away', (t) => {
  const { messenger, thread, lena } = twoWays(t)
  messenger.send(lena, 'hi')
  const [msg] = messenger.thread(lena)
  let away = 0
  const { Keyboard } = native
  const { dismiss } = Keyboard
  Keyboard.dismiss = () => void away++
  t.teardown(() => (Keyboard.dismiss = dismiss))
  thread._toggle(msg)
  t.equal(away, 1)
  thread._toggle(msg)
  t.equal(away, 1, 'not on closing it')
  thread._hold(msg)
  t.equal(away, 2)
})

test('what is wrong with a message shows without its details', (t) => {
  const { messenger, ui, hills } = hillside(t)
  const msg = messenger.send(hills, 'hello')
  const sheet = () => texts(ui._thread._detail)
  ui._thread._toggle(msg)
  t.notOk(low(sheet()).includes('👍'), 'no reacting to your own')
  t.ok(sheet().includes('Reply'))
  ui._thread._act(() => {})

  msg.state = 'failed'
  ui._thread._toggle(msg)
  t.ok(
    sheet().some((s) => s.toLowerCase() === meaning(msg).toLowerCase()),
    'that it failed, and why'
  )
  t.ok(sheet().includes('Retry by radio'))
  ui._thread._act(() => {})

  // Someone else's login, under the nick of a contact you met.
  const maya = messenger.addContact({ name: 'Maya', nicks: ['maya'], saved: true })
  messenger.met(maya, {})
  maya.logins = [{ server: 'irc', account: 'maya', nick: 'maya', since: 0 }]
  const line = { ...msg, id: 999, state: 'received', from: 'maya', address: 'maya' }
  line.proof = { via: 'irc', kind: 'server', key: 'zed', server: 'irc' }
  messenger.thread(hills).push(line)
  ui._thread._toggle(line)
  t.ok(sheet().some((s) => s.startsWith('Sent logged in to the server as zed')))
})

test('an open message in a private chat, and a reaction of ours that failed, are said at once', (t) => {
  const { messenger, ui, thread, lena, tomas } = twoWays(t)
  const sheet = () => texts(thread._detail).join('\n')
  const theirs = (contact: any, via: string) => {
    messenger.send(contact, 'hi')
    const msg = messenger.thread(contact).at(-1)!
    return Object.assign(msg, { via, state: 'received', from: 'lena', address: 'lena' })
  }
  const line = theirs(lena, 'irc')
  thread._toggle(line)
  t.ok(sheet().includes('Not private: the IRC server can read it'), sheet())
  t.notOk(low(sheet()).includes('failed'))
  t.ok(ui.goBack())
  t.equal(thread._open, null, 'back puts it away')
  t.equal(ui.page, 'thread', 'and stays in the chat')

  const ours = (emoji: string, state: string) => ({ emoji, from: 'you', address: null, state })
  let reactions = [ours('👍', 'failed')]
  thread._reactions = () => reactions
  thread._toggle(line)
  t.ok(sheet().includes('Your 👍 failed: try again'))
  reactions = [...reactions, ours('❤️', 'sent')]
  ui.render()
  t.notOk(low(sheet()).includes('try again'), 'another went')
  thread._act(() => {})

  ui.select(tomas)
  thread._toggle(theirs(tomas, 'irc'))
  t.notOk(low(sheet()).includes('not private'), 'the top of the chat says it of an open one')
})

test('long details stay where they were scrolled to as lines come in', async (t) => {
  const { messenger, ui, hills, stream, tap } = hillside(t)
  stream.serve(':ivo!u@h PRIVMSG #hills :https://example.test/' + 'far/'.repeat(90) + '\r\n')
  const sheet = () => ui._thread._sheet
  await until(() => ui._thread._list.measure().height > 0)
  ui._thread._hold(messenger.thread(hills)[0])
  await tap('Details')
  // Drawn anew meanwhile, it has none until it's measured again.
  await until(() => {
    if (sheet().box === null) return false
    sheet().box.contentOffset = { y: 60 }
    return sheet().box.contentOffset.y === 60
  })
  for (const text of ['one', 'two']) {
    const before = sheet().box
    stream.serve(':pat!u@h PRIVMSG #hills :' + text + '\r\n')
    ui.render()
    await until(() => sheet().box !== null && sheet().box !== before)
    t.equal(sheet().box.contentOffset.y, 60, 'after ' + text)
  }
  // A window busy with something else takes a while before it scrolls.
  const box = sheet().box
  const scroller = Object.getPrototypeOf(box)
  const real = Object.getOwnPropertyDescriptor(scroller, 'contentOffset')!
  let busy = 30
  Object.defineProperty(scroller, 'contentOffset', {
    ...real,
    set(value) {
      if (this !== ui._thread._list && busy-- > 0) return
      real.set!.call(this, value)
    }
  })
  t.teardown(() => Object.defineProperty(scroller, 'contentOffset', real))
  stream.serve(':pat!u@h PRIVMSG #hills :three\r\n')
  ui.render()
  await until(() => sheet().box !== null && sheet().box !== box)
  t.equal(sheet().box.contentOffset.y, 60, 'however busy')
  // Shorter now, so it ends above that place: the reader isn't held at its end.
  // (Lists of screens tested before this one may still scroll.)
  let shorter: any = null
  const down = ui._thread._down
  ui._thread._down = (sheet, long, ...rest) => {
    shorter = long
    down.call(ui._thread, sheet, long, ...rest)
  }
  Object.defineProperty(scroller, 'contentOffset', {
    ...real,
    set(value) {
      real.set!.call(this, this === shorter ? { y: Math.min(value.y, 30) } : value)
    }
  })
  stream.serve(':pat!u@h PRIVMSG #hills :four\r\n')
  ui.render()
  // Drawn for the line, and by the test: the last of those is the one to scroll.
  let last: any = null
  while (last !== shorter || last === null) {
    last = shorter
    await new Promise((resolve) => setTimeout(resolve, 100))
  }
  await until(() => shorter.contentOffset.y === 30)
  shorter.contentOffset = { y: 5 }
  await until(() => sheet().box === shorter)
  t.equal(shorter.contentOffset.y, 5, 'where the reader went')
  await tap('Details')
  await tap('Details')
  await until(() => sheet().box !== null)
  t.equal(sheet().box.contentOffset.y, 0, 'from the top once opened again')
})

test('a sheet left open is not in the way of back in another chat', (t) => {
  const alerts = 'https://ntfy.example.org/alerts'
  const ntfy = new FakeNtfy()
  const messenger = new Messenger({ ntfy: ntfy as never, topics: [alerts] })
  const ui = new Ui(messenger, actions(), { compact: true })
  const window = new Window(380, 800)
  window.content(ui.root)
  window.show()
  t.teardown(() => window.hide())
  const lena = messenger.contacts.add({ nick: 'lena', saved: true })
  ui.select(lena)
  ui._thread._toggle(messenger.send(lena, 'hi'))
  ui.select(messenger.contacts.get(alerts)!)
  ui.goBack()
  t.notOk(ui.selected?.id === alerts && ui.page === 'thread', 'one back leaves the topic')
})

test('swiping a message to the left answers it, and it slides back', async (t) => {
  const { messenger, ui, hills, stream } = hillside(t)
  const held: boolean[] = []
  setHoldTouch((_node, on) => held.push(on))
  t.teardown(() => setHoldTouch(() => {}))
  stream.serve(':ivo!u@h PRIVMSG #hills :anyone up the hill?\r\n')
  const [msg] = messenger.thread(hills)
  ui.render()
  const drag = async (to: number, drift = 0) => {
    const bubble = pressable(ui._thread._list, 'anyone up the hill?')
    bubble.emit('pointerdown', { x: 200, y: 10 })
    bubble.emit('pointermove', { x: 200 + to / 2, y: 10 + drift })
    bubble.emit('pointermove', { x: 200 + to, y: 10 + drift })
    const moved = bubble.style.transform?.[0].translateX ?? 0
    t.equal(moved, drift === 0 ? to : 0, 'where the finger is')
    bubble.emit('pointerup', { x: 200 + to, y: 10 + drift })
    // Slid back, however slow the machine.
    // Drawn anew meanwhile, it's in its place too.
    const back = () => bubble.destroyed || (bubble.style.transform?.[0].translateX ?? 0) === 0
    for (let i = 0; i < 100 && !back(); i++) await new Promise((r) => setTimeout(r, 20))
    await new Promise((r) => setTimeout(r, 50))
    return back()
  }
  t.ok(await drag(-40), 'slides back')
  t.equal(ui._thread._replyTo, null, 'let go short: nothing')
  t.deepStrictEqual(held, [true], 'the list never took it')
  await drag(-100, 90)
  t.equal(ui._thread._replyTo, null, 'mostly down: the list scrolling')
  t.deepStrictEqual(held, [true, true, false], 'as it was given back')

  t.ok(await drag(-120), 'back in its place')
  t.equal(ui._thread._replyTo, msg)
  t.equal(ui._thread._open, null, 'with nothing opened')
})

// What the note over the message box says, line by line.
function told(thread: any): string[] {
  return texts(thread._told)
}

function hillside(t: any) {
  const messenger = new Messenger({ ircChannels: ['#hills'] })
  const ui = new Ui(messenger, actions(), { compact: true })
  const window = new Window(380, 800)
  window.content(ui.root)
  window.show()
  t.teardown(() => window.hide())
  const stream = new FakeStream()
  messenger.setIrc(new Irc(stream as never, { nick: 'ana' }))
  stream.serve(':irc.example.net 001 ana :Welcome\r\n')
  const hills = messenger.contacts.get('#hills')!
  ui.select(hills)
  const tap = async (label: string) => {
    const node = pressable(ui._thread._detail, label)
    node.emit('pointerdown', { x: 5, y: 5 })
    node.emit('pointerup', { x: 5, y: 5 })
    await new Promise((r) => setTimeout(r, 50))
  }
  return { messenger, ui, hills, stream, tap }
}

test('a card stands in for its link, once there is something to show', async (t) => {
  const messenger = new Messenger({ ircChannels: ['#hills'] })
  const known = new Map<string, any>()
  const previews = {
    get: (url: string) => known.get(url) ?? null,
    cleared: new Set(),
    tried: (url: string) => known.has(url),
    on() {}
  }
  const opened: string[] = []
  const ui = new Ui(messenger, actions({ openUrl: (url: string) => opened.push(url) }), {
    compact: true,
    previews: previews as never
  })
  const window = new Window(380, 800)
  window.content(ui.root)
  window.show()
  t.teardown(() => window.hide())
  const stream = new FakeStream()
  messenger.setIrc(new Irc(stream as never, { nick: 'ana' }))
  stream.serve(':irc.example.net 001 ana :Welcome\r\n')
  const hills = messenger.contacts.get('#hills')!
  ui.select(hills)

  const has = (value: string) => texts(ui._thread._list).some((s) => low(s).includes(low(value)))
  const draw = () => {
    ui._thread._shown = ''
    ui.render()
  }
  const tap = async (label: string) => {
    const node = pressable(ui.root, label)
    node.emit('pointerdown', { x: 5, y: 5 })
    node.emit('pointerup', { x: 5, y: 5 })
    await new Promise((r) => setTimeout(r, 50))
  }

  const video = 'https://example.test/clip.mp4'
  messenger.send(hills, 'the ridge today ' + video)
  draw()
  t.notOk(has('▶ play video'), 'its first frame is there, with no tap')
  t.ok(
    ui._thread._playing.get(video)!.player.html.includes('preload="metadata"'),
    'not playing by itself'
  )
  t.notOk(has('■ stop'))
  t.ok(has('the ridge today'))
  t.notOk(has('https://'), 'a video: the player alone')
  await tap('the ridge today')
  t.deepStrictEqual(opened, [], 'the words are no link now')
  const details = () => texts(ui._thread._detail)
  t.notOk(
    details().some((s) => s.replace(/\s/g, '') === video),
    'not at once'
  )
  openDetails(ui, messenger.thread(hills)[0])
  t.ok(
    details().some((s) => s.replace(/\s/g, '') === video),
    'its address is in the details'
  )
  t.ok(details().includes('Copy link'))
  ui._thread._act(() => {})
  await tap('Video · example.test · clip.mp4')
  t.ok(details().includes('Copy'), 'under the player is a way to them, with no words to tap')
  ui._thread._act(() => {})

  const page = 'https://example.test/hut'
  messenger.send(hills, page)
  draw()
  t.equal(nodes(ui.root, (node) => node.coming === true).length, 3)
  t.ok(has('example.test/hut'), 'its card says the address meanwhile')
  t.notOk(has(page))

  // Meshtastic's, but one ekho can't add: no name.
  const nameless = channelLink({ name: '', psk: b4a.alloc(32, 7) })
  const keyed = messenger.send(hills, 'join: ' + nameless)
  draw()
  t.ok(has('meshtastic.org'))
  t.notOk(has('add=true'), "a channel's key is not on show while its card loads")
  openDetails(ui, keyed)
  t.notOk(
    details().some((s) => s.includes('add=true')),
    'nor in its details'
  )
  ui._thread._act(() => {})

  known.set(page, { site: 'Your Bank', title: 'A hut', description: null, image: null })
  draw()
  t.ok(has('A hut'))
  t.notOk(has(page))
  t.ok(has('example.test'))
  t.notOk(has('Your Bank'), 'a page does not get to say where it is')

  known.set(page, null)
  draw()
  t.ok(has(page), 'nothing to show: the link')
  t.equal(texts(ui._thread._list).filter((s) => s === '↗').length, 1, "only that, and the video's")
  await tap(page)
  t.deepStrictEqual(opened, [page])

  const failed = messenger.send(hills, 'look ' + video)
  failed.state = 'failed'
  draw()
  t.ok(
    texts(ui.root).some((s) => s.replace(/\s/g, '') === video),
    'a failed one is as it was written'
  )

  const other = 'https://example.test/map'
  known.set(other, null)
  messenger.send(hills, page + ' and ' + other)
  draw()
  t.equal(
    texts(ui._thread._list).filter((s) => s === '↗ example.test').length,
    1,
    'a second link has a button, as a tap on the words opens the first'
  )
})

test("a contact's videos show without a tap, a stranger's or an open one's do not", (t) => {
  const messenger = new Messenger({ ircChannels: ['#hills'], now: typing() })
  const previews = { get: () => null, cleared: new Set(), tried: () => true, on() {} }
  const ui = new Ui(messenger, actions(), { compact: true, previews: previews as never })
  const window = new Window(380, 800)
  window.content(ui.root)
  window.show()
  t.teardown(() => window.hide())
  const stream = new FakeStream()
  messenger.setIrc(new Irc(stream as never, { nick: 'ana' }))
  stream.serve(':irc.example.net 001 ana :Welcome\r\n')
  const say = (text: string) => {
    stream.serve(':bo!u@h PRIVMSG ana :' + text + '\r\n')
    ui.render()
  }
  const count = (label: string) => texts(ui._thread._list).filter((s) => s === label).length
  const players = () => [...ui._thread._playing.keys()]

  stream.serve(':bo!u@h PRIVMSG ana :https://example.test/1.mp4\r\n')
  const bo = messenger.contacts.byNick('bo')!
  ui.select(bo)
  ui.render()
  t.equal(count('Show link'), 1)
  t.deepStrictEqual(players(), [], "a stranger's site hears nothing")

  messenger.save(bo, true)
  ui.render()
  t.equal(count('show link'), 0, 'saved: shown right away')
  t.deepStrictEqual(players(), ['https://example.test/1.mp4'])

  say('http://example.test/open.mp4')
  t.equal(count('▶ Play video'), 1, 'not over an open connection')
  t.equal(players().length, 1)

  say('again https://example.test/1.mp4')
  t.deepStrictEqual(players(), ['https://example.test/1.mp4'], 'said twice: the first keeps it')
  t.ok(ui._thread._playing.get('https://example.test/1.mp4')!.player.html !== '', 'undisturbed')
  t.equal(count('▶ Play video'), 2)

  const twice = 'https://example.test/twice.mp4'
  say(twice + ' ' + twice)
  t.equal(count('↗'), 2, 'twice in one message: one card')

  for (let i = 2; i < 8; i++) say('https://example.test/' + i + '.mp4')
  t.equal(players().length, 4, 'a few at most')

  for (let i = 0; i < 40; i++) say('line ' + i)
  t.deepStrictEqual(players(), [], 'off the page, let go')
  ui._thread.earlier()
  ui._thread._shown = ''
  ui.render()
  t.equal(players().length, 2, 'and back with it')

  ui.setLoadLinks(false)
  t.deepStrictEqual(players(), [], 'loading links turned off')
  say('https://example.test/9.mp4')
  t.deepStrictEqual(players(), [], 'nor any new one')
  ui.setLoadLinks(true)

  messenger.save(bo, false)
  ui.render()
  t.deepStrictEqual(players(), [])
  messenger.save(bo, true)
  ui.render()
  t.equal(players().length, 2, 'saved again')

  const a = 'https://example.test/a.mp4'
  say(a)
  say('https://example.test/b.mp4')
  say('again ' + a)
  const again = messenger.thread(bo).at(-1)!.id
  ui._thread._play(a, 'video', again)
  ui.render()
  t.equal(count('■ Stop'), 1, 'played in the last')
  ui._thread._stop(a)
  ui.render()
  t.equal(count('■ stop'), 0)
  const { player, id } = ui._thread._playing.get(a)!
  t.equal(id, again)
  t.ok(player.parent !== null, 'stopped: back to its first frame')
})

test('same person as: a search, not a list of everyone', async (t) => {
  const messenger = new Messenger({})
  const ui = new Ui(messenger, actions(), { compact: true })
  const window = new Window(380, 800)
  window.content(ui.root)
  window.show()
  t.teardown(() => window.hide())
  const dom = messenger.addContact({ name: 'Dom', nicks: ['dom'], saved: true })
  for (let i = 0; i < 20; i++) messenger.addContact({ name: 'Person ' + i, nicks: ['p' + i] })
  const mt = messenger.addContact({ name: 'Dom radio', nicks: ['Dom|mt'] })

  ui.select(dom)
  ui.open('contact')
  ui.render()
  ui._contact._edit()
  t.notOk(low(texts(ui.root)).includes('person 3'), 'nobody listed before typing')

  ui._contact._same.value = 'dom'
  ui._contact._match()
  t.ok(texts(ui.root).includes('Dom radio'), 'found by name')
  t.notOk(low(texts(ui.root)).includes('person 3'))
  const join = pressable(ui.root, 'Dom radio')!
  join.emit('pointerdown', { x: 5, y: 5 })
  join.emit('pointerup', { x: 5, y: 5 })
  await new Promise((r) => setTimeout(r, 50))
  t.ok(dom.nicks.includes('Dom|mt'), 'joined into one')
  t.equal(messenger.contacts.get(mt.id), null)

  ui._contact._same.value = 'zz'
  ui._contact._match()
  t.ok(texts(ui.root).includes('Nobody by that name'))
})

test('someone joined by mistake is taken apart with "not them"', async (t) => {
  const messenger = new Messenger({})
  const ui = new Ui(messenger, actions(), { compact: true })
  const window = new Window(320, 800)
  window.content(ui.root)
  window.show()
  t.teardown(() => window.hide())
  const ana = messenger.addContact({ nicks: ['ana', 'ana_web'], saved: true })
  ui.select(ana)
  ui.open('contact')
  ui.render()
  t.notOk(low(texts(ui.root)).includes('not them'), 'only once editing')
  ui._contact._edit()
  t.equal(texts(ui.root).filter((v) => v === 'Not them').length, 2, 'beside each nick')

  const off = pressable(ui.root, 'Not them')!
  off.emit('pointerdown', { x: 5, y: 5 })
  off.emit('pointerup', { x: 5, y: 5 })
  await until(() => ana.nicks.length === 1)
  t.deepStrictEqual(ana.nicks, ['ana_web'], 'the first one')
  t.equal(ui.selected, ana, 'still on their info')
  t.notOk(low(texts(ui.root)).includes('not them'), 'nothing left to take apart')

  messenger.link(ana, { nick: 'ana' })
  messenger.relay = () => {}
  ui.render()
  t.notOk(low(texts(ui.root)).includes('not them'))
  t.ok(
    texts(ui.root).some((v) => v.includes('use your phone')),
    'a linked device says where'
  )
})

test("the radio's battery shows on its card, and says when to charge it", async (t) => {
  let up = () => {}
  const radio = new Link(
    'radio',
    () =>
      new Promise((resolve) => {
        up = () => resolve({ close() {}, on() {} })
      })
  )
  const messenger = new Messenger()
  const ui = new Ui(messenger, actions(), { radio, compact: true })
  const window = new Window(380, 800)
  window.content(ui.root)
  window.show()
  t.teardown(() => window.hide())
  t.teardown(() => radio.stop())

  ui.open('radio')
  t.ok(texts(ui.root).includes('Connect radio'), 'any Meshtastic radio, not one model')
  t.notOk(texts(ui.root).some((s) => /t1000/i.test(s)))
  radio.start()
  up()
  await settle()
  ui.render()
  t.notOk(low(texts(ui.root)).includes('battery'), 'nothing until it says')

  ui.setBattery({ level: 87, plugged: false, at: Date.now() })
  ui.render()
  t.ok(texts(ui.root).includes('87%'))
  ui.open('chats')
  t.notOk(texts(ui.root).some((s: string) => low(s).includes('battery')))

  messenger.setRadio(new FakeRadio() as never)
  messenger.heard.mark('!00000001')
  ui.setBattery({ level: 14, plugged: false, at: Date.now() - 3_600_000 })
  ui.render()
  ui.open('radio')
  t.ok(
    texts(ui.root).includes('14% · charge it soon · 1h ago'),
    'and when it said so, if a while ago'
  )

  ui.setBattery({ level: null, plugged: true, at: Date.now() })
  ui.render()
  t.ok(texts(ui.root).includes('plugged in'))
})

// The style of the first text that says `value`.
function styleOf(node: any, value: string): any {
  if (node.text === value) return node.style
  for (const child of node.children ?? []) {
    const found = styleOf(child, value)
    if (found) return found
  }
  return null
}

test('settings says which version this is, and seven taps on it still open developer options', async (t) => {
  const ui = new Ui(new Messenger(), actions(), { compact: true, version: '0.62.0' })
  const window = new Window(380, 800)
  window.content(ui.root)
  window.show()
  t.teardown(() => window.hide())
  ui.open('settings')
  t.ok(texts(ui.root).includes('ekho 0.62.0'), 'seen without opening it')
  ui.open('about')
  t.ok(texts(ui.root).includes('ekho 0.62.0'))
  for (let i = 0; i < 7; i++) {
    const node = pressable(ui.root, 'ekho 0.62.0')
    node.emit('pointerdown', { x: 5, y: 5 })
    node.emit('pointerup', { x: 5, y: 5 })
    await new Promise((r) => setTimeout(r, 20))
  }
  t.ok(ui.developer)
  t.ok(texts(ui.root).includes('ekho 0.62.0 · developer options on'))

  const test = new Ui(new Messenger(), actions(), { compact: true, version: '0.1.0' })
  test.open('about')
  t.ok(texts(test.root).includes('ekho test build'), 'not a release')
})

test('a chat has a lock when every way it has is private', (t) => {
  const messenger = new Messenger({
    mesh: true,
    ircChannels: ['#hills'],
    ircServer: 'irc.example.net'
  })
  messenger.setRadioChannels([
    { index: 0, name: 'Home', role: 1, private: true },
    { index: 1, name: 'Open', role: 2, private: false },
    { index: 2, name: 'Hut', role: 2, private: true }
  ])
  const on = (index: number) =>
    messenger.contacts.all().find((c) => messenger.radioChannel(c) === index)!
  t.ok(allPrivate(messenger, on(2)), 'a radio channel with its own key')
  t.ok(allPrivate(messenger, on(0)), 'the first one too')
  t.notOk(allPrivate(messenger, on(1)), 'not one anyone can read')
  t.notOk(allPrivate(messenger, messenger.contacts.get('#hills')!), 'nor irc')

  const old = messenger.contacts.add({ id: 'radio:private:gone', name: 'Gone', channel: true })
  t.notOk(allPrivate(messenger, old), 'nor one the radio no longer has')
  t.notOk(privacy(messenger, old, 'lora').locked, 'by the message box too')
  t.notOk(roomOf(messenger, old).info.includes('private'), 'and in its info')
  messenger.setRadioChannels([])
  t.ok(allPrivate(messenger, old), 'though until it says, its chat knows')

  const lena = messenger.addContact({ name: 'Lena', nodes: ['!a7c3e91f'], saved: true })
  t.notOk(allPrivate(messenger, lena), 'nor a person by radio')
  lena.nodes = []
  lena.nostr = ['c'.repeat(64)]
  t.ok(allPrivate(messenger, lena), 'a person over nostr')
  lena.nicks = ['lena']
  t.notOk(allPrivate(messenger, lena), 'not with irc as a way too')

  const ui = new Ui(messenger, actions(), { compact: true })
  ui.select(lena)
  lena.nicks = []
  ui.render()
  t.equal(ui._thread._reads.root.locked, true, 'nostr is off, and still the only way to them')
  t.ok(told(ui._thread).includes('Over the internet'), 'and so say the words for it')
  t.equal(messenger.send(lena, 'hi').via, 'nostr', 'and it is what fails')
})

test('a message on a radio channel stays as private as it was when it went', (t) => {
  const messenger = new Messenger({ mesh: true })
  const radio = new FakeRadio()
  messenger.setRadio(radio)
  const key = (own: boolean) =>
    messenger.setRadioChannels([{ index: 0, name: 'Home', role: 1, private: own }])
  key(false)
  const mesh = messenger.contacts.all().find((c) => messenger.radioChannel(c) === 0)!
  const old = messenger.send(mesh, 'before it had a key')
  radio.emit('message', {
    from: '!a7c3e91f',
    name: 'Lena',
    text: 'me too',
    direct: false,
    channel: 0
  })
  const theirs = messenger.thread(mesh).at(-1)!
  key(true)
  const now = messenger.contacts.all().find((c) => messenger.radioChannel(c) === 0)!
  const recent = messenger.send(now, 'and after')

  t.equal(privacyOf(messenger, now, recent).locked, true)
  for (const msg of [old, theirs]) {
    t.equal(privacyOf(messenger, now, msg).locked, false, msg.text)
    t.equal(lineLock(messenger, now, msg, 'lora'), false, 'marked open in a private chat')
  }
  const unsaid = { via: 'lora' as const }
  t.equal(privacyOf(messenger, now, unsaid).locked, false, 'one that does not say: not claimed')
  t.equal(lineLock(messenger, now, unsaid, 'lora'), null, 'nor marked')

  const slot = messenger.contacts.add({ id: 'radio:private:3', name: 'channel 3', channel: true })
  messenger.setRadioChannels([])
  t.equal(privacy(messenger, slot, 'lora').locked, false, 'nor a slot whose key was never known')
})

// The map takes its size once the system lays it out, later on a busy
// machine, and is drawn anew for it.
function laidOut(map: any): Promise<void> {
  return until(
    () =>
      map.look !== null &&
      map._stage.measure().height > 100 &&
      Math.abs(map._ground.measure().height - map._stage.measure().height) < 1
  )
}

// Android draws a view with an opacity to a picture as big as itself first, in
// graphics memory: for an area close up that's many screens, made again each
// time the map moves.
test('the map: nothing over the background is seen through by opacity', async (t) => {
  const messenger = new Messenger()
  const ui = new Ui(messenger, actions(), { compact: true })
  const window = new Window(380, 800)
  window.content(ui.root)
  window.show()
  t.teardown(() => window.hide())
  const map = ui._map
  ui.where.own = '!0a11ce01'
  ui.where.set('!0a11ce01', { lat: 46.36, lon: 14.11, about: 0, at: Date.now() })
  ui.where.set('!a7c3e91f', { lat: 46.38, lon: 14.16, about: 900, at: Date.now(), name: 'Lena' })
  ui.open('map')
  await laidOut(map)
  const cell = encode(46.36, 14.11, 5)
  map.picked = { kind: 'place', cell }
  const all = (node: any): any[] => [node, ...node.children.flatMap(all)]
  const seenThrough = () => all(map._ground).filter((n) => (n.style?.opacity ?? 1) < 1).length
  for (const scale of [1500, 60_000]) {
    map.look = { lat: 46.36, lon: 14.11, scale }
    ui.render()
    t.ok(map._ground.children.length > 4, 'areas, lines and radios are drawn')
    t.equal(seenThrough(), 0)
  }
  map.showSent({ lat: 46.36, lon: 14.11, about: 900 } as any, 'Lena')
  ui.render()
  t.equal(seenThrough(), 0, 'nor where someone roughly is')
})

test('the map: radios where they say they are, tapped for who, dragged to look around', async (t) => {
  const messenger = new Messenger()
  let followed = ''
  const ui = new Ui(messenger, actions({ followPlace: (cell: string) => (followed = cell) }), {
    compact: true
  })
  const window = new Window(380, 800)
  window.content(ui.root)
  window.show()
  t.teardown(() => window.hide())
  const map = ui._map

  ui.open('map')
  t.ok(texts(map._panel).includes('Where are you?'))
  t.ok(map.look!.scale * 360 < 400, 'nothing known: the whole world')
  // Android cuts a child of a view that hides its overflow to its own box.
  await laidOut(map)
  t.ok(map._ground.parent !== map._stage && map._ground.measure().height > 100)
  const area = () => map.picked?.kind === 'place'
  for (let i = 0; i < 8 && !area(); i++) map.tap(190, 200)
  t.ok(map.look!.scale > 3, 'tapped, it zooms in there')
  t.ok(
    texts(map._panel).some((s) => s.startsWith('Public chat, ')),
    'until there is an area to tap'
  )
  map.picked = null
  map.centre()

  ui.where.own = '!0a11ce01'
  ui.where.set('!0a11ce01', { lat: 46.36, lon: 14.11, about: 0, at: Date.now() })
  ui.where.set('!a7c3e91f', { lat: 46.38, lon: 14.16, about: 0, at: Date.now(), name: 'Lena' })
  messenger.heard.mark('!a7c3e91f')
  ui.render()
  t.ok(texts(map._ground).includes('You'))

  const [lena] = map._crowds
  map.tap(lena.x + 5, lena.y - 5)
  t.deepStrictEqual(texts(map._panel).slice(0, 2), ['Lena', '4.4 km north-east, just now'])

  const before = { ...map.look! }
  map.move(100, 0)
  t.ok(map.look!.lon < before.lon, 'dragged right, it looks further west')
  t.equal(Math.round(map._crowds[0].x), Math.round(lena.x + 100))
  ui.where.set('!0a11ce01', { lat: 46.4, lon: 14.2, about: 0, at: Date.now() })
  ui.render()
  t.ok(map.look!.lon < before.lon, 'and stays there')

  pressable(map._panel, 'Message')!.emit('pointerdown', { x: 2, y: 2 })
  pressable(map._panel, 'Message')!.emit('pointerup', { x: 2, y: 2 })
  await new Promise((r) => setTimeout(r, 50))
  t.equal(ui.page, 'thread')
  t.equal(ui.selected!.name, 'Lena')

  ui.open('map')
  map.centre()
  map.tap(60, 120)
  const { cell } = map.picked as { cell: string }
  t.ok(cell.length > 2, 'the size of what is on screen')
  t.ok(texts(map._panel).includes('#' + cell), 'its code')
  pressable(map._panel, 'Join')!.emit('pointerdown', { x: 2, y: 2 })
  pressable(map._panel, 'Join')!.emit('pointerup', { x: 2, y: 2 })
  await new Promise((r) => setTimeout(r, 50))
  t.equal(followed, cell)
})

test('the map: radios near each other are one mark, tapped apart, or listed when they never part', async (t) => {
  const drawn: { scale: number }[] = []
  const ground = {
    draw: (look: { scale: number }) => {
      drawn.push(look)
      return { source: '/nowhere/map.bmp', width: 760, height: 1600 }
    }
  }
  const ui = new Ui(new Messenger(), actions(), { compact: true, ground: ground as never })
  const window = new Window(380, 800)
  window.content(ui.root)
  window.show()
  t.teardown(() => window.hide())
  const map = ui._map
  const put = (id: string, lat: number, lon: number, name?: string) =>
    ui.where.set(id, {
      lat,
      lon,
      about: 0,
      at: Date.now(),
      ...(name === undefined ? {} : { name })
    })
  put('!00000001', 46.36, 14.11, 'Lena')
  put('!00000002', 46.361, 14.111, 'Tomas')
  put('!00000003', 47.9, 16.2, 'Summit')
  put('!00000004', 45.2, 13.1)
  ui.open('map')
  map.look = { lat: 46.5, lon: 14.6, scale: 90 }
  ui.render()
  const sizes = () => map._crowds.map((c) => c.of.length).sort()
  t.deepStrictEqual(sizes(), [1, 1, 2])
  const labels = () => texts(map._ground)
  t.ok(labels().includes('2'))
  t.notOk(
    labels().some((s) => s.includes('0000')),
    'one with no name says no number'
  )

  const before = map.look!.scale
  const both = map._crowds.find((c) => c.of.length === 2)!
  map.tap(both.x, both.y)
  t.ok(map.look!.scale > before && map._crowds.every((c) => c.of.length === 1), 'they come apart')
  await new Promise((r) => setTimeout(r, 100))

  const times = drawn.length
  ui.render()
  t.equal(drawn.length, times, 'the background is drawn again only when it has to be')
  map.move(40, 0)
  await new Promise((r) => setTimeout(r, 100))
  t.equal(drawn.length, times + 1)

  put('!00000002', 46.36, 14.11, 'Tomas')
  ui.render()
  const same = map._crowds.find((c) => c.of.length === 2)!
  map.tap(same.x, same.y)
  t.ok(texts(map._panel).includes('2 radios here'), 'at one spot, they are listed')
  const [list] = map._panel.children
  put('!00000003', 47.8, 16.1, 'Summit')
  ui.render()
  t.equal(map._panel.children[0], list, 'the same list while it says the same')
  const row = pressable(map._panel, 'Lena')!
  row.emit('pointerdown', { x: 5, y: 5 })
  row.emit('pointerup', { x: 5, y: 5 })
  await new Promise((r) => setTimeout(r, 50))
  t.equal(texts(map._panel)[0], 'Lena')
  const lena = map._crowds.find((c) => c.of[0].id === '!00000001')!
  map.tap(lena.x, lena.y)
  t.ok(texts(map._panel).includes('2 radios here'), 'tapped again, the list again')
})

test('the map: a town with radios on it is still named, beside them', async (t) => {
  const ground = { draw: () => ({ source: '/nowhere/map.bmp', width: 760, height: 1600 }) }
  const messenger = new Messenger()
  messenger.towns = new Towns(townList as never)
  const ui = new Ui(messenger, actions(), { compact: true, ground: ground as never })
  const window = new Window(380, 800)
  window.content(ui.root)
  window.show()
  t.teardown(() => window.hide())
  const map = ui._map
  ui.open('map')
  await laidOut(map)
  map.look = { ...center('sx8d'), scale: 800 }
  ui.render()
  const named = townsIn(map.look, map._size, messenger.towns).filter((town) =>
    map._named.has(town.cell)
  )
  const [one, two] = named.filter(({ name }) => texts(map._ground).includes(name))
  const put = (id: string, { lat, lon }: { lat: number; lon: number }, name: string) =>
    ui.where.set(id, { lat, lon, about: 0, at: Date.now(), name })
  put('!00000001', one.at, 'Lena')
  put('!00000002', two.at, 'Tomas')
  put('!00000003', two.at, 'Ivo')
  ui.render()
  t.deepStrictEqual(
    map._crowds.map((crowd) => crowd.of.length).sort(),
    [1, 2],
    'one radio on a town, two on another'
  )
  const shown = texts(map._ground)
  t.ok(shown.includes(one.name), 'the town with one radio is named')
  t.ok(shown.includes(two.name), 'and the one with two')
  t.notOk(shown.includes('Lena'), 'a radio of nobody saved is named only closer in')
})

test('the map: two fingers zoom it, and what is drawn moves with them until they lift', async (t) => {
  const drawn: { scale: number }[] = []
  const ground = {
    draw: (look: { scale: number }) => {
      drawn.push(look)
      return { source: '/nowhere/map.bmp', width: 760, height: 1600 }
    }
  }
  const messenger = new Messenger()
  messenger.towns = new Towns(townList as never)
  const ui = new Ui(messenger, actions(), { compact: true, ground: ground as never })
  const window = new Window(380, 800)
  window.content(ui.root)
  window.show()
  t.teardown(() => window.hide())
  const map = ui._map
  ui.where.set('!00000001', { lat: 46.36, lon: 14.11, about: 0, at: Date.now(), name: 'Lena' })
  ui.open('map')
  await laidOut(map)
  // The background for this very size is in: one still to come would be drawn
  // under the fingers.
  await until(() => map._drawing === null && map._landKey === map._keyOf(map.look!))
  const touch = map._stage.children[1]
  const finger = (pointerId: number) => (name: string, x: number, y: number) =>
    touch.emit(name, { x, y, pointerId, pointerType: 'touch' })
  const [one, two] = [finger(0), finger(1)]

  const from = { ...map.look! }
  const times = drawn.length
  const names = () => texts(map._ground)
  const before = names()
  const views = [...map._ground.children]
  t.ok(before.length > 3)

  one('pointerdown', 100, 200)
  two('pointerdown', 200, 200)
  t.deepStrictEqual(map.look, from, 'two fingers down move nothing')
  one('pointermove', 80, 200)
  two('pointermove', 230, 200)
  t.equal(map._live!.scale, from.scale * 1.5)
  // The point between them stays between them.
  const under = (look: typeof from, x: number) => toEarth(look, map._size, x, 200)
  t.ok(Math.abs(under(map._live!, 155).lon - under(from, 150).lon) < 1e-6)
  t.deepStrictEqual([...map._ground.children], views, 'nothing is drawn again meanwhile')
  t.equal(drawn.length, times)

  const zoomed = { ...map._live! }
  one('pointerup', 80, 200)
  t.deepStrictEqual(map._live, zoomed, 'one lifted, it stays put')
  two('pointermove', 231, 200)
  t.ok(Math.abs(map._live!.lon - zoomed.lon) < 0.001, 'and the other drags from there')
  two('pointerup', 231, 200)
  t.equal(map._live, null)
  t.equal(map.look!.scale, zoomed.scale)
  await new Promise((r) => setTimeout(r, 100))
  t.equal(drawn.length, times + 1, 'drawn once, at the end')
  t.equal(map.picked, null, 'and never taken for a tap')

  // Dragged a little: the same names and squares, where they went.
  const onScreen = () =>
    nodes(map._ground, (node) => typeof node.text === 'string' && node.style.left !== undefined)
      .filter(({ style }) => style.left >= 0 && style.left + style.width < 380 - 40)
      .map((node) => node.text)
  const settled = onScreen()
  t.ok(settled.length > 3)
  one('pointerdown', 200, 300)
  one('pointermove', 240, 300)
  ui.render()
  t.ok(map._live !== null, 'a redraw waits for the finger')
  one('pointerup', 240, 300)
  const after = names()
  const kept = settled.filter((name) => after.includes(name))
  t.ok(kept.length >= settled.length - 1, kept.length + ' of ' + settled.length + ' names stay')

  // Far enough out, the background is drawn again before it runs out.
  const count = drawn.length
  one('pointerdown', 50, 200)
  two('pointerdown', 350, 200)
  two('pointermove', 100, 200)
  t.equal(drawn.length, count + 1)
  touch.emit('pointercancel', { x: 0, y: 0, pointerId: 0, pointerType: 'touch' })
  t.equal(map._live, null, 'Android cancels both at once')
})

test('the map: the areas Bitchat has, by zoom', (t) => {
  const messenger = new Messenger()
  messenger.towns = new Towns(townList as never)
  const ui = new Ui(messenger, actions(), { compact: true })
  const window = new Window(380, 800)
  window.content(ui.root)
  window.show()
  t.teardown(() => window.hide())
  const map = ui._map
  ui.open('map')
  const ljubljana = { lat: 46.0547, lon: 14.505 }
  const at = (scale: number) => {
    map.look = { ...ljubljana, scale }
    ui.render()
    return texts(map._ground).filter((s) => s.includes('#'))
  }
  t.deepStrictEqual(at(1), [], 'from far out, none')
  for (const [scale, code, town] of [
    [12, 'u2', 'Hungary and Czechia'],
    [400, 'u24q', 'Domžale region'],
    [2000, 'u24q4', 'near Ljubljana'],
    [16_000, 'u24q40', 'near Ljubljana']
  ] as [number, string, string][]) {
    t.deepStrictEqual(at(scale), [], 'no codes until one is picked')
    const { x, y } = toScreen(map.look!, map._size, ljubljana)
    map.tap(x, y)
    t.deepStrictEqual(map.picked, { kind: 'place', cell: code })
    const panel = texts(map._panel)
    t.ok(panel.includes(town) && panel.includes('#' + code), code)
    map.picked = null
  }

  // Marked off faintly, so it's plain how big they are; not while choosing where
  // to send, which none of them is for.
  const lines = () =>
    map._ground.children.filter(({ style }: any) => style.width === 1 || style.height === 1).length
  at(1)
  t.equal(lines(), 0, 'from far out, none to mark off')
  for (const scale of [12, 400, 2000]) {
    at(scale)
    t.ok(lines() > 2, lines() + ' lines at ' + scale)
  }
  map.choose(messenger.addContact({ name: 'Lena', nodes: [], nicks: ['lena'] }))
  at(2000)
  t.equal(lines(), 0)
  map.choosing = null

  // The longest name there is still fits a small phone.
  map._size = { width: 320, height: 500 }
  map.picked = { kind: 'place', cell: '7h' }
  map.look = { lat: -14, lon: -39, scale: 12 }
  ui.render()
  t.ok(texts(map._ground).includes('Minas Gerais and Espírito Santo'))
  t.ok(map._bubbles[0].rect.width < 320)
  map._size = { width: 380, height: 700 }
  map.picked = null

  // One you're in goes by its town, and is tapped before the grid under it.
  ui.setup.places = ['u24q4']
  messenger.followPlace('u24q4')
  t.deepStrictEqual(at(2000), [])
  t.ok(texts(map._ground).includes('near Ljubljana'))
  const { x, y } = toScreen(map.look!, map._size, ljubljana)
  map.tap(x, y)
  t.ok(texts(map._panel).includes('Open chat'))
  t.ok(texts(map._panel).includes('#u24q4'), 'its code, tapped')
  map.picked = null
  at(16_000)
  map.tap(x, y)
  t.equal(map.picked!.kind === 'place' && map.picked.cell, 'u24q40', 'closer, the ones inside it')
})

test('the map: every name on it has the room its letters take', (t) => {
  const messenger = new Messenger()
  messenger.towns = new Towns(townList as never)
  const ui = new Ui(messenger, actions(), { compact: true })
  const window = new Window(380, 800)
  window.content(ui.root)
  window.show()
  t.teardown(() => {
    window.hide()
  })
  ui.open('map')
  const map = ui._map
  const seen = new Set<string>()
  for (const [lat, lon, scale] of [
    [62, 10, 12],
    [32, -6, 20],
    [21, 96, 12],
    [52.23, 21.01, 200],
    [53.55, 10, 200],
    [46.0547, 14.505, 2000]
  ]) {
    map.picked = null
    map.look = { lat, lon, scale }
    ui.render()
    const cut = map._ground.children.filter((node: any) => {
      if (node.style.textAlign !== 'center') return false
      seen.add(texts(node).join(''))
      return node._layout.measure(NaN, 0, NaN, 0).width > node.style.width
    })
    t.deepStrictEqual(cut.map(texts), [])
  }
  for (const name of ['NORWAY', 'MOROCCO', 'MYANMAR', 'Warsaw', 'Hamburg']) {
    t.ok(seen.has(name), name + ' is on it')
  }
})

test('the map: contacts are in the main colour, the rest not', (t) => {
  const messenger = new Messenger()
  const setup = fresh()
  const ui = new Ui(messenger, actions(), { compact: true, setup })
  const window = new Window(380, 800)
  window.content(ui.root)
  window.show()
  t.teardown(() => window.hide())
  const lena = messenger.addContact({ name: 'Lena', nodes: ['!a7c3e91f'], nicks: [] })
  messenger.addContact({ name: 'Kit', nodes: ['!0b22c3d4'], nicks: [] })
  for (const id of ['!a7c3e91f', '!0b22c3d4']) {
    messenger.heard.mark(id)
    ui.where.set(id, { lat: 46.05, lon: 14.5, about: 0, at: Date.now() })
  }
  const map = ui._map
  t.equal(map._color(['!a7c3e91f']), colors.soft, 'only talked to')
  messenger.save(lena, true)
  t.equal(map._color(['!a7c3e91f']), colors.accent)
  t.equal(map._color(['!0b22c3d4']), colors.soft)
  t.equal(map._color(['!0b22c3d4', '!a7c3e91f']), colors.accent, 'one of them among others')
})

test('the map: who is in each area, once asked for', async (t) => {
  const geo = new FakeGeo()
  const now = 10 * 3_600_000
  const messenger = new Messenger({ geo: geo as never, now: () => now })
  messenger.towns = new Towns(townList as never)
  const setup = fresh()
  const watching = new Watching(() => {})
  const ui: InstanceType<typeof Ui> = new Ui(
    messenger,
    actions({
      setMapPeople: (on: boolean) => {
        setup.mapPeople = on
        ui.render()
      }
    }),
    { compact: true, setup, watching }
  )
  const window = new Window(380, 800)
  window.content(ui.root)
  window.show()
  t.teardown(() => window.hide())
  const map = ui._map
  geo.busy.u24q4 = { here: 5, messages: 9, last: now - 3 * 60_000 }
  geo.busy.u24q5 = { here: 0, messages: 0, last: null }
  ui.open('map')
  await laidOut(map)
  map.look = { ...center('u24q4'), scale: 2000 }
  ui.render()
  const press = async (node: any) => {
    node.emit('pointerdown', { x: 2, y: 2 })
    node.emit('pointerup', { x: 2, y: 2 })
    await new Promise((r) => setTimeout(r, 50))
  }
  const counts = () => texts(map._ground).filter((s) => /^\d+$/.test(s))
  t.deepStrictEqual(counts(), [], 'nothing until asked for')
  t.deepStrictEqual(watching._wanted, [], 'and nobody told where you look')

  await press(pressable(map._panel, 'See where people are talking')!)
  t.ok(
    texts(map._panel).some((s) => s.includes('internet address')),
    'says what it tells'
  )
  t.notOk(setup.mapPeople)
  await press(pressable(map._panel, 'Show people'))
  t.ok(setup.mapPeople)
  t.deepStrictEqual(counts(), ['5'], 'only where someone is')
  t.equal(watching._wanted[0], 'u24q4', 'the middle first')
  setup.places = ['u2']
  geo.busy.u2 = { here: 40, messages: 1, last: now }
  ui.render()
  t.deepStrictEqual(counts(), ['5'], 'a region is not counted in one of its squares')
  setup.places = []

  map.picked = { kind: 'place', cell: 'u24q4' }
  ui.render()
  t.ok(texts(map._panel).includes('5 people here · last message 3m ago'))

  geo.busy.u24q4.here = 6
  ui.render()
  t.ok(texts(map._panel).includes('6 people here · last message 3m ago'), 'kept up to date')

  map.picked = null
  ui.render()
  await press(pressable(map._panel, 'Hide where people are talking')!)
  t.notOk(setup.mapPeople, 'and off again')
  t.deepStrictEqual(counts(), [])
  t.deepStrictEqual(watching._wanted, [])
})

test('the map: a finger never seen to lift leaves it where it was', (t) => {
  const ui = new Ui(new Messenger(), actions(), { compact: true })
  const window = new Window(380, 800)
  window.content(ui.root)
  window.show()
  t.teardown(() => window.hide())
  const map = ui._map
  ui.open('map')
  map.look = { lat: 46, lon: 14, scale: 2000 }
  ui.render()
  const touch = map._stage.children[1]
  touch.emit('pointerdown', { x: 100, y: 100, pointerId: 0 })
  touch.emit('pointermove', { x: 160, y: 100, pointerId: 0 })
  const live = map._live!
  touch.emit('pointerdown', { x: 200, y: 200, pointerId: 0 })
  t.equal(map._live, null)
  t.deepStrictEqual(map.look, live)
  touch.emit('pointerup', { x: 200, y: 200, pointerId: 0 })

  // + while another finger drags isn't lost.
  touch.emit('pointerdown', { x: 100, y: 100, pointerId: 0 })
  touch.emit('pointermove', { x: 160, y: 100, pointerId: 0 })
  map.zoom(2)
  touch.emit('pointermove', { x: 163, y: 100, pointerId: 0 })
  touch.emit('pointerup', { x: 160, y: 100, pointerId: 0 })
  t.equal(map.look!.scale, 4000)
})

test('a drag follows the first finger alone', (t) => {
  const node = view({})
  const moves: number[][] = []
  let ends = 0
  let downs = 0
  drag(node, { down: () => downs++, move: (x, y) => moves.push([x, y]), end: () => ends++ })
  node.emit('pointerdown', { x: 10, y: 10, pointerId: 0 })
  node.emit('pointerdown', { x: 200, y: 10, pointerId: 1 })
  node.emit('pointermove', { x: 15, y: 10, pointerId: 0 })
  node.emit('pointermove', { x: 260, y: 10, pointerId: 1 })
  node.emit('pointerup', { x: 260, y: 10, pointerId: 1 })
  t.equal(ends, 0)
  node.emit('pointerup', { x: 15, y: 10, pointerId: 0 })
  t.deepStrictEqual(moves, [[5, 0]])
  t.equal(downs, 1)
  t.equal(ends, 1)
  node.destroy()
})

test("back from someone's info is the chat it was opened from", async (t) => {
  const messenger = new Messenger({ ircChannels: ['#hills'], now: typing() })
  const stream = new FakeStream()
  messenger.setIrc(new Irc(stream as never, { nick: 'ana' }))
  stream.serve(':irc.example.net 001 ana :Welcome\r\n')
  for (let i = 0; i < 40; i++) stream.serve(':ivo!u@h PRIVMSG #hills :line ' + i + '\r\n')
  const ui = new Ui(messenger, actions(), { compact: true })
  const window = new Window(380, 800)
  window.content(ui.root)
  window.show()
  t.teardown(() => window.hide())
  const selected: string[] = []
  ui.on('select', (contact: { id: string } | null) => selected.push(contact?.id ?? ''))
  const room = messenger.contacts.get('#hills')!
  const tap = async (label: string) => {
    const node = pressable(ui.root, label)!
    node.emit('pointerdown', { x: 2, y: 2 })
    node.emit('pointerup', { x: 2, y: 2 })
    await new Promise((r) => setTimeout(r, 50))
  }
  // Its earlier lines are drawn a few at a time, slowly on a busy machine, and
  // move the offset as they come.
  const drawn = async () => {
    for (let i = 0; i < 100 && ui._thread._page < 40; i++) {
      await new Promise((r) => setTimeout(r, 50))
    }
  }

  ui.select(room)
  await new Promise((r) => setTimeout(r, 700))
  await drawn()
  const list = ui._thread._list
  list.contentOffset = { y: 120 }
  await new Promise((r) => setTimeout(r, 400))
  const place = list.contentOffset.y

  await tap('ivo')
  t.equal(ui.page, 'contact')
  t.equal(displayName(ui.selected!), 'ivo')
  const ivo = ui.selected!
  t.ok(ui.goBack())
  t.equal(ui.page, 'thread')
  t.equal(ui.selected, room, 'the channel, not their conversation')
  await new Promise((r) => setTimeout(r, 400))
  t.ok(Math.abs(list.contentOffset.y - place) < 2, 'where it was')

  // The arrow does the same.
  await tap('ivo')
  await tap('‹')
  t.equal(ui.selected, room)

  // What comes in meanwhile is read on coming back.
  await tap('ivo')
  stream.serve(':mira!u@h PRIVMSG #hills :one more\r\n')
  t.equal(messenger.unread(room), 1)
  ui.goBack()
  t.equal(messenger.unread(room), 0)

  // On to their conversation from there: back is still the channel.
  await tap('ivo')
  await tap('Message')
  t.equal(ui.page, 'thread')
  t.equal(ui.selected, ivo)
  ui.toggleInfo()
  ui.goBack()
  t.equal(ui.selected, ivo, 'their own info goes back to them')
  ui.goBack()
  t.equal(ui.selected, room)
  t.equal(selected.at(-1), '#hills', 'and it is the one to reopen')
  ui.goBack()
  t.equal(ui.page, 'chats')

  // More comes in while reading further up: still where it was.
  ui.select(room)
  await new Promise((r) => setTimeout(r, 700))
  await drawn()
  list.contentOffset = { y: 120 }
  await new Promise((r) => setTimeout(r, 400))
  const reading = list.contentOffset.y
  await tap('ivo')
  t.equal(ui.reading, '#hills', 'the one to open again on starting')
  stream.serve(':mira!u@h PRIVMSG #hills :and another\r\n')
  ui.goBack()
  await new Promise((r) => setTimeout(r, 400))
  t.ok(Math.abs(list.contentOffset.y - reading) < 2, 'where it was, with more below')

  // Gone while their info is open: the chat it was opened from.
  await tap('mira')
  const mira = ui.selected!
  messenger.contacts.remove(mira)
  ui.render()
  t.equal(ui.page, 'thread')
  t.equal(ui.selected, room)
  ui.goBack()

  // The map's info goes back to the map.
  ui.open('map')
  ui.showInfo(ivo)
  t.equal(ui.reading, '#hills', 'info is no conversation')
  ui.goBack()
  t.equal(ui.page, 'map')

  // Side by side, their info takes the middle, over the channel.
  ui.setWidth(900)
  ui.select(room)
  ui.showInfo(ivo)
  t.equal(ui._center.children[0], ui._contact.root)
  ui.goBack()
  t.equal(ui.selected, room)

  // Another picked from the list beside it: nothing's below that one.
  ui.select(room)
  ui.showInfo(ivo)
  ui.pick(room)
  ui.goBack()
  t.equal(ui.page, 'chats')
  ui.select(room)
  ui.showInfo(ivo)
  ui.select(ivo)
  ui.pick(room)
  ui.goBack()
  t.equal(ui.page, 'chats')
})

test('an empty field reads dimmer than anything typed, by day and by night', (t) => {
  t.teardown(() => apply(null))
  for (const name of ['day', 'night']) {
    apply(name)
    const { colors } = theme
    t.ok(contrast(colors.hint, colors.field) < contrast(colors.text, colors.field) * 0.6)
    t.ok(contrast(colors.hint, colors.field) > 3.5, 'and can still be read')
    for (const ground of [colors.ground, colors.panel, colors.field]) {
      t.ok(contrast(colors.text, ground) > 7)
    }
    t.ok(contrast(colors.muted, colors.ground) > 4.5)
  }
  if (Bare.platform !== 'darwin') return
  const field: any = input('message')
  field.style = { ...field.style, fontSize: 15 }
  field.placeholder = 'message, in German'
  const shown = field._text.placeholderAttributedString
  t.equal(shown.string, 'message, in German')
  t.ok(shown.attributesAt(0).foregroundColor)
  field.destroy()
})

test('a Mac copies, cuts, pastes and selects all with the keyboard', async (t) => {
  if (command === null) return
  appMenu('ekho')
  const had = (await Clipboard.hasString()) ? await Clipboard.getString() : null
  const window = new Window(380, 200)
  // The one line kind and the message box's.
  for (const multiline of [false, true]) {
    const field: any = input('message', { multiline })
    window.content(view({ flex: 1 }, [field]))
    window.show()
    field.focus()
    await settled()
    field.value = 'see you at the hut'
    Clipboard.setString('before')

    command('a')
    t.deepStrictEqual(field.selection, { start: 0, end: 18 }, 'all of it selected')
    command('c')
    t.equal(await Clipboard.getString(), 'see you at the hut')
    t.equal(field.value, 'see you at the hut', 'and still there')
    command('x')
    t.equal(field.value, '')
    command('v')
    t.equal(field.value, 'see you at the hut')
  }
  window.hide()
  // Tests run on people's own Macs too: words copied there are put back.
  if (had !== null) Clipboard.setString(had)
})

// The window in front, which macOS does in its own time.
function settled(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 500))
}

function contrast(a: string, b: string): number {
  const light = (color: string) =>
    [1, 3, 5]
      .map((i) => parseInt(color.slice(i, i + 2), 16) / 255)
      .map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
      .reduce((sum, c, i) => sum + c * [0.2126, 0.7152, 0.0722][i], 0)
  const [low, high] = [light(a), light(b)].sort((x, y) => x - y)
  return (high + 0.05) / (low + 0.05)
}

test('a tap on a translated message has the original under it, and another puts it away', async (t) => {
  const messenger = new Messenger({ ircChannels: ['#hills'], now: typing() })
  const stream = new FakeStream()
  messenger.setIrc(new Irc(stream as never, { nick: 'ana' }))
  stream.serve(':irc.example.net 001 ana :Welcome\r\n')
  stream.serve(':ivo!u@h PRIVMSG #hills :Добро утро\r\n')
  stream.serve(':ivo!u@h PRIVMSG #hills :Тръгваме в девет\r\n')
  const known = new Map<string, string>()
  const translator = Object.assign(new EventEmitter(), {
    state: 'on',
    progress: 1,
    error: null,
    want() {},
    pending: (text: string) => !known.has(text),
    translation: (text: string) => known.get(text) ?? null
  })
  const ui = new Ui(messenger, actions(), {
    compact: true,
    setup: fresh(),
    translator: translator as never
  })
  const window = new Window(380, 800)
  window.content(ui.root)
  window.show()
  t.teardown(() => window.hide())
  const thread = ui._thread as any
  ui.select(messenger.contacts.get('#hills')!)
  const said = () => texts(thread._list.content)
  known.set('Добро утро', 'Good morning')
  known.set('Тръгваме в девет', 'We leave at nine')
  translator.emit('translated')
  await new Promise((r) => setTimeout(r, 400))
  t.ok(said().includes('Good morning') && said().includes('We leave at nine'))
  t.notOk(said().includes('Добро утро'))

  await tapped(pressable(thread._list.content, 'Good morning'))
  t.ok(said().includes('Good morning') && said().includes('Добро утро'))
  t.notOk(said().includes('Тръгваме в девет'), 'that one alone')
  await tapped(pressable(thread._list.content, 'Good morning'))
  t.notOk(said().includes('Добро утро'))

  ui.showOriginals(true)
  ui.render()
  t.ok(said().includes('Добро утро') && said().includes('Good morning'), 'both, once asked for')
})

test('translations coming in leave what is being read where it is', async (t) => {
  const messenger = new Messenger({ ircChannels: ['#hills'], now: typing() })
  const stream = new FakeStream()
  messenger.setIrc(new Irc(stream as never, { nick: 'ana' }))
  stream.serve(':irc.example.net 001 ana :Welcome\r\n')
  const line = (i: number) => 'Ще се видим при хижата ' + i
  for (let i = 0; i < 25; i++) stream.serve(':ivo!u@h PRIVMSG #hills :' + line(i) + '\r\n')
  const known = new Map<string, string>()
  const translator = Object.assign(new EventEmitter(), {
    state: 'on',
    progress: 1,
    error: null,
    want() {},
    pending: (text: string) => !known.has(text),
    translation: (text: string) => known.get(text) ?? null
  })
  const ui = new Ui(messenger, actions(), {
    compact: true,
    setup: fresh(),
    originals: true,
    translator: translator as never
  })
  const window = new Window(380, 800)
  window.content(ui.root)
  window.show()
  t.teardown(() => window.hide())
  const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))
  const thread = ui._thread as any
  ui.select(messenger.contacts.get('#hills')!)
  await laid(ui)
  await wait(400)
  const end = () => thread._contentHeight - thread._viewHeight - thread._list.contentOffset.y
  t.ok(Math.abs(end()) < 2, 'opened at its end')

  // On a slow phone the list grows later than its layout: it's gone to once
  // it has, however long that takes.
  const { _scroll: scroll } = thread
  thread._scroll = () => {
    thread._list.contentOffset = { y: 40 }
  }
  thread._stick = true
  thread._toBottom()
  await wait(500)
  thread._scroll = scroll
  for (let i = 0; i < 100 && Math.abs(end()) >= 2; i++) await wait(50)
  t.ok(Math.abs(end()) < 2, 'and at its end once a slow list has grown')

  // The reader dragging up slowly while it's still being gone to isn't
  // pulled back down.
  const reach = thread._reach
  thread._reach = () => Infinity
  thread._toBottom()
  const from = thread._list.contentOffset.y
  for (let i = 1; i <= 6; i++) {
    thread._list.contentOffset = { y: from - i * 3 }
    await wait(60)
  }
  await wait(200)
  t.ok(Math.abs(thread._list.contentOffset.y - (from - 18)) < 2, 'a slow drag up is left alone')
  thread._reach = reach
  thread._stick = true
  const tall = thread._contentHeight

  // The newest come back: as long as what they stand in for.
  const back = (from: number, to: number, how: (i: number) => string) => {
    for (let i = from; i < to; i++) known.set(line(i), how(i))
    translator.emit('translated')
  }
  back(17, 25, (i) => 'See you at the hut ' + i)
  await wait(400)
  t.equal(thread._contentHeight, tall, 'room was kept: nothing moved')

  // Scrolled up by hand while more come, much longer than what they were.
  const middle = Math.round((tall - thread._viewHeight) / 2)
  thread._list.contentOffset = { y: middle }
  await wait(100)
  t.notOk(thread._stick, 'the reader let go of the end')
  const reading = thread._reading(middle)
  back(0, 17, (i) => 'See you at the hut, or at the road up to it if there is snow, ' + i)
  await wait(500)
  t.ok(thread._contentHeight > tall)
  const now = thread._reading(thread._list.contentOffset.y)
  t.equal(now.id, reading.id, 'still at the same message')
  t.ok(Math.abs(now.from - reading.from) < 2)
})

test('a tap on what a reply answers goes to it, however far up, and lights it', async (t) => {
  const messenger = new Messenger()
  const ui = new Ui(messenger, actions(), { compact: true })
  const window = new Window(380, 800)
  window.content(ui.root)
  window.show()
  t.teardown(() => window.hide())
  const radio = new FakeRadio()
  messenger.setRadio(radio as never)
  const hear = (text: string, more: object = {}) =>
    radio.emit('message', {
      from: '!a1b2c3d4',
      name: 'ivan',
      text,
      snr: 1,
      rssi: -90,
      hops: 0,
      direct: true,
      ...more
    })
  for (let i = 0; i < 100; i++) hear('message ' + i, { id: 1000 + i })
  hear('far up', { id: 2000, reply: 1010 })
  hear('↩️ "ivan: far up": in words')
  const ivan = messenger.contacts.byNode('!a1b2c3d4')!
  const original = messenger.thread(ivan)[10]
  const thread = ui._thread as any
  const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))
  ui.select(ivan)
  await wait(700)
  t.notOk(thread._views.has(original.id), 'not among those shown')
  t.ok(texts(ui.root).includes('in words'), 'the text without what it quotes')

  hear('↩️ "ivan: far up": 🔥')
  ui.render()
  t.ok(texts(thread._list).includes('🔥'), 'an emoji in words is on the message')
  t.equal(texts(thread._list).filter((s) => s.includes('far up')).length, 2, 'and no line')
  await wait(400)

  hear('↩️ "mila|mt: not here...": 👍')
  ui.render()
  t.ok(
    texts(thread._list).includes('↩\uFE0E mila: not here...'),
    'to one not here: above, as quoted'
  )
  t.ok(texts(thread._list).includes('👍'), 'and the answer alone')
  await wait(400)

  // In view already: only lit. On a slow machine the last lines are still being
  // scrolled to.
  let end = NaN
  await until(() => end === (end = thread._list.contentOffset.y) && thread._anchor === null)
  await pressOn(ui, '↩\uFE0E ivan: far up')
  await wait(50)
  t.equal(thread._list.contentOffset.y, end, 'stays')
  t.ok(texts(thread._lit.node).includes('far up'))
  t.equal(thread._open, null, 'its details stay shut')

  await pressOn(ui, '↩\uFE0E ivan: message 10')
  // Taken now: on a slow machine it's out again before the scroll is done.
  const lit = thread._lit.node
  t.equal(lit.style.backgroundColor, colors.line)
  for (let i = 0; i < 100 && thread._anchor !== null; i++) await wait(50)
  await wait(200)
  const node = thread._views.get(original.id)
  t.ok(thread._inView(node), 'on screen')
  t.notOk(thread._stick, 'and stays there')
  t.ok(texts(lit).includes('message 10'))
  await wait(1700)
  t.notEqual(lit.style.backgroundColor, colors.line, 'only for a moment')
  t.ok(thread._inView(node), 'and it is still there')
})

test('scrolling back loads older messages in place, and translates what is reached', async (t) => {
  // One person, slowly enough not to be a flood.
  let at = Date.now() - 3_600_000
  const messenger = new Messenger({ ircChannels: ['#hills'], now: () => at })
  const stream = new FakeStream()
  messenger.setIrc(new Irc(stream as never, { nick: 'ana' }))
  stream.serve(':irc.example.net 001 ana :Welcome\r\n')
  for (let i = 0; i < 100; i++) {
    at += 20_000
    stream.serve(':ivo!u@h PRIVMSG #hills :ред номер ' + i + '\r\n')
  }
  const asked = new Set<string>()
  const translator = Object.assign(new EventEmitter(), {
    state: 'on',
    progress: 1,
    error: null,
    want: (texts: string[]) => texts.forEach((text) => asked.add(text)),
    pending: (text: string) => asked.has(text),
    translation: () => null
  })
  const ui = new Ui(messenger, actions(), {
    compact: true,
    setup: fresh(),
    translator: translator as never
  })
  const window = new Window(380, 560)
  window.content(ui.root)
  window.show()
  t.teardown(() => window.hide())
  const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))
  const thread = ui._thread as any
  ui.select(messenger.contacts.get('#hills')!)
  await laid(ui)
  await wait(400)
  t.equal(thread._views.size, 40, 'its latest, on opening')
  t.ok(!asked.has('ред номер 60'), [...asked].map((s) => s.slice(10)).sort()[0] + ' first asked')

  // What's there, once it's laid out: later on a slow machine.
  const laidAt = async (y: number) => {
    for (let i = 0; i < 100 && thread._reading(y) === null; i++) await wait(50)
    return thread._reading(y)
  }
  const reading = await laidAt(100)
  thread._list.contentOffset = { y: 100 }
  // On a slow machine the page and its layout take longer: waited for, with
  // nothing at the top until it's laid out.
  const back = () => thread._reading(thread._list.contentOffset.y)
  const kept = () => back()?.id === reading.id && Math.abs(back().from - reading.from) < 2
  const there = () => thread._views.size === 80 && kept()
  for (let i = 0; i < 100 && !there(); i++) await wait(50)
  t.equal(thread._views.size, 80, 'near the top, a page more')
  t.equal(back().id, reading.id, 'at the same message')
  t.ok(Math.abs(back().from - reading.from) < 2)
  t.ok(asked.has('ред номер 62'), 'what is on screen is translated')
  await wait(400)
  t.equal(thread._views.size, 80, 'and no more until scrolled again')

  // On a slow phone the list itself grows later than its layout: gone back to
  // the place until it's reached, over a redraw in between.
  ui.select(messenger.contacts.get('#hills')!)
  await laid(ui)
  await wait(400)
  const before = await laidAt(100)
  thread._list.contentOffset = { y: 100 }
  const scroll = thread._scroll
  thread._scroll = () => {}
  thread.earlier()
  await wait(150)
  thread._shown = ''
  thread.render()
  await wait(50)
  thread._scroll = scroll
  for (let i = 0; i < 100 && back()?.id !== before.id; i++) await wait(50)
  t.equal(back().id, before.id, 'still at the same message')
})

test('/join offers irc channels, never a radio channel’s own name', async (t) => {
  const messenger = new Messenger({ mesh: true, ircChannels: ['#hills'] })
  messenger.setRadio(new FakeRadio() as never)
  messenger.setRadioChannels([{ index: 1, name: 'Trail crew', role: 2, private: true }])
  const ui = new Ui(messenger, actions(), { compact: true, setup: fresh() })
  // In a window, as a box has no cursor to move before that on a Mac.
  const window = new Window(320, 800)
  window.content(ui.root)
  window.show()
  t.teardown(() => window.hide())
  ui.select(messenger.contacts.get('#hills')!)
  ui._thread._input.value = '/join '
  ui._thread.renderCompose()
  const offered = texts(ui._thread.offers.root)
  t.ok(offered.includes('#hills'))
  t.notOk(offered.some((name) => name.includes('radio') || name.includes('crew')))

  const chosen = pressable(ui._thread.offers.root, '#hills')
  chosen.emit('pointerdown', { x: 2, y: 2 })
  chosen.emit('pointerup', { x: 2, y: 2 })
  await new Promise((r) => setTimeout(r, 50))
  t.equal(ui._thread._input.value, '/join #hills ')
  t.equal(ui._thread._input.selection.start, 13, 'typing goes on after it')
})

test('@ offers who is here, and the one picked goes out as the path has it', async (t) => {
  const messenger = new Messenger({ mesh: true, ircChannels: ['#hills'] })
  const stream = new FakeStream()
  const irc = new Irc(stream as never, { nick: 'ana' })
  messenger.setIrc(irc)
  irc.connect()
  stream.serve(':irc.example.net 001 ana :Welcome\r\n')
  stream.serve(':Root_Node|mt!u@h PRIVMSG #hills :morning @ana\r\n')
  stream.serve(':lena!u@h PRIVMSG #hills :hi @Root_Node|mt, @[Hill 👾] and @nobody\r\n')
  const presence = new Presence(messenger.heard)
  presence.node({ id: '!0e8666a6', longName: 'Root Node', shortName: 'RT' })
  presence.names('#hills', ['ana', 'lena', 'Root_Node|mt'])
  const ui = new Ui(messenger, actions(), { compact: true, setup: fresh(), presence })
  // In a window, as a box has no cursor to move before that on a Mac.
  const window = new Window(320, 800)
  window.content(ui.root)
  window.show()
  t.teardown(() => window.hide())
  ui.select(messenger.contacts.get('#hills')!)
  const thread = ui._thread
  const offered = () => texts(thread.offers.root).filter((words) => words !== '')

  const said = texts(thread._list)
  for (const name of ['@ana', '@Root_Node', '@Hill 👾']) t.ok(said.includes(name), name)
  t.notOk(low(said).includes('@nobody'))

  thread._input.value = 'ok @'
  thread.renderCompose()
  t.deepStrictEqual(offered(), ['lena', 'Root Node'])
  t.notOk(
    thread.offers.offers.some(({ lit }) => lit),
    'Return still sends'
  )
  thread._input.value = 'ok @ro'
  thread.renderCompose()
  const chosen = pressable(thread.offers.root, 'Root Node')
  chosen.emit('pointerdown', { x: 2, y: 2 })
  chosen.emit('pointerup', { x: 2, y: 2 })
  await new Promise((r) => setTimeout(r, 50))
  t.equal(thread._input.value, 'ok @Root Node ')
  t.deepStrictEqual(thread._input.selection, { start: 14, end: 14 }, 'typing goes on after it')
  t.deepStrictEqual(offered(), [], 'nothing more to pick')
  thread._input.value += 'up?'
  thread.renderCompose()
  // Another of the same name turns up before it's sent.
  presence.node({ id: '!5b0d2c44', longName: 'Root Node', shortName: 'R2' })
  thread._send()
  t.ok(stream.lines.includes('PRIVMSG #hills :ok @Root_Node|mt up?'))
})

test('the names offered float over the chat, clear of the box, until one is taken', async (t) => {
  const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))
  const messenger = new Messenger({ mesh: true, ircChannels: ['#hills'] })
  const stream = new FakeStream()
  const irc = new Irc(stream as never, { nick: 'ana' })
  messenger.setIrc(irc)
  irc.connect()
  stream.serve(':irc.example.net 001 ana :Welcome\r\n')
  for (const nick of ['milo', 'maya', 'lena']) {
    stream.serve(`:${nick}!u@h PRIVMSG #hills :hi\r\n`)
  }
  const ui = new Ui(messenger, actions(), { compact: true, setup: fresh() })
  const window = new Window(380, 800)
  window.content(ui.root)
  window.show()
  t.teardown(() => window.hide())
  ui.select(messenger.contacts.get('#hills')!)
  const { _thread: thread } = ui
  const { offers, _input: box, _composer: composer } = thread
  const names = () => offers.offers.map(({ label }) => label)
  const type = async (value: string) => {
    box.value = value
    thread.renderCompose()
    await wait(100)
  }

  for (let i = 0; i < 100 && !(composer.root.measure().height > 0); i++) await wait(50)
  const before = composer.root.measure()
  await type('ok @m')
  t.deepStrictEqual(names(), ['maya', 'milo'])
  t.equal(composer.root.measure().height, before.height, 'the box stays as it was')
  for (let i = 0; i < 100 && !(offers._panel.measure().height > 0); i++) await wait(50)
  const panel = offers._panel.measure()
  t.ok(panel.height > 0)
  t.ok(panel.y + panel.height < composer.root.measure().y, 'above the box, not touching it')
  t.ok(offers._list.content.children[0] !== undefined)

  await type('ok @mi')
  t.deepStrictEqual(names(), ['milo'])
  box.emit('submit')
  t.equal(box.value, 'ok @milo ', 'Return takes the first')
  t.equal(box._selection, null, 'no cursor kept, to be put past a shorter text later')
  t.notOk(offers.open)
  t.notOk(
    stream.lines.some((line) => line.startsWith('PRIVMSG')),
    'and sends nothing'
  )

  await type('@ma')
  t.ok(ui.goBack())
  t.notOk(offers.open, 'put away')
  t.equal(ui.page, 'thread')
  await type('@may')
  t.notOk(offers.open, 'and it stays away for that name')
  thread._toggleMenu()
  thread._toggleMenu()
  await type('@may')
  t.notOk(offers.open, 'nor do the options bring it back')
  await type('@may ')
  await type('@may @l')
  t.deepStrictEqual(names(), ['lena'])

  // As a phone's Return comes: a new line in the text, wherever it is.
  await type('@le')
  box.value = '@l\ne'
  box.emit('change', box.value)
  t.ok(stream.lines.includes('PRIVMSG #hills :@l e'), 'one inside the word sends')
  await type('@mil')
  box.value = '@milo\n'
  box.emit('change', box.value)
  t.ok(stream.lines.includes('PRIVMSG #hills :@milo'), 'with its last letter, sends')
  await type('@mil')
  box.value = '@mil\n'
  box.emit('change', box.value)
  t.equal(box.value, '@milo ')

  await type('@lena')
  box.emit('submit')
  t.ok(stream.lines.includes('PRIVMSG #hills :@lena'), 'a name in full is sent as it is')
})

test('a name mentioned has its colour while the message is typed', async (t) => {
  // Drawn over the box here only; Android's is in the field, below.
  if (Bare.platform !== 'linux') return
  const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))
  const messenger = new Messenger({ mesh: true, ircChannels: ['#hills'] })
  const stream = new FakeStream()
  const irc = new Irc(stream as never, { nick: 'ana' })
  messenger.setIrc(irc)
  irc.connect()
  stream.serve(':irc.example.net 001 ana :Welcome\r\n')
  stream.serve(':lena!u@h PRIVMSG #hills :hi\r\n')
  const ui = new Ui(messenger, actions(), { compact: true, setup: fresh() })
  const window = new Window(480, 800)
  window.content(ui.root)
  window.show()
  t.teardown(() => window.hide())
  ui.select(messenger.contacts.get('#hills')!)
  const { _thread: thread } = ui
  const { marks } = thread._composer
  for (let i = 0; i < 100 && thread._perLine < 20; i++) await wait(50)
  const type = (value: string) => {
    thread._input.value = value
    thread._input.emit('change', value)
  }
  const named = () => marks.root.children.map((row: any) => texts(row)[1])

  type('hi @le')
  t.deepStrictEqual(named(), [])
  thread.offers.offers[0].take()
  t.equal(thread._input.value, 'hi @lena ')
  t.deepStrictEqual(named(), ['@lena'], 'as soon as it is picked')
  await wait(200)
  const [before, name] = marks.root.children[0].children
  const { height } = name.measure()
  t.ok(before.measure().width > 0 && height > 0, 'after the words before it')

  type('hi @lena, @who ')
  t.deepStrictEqual(named(), ['@lena'])
  type('hi @lenax ')
  t.deepStrictEqual(named(), [], 'and no longer once it is another')
  type('/whois @lena ')
  t.deepStrictEqual(named(), [], 'nor in a command')
  type('@lena ' + 'x'.repeat(200))
  t.deepStrictEqual(named(), [], 'nor on a line moved along')
  type('@lena hi')
  thread._send()
  t.deepStrictEqual(named(), [])
})

test('a field with colours of its own is written to only when the names change', async (t) => {
  const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))
  const written: string[] = []
  const kept: (object | null)[] = []
  class Field extends EventEmitter {
    _native = {
      set text(value: string) {
        written.push(value)
      }
    }

    get selection(): object | null {
      return { start: 6, end: 6 }
    }

    set selection(value: object | null) {
      kept.push(value)
    }

    _write(_value: string) {}
  }
  const field = new Field()
  const marks = new Marks(field, (text, spots) => text + '|' + spots.map((s) => s.start))
  const lena = [{ start: 0, end: 5 }]
  marks.show('@lena ', lena)
  marks.show('@lena h', lena)
  marks.show('so @lena h', [{ start: 3, end: 8 }])
  t.deepStrictEqual(written, ['@lena |0'], 'its colour moves with it')
  t.deepStrictEqual(kept, [{ start: 6, end: 6 }, null], 'the cursor put back, not kept')

  marks.show('so @len h', [])
  marks.show('so @le h', [])
  t.equal(written.length, 1, 'a held backspace is left to run through a name')
  await wait(700)
  t.deepStrictEqual(written.splice(0), ['@lena |0', 'so @le h|'])

  marks.show('so @lena h', [{ start: 3, end: 8 }])
  marks.show('so @len h', [])
  marks.show('so @lena h', [{ start: 3, end: 8 }])
  t.deepStrictEqual(written.splice(0), ['so @lena h|3', 'so @lena h|3'], 'whole again at once')
  await wait(700)
  t.deepStrictEqual(written, [])
  field._write('')
  marks.show('', [])
  t.deepStrictEqual(written, [], 'nothing to colour in an empty box')

  marks.show('@lena ', lena)
  field._write('')
  marks.show('@lena ', lena)
  t.equal(written.length, 2, 'text put there by code has none')

  field.emit('keypress', { text: '@lena you', start: 0, end: 6 })
  marks.show('@lena you', lena)
  t.equal(written.length, 3, 'nor has text pasted over it')
  marks.show('@lena you', [])
  t.equal(written.length, 3, 'someone leaving halfway a word leaves the box alone')

  field.emit('keypress', { text: 'you', start: 0, end: 5 })
  marks.show('you you', [])
  await wait(700)
  t.deepStrictEqual(written.splice(3), ['you you|'], 'what replaces a name has no colour')
})

test('a mention stays in a message that goes out translated', (t) => {
  const messenger = new Messenger({ mesh: true, ircChannels: ['#hills'] })
  const stream = new FakeStream()
  const irc = new Irc(stream as never, { nick: 'ana' })
  messenger.setIrc(irc)
  irc.connect()
  stream.serve(':irc.example.net 001 ana :Welcome\r\n')
  stream.serve(':lena!u@h PRIVMSG #hills :hi\r\n')
  const known: Record<string, string> = {
    'see you': 'до скоро',
    'ask @lena there': 'питай @лена там'
  }
  const asked: string[] = []
  const to = Object.assign(new EventEmitter(), {
    state: 'on',
    progress: 1,
    error: null,
    translate: (text: string) => asked.push(text),
    translation: (text: string) => known[text] ?? null
  })
  const languages = Object.assign(new EventEmitter(), {
    codes: ['bg'],
    to: () => to,
    list() {},
    start() {}
  })
  const ui = new Ui(messenger, actions(), {
    compact: true,
    setup: fresh(),
    languages: languages as never
  })
  const hills = messenger.contacts.get('#hills')!
  ui.select(hills)
  ui.languageOf = () => 'bg'
  const thread = ui._thread

  thread._input.value = '@lena see you'
  thread._translateNow()
  t.deepStrictEqual(asked, ['see you'], 'the name is not translated')
  thread._send()
  t.equal(messenger.thread(hills).at(-1)!.text, '@lena до скоро')
  t.equal(messenger.thread(hills).at(-1)!.wrote, '@lena see you')

  thread._input.value = 'ask @lena there'
  thread._send()
  t.equal(messenger.thread(hills).at(-1)!.text, '@lena питай @лена там', 'one it changed is kept')
})

test("a stranger's direct message loads nothing until its link is asked for", (t) => {
  const messenger = new Messenger()
  const fetched: string[] = []
  const asked: string[] = []
  const previews = {
    get: (url: string) => {
      fetched.push(url)
      return null
    },
    cleared: new Set(),
    tried: () => false,
    on: () => {}
  }
  const ui = new Ui(messenger, actions({ openUrl: (url: string) => asked.push(url) }), {
    compact: true,
    previews: previews as never
  })
  const window = new Window(380, 800)
  window.content(ui.root)
  window.show()
  t.teardown(() => window.hide())

  const radio = new FakeRadio()
  messenger.setRadio(radio as never)
  radio.emit('message', {
    from: '!a1b2c3d4',
    name: 'kestrel',
    text: 'see https://a.bg/1',
    snr: 1,
    rssi: -90,
    hops: 0,
    direct: true
  })
  const kestrel = messenger.contacts.byNode('!a1b2c3d4')!
  ui.select(kestrel)
  ui.render()
  t.ok(texts(ui.root).includes('Show link'))
  t.deepStrictEqual(fetched, [])

  const [line] = messenger.thread(kestrel)
  ui._thread._toggle(line)
  t.deepStrictEqual(asked, [], 'nothing opened by a tap on it')

  ui._thread._unlocked.add(line.id)
  ui.render()
  t.ok(fetched.includes('https://a.bg/1'), 'asked for: loaded')
})

// Someone met, who can be reached privately over Nostr and, when that's
// down, over IRC; and a chat with somebody else.
function twoWays(t: any) {
  const nostr = new FakeNostr()
  const clock = { now: Date.now() }
  const messenger = new Messenger({ nostr: nostr as never, now: () => clock.now })
  const stream = new FakeStream()
  messenger.setIrc(new Irc(stream as never, { nick: 'dom' }))
  stream.serve(':irc.example.net 001 dom :Welcome\r\n')
  const lena = messenger.contacts.add({ nostr: 'c'.repeat(64), nick: 'lena', saved: true })
  const tomas = messenger.contacts.add({ nick: 'tomas', saved: true })
  const ui = new Ui(messenger, actions(), { compact: true, setup: fresh() })
  const window = new Window(380, 800)
  window.content(ui.root)
  window.show()
  t.teardown(() => window.hide())
  const { _thread: thread } = ui
  const type = (value: string) => {
    thread._input.value = value
    thread._input.emit('change', value)
  }
  const relays = (up: boolean) => {
    nostr.relay(up)
    ui.render()
  }
  const later = () => {
    clock.now += 1000
  }
  const said = () => messenger.thread(lena).map((m) => [m.text, m.via])
  relays(true)
  ui.select(lena)
  return { messenger, ui, nostr, stream, thread, lena, tomas, type, relays, later, said }
}

test('the lock at the top says private or not, before it goes', (t) => {
  const { ui, thread, tomas, type, relays } = twoWays(t)
  type('hi')
  t.equal(thread._reads.root.locked, true)
  t.equal(told(thread)[0], 'Over the internet')
  t.notOk(told(thread).includes('Offline'), 'relays can’t tell who is there')
  relays(false)
  t.equal(thread._reads.root.locked, false)
  relays(true)

  ui.select(tomas)
  type('hi')
  t.equal(thread._reads.root.locked, false)
  t.deepStrictEqual(
    told(thread),
    ['Over IRC', 'Offline', 'The IRC server can read it.'],
    'as it is, with nothing asked of you'
  )
})

test('a path that drops and comes back moves only the locks, not the messages', (t) => {
  const { ui, messenger, lena, thread, relays } = twoWays(t)
  for (const text of ['one', 'two', 'three']) messenger.send(lena, text)
  ui.render()
  const lines = () => messenger.thread(lena).map((m) => thread._views.get(m.id))
  const locks = () =>
    messenger.thread(lena).map((m) => thread._locks.get(m.id)!.node.style.display === 'flex')
  const before = lines()
  t.deepStrictEqual(locks(), [false, false, false], 'the chat says it for all of them')

  relays(false)
  t.ok(
    lines().every((line, i) => line === before[i] && !line.destroyed),
    'none drawn again'
  )
  t.deepStrictEqual(locks(), [true, true, true], 'private lines in a chat that is not')

  relays(true)
  t.ok(lines().every((line, i) => line === before[i] && !line.destroyed))
  t.deepStrictEqual(locks(), [false, false, false])

  relays(false)
  messenger.send(lena, 'four')
  relays(true)
  t.deepStrictEqual(locks(), [false, false, false, true], 'an open line keeps its own')
})

test('a chat left open behind another window reads nothing until it is in front', (t) => {
  const { ui, messenger, stream, tomas } = twoWays(t)
  const reads: string[] = []
  messenger.on('read', (contact: any) => reads.push(contact.id))
  const says = (words: string) => stream.serve(':tomas!t@h PRIVMSG dom :' + words + '\r\n')
  ui.select(tomas)

  ui.setFront(false)
  says('hi')
  t.equal(messenger.unread(tomas), 1)
  t.deepStrictEqual(reads, [], 'so no other device takes it as read')

  ui.setFront(true)
  t.equal(messenger.unread(tomas), 0)
  t.deepStrictEqual(reads, [tomas.id])
  says('there?')
  t.equal(messenger.unread(tomas), 0, 'read as it comes')
})

test('back from another app, the keyboard opening again leaves the reader where they were', async (t) => {
  const { ui, messenger, lena, thread } = twoWays(t)
  for (let i = 0; i < 40; i++) messenger.send(lena, 'line ' + i)
  ui.render()
  await until(() => thread._list.contentOffset.y > 300)
  await new Promise((r) => setTimeout(r, 500))
  thread._list.contentOffset = { y: 200 }
  await new Promise((r) => setTimeout(r, 400))

  ui.setVisible(false)
  ui._keyboard(0)
  ui.setVisible(true)
  ui._keyboard(300)
  await new Promise((r) => setTimeout(r, 200))
  t.equal(thread._list.contentOffset.y, 200, 'still reading there')

  ui._returned = 0
  ui._keyboard(0)
  ui._keyboard(300)
  await until(() => thread._list.contentOffset.y > 200)
  t.ok(thread._list.contentOffset.y > 200, 'opened by the reader, it goes to the latest')
})

test('send shows the message at once, drawn a single time, and the list follows closely', async (t) => {
  const { ui, thread, messenger, lena, type } = twoWays(t)
  for (let i = 0; i < 40; i++) messenger.send(lena, 'line ' + i)
  ui.render()
  const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))
  await wait(700)

  let drawn = 0
  const render = thread.render.bind(thread)
  thread.render = () => {
    drawn++
    render()
  }
  type('on my way')
  thread._send()
  const sent = messenger.thread(lena).at(-1)!
  t.equal(sent.text, 'on my way')
  t.ok(thread._views.has(sent.id), 'there when the tap returns')
  t.equal(thread._input.value, '')
  t.equal(drawn, 1, 'drawn once, not again and again before it can show')
  thread.render = render
  await wait(700)

  // Android's list grows a frame after its layout, and can't be scrolled to
  // the new line until then: it's there within a frame or so of that.
  // By the waits it asks for, not the clock, which a busy machine stretches.
  const { _reach: reach } = thread
  const waits: number[] = []
  const { setTimeout: later } = globalThis
  t.teardown(() => {
    globalThis.setTimeout = later
  })
  thread._reach = () => Infinity
  globalThis.setTimeout = ((fn: () => void, ms: number) => {
    waits.push(ms)
    return later(fn, ms)
  }) as never
  thread._toBottom()
  globalThis.setTimeout = later
  thread._reach = reach
  t.equal(waits.length, 1, 'tried again')
  t.ok(waits[0] <= 16, 'within a frame, not after ' + waits[0] + ' ms')
})

test('a yes to what was typed is none to what is shared into it since', (t) => {
  const { ui, thread, type, relays, later, said, lena } = twoWays(t)
  type('see you at 7')
  relays(false)
  thread._send()
  later()
  ui.incoming = { text: 'the door code is 4821', files: [] }
  ui.shareWith(lena)
  t.equal(thread._input.value, 'see you at 7 the door code is 4821')
  thread._send()
  t.deepStrictEqual(said(), [], 'asked again')
  t.ok(thread._noteText.text.startsWith('Not private any more'))
  later()
  thread._send()
  t.deepStrictEqual(said(), [['see you at 7 the door code is 4821', 'irc']])
})

test('typed while private and private no more: send asks once, then goes', (t) => {
  const { thread, type, relays, later, said, ui } = twoWays(t)
  type('the door code is 4821')
  relays(false)
  thread._send()
  t.deepStrictEqual(said(), [], 'not yet')
  t.ok(thread._noteText.text.startsWith('Not private any more'))
  t.equal(thread._input.value, 'the door code is 4821')
  thread._send()
  t.deepStrictEqual(said(), [], 'nor on the second of two quick taps')
  later()
  thread._send()
  t.deepStrictEqual(said(), [['the door code is 4821', 'irc']])
  t.equal(thread._note.style.display, 'none')

  type('running late')
  thread._send()
  t.equal(said().length, 2, 'typed knowing it: no asking')

  relays(true)
  type('/me waves')
  relays(false)
  thread._send()
  t.equal(said().length, 2, 'an action too')
  relays(true)
  t.equal(thread._note.style.display, 'none', 'private again: nothing to ask')
  thread._send()
  t.equal(said().at(-1)![1], 'nostr')
  ui.render()
})

test('what is typed stays in its own conversation', (t) => {
  const { ui, thread, lena, tomas, type, relays, later, said, messenger } = twoWays(t)
  type('love you')
  ui.select(tomas)
  t.equal(thread._input.value, '')
  type('is the repeater up?')
  relays(false)
  ui.select(lena)
  t.equal(thread._input.value, 'love you')
  thread._send()
  t.deepStrictEqual(said(), [], 'still asks, as it was typed as private')
  later()
  thread._send()
  t.deepStrictEqual(said(), [['love you', 'irc']])
  ui.select(tomas)
  thread._send()
  t.equal(messenger.thread(tomas)[0].text, 'is the repeater up?')
})

test('a line where a chat stops being private is a bar, and one says it is again', (t) => {
  const { ui, messenger, lena, relays } = twoWays(t)
  messenger.send(lena, 'one')
  relays(false)
  messenger.send(lena, 'two')
  relays(true)
  messenger.send(lena, 'three')
  messenger.send(lena, 'four', { via: 'log' })
  ui.render()
  const shown = texts(ui.root)
  t.ok(shown.includes('Now over IRC'))
  t.ok(shown.includes('Now over Nostr'))

  // From one private way to another, nothing is said.
  const four = messenger.thread(lena).at(-1)!
  for (const link of ['bluetooth', 'direct'] as const) {
    four.link = link
    messenger.emit('update', four)
    ui.render()
    t.equal(texts(ui.root).filter((s) => s.startsWith('Now over')).length, 2)
  }
})

test('private again over their log says which link carried it', (t) => {
  const { ui, messenger, lena, relays } = twoWays(t)
  relays(false)
  messenger.send(lena, 'one')
  const two = messenger.send(lena, 'two', { via: 'log' })
  for (const [link, words] of [
    ['bluetooth', 'Now over Bluetooth'],
    ['direct', 'Now over a direct connection']
  ] as const) {
    two.link = link
    messenger.emit('update', two)
    ui.render()
    t.ok(texts(ui.root).includes(words))
  }
})

test('a message that came late, or both ways, says so only in its details', (t) => {
  const { ui, messenger, thread, lena } = twoWays(t)
  messenger.send(lena, 'on my way')
  Object.assign(messenger.thread(lena)[0], {
    state: 'received',
    from: 'Lena',
    late: true,
    also: 'log',
    link: 'bluetooth'
  })
  ui.render()
  const said = () => texts(ui.root).join(' | ')
  t.notOk(/late|bluetooth \+ nostr/.test(said()))
  openDetails(ui, messenger.thread(lena)[0])
  t.ok(said().includes('reached you later'))
  t.ok(said().includes('Bluetooth + Nostr'))
})

test('a private message whose copy came an open way is a bar, named for that way', (t) => {
  const { ui, messenger, lena } = twoWays(t)
  for (const text of ['one', 'two', 'three']) messenger.send(lena, text)
  const now = () => texts(ui.root).filter((s) => s.startsWith('Now over'))
  const two = messenger.thread(lena)[1]
  Object.assign(two, { also: 'log', link: 'bluetooth' })
  messenger.emit('update', two)
  ui.render()
  t.deepStrictEqual(now(), [], 'a private copy: nothing to say')
  two.also = 'irc'
  messenger.emit('update', two)
  ui.render()
  t.deepStrictEqual(now(), ['Now over IRC', 'Now over Nostr'])
})

test('after one still waiting in their log, going public is said', (t) => {
  const { ui, messenger, lena, relays } = twoWays(t)
  relays(false)
  messenger.send(lena, 'one', { via: 'log' })
  messenger.send(lena, 'two')
  ui.render()
  t.ok(texts(ui.root).includes('Now over IRC'))
})

test('one in their log waits to reach them, until a device of theirs is linked', (t) => {
  const { ui, messenger, lena } = twoWays(t)
  messenger.send(lena, 'one', { via: 'log' })
  Object.assign(messenger.thread(lena)[0], { state: 'sending', reason: null })
  ui.render()
  t.ok(texts(ui.root).includes('Waiting'))
  messenger.across = new Set([lena.id])
  ui.render()
  t.notOk(low(texts(ui.root)).includes('waiting'))
})

test('a private message is not quoted where others can read it, nor retried there', (t) => {
  const { messenger, lena, relays, said } = twoWays(t)
  lena.alias = 'Boss'
  const first = messenger.send(lena, 'the door code is 4821')
  t.ok(messenger.replyTo(first).includes('the door'))
  relays(false)
  messenger.reply(first, 'yes')
  messenger.react(first, '👍')
  t.notOk(
    said()
      .slice(1)
      .some(([words]) => words.includes('door')),
    'answered without its words'
  )
  first.state = 'failed'
  messenger.retry(first)
  t.equal(first.via, 'nostr')
})

test('what the screen last said counts, though the way has changed since', (t) => {
  const { thread, type, nostr, messenger, lena, said } = twoWays(t)
  nostr.relay(false)
  t.equal(thread._reads.root.locked, true, 'not drawn again yet')
  type('the door code is 4821')
  t.equal(thread._reads.root.locked, false, 'typing draws it')
  thread._send()
  t.deepStrictEqual(said(), [], 'and it was typed as private')

  nostr.relay(true)
  messenger.setRadio(new FakeRadio() as never)
  messenger.contacts.link(lena, { node: '!a7c3e91f' })
  let told = 0
  messenger.on('status', () => told++)
  messenger.radio!.emit('position', { from: '!a7c3e91f' } as never)
  t.equal(told, 1, 'a node heard after a silence is news')
  messenger.radio!.emit('position', { from: '!a7c3e91f' } as never)
  t.equal(told, 1, 'and only then')
})

test('/msg is over irc wherever it is typed, and the box says so', (t) => {
  const { thread, type } = twoWays(t)
  type('/msg lena hi')
  t.equal(thread._reads.root.locked, false)
  t.ok(told(thread).some((line) => line.includes('/msg always uses IRC')))
  thread._clearDraft()
  t.equal(thread._reads.root.locked, true)
})

test('a private reply sent over irc after all loses the words it answers', (t) => {
  const { messenger, lena } = twoWays(t)
  const first = messenger.send(lena, 'say "4821": at the door')
  const answer = messenger.reply(first, 'yes')
  t.ok(answer.text.includes('4821'))
  // As it's offered: once it couldn't go the way it was going.
  answer.state = 'failed'
  messenger.sendViaIrc(answer)
  t.equal(answer.text, '↩️ dom: yes')
})

test('only an emoji goes from the emoji box', (t) => {
  const { ui, thread, messenger, lena, said } = twoWays(t)
  thread._open = messenger.send(lena, 'hi')
  ui.render()
  for (const words of ['the code is 4821', '4821', '4821👍']) {
    thread._emoji.value = words
    thread._emoji.emit('submit')
    t.equal(said().length, 1, words)
  }
  thread._emoji.value = '4️⃣'
  thread._emoji.emit('submit')
  t.equal(said().length, 2)
})

test('what is typed survives another theme, and joining two people', (t) => {
  const { ui, lena, tomas, type, messenger, thread } = twoWays(t)
  thread._replyTo = messenger.send(lena, 'one')
  type('to lena')
  ui.select(tomas)
  type('to tomas')
  ui.setTheme('night')
  t.teardown(() => ui.setTheme('auto'))
  t.equal(ui._thread._input.value, 'to tomas')
  ui.select(lena)
  t.equal(ui._thread._input.value, 'to lena')
  t.equal(ui._thread._replyTo.text, 'one', 'with what it answers')
  ui._thread._reply(null)
  ui._thread._clearDraft()
  messenger.join(lena, tomas)
  ui.render()
  t.equal(ui._thread._input.value, 'to tomas')
})

test('a contact given anew is the one shown, and only deleting them drops what was typed', (t) => {
  const { ui, thread, lena, type, messenger } = twoWays(t)
  type('hello')
  messenger.setContacts(messenger.contacts.all().map((c) => ({ ...c, alias: 'L' })))
  ui.render()
  t.equal(ui.selected, messenger.contacts.get(lena.id))
  t.equal(ui.selected!.alias, 'L')
  t.equal(thread._input.value, 'hello')
  const before = messenger.contacts.all()
  messenger.setContacts(before.filter((c) => c.id !== lena.id))
  ui.render()
  messenger.setContacts(before)
  ui.select(messenger.contacts.get(lena.id)!)
  t.equal(thread._input.value, 'hello', 'gone for a moment, until the phone has them too')

  messenger.forget(messenger.contacts.get(lena.id)!)
  ui.render()
  messenger.setContacts(before)
  ui.select(messenger.contacts.get(lena.id)!)
  t.equal(thread._input.value, '')
})

// An ekho's folder and downloads, and its screens.
function withBackups(t: any, opts: { onboarded?: boolean } = {}) {
  const dir = path.join(os.tmpdir(), 'ekho-test-ui-backup-' + Math.random().toString(16).slice(2))
  const downloads = path.join(dir, 'downloads')
  const quits: boolean[] = []
  const covers: boolean[] = []
  const did = {
    quit: () => void quits.push(true),
    cover: (on: boolean) => void covers.push(on)
  }
  const ui = new Ui(new Messenger(), actions(did), { compact: true, ...opts })
  const window = new Window(380, 800)
  window.content(ui.root)
  window.show()
  t.teardown(() => window.hide())
  fs.mkdirSync(dir, { recursive: true })
  ui.backups = new Backups({
    dir,
    saved: () => ({ 'state.json': {} }),
    place: new Folder(downloads),
    pick: async () => pickedAt(path.join(downloads, fs.readdirSync(downloads)[0] as string))
  })
  ui.backups.on('update', () => ui.schedule())
  const tap = (label: string) => {
    const button = pressable(ui.root, label)
    button.emit('pointerdown', { x: 2, y: 2 })
    button.emit('pointerup', { x: 2, y: 2 })
  }
  const shows = async (words: string) => {
    for (let i = 0; i < 500; i++) {
      if (texts(ui.root).some((line) => line.includes(words))) return true
      await new Promise((r) => setTimeout(r, 20))
    }
    return false
  }
  return { ui, tap, shows, quits, covers }
}

test('backing up from settings: words to keep, and a file in downloads', async (t) => {
  const { ui, tap, shows, covers } = withBackups(t)
  ui.open('settings')
  tap('Backup')
  const go = async (label: string) => {
    tap(label)
    await new Promise((r) => setTimeout(r, 50))
  }
  t.equal(await shows('Your contacts, chats, notes, settings and keys'), true)
  const words = ui._backup._words
  const suggested = words.value
  t.equal(suggested.split(' ').length, 8)
  const times = (said: string) =>
    texts(ui.root).filter((line) => line.includes(said)).length + (words.parent !== null ? 1 : 0)
  t.equal(await shows('Anyone who sees these can open it'), true)
  t.equal(covers.at(-1), true, 'kept out of screenshots')
  t.equal(times(suggested), 0, 'not before they are asked for')
  t.notOk(low(texts(ui.root)).includes('back up'), 'never made with words nobody saw')
  await go('Show the words')
  t.equal(times(suggested), 1)
  ui.away()
  t.equal(times(suggested), 0, 'hidden off screen')
  await go('Show the words')
  ui.open('settings')
  t.equal(covers.at(-1), false)
  await go('Backup')
  t.equal(times(suggested), 0, 'and once left')

  await go('Show the words')
  words.value = 'short'
  await go('Back up')
  t.equal(await shows('Use at least 12 characters'), true)
  words.value = suggested
  await go('Back up')
  t.equal(await shows('Saved in your downloads: ekho-backup-'), true)
  t.equal(times(suggested), 0)
  await go('Show the words')
  t.equal(times(suggested), 1, 'once, in one place')
  await go('Hide')
  t.equal(times(suggested), 0)
  ui.setTheme('night')
  t.teardown(() => ui.setTheme('auto'))
  await go('Make another')
  await go('Show the words')
  await go('Other words')
  t.notEqual(ui._backup._words.value, suggested)
  await go('The last one you made')
  await go('Show the words')
  t.equal(times(suggested), 1, 'the words of the one made are still there')
  ui.away()
  t.equal(await shows('Saved in your downloads: ekho-backup-'), true, 'back from moving it')
  ui.open('settings')
  await go('Backup')
  t.notOk(
    texts(ui.root).some((line) => line.includes('saved in your')),
    'opened again, it is for making one'
  )
  ui.setTheme('auto')
  t.equal(await shows('Some words open it'), true, 'in another look too')
  await go('Show the words')
  t.ok(texts(ui.root).includes('Back up'))
})

test('backups saved by themselves: a folder, words typed back from paper, and how old the last is', async (t) => {
  const { ui, tap, shows } = withBackups(t)
  const dir = path.join(os.tmpdir(), 'ekho-test-ui-folder-' + Math.random().toString(16).slice(2))
  let now = Date.now()
  let works = true
  const shelf = new Shelf(dir)
  const { create } = shelf
  shelf.create = (name) =>
    works ? create.call(shelf, name) : Promise.reject(new Error('NO_FOLDER'))
  const folder = new BackupFolder({
    shelves: {
      pick: async () => ({ uri: dir, name: 'Backups/ekho', here: true }),
      at: () => shelf,
      release: () => {}
    },
    saved: () => ({ files: { 'state.json': {} }, done: () => {} }),
    save: () => true,
    now: () => now
  })
  ui.backupFolder = folder
  folder.on('update', () => ui.schedule())
  ui.open('backup')
  t.equal(await shows('No backup yet'), true)
  tap('Pick a folder')
  t.equal(await shows('In Backups/ekho'), true)
  t.equal(await shows('Copy this folder to your computer'), true)
  const form = ui._backup.folder
  const words = form._words.value
  t.equal(words.split(' ').length, 8)
  t.equal(form._words.parent, null, 'not shown before they are asked for')
  tap('Show the words')
  t.equal(await shows("can't show them again"), true)
  tap('I wrote them down')
  t.equal(await shows('Type them from your paper'), true)
  form._typed.value = 'something else'
  tap('Turn on')
  t.equal(await shows("The words don't match"), true)
  t.equal(folder.folder, null)
  form._typed.value = words
  tap('Turn on')
  t.equal(await shows('Last backup: just now'), true)
  t.equal(await shows('Save one now'), true)
  t.equal(fs.readdirSync(dir).length, 1)

  tap('Check my words')
  await shows('The words you wrote down')
  form._typed.value = 'not these'
  tap('Check them')
  t.equal(await shows('Wrong words'), true)
  form._typed.value = words
  tap('Check them')
  t.equal(await shows('Those words open them'), true)

  works = false
  now += 8 * 24 * 60 * 60_000
  await folder.check()
  t.equal(await shows("can't save to that folder"), true)
  ui.open('chats')
  t.equal(await shows('No backup for 8 days'), true, 'and over the chats after a week')
  ui.open('settings')
  t.equal(await shows('Last one'), true)

  ui.open('backup')
  tap('New words')
  await shows('Some words open your backups')
  ui.open('settings')
  ui.open('backup')
  t.equal(await shows('Turn off'), true, 'left halfway, it stays as it was')
  tap('Turn off')
  t.equal(await shows('Pick a folder'), true)
})

test('a backup made in settings comes back there', async (t) => {
  const { ui, tap, shows, quits } = withBackups(t)
  const words = 'amber otter pebble lagoon'
  await ui.backups!.make(words)
  ui.open('backup')
  tap('Choose the file')
  t.equal(await shows('This replaces the contacts'), true)
  ui._backup.form._words.value = 'not these words'
  tap('Replace and restore')
  t.equal(await shows('Wrong passphrase, or'), true)
  ui._backup.form._words.value = words
  tap('Replace and restore')
  t.equal(await shows('Close and reopen ekho'), true)
  t.notOk(low(texts(ui.root)).includes('back up'), 'nothing else to do meanwhile')
  tap('Close ekho')
  await new Promise((r) => setTimeout(r, 50))
  t.equal(quits.length, 1)

  ui.setLinking({ ...ui.linking, role: 'linked' })
  ui.open('settings')
  t.notOk(low(texts(ui.root)).includes('backup'), 'a linked device has none of its own')
})

test('a backup is offered on the first page of the first run', async (t) => {
  const { ui, tap, shows, covers } = withBackups(t, { onboarded: false })
  await ui.backups!.make('amber otter pebble lagoon')
  ui.render()
  tap('Restore a backup')
  t.equal(await shows('Choose the file'), true)
  t.equal(ui.goBack(), true)
  t.equal(ui.onboarding.step, 'welcome')
  tap('Restore a backup')
  await shows('Choose the file')
  tap('Choose the file')
  t.equal(await shows('Remove ekho from the old one first'), true)
  t.equal(covers.at(-1), true)
  t.notOk(
    texts(ui.root).some((line) => line.includes('this replaces')),
    'there is nothing yet'
  )
  ui.onboarding._restore._words.value = 'Amber otter  pebble lagoon'
  tap('Restore')
  t.equal(await shows('Close and reopen ekho'), true)
  t.equal(ui.goBack(), true)
  t.equal(ui.backups!.restoring, 'none', 'left, it never takes over unsaid')
})

const NAS = { key: '7'.repeat(64), inbox: 'https://ntfy.example.org/upnas', name: 'nas' }

// Where a machine stands, set by hand.
class FakeMachines extends EventEmitter {
  here = true
  now = 'on'
  installed = [
    { id: 'ntfy', name: 'ntfy' },
    { id: 'sunup', name: 'Sunup' }
  ]
  used: string[] = []
  carrier = { publicKey: '8'.repeat(64) }

  status() {
    return this.now
  }

  apps() {
    return this.installed
  }

  app() {
    return this.installed[0]?.id ?? null
  }

  reason() {
    return 'NETWORK'
  }

  async use(id: string) {
    this.used.push(id)
  }
}

function withMachines(t: any, own = {}) {
  const messenger = new Messenger()
  const ui = new Ui(messenger, actions(own), { compact: true })
  const window = new Window(380, 800)
  window.content(ui.root)
  window.show()
  t.teardown(() => window.hide())
  const machines = new FakeMachines()
  ui.setMachines(machines as never)
  return { messenger, ui, machines }
}

test('a machine is added from its link, only once you say yes', async (t) => {
  const { messenger, ui } = withMachines(t)
  ui.open('settings')
  const row = pressable(ui.root, 'Machines')!
  row.emit('pointerdown', { x: 10, y: 10 })
  row.emit('pointerup', { x: 10, y: 10 })
  await new Promise((r) => setTimeout(r, 50))
  t.equal(ui.page, 'machines', 'the tap opened it')

  const screen = ui._machines
  screen._link.value = 'https://example.org'
  screen._link.emit('submit')
  t.ok(texts(ui.root).some((s) => s.includes("isn't a machine link")))

  screen._link.value = invite(NAS)
  screen._link.emit('submit')
  const shown = texts(ui.root)
  t.ok(shown.includes('nas'))
  t.ok(shown.includes('ntfy.example.org'), 'the server it is reached through')
  t.ok(shown.includes(shortNpub(NAS.key)), 'its key, to compare')
  t.ok(shown.includes(shortNpub('8'.repeat(64))), 'and yours')
  t.equal(messenger.contacts.byMachine(NAS.key), null, 'nothing yet')

  ui.back()
  ui.adding = null
  ui.addMachine(NAS)
  screen._add()
  const contact = messenger.contacts.byMachine(NAS.key)!
  t.ok(contact.saved)
  t.equal(ui.page, 'contact')
  t.equal(ui.selected, contact)
  ui.back()
  t.equal(ui.page, 'chats', 'never back to the question')
})

test('adding a machine goes back to what was shared, still waiting for a chat', async (t) => {
  const { messenger, ui } = withMachines(t)
  ui.receive({ text: 'look at this', cut: false, files: [], left: 0 })
  ui.addMachine(NAS)
  await pressOn(ui, 'Add')
  t.ok(messenger.contacts.byMachine(NAS.key)!.saved)
  t.equal(ui.page, 'share')
  t.ok(ui.incoming !== null)
})

test("a machine's info says how it stands, and what to do", (t) => {
  const opened: string[] = []
  const { messenger, ui, machines } = withMachines(t, {
    openUrl: (url: string) => opened.push(url)
  })
  const contact = messenger.addMachine(NAS)
  ui.showInfo(contact)
  const says = (words: string) => texts(ui.root).some((s) => low(s).includes(low(words)))
  const now = (state: string) => {
    machines.now = state
    ui.render()
  }

  t.ok(says('even when ekho is closed'))
  t.notOk(says('✓'))
  t.notOk(says("doesn't need this app"), 'none of what is for people')
  t.notOk(says('same person as'))
  t.notOk(says('straight to each other'))
  t.ok(says(shortNpub('8'.repeat(64))), 'it may still ask about your key')
  now('told')
  t.ok(says('then say yes'))
  now('telling')
  t.ok(says(shortNpub('8'.repeat(64))), 'your key, which it asks about')
  now('choose')
  t.ok(says('Sunup'))
  now('refused')
  t.ok(says('is offline'))
  now('broken')
  t.ok(says('Something went wrong'))
  now('starting')
  now('elsewhere')
  ui.linking.role = 'linked'
  ui.render()
  t.ok(says('through your phone'), "linked, it's the phone's")
  t.notOk(says('link this device'))
  ui.linking.role = 'alone'
  machines.installed = []
  now('app')
  t.ok(says('Install a push app'))
  t.ok(says('Find a push app'))
  now('refused')
  now('broken')
})

test("a machine's pictures are turned on by picking a relay for them, yours first", async (t) => {
  const { messenger, ui } = withMachines(t)
  const own = 'wss://home.example.org'
  ui.setup.nostr = true
  ui.setup.relays = ['wss://nos.lol', own]
  const pi = { key: '8'.repeat(64), relays: ['wss://pi.example.org'], name: 'pi' }
  const contact = messenger.addMachine(pi)
  ui.showInfo(contact)
  const shown = () => texts(ui._contact.root)
  t.ok(shown().includes('Pictures'))
  t.notOk(shown().includes('home.example.org'), 'nothing to pick until you want them')
  await pressOn(ui, 'Pictures')
  const hosts = shown().filter((s) => /^(nos|home|pi)\./.test(s))
  t.deepStrictEqual(hosts.slice(-3), ['home.example.org', 'pi.example.org', 'nos.lol · public'])
  t.equal(contact.pictures, null)
  await pressOn(ui, 'home.example.org')
  t.equal(contact.pictures, own)
  t.ok(shown().some((s) => s.includes('hrough home.example.org')))
  await pressOn(ui, 'Pictures')
  t.equal(contact.pictures, null, 'and off with a tap')

  ui.showInfo(messenger.addMachine(NAS))
  t.notOk(shown().includes('Pictures'), 'only on Nostr')
})

async function tapped(node: any) {
  node.emit('pointerdown', { x: 10, y: 10 })
  node.emit('pointerup', { x: 10, y: 10 })
  await new Promise((r) => setTimeout(r, 50))
}

test('a name typed is kept when you leave without done, and nothing is left open', (t) => {
  const messenger = new Messenger()
  const ui = new Ui(messenger, actions(), { compact: true })
  const lena = messenger.contacts.add({ node: '!a7c3e91f', name: 'Lena' })
  ui.showInfo(lena)
  ui._contact._edit()
  ui._contact._alias.value = 'Boss'
  ui.back()
  ui.render()
  t.equal(lena.alias, 'Boss')
  ui.showInfo(lena)
  ui.render()
  t.ok(texts(ui._contact.root).includes('Edit'))
  t.notOk(low(texts(ui._contact.root)).includes('done'))
})

test('a name that came with joining two people is kept', (t) => {
  const messenger = new Messenger()
  const ui = new Ui(messenger, actions(), { compact: true })
  const lena = messenger.contacts.add({ node: '!a7c3e91f', name: 'Lena' })
  const other = messenger.contacts.add({ nick: 'lena', name: 'lena' })
  messenger.rename(other, 'Boss')
  ui.showInfo(lena)
  ui._contact._edit()
  messenger.join(lena, other)
  ui.render()
  t.equal(ui._contact._alias.value, 'Boss')
  ui._contact._edit()
  t.equal(lena.alias, 'Boss')
})

test('a name being typed is kept when they are joined into someone else', (t) => {
  const messenger = new Messenger()
  const ui = new Ui(messenger, actions(), { compact: true })
  const lena = messenger.contacts.add({ node: '!a7c3e91f', name: 'Lena' })
  const other = messenger.contacts.add({ nick: 'lena', name: 'lena' })
  ui.showInfo(other)
  ui._contact._edit()
  ui._contact._alias.value = 'Boss'
  messenger.join(lena, other)
  ui.render()
  ui.back()
  ui.render()
  t.equal(lena.alias, 'Boss')
})

test('beside a chat, a name typed is kept when another chat is opened', (t) => {
  const messenger = new Messenger()
  const ui = new Ui(messenger, actions(), { compact: false })
  const lena = messenger.contacts.add({ node: '!a7c3e91f', name: 'Lena' })
  const ivo = messenger.contacts.add({ nick: 'ivo', name: 'ivo' })
  ui.info = true
  ui.select(lena)
  ui.render()
  ui._side._edit()
  ui._side._alias.value = 'Boss'
  ui.select(ivo)
  ui.render()
  t.equal(lena.alias, 'Boss')
  t.equal(ivo.alias, null)
})

test('a machine is renamed for good, with no alias beside another name', async (t) => {
  const { messenger, ui } = withMachines(t)
  const contact = messenger.addMachine(NAS)
  ui.showInfo(contact)
  await tapped(pressable(ui.root, 'Edit')!)
  t.equal(ui._contact._alias.value, NAS.name, 'starting from the name it has')
  t.notOk(texts(ui.root).some((s: string) => low(s).includes('alias')))
  ui._contact._alias.value = ' the box '
  ui._contact._alias.emit('submit')
  t.equal(contact.name, 'the box')
  t.equal(contact.alias, null)
  t.notOk(texts(ui.root).includes(NAS.name), 'the old name is gone')

  await tapped(pressable(ui.root, 'Edit')!)
  ui._contact._alias.value = ''
  ui._contact._alias.emit('submit')
  t.equal(contact.name, 'the box', 'never left without one')
})

test('what on a machine a message is from shows over it, not in it', (t) => {
  const { messenger, ui } = withMachines(t)
  const contact = messenger.addMachine(NAS)
  const came = { via: 'ntfy-private', from: NAS.key, id: 'a' }
  messenger._onmachine({ ...came, text: 'build: all pass', source: 'build' } as never)
  messenger._onmachine({ ...came, id: 'b', text: 'note: no source' } as never)
  ui.open('chats')
  ui.select(contact)
  const shown = texts(ui.root)
  t.ok(shown.includes('build'))
  t.ok(shown.includes('all pass'))
  t.notOk(low(shown).includes('build: all pass'), 'said once')
  t.ok(shown.includes('note: no source'), 'words that only look like one stay')
  const asked = { source: 'backup', choices: ['yes', 'no'] }
  const text = 'backup: Again?\n\nAnswer: yes / no'
  messenger._onmachine({ ...came, id: 'c', text, ...asked } as never)
  ui.render()
  t.ok(texts(ui.root).includes('Again?'), 'beside its answers too')
  const [first] = messenger.thread(contact)
  t.ok(messenger.replyTo(first).includes('nas: all pass'), 'quoted by its words')
  t.equal(first.text, 'build: all pass', 'whole for lists and notifications')
})

test("a machine's conversation is private, and says how it goes", (t) => {
  const { messenger, ui } = withMachines(t)
  const contact = messenger.addMachine(NAS)
  ui.select(contact)
  t.ok(texts(ui.root).some((line) => line.startsWith('Only you and nas can read it.')))
  t.notOk(low(texts(ui.root)).includes('not private'))
  t.notOk(low(texts(ui.root)).includes('online'), 'which nothing says')
  t.notOk(low(texts(ui.root)).includes('offline'), 'nor this')
  messenger.send(contact, 'hello')
  ui.render()
  const [msg] = messenger.thread(contact)
  t.equal(msg.state, 'failed', 'with nothing to send it')
  t.ok(texts(ui.root).includes('Failed · tap to retry'), 'IRC is no way to a machine')
})

// A machine whose questions reach ekho, and what's sent back to it.
function asking(messenger: Messenger) {
  const contact = messenger.addMachine(NAS)
  const outs: any[] = []
  const carrier = Object.assign(new EventEmitter(), {
    name: 'ntfy-private',
    state: 'on',
    caps: { data: true, private: true, text: 2282 },
    live: () => true,
    reaches: () => 'now',
    peers: () => [],
    send: (_: any, out: any) => {
      outs.push(out)
      return { id: 1, via: 'ntfy-private', state: 'sent', reason: null, address: NAS.key, next: [] }
    }
  })
  messenger.setMachines(carrier as never)
  const ask = (id: string, text: string, choices: string[]) => {
    carrier.emit('message', {
      via: 'ntfy-private',
      from: NAS.key,
      id,
      text: text + '\n\nAnswer: ' + choices.join(' / '),
      choices
    })
  }
  return { contact, outs, ask }
}

function tapTwice(node: any): void {
  for (let i = 0; i < 2; i++) {
    node.emit('pointerdown', { x: 2, y: 2 })
    node.emit('pointerup', { x: 2, y: 2 })
  }
}

test("a machine's question shows its answers as buttons, until one is given", async (t) => {
  const { messenger, ui } = withMachines(t)
  const { contact, outs, ask } = asking(messenger)
  ask('a'.repeat(64), 'restart tonight?', ['yes', 'no'])
  ui.select(contact)
  const says = (words: string) => low(texts(ui.root)).includes(low(words))
  t.ok(says('restart tonight?'), 'the answers are not written out too')
  t.ok(says('yes') && says('no'))

  tapTwice(pressable(ui.root, 'yes'))
  await new Promise((r) => setTimeout(r, 50))
  ui.render()
  t.deepStrictEqual(outs, [{ text: 'yes', answering: 'a'.repeat(64) }], 'once')
  t.notOk(says('no'), 'nothing left to tap')
  t.ok(says('↩\uFE0E nas: restart tonight?'), 'and what was answered')
})

test('buttons on the screen still work once a linked device has every message anew', async (t) => {
  const { messenger, ui } = withMachines(t)
  const { contact, outs, ask } = asking(messenger)
  // Before there were buttons, and about something else.
  messenger.send(contact, 'yes')
  ask('b'.repeat(64), 'restart tonight?', ['yes', 'no', 'later'])
  ui.select(contact)
  messenger.adopt(JSON.parse(JSON.stringify(messenger.toJSON())))
  ui.render()
  await pressOn(ui, 'no')
  t.deepStrictEqual(outs.at(-1), { text: 'no', answering: 'b'.repeat(64) })
  t.notOk(low(texts(ui.root)).includes('later'), 'and they go')
})

test("a machine's question in Bulgarian lists its answers once, on its buttons", (t) => {
  const messenger = new Messenger()
  const known = new Map([['Да рестартирам ли?', 'Should I restart?']])
  const translator = Object.assign(new EventEmitter(), {
    state: 'on',
    progress: 1,
    error: null,
    want() {},
    pending: () => false,
    translation: (text: string) => known.get(text) ?? null
  })
  const ui = new Ui(messenger, actions(), { compact: true, translator: translator as never })
  const window = new Window(380, 800)
  window.content(ui.root)
  window.show()
  t.teardown(() => window.hide())
  ui.setMachines(new FakeMachines() as never)
  const { contact, ask } = asking(messenger)
  ask('c'.repeat(64), 'Да рестартирам ли?', ['да', 'не'])
  ui.select(contact)
  const shown = texts(ui.root)
  t.ok(shown.includes('Should I restart?'))
  t.ok(shown.includes('да') && shown.includes('не'), 'as they go back')
})

test('a link for a machine you have says where your answers would go', (t) => {
  const { messenger, ui } = withMachines(t)
  messenger.addMachine(NAS)
  const says = (words: string) => texts(ui.root).some((s) => low(s).includes(low(words)))
  ui.addMachine(NAS)
  t.notOk(says('your messages will go to'))
  ui.goBack()
  t.equal(ui.adding, null, 'not asked again later')
  ui.addMachine({ ...NAS, inbox: 'https://elsewhere.example.org/x' })
  t.ok(says('your messages will go to'))
  t.ok(says('elsewhere.example.org/x'))
})

test('a machine on relays is added from its link the same way, and says how it stands', async (t) => {
  const on: boolean[] = []
  const { messenger, ui, machines } = withMachines(t, { setNostr: (yes: boolean) => on.push(yes) })
  const says = (words: string) => texts(ui.root).some((s) => low(s).includes(low(words)))
  const { key, name } = NAS
  const relays = ['wss://one.example.org', 'wss://two.example.org']
  // No push app needed, nor a phone.
  machines.here = false
  messenger.nostr = new FakeNostr() as never
  messenger.addMachine(NAS)
  ui.setup.nostr = false
  ui.open('machines')
  ui._machines._link.value = invite({ key, relays, name })
  ui._machines._link.emit('submit')
  t.ok(says('one.example.org'))
  t.ok(says('two.example.org'))
  t.ok(says('Your messages will go to'), 'it was on ntfy')
  t.ok(says('turns Nostr on'))
  ui._machines._add()
  t.deepStrictEqual(on, [true])
  const contact = messenger.contacts.byMachine(key)!
  t.deepStrictEqual(contact.machine, { key, relays })
  t.equal(ui.selected, contact)
  t.ok(says('one.example.org, two.example.org'), 'its info names them')

  machines.now = 'away'
  ui.render()
  t.ok(says('None of its relays is connected'))
  machines.now = 'on'
  ui.render()
  t.ok(says('its messages wait'), 'nothing here brings it while closed')
  machines.now = 'telling'
  ui.render()
  t.notOk(says('ntfy server'))
  machines.now = 'off'
  ui.render()
  await pressOn(ui, 'Turn on Nostr')
  t.deepStrictEqual(on, [true, true])

  // The same relays in another order go to the same place.
  ui.addMachine({ key, relays: [...relays].reverse(), name })
  t.notOk(says('your messages will go to'))
  ui.goBack()
  // One on ntfy still needs a phone.
  ui.addMachine(NAS)
  t.ok(says('ntfy message a phone'))
})

test('a relay used for a machine alone goes with the machine', (t) => {
  const nostr = Object.assign(new FakeNostr(), { publicKey: '8'.repeat(64) })
  const messenger = new Messenger({ nostr: nostr as never })
  const ui = new Ui(messenger, actions(), { compact: true })
  messenger.addMachine({ key: NAS.key, relays: ['wss://one.example.org'], name: 'nas' })
  ui.setup.nostr = true
  ui.setup.relays = []
  ui.open('nostr')
  t.ok(texts(ui.root).includes('Only for messages with nas'))
  t.notOk(low(texts(ui.root)).includes('remove'))
})

test('a link opened during the first run waits for its end', (t) => {
  const { ui } = withMachines(t)
  ui.onboarded = false
  ui.page = 'onboarding'
  ui.addMachine(NAS)
  t.equal(ui.page, 'onboarding')
  t.notOk(ui.onboarded)
  ui.finishOnboarding()
  t.equal(ui.page, 'machines')
  ui.goBack()
  t.equal(ui.page, 'chats')
})

test('a channel’s details choose what notifies you; an ntfy topic’s, all or nothing', async (t) => {
  const alerts = 'https://ntfy.example.org/alerts'
  const messenger = new Messenger({
    ircChannels: ['#sofia'],
    ntfy: new FakeNtfy() as never,
    topics: [alerts]
  })
  const ui = new Ui(messenger, actions(), { compact: true })
  const window = new Window(380, 800)
  window.content(ui.root)
  window.show()
  t.teardown(() => window.hide())
  const sofia = messenger.contacts.get('#sofia')!

  ui.select(sofia)
  ui.open('contact')
  ui.render()
  const chosen = (node: any): string[] => [
    ...(node.chosen === true ? texts(node) : []),
    ...(node.children ?? []).flatMap(chosen)
  ]
  t.ok(chosen(ui._contact.root).includes('Only my name'), 'as it starts')
  const all = pressable(ui.root, 'Every message')!
  all.emit('pointerdown', { x: 5, y: 5 })
  all.emit('pointerup', { x: 5, y: 5 })
  await new Promise((r) => setTimeout(r, 50))
  t.equal(messenger.notifies(sofia), 'all')
  t.ok(chosen(ui._contact.root).includes('Every message'), 'and says so')

  ui.select(messenger.contacts.get(alerts)!)
  ui.open('contact')
  ui.render()
  const shown = texts(ui.root)
  t.ok(shown.includes('Every message') && shown.includes('Nothing'))
  t.notOk(low(shown).includes('only my name'), 'nothing on a topic names you')

  ui.select(messenger.addContact({ nicks: ['lena'], saved: true }))
  ui.open('contact')
  ui.render()
  t.notOk(low(texts(ui.root)).includes('notify me about'), 'not for one person')
})

test('a name in a place opens who they are, to join with someone you know', async (t) => {
  const geo = new FakeGeo()
  const messenger = new Messenger({ geo: geo as never, places: ['sx2ty'] })
  const ui = new Ui(messenger, actions(), { compact: true, setup: fresh() })
  const window = new Window(380, 800)
  window.content(ui.root)
  window.show()
  t.teardown(() => window.hide())
  const tap = (label: string) => {
    const screen = ui.page === 'contact' ? ui._contact.root : ui._thread.root
    const node = pressable(screen, label)!
    node.emit('pointerdown', { x: 5, y: 5 })
    node.emit('pointerup', { x: 5, y: 5 })
  }
  const line = (name: string) => texts(ui._thread.root).includes(name)

  const place = messenger.contacts.get('geo:sx2ty')!
  geo.say('sx2ty', 'b'.repeat(60) + 'cc3e', 'hello', 'kuku')
  ui.presence.names('#town', ['georgi'])
  ui.select(place)
  tap('kuku#cc3e')
  await until(() => ui.page === 'contact')
  t.equal(ui.page, 'contact')
  let shown = texts(ui.root)
  t.ok(shown.includes('On Bitchat'))
  t.notOk(low(shown).includes('message'), 'nothing to write to them alone')
  t.ok(shown.includes('Open #sx2ty'))

  // Never opened, so no contact of theirs yet: found all the same.
  ui._contact._same.value = 'geor'
  ui._contact._match()
  tap('georgi')
  await until(() => texts(ui._contact.root).includes('Not them'))
  shown = texts(ui.root)
  t.ok(shown.includes('Message'), 'their nick is a way to them')
  t.ok(shown.includes('Not them'))

  ui.goBack()
  await until(() => line('georgi'))
  t.equal(ui.page, 'thread')
  t.ok(texts(ui._thread.root).includes('georgi'), 'their line shows the new name')
  t.notOk(low(texts(ui._thread.root)).includes('kuku#cc3e'))

  ui.showInfo(place)
  t.ok(texts(ui.root).some((v) => v.includes('Wrote here · 1')))
  tap('georgi')
  await until(() => ui.selected !== place)
  ui.goBack()
  t.equal(ui.selected, place, 'back to the list they were picked from')
  tap('georgi')
  await until(() => ui.selected !== place)
  t.equal(ui.selected?.name, 'georgi')
  tap('Not them')
  await until(() => messenger.contacts.byGeo('b'.repeat(60) + 'cc3e') === null)
  t.equal(messenger.contacts.byGeo('b'.repeat(60) + 'cc3e'), null)
  ui.select(place)
  await until(() => line('kuku#cc3e'))
  t.ok(texts(ui._thread.root).includes('kuku#cc3e'), 'a stranger again')
})

test('someone saved from a place opens who they are, from the search on chats', (t) => {
  const geo = new FakeGeo()
  const messenger = new Messenger({ geo: geo as never, places: ['sx2ty'] })
  const ui = new Ui(messenger, actions(), { compact: true, setup: fresh() })
  const window = new Window(380, 800)
  window.content(ui.root)
  window.show()
  t.teardown(() => window.hide())
  geo.say('sx2ty', 'b'.repeat(60) + 'cc3e', 'hello', 'kuku')
  const kuku = messenger.placePerson(messenger.wrote()[0].msg)
  ui.open('chats')
  t.notOk(low(texts(ui.root)).includes('kuku#cc3e'), 'no empty row in chats for a look at someone')
  messenger.save(kuku, true)
  ui.pick(kuku)
  t.equal(ui.page, 'contact', 'not an empty chat that sends nowhere')
  t.ok(ui.goBack())
  t.equal(ui.page, 'chats')
})

// Radios as Meshtastic's contact links carry them.
const POCKET = {
  id: '!0badcafe',
  longName: 'Ana Pocket',
  shortName: 'ANA',
  key: '1'.repeat(64),
  hardware: 9,
  role: 0,
  licensed: false,
  takes: true
}
const GATEWAY = { ...POCKET, id: '!a1b2c3d4', longName: 'Hill Gateway', takes: false }

// A radio that keeps what it's given, as lib/sync.ts has it.
class KeepingRadio extends FakeRadio {
  users = new Map<string, typeof POCKET>()
  given = new Map<string, string | null>()
  give(user: typeof POCKET) {
    this.given.set(user.id, user.key)
  }
}

function withLinks(t: any, now = Date.now) {
  const opened: string[] = []
  const messenger = new Messenger({ ircChannels: ['#hills'], now })
  const ui = new Ui(messenger, actions({ openUrl: (url: string) => opened.push(url) }), {
    compact: true
  })
  const window = new Window(380, 800)
  window.content(ui.root)
  window.show()
  t.teardown(() => window.hide())
  const stream = new FakeStream()
  messenger.setIrc(new Irc(stream as never, { nick: 'dom' }))
  stream.serve(':irc.example.net 001 dom :Welcome\r\n')
  const has = (part: string) => {
    ui.render()
    return texts(ui.root).some((s) => s.toLowerCase().includes(part.toLowerCase()))
  }
  const tap = async (label: string) => {
    ui.render()
    const node = pressable(ui.root, label)
    if (node === null) return t.fail('Nothing to tap says ' + label)
    node.emit('pointerdown', { x: 5, y: 5 })
    node.emit('pointerup', { x: 5, y: 5 })
    await new Promise((r) => setTimeout(r, 50))
  }
  return { messenger, ui, stream, opened, has, tap }
}

test("a radio's link opens here: whose it is, added to who sent it only on a tap", async (t) => {
  const { messenger, ui, stream, opened, has, tap } = withLinks(t)
  stream.serve(':ana!u@host PRIVMSG dom :' + contactLink(POCKET) + '\r\n')
  const ana = messenger.contacts.byNick('ana')!
  ui.select(ana)
  t.notOk(has('show link'), 'it opens no page, so nothing is held back')
  await tap('Ana Pocket')
  t.equal(ui.page, 'node')
  t.deepStrictEqual(opened, [], 'not in the browser')
  t.ok(has('!0badcafe'))
  t.ok(has('1111…1111'), 'its key, to compare')
  t.deepStrictEqual(ana.nodes, [], 'nothing by itself')

  await tap('Add to ana')
  t.deepStrictEqual(ana.nodes, ['!0badcafe'])
  t.equal(ana.verified, null)
  t.ok(has('This is how ekho reaches ana.'))
  t.notOk(has('add to ana'))
  ui.back()
  t.equal(ui.page, 'thread', 'back to the chat')
})

test("a radio's link as someone new, or joining two, said first", async (t) => {
  const { messenger, ui, has, tap } = withLinks(t)
  ui.openLink(contactLink(POCKET))
  await tap('Add as someone new')
  const pocket = messenger.contacts.byNode('!0badcafe')!
  t.ok(pocket.saved)
  t.equal(displayName(pocket), 'Ana Pocket')

  // Only heard by the radio: nobody you know.
  messenger.save(pocket, false)
  const ana = messenger.addContact({ nicks: ['ana'] })
  ui.openLink(contactLink(POCKET), ana)
  t.ok(has('this joins ana and Ana Pocket into one person'))
  t.notOk(has('add as someone new'))
  await tap('Add to ana')
  t.equal(messenger.contacts.get(pocket.id), null)
  t.deepStrictEqual(ana.nodes, ['!0badcafe'])
})

test('a radio of someone you know is never added to whoever sends its link, or has a nick for it', async (t) => {
  const { messenger, ui, stream, has, tap } = withLinks(t)
  const boris = messenger.addContact({ name: 'Boris', nodes: [POCKET.id] })
  messenger.met(boris, { ble: 'bb'.repeat(32) })
  stream.serve(':mallory!u@host PRIVMSG dom :' + contactLink(POCKET) + '\r\n')
  const mallory = messenger.contacts.byNick('mallory')!
  ui.select(mallory)
  await tap('Ana Pocket')
  t.ok(has('Boris, who you met in person, already has this radio.'))
  t.notOk(has('add to'))
  t.notOk(has('add as someone new'))

  // The same by a nick a bridge says is that radio.
  const nick = messenger.addContact({ nicks: ['Ana_Pocket|mt'] })
  ui.showInfo(nick)
  ui.render()
  stream.serve(
    ':s 311 dom Ana_Pocket|mt X 0badcafe.meshtastic.mesh * :Ana Pocket (!0badcafe, client)\r\n'
  )
  stream.serve(':s 318 dom Ana_Pocket|mt :End of /WHOIS list.\r\n')
  t.ok(has('Boris, who you met in person, already has that radio.'))
  t.notOk(has('add radio'))

  t.equal(messenger.contacts.get(boris.id), boris)
  t.equal(mallory.verified, null)
  t.equal(nick.verified, null)

  // Only saved, never met: still someone you know.
  const lena = messenger.addContact({ name: 'Lena', nodes: ['!00000abc'] })
  messenger.save(lena, true)
  ui.openLink(contactLink({ ...POCKET, id: '!00000abc' }), mallory)
  t.ok(has('Lena, in your contacts, already has this radio.'))
  t.notOk(has('add to'))
})

test("a radio's link says when anyone could have sent it, and what adding it changes", async (t) => {
  const { messenger, ui, stream, has, tap } = withLinks(t)
  const key = 'cc'.repeat(32)
  const ana = messenger.addContact({ name: 'Ana', nicks: ['ana'], nostr: [key] })
  messenger.save(ana, true)
  messenger.met(ana, { nostr: key })
  stream.serve(':ana!u@host PRIVMSG dom :' + contactLink(POCKET) + '\r\n')
  ui.select(ana)
  await tap('Ana Pocket')
  t.ok(has('Sent as Ana'))
  t.ok(
    has(
      'Messages to Ana then go by radio when others are in range, unless your phones are connected'
    )
  )
  const filled = (label: string) => pressable(ui.root, label)!.style.backgroundColor
  t.notEqual(filled('Add to Ana'), theme.current.paper[1], 'not the main button')

  // What it says of the way it goes is so, with only someone else heard.
  const radio = new KeepingRadio()
  Object.assign(radio, { nodes: new Map([[0x0badcafe, { user: { id: POCKET.id } }]]) })
  messenger.setRadio(radio as never)
  radio.emit('position', { from: '!00000fed' })
  t.notEqual(messenger.routeFor(ana), 'lora')
  await tap('Add to Ana')
  t.equal(messenger.routeFor(ana), 'lora')
})

test("a radio's link signed by a key they hold is from them, met or not", async (t) => {
  const { messenger, ui, has, tap } = withLinks(t)
  const key = 'cc'.repeat(32)
  const nostr = new FakeNostr()
  messenger.addPaths({ nostr: nostr as never })
  const lena = messenger.addContact({ name: 'Lena', nostr: [key] })
  messenger.save(lena, true)
  nostr.emit('message', {
    via: 'nostr',
    from: key,
    text: contactLink(POCKET),
    proof: { kind: 'key', key }
  })
  ui.select(lena)
  await tap('Ana Pocket')
  t.notOk(has('sent as'))
  t.equal(pressable(ui.root, 'Add to Lena')!.style.backgroundColor, theme.current.paper[1])
})

test("a link a bridge's radio repeats is never added to the bridge", (t) => {
  const { messenger, ui, has } = withLinks(t)
  const bridge = messenger.addContact({ name: 'irc', nodes: ['!00000def'] })
  ui.openLink(contactLink(POCKET), bridge)
  t.notOk(has('add to irc'))
  t.ok(has('add as someone new'))

  // Nor is the bridge added to whoever sends its link.
  const mallory = messenger.addContact({ nicks: ['mallory'] })
  ui.openLink(contactLink({ ...POCKET, id: '!00000def' }), mallory)
  t.ok(has('is a gateway to irc'))
  t.notOk(has('add to'))
  t.equal(messenger.addRadio(mallory, '!00000def'), false)
})

test('a gateway, or your own radio, is never offered as someone to write to', (t) => {
  const { messenger, ui, has } = withLinks(t)
  const radio = new KeepingRadio()
  messenger.setRadio(radio as never)
  const ana = messenger.addContact({ nicks: ['ana'] })
  ui.openLink(contactLink(GATEWAY), ana)
  t.ok(has("doesn't take messages"))
  t.notOk(has('add to'))
  t.notOk(has('add as'))
  t.notOk(has('give my radio'))

  // The link doesn't say, but your radio knows.
  radio.users.set(POCKET.id, { ...POCKET, takes: false })
  ui.openLink(contactLink(POCKET), ana)
  t.ok(has("doesn't take messages"))

  ui.presence.self.node = radio.id
  ui.openLink(contactLink({ ...POCKET, id: radio.id }), ana)
  t.ok(has('This is your own radio.'))
  t.notOk(has('add to'))
})

test("your radio gets the link's key on a tap, and another key is never replaced quietly", async (t) => {
  const { messenger, ui, has, tap } = withLinks(t)
  ui.openLink(contactLink(POCKET))
  t.ok(has('Connect your radio to give it this key.'))

  const radio = new KeepingRadio()
  messenger.setRadio(radio as never)
  t.equal(radio.given.size, 0)
  await tap('Give my radio its key')
  t.equal(radio.given.get(POCKET.id), POCKET.key)
  t.ok(has('Sent to your radio.'))
  t.notOk(has('give my radio'))

  ui.openLink(contactLink({ ...POCKET, key: '3'.repeat(64) }))
  t.ok(has('a different key for this radio: 1111…1111'), 'the one just given counts')
  t.notOk(has('give my radio its key'))
  ui.openLink(contactLink(POCKET))

  radio.given.clear()
  radio.users.set(POCKET.id, { ...POCKET, key: '2'.repeat(64) })
  t.ok(has('a different key for this radio: 2222…2222'))
  t.notOk(has('give my radio its key'))
  await tap("Replace my radio's key")
  t.equal(radio.given.get(POCKET.id), POCKET.key)

  ui.openLink(contactLink({ ...POCKET, key: '2'.repeat(64) }))
  t.ok(has('a different key for this radio: 1111…1111'), 'the replaced one is gone')
  ui.openLink(contactLink(POCKET))

  radio.given.clear()
  radio.users.set(POCKET.id, POCKET)
  t.ok(has('Your radio has this key.'))
})

test("the radio behind someone's nick is one tap away, once irc says which it is", async (t) => {
  const { messenger, ui, stream, has, tap } = withLinks(t)
  const ana = messenger.addContact({ nicks: ['ana', 'Ana_Pocket|mt', 'Hill|mt'] })
  ui.showInfo(ana)
  ui.render()
  t.deepStrictEqual(
    stream.lines.filter((l) => l.startsWith('WHOIS')),
    ['WHOIS Ana_Pocket|mt', 'WHOIS Hill|mt'],
    'asked once each, and only of a nick a bridge made'
  )
  t.notOk(has('add radio'))
  const answer = (nick: string, id: string, realname: string) => {
    stream.serve(':s 311 dom ' + nick + ' X ' + id + '.meshtastic.mesh * :' + realname + '\r\n')
    stream.serve(':s 318 dom ' + nick + ' :End of /WHOIS list.\r\n')
  }
  answer('Ana_Pocket|mt', '0badcafe', 'Ana Pocket (!0badcafe, client mute)')
  answer('Hill|mt', 'a1b2c3d4', 'Hill (!a1b2c3d4, router)')
  t.ok(has("Hill|mt is the radio !a1b2c3d4, which doesn't take messages."))
  t.deepStrictEqual(ana.nodes, [])
  await tap('Add radio !0badcafe')
  t.deepStrictEqual(ana.nodes, ['!0badcafe'])
  t.equal(ana.verified, null)
  t.notOk(has('add radio'))
})

test("a radio's link left open is the one you come back to", (t) => {
  const { messenger, ui, has } = withLinks(t)
  const ana = messenger.addContact({ nicks: ['ana'] })
  ui.openLink(contactLink(POCKET), ana)
  ui.showInfo(ana)
  ui.openLink(contactLink(GATEWAY), ana)
  t.ok(has('Hill Gateway'))
  ui.back()
  ui.back()
  t.equal(ui.page, 'node')
  t.ok(has('Ana Pocket'))

  ui.showInfo(ana)
  ui.openLink(contactLink(GATEWAY), ana)
  ui.back()
  ui.select(ana)
  ui.back()
  t.equal(ui.page, 'node')
  t.ok(has('Ana Pocket'), 'by way of the conversation too')
})

test('irc that knew nothing of a nick is asked again a while later', (t) => {
  const time = clock()
  const { messenger, ui, stream } = withLinks(t, time.now)
  const asks = () => stream.lines.filter((l) => l.startsWith('WHOIS')).length
  ui.showInfo(messenger.addContact({ nicks: ['Ana_Pocket|mt'] }))
  stream.serve(':s 401 dom Ana_Pocket|mt :No such nick\r\n')
  stream.serve(':s 318 dom Ana_Pocket|mt :End of /WHOIS list.\r\n')
  ui.render()
  t.equal(asks(), 1, 'not at once')
  time.tick(61_000)
  ui.render()
  t.equal(asks(), 2)
})

test("a radio's link pasted in someone's info or in search opens it", async (t) => {
  const { messenger, ui, has, tap } = withLinks(t)
  const ana = messenger.addContact({ nicks: ['ana'] })
  ui.showInfo(ana)
  ui._contact._link.value = contactLink(POCKET)
  ui._contact._link.emit('submit')
  t.equal(ui.page, 'node')
  t.ok(has('Add to ana'))
  t.deepStrictEqual(ana.nicks, ['ana'], 'never taken for a nick')

  ui.open('chats')
  ui._chats.search(true)
  ui._chats._search.value = contactLink(POCKET)
  await tap('Ana Pocket ›')
  t.equal(ui.page, 'node')
  t.notOk(has('add to ana'))
})

test('your own radio is shared as a code and a link, once it says who it is', async (t) => {
  const { messenger, ui, has, tap } = withLinks(t)
  const drawn: string[] = []
  ui.open('radio')
  t.notOk(has('share your radio'))
  const radio = new KeepingRadio()
  messenger.setRadio(radio as never)
  radio.users.set(radio.id, { ...POCKET, id: radio.id })
  await tap('Share your radio')
  t.ok(has('can add your radio with this link'), 'the link alone where no code can be drawn')
  await tap('Close')
  ui.code = (value: string) => {
    drawn.push(value)
    return { source: '/nowhere/code.bmp', squares: 57 }
  }
  await tap('Share your radio')
  t.ok(has('Scan this in Meshtastic'))
  t.deepStrictEqual(drawn, [contactLink({ ...POCKET, id: radio.id })], 'drawn once')
  await tap('Copy link')
  await tap('Close')
  t.ok(has('Share your radio'))
})

// A radio that keeps channels, as lib/sync.ts has it: each change is said to
// the messenger, as app.ts does.
class ChannelRadio extends FakeRadio {
  channels = new Map<number, { index: number; name: string; psk: Uint8Array; role: number }>()
  messenger: Messenger
  fails: string | null = null

  constructor(messenger: Messenger) {
    super()
    this.messenger = messenger
    this.channels.set(0, { index: 0, name: '', psk: b4a.from([1]), role: 1 })
    this.said()
  }

  said() {
    this.messenger.setRadioChannels([...this.channels.values()].map(radioChannel))
  }

  async addChannel(channel: { name: string; psk: Uint8Array }) {
    if (this.fails !== null) throw new Error(this.fails)
    const index = this.channels.size
    this.channels.set(index, { index, role: 2, ...channel })
    this.said()
    return index
  }

  async dropChannel(index: number) {
    if (this.fails !== null) throw new Error(this.fails)
    this.channels.delete(index)
    this.said()
  }
}

function withChannels(t: any, { mesh = false, compact = true } = {}) {
  const nostr = new FakeNostr()
  const messenger = new Messenger({ mesh, ircChannels: ['#hills'], nostr: nostr as never })
  const shown: string[] = []
  const ui = new Ui(
    messenger,
    actions({
      setMesh: (on: boolean) => {
        ui.setup.mesh = on
        messenger.setMesh(on)
      },
      showRoom: (id: string, on: boolean) => {
        if (on) shown.push(id)
        messenger.showRoom(id, on)
      }
    }),
    { compact, setup: { ...fresh(), lora: true, mesh } }
  )
  const window = new Window(380, 800)
  window.content(ui.root)
  window.show()
  t.teardown(() => window.hide())
  const stream = new FakeStream()
  messenger.setIrc(new Irc(stream as never, { nick: 'sam' }))
  stream.serve(':irc.example.net 001 sam :Welcome\r\n')
  stream.lines.length = 0
  const has = (part: string) => {
    ui.render()
    return texts(ui.root).some((s) => s.toLowerCase().includes(part.toLowerCase()))
  }
  const tap = async (label: string) => {
    ui.render()
    const node = pressable(ui.root, label)
    if (node === null) return t.fail('nothing to tap says ' + label)
    node.emit('pointerdown', { x: 5, y: 5 })
    node.emit('pointerup', { x: 5, y: 5 })
    await new Promise((r) => setTimeout(r, 50))
  }
  const connect = () => {
    const radio = new ChannelRadio(messenger)
    messenger.setRadio(radio as never)
    return radio
  }
  return { nostr, messenger, ui, stream, shown, has, tap, connect }
}

const HIKERS = { name: 'Hikers', psk: b4a.alloc(32, 5) }

test('a private channel made here goes on the radio, then to people by private ways only', async (t) => {
  const { nostr, messenger, ui, stream, has, tap, connect } = withChannels(t)
  const ana = messenger.addContact({ name: 'Ana', nicks: ['ana'], nostr: ['a'.repeat(64)] })
  messenger.save(ana, true)
  const boris = messenger.addContact({ name: 'Boris', nicks: ['boris'] })
  messenger.save(boris, true)
  nostr.relay(true)

  ui.openChannels(null)
  t.ok(has('connect your radio first'))
  t.notOk(has('create'))
  const radio = connect()
  ui._channel._name.value = 'much too long'
  await tap('Create')
  t.ok(has('too long. use a shorter name'))

  radio.fails = 'NO_ANSWER'
  ui._channel._name.value = 'Hikers'
  await tap('Create')
  t.ok(has("your radio didn't answer"))
  radio.fails = null
  await tap('Create')
  const slot = radio.channels.get(1)!
  t.equal(slot.name, 'Hikers')
  t.equal(slot.psk.byteLength, 32)

  t.ok(has('add people'))
  t.ok(has('Ana'))
  t.notOk(has('Boris'), 'IRC is no way to send a key')
  await tap('Ana')
  t.equal(nostr.sends.length, 1)
  t.ok(nostr.sends[0].out.text.includes('https://meshtastic.org/e/?add=true#'))
  t.equal(stream.lines.length, 0)
  t.equal(radio.sent.length, 0)
  t.ok(has('sent'))
  t.equal(pressable(ui._channel.root, 'Ana'), null, 'not twice')

  await tap('Open chat')
  t.equal(ui.page, 'thread')
  t.equal(displayName(ui.selected!), 'Hikers')
  messenger.send(ui.selected!, 'who is up for sunday?')
  t.equal(radio.sent.at(-1)!.opts.channel, 1)
  t.equal(stream.lines.length, 0, 'a private channel never goes to IRC')
})

test('making the first channel shows it alone: the public one stays off', async (t) => {
  const { messenger, ui, tap, connect } = withChannels(t)
  connect()
  ui.openChannels(null)
  ui._channel._name.value = 'Hikers'
  await tap('Create')
  const rooms = messenger.radioRooms().filter((room) => room.shown)
  t.equal(rooms.length, 1)
  t.equal(rooms[0].id, messenger.roomId(1))
})

test('a name your radio already has is refused, whatever its case', async (t) => {
  const { ui, has, tap, connect } = withChannels(t)
  const radio = connect()
  await radio.addChannel(HIKERS)
  ui.openChannels(null)
  ui._channel._name.value = 'hikers'
  await tap('Create')
  t.ok(has('Your radio already has a channel called hikers'))
  t.equal(radio.channels.size, 2)
})

test('a channel sent to you shows as a card, and goes on your radio only on a tap', async (t) => {
  const { nostr, messenger, ui, has, tap, connect } = withChannels(t)
  const key = 'a'.repeat(64)
  const ana = messenger.addContact({ name: 'Ana', nostr: [key] })
  messenger.save(ana, true)
  const proof = { kind: 'key', key }
  nostr.emit('message', { via: 'nostr', from: key, text: inviteTo(HIKERS), proof })
  const radio = connect()
  ui.select(ana)
  t.ok(has('private radio channel'))
  t.notOk(has('https://'), 'its key is not on show')
  await tap('Hikers')
  t.equal(ui.page, 'channel')
  t.ok(has('From Ana'))
  t.ok(has('Private: only people with this link'))
  t.equal(radio.channels.size, 1, 'nothing by itself')

  radio.fails = 'REFUSED'
  await tap('Add to my radio')
  t.ok(has("Couldn't change your radio"))
  radio.fails = null
  await tap('Add to my radio')
  t.deepStrictEqual(radio.channels.get(1)!.psk, HIKERS.psk)
  t.ok(has('On your radio'))
  await tap('Open chat')
  t.equal(displayName(ui.selected!), 'Hikers')
  ui.back()
  t.equal(ui.page, 'channel')
  t.ok(has('Hikers'), 'back to what it was about')
})

test('a link by the name of a channel you have is not offered: its chat would be taken over', async (t) => {
  const { ui, has, connect } = withChannels(t)
  const radio = connect()
  await radio.addChannel(HIKERS)
  const other = { name: 'hikers', psk: b4a.alloc(32, 6) }
  ui.openChannels({ channels: [other], from: null, proven: true })
  t.ok(has('your radio has another channel with this name'))
  t.notOk(has('add to my radio'))
})

test('adding a channel by the name of one you left says your chat goes on there', async (t) => {
  const { messenger, ui, has, connect } = withChannels(t)
  const radio = connect()
  const other = { name: 'hikers', psk: b4a.alloc(32, 6) }
  ui.openChannels({ channels: [other], from: null, proven: true })
  t.notOk(has('your earlier chat'))
  messenger.send(ui.showChannel(await radio.addChannel(HIKERS))!, 'who is up for sunday?')
  await radio.dropChannel(1)
  t.ok(has('Your earlier chat Hikers goes on in this channel'))
  t.ok(has('Add to my radio'))
})

test('an invitation that failed is never offered over IRC, and one on its way says so', async (t) => {
  const { nostr, messenger, ui, has, connect } = withChannels(t)
  const radio = connect()
  const index = await radio.addChannel(HIKERS)
  const ana = messenger.addContact({ name: 'Ana', nicks: ['ana'], nostr: ['a'.repeat(64)] })
  messenger.save(ana, true)
  nostr.relay(true)
  const msg = messenger.sendPrivately(ana, inviteTo(HIKERS))
  msg.state = 'sending'
  const chat = ui.showChannel(index)!
  ui.openChannels({ of: chat.id })
  t.ok(has('Waiting'))
  msg.state = 'failed'
  t.ok(has('Failed · again'))
  ui.select(ana)
  t.ok(has('Failed · tap to retry'))
  t.notOk(has('or use irc'))
  ui._thread._toggle(msg)
  t.ok(has('Retry privately'))
  t.notOk(has('send via irc'))
})

test("a channel's link says when it isn't private, or not proven who sent it", async (t) => {
  const { messenger, ui, stream, has, tap, connect } = withChannels(t)
  connect()
  const key = 'a'.repeat(64)
  const ana = messenger.addContact({ name: 'Ana', nicks: ['ana'], nostr: [key] })
  messenger.save(ana, true)
  messenger.met(ana, { nostr: key })
  const open = { name: 'Open', psk: b4a.from([1]) }
  stream.serve(':ana!u@host PRIVMSG sam :' + inviteTo(open) + '\r\n')
  ui.select(ana)
  await tap('Open')
  t.ok(has('Sent as Ana'))
  t.ok(has('Not private: anyone with a radio nearby can read it.'))
})

test('leaving a channel takes it off the radio, after a second tap', async (t) => {
  const { messenger, ui, has, tap, connect } = withChannels(t)
  const radio = connect()
  const index = await radio.addChannel(HIKERS)
  const chat = ui.showChannel(index)!
  ui.showInfo(chat)
  await tap('Leave Hikers')
  t.equal(radio.channels.size, 2)
  t.ok(has('others may see your name'))
  await tap('Stay')
  t.notOk(has('others may see your name'))

  await tap('Leave Hikers')
  radio.fails = 'NO_ANSWER'
  await tap('Take it off my radio')
  t.ok(has("your radio didn't answer"))
  t.equal(radio.channels.size, 2)
  radio.fails = null
  await tap('Take it off my radio')
  t.equal(radio.channels.size, 1)
  t.equal(roomOf(messenger, chat).reach, 'not on your radio')
  ui.showInfo(chat)
  t.notOk(has('leave Hikers'))
  t.notOk(has('+ add people'))
})

test("the radio's first channel can't be left from here", async (t) => {
  const { messenger, ui, has, connect } = withChannels(t, { mesh: true })
  connect()
  ui.showInfo(messenger.channel!)
  t.notOk(has('leave '))
})

test('a linked device leaves channels to the phone', (t) => {
  const { messenger, ui, has } = withChannels(t)
  messenger.relay = () => {}
  ui.openChannels({ channels: [HIKERS], from: null, proven: true })
  t.ok(has('Do this on your phone'))
  t.notOk(has('add to my radio'))
  ui.open('chats')
  ui._chats.search(true)
  t.notOk(has('+ new private radio channel'))
})

test("a channel's link pasted in the search opens it", async (t) => {
  const { ui, has, tap } = withChannels(t)
  ui.open('chats')
  ui._chats.search(true)
  ui._chats._search.value = channelLink(HIKERS)
  await tap('Hikers ›')
  t.equal(ui.page, 'channel')
  t.ok(has('Hikers'))
})

const HUT = { lat: 46.36, lon: 14.11, about: 0 }

// A chat with Lena over Nostr, private, and a public channel on IRC, with our
// own radio at the hut.
function withPositions(t: any) {
  const made = withLinks(t)
  const { messenger, ui } = made
  const key = 'cc'.repeat(32)
  const nostr = new FakeNostr()
  messenger.addPaths({ nostr: nostr as never })
  const lena = messenger.addContact({ name: 'Lena', nostr: [key] })
  messenger.save(lena, true)
  const says = (text: string) =>
    nostr.emit('message', { via: 'nostr', from: key, text, proof: { kind: 'key', key } })
  ui.where.own = '!0a11ce01'
  ui.where.set('!0a11ce01', { ...HUT, at: Date.now() })
  return { ...made, lena, says }
}

test('a position someone sent is where it is, and a tap shows it on the map', async (t) => {
  const { messenger, ui, has, tap, lena, says } = withPositions(t)
  messenger.towns = new Towns(townList)
  says('📍 https://www.openstreetmap.org/?mlat=46.36904&mlon=14.11360')
  says('meet here: https://maps.google.com/?q=46.36,14.21')
  ui.select(lena)
  t.ok(has('📍 position'))
  t.ok(has('1 km away'))
  t.notOk(has('openstreetmap'), 'no link to read')
  t.notOk(low(texts(ui.root)).includes('📍'), 'nor a pin left behind')
  t.ok(has('meet here') && has('📍 rough area'), 'beside words, a card')

  await tap('📍 Position')
  t.equal(ui.page, 'map')
  t.ok(has('sent by Lena'))
  t.ok(texts(ui._map._panel)[0] !== '', 'the town it is in')
  await laidOut(ui._map)
  const at = toScreen(ui._map.look!, ui._map._size, { lat: 46.36904, lon: 14.1136 })
  t.ok(at.x > 0 && at.x < ui._map._size.width && at.y > 0, 'in view')
  ui.goBack()
  t.equal(ui.page, 'thread')
})

test('sending a position: exact where only they read it, rough where anyone can', async (t) => {
  const { messenger, ui, has, tap, lena } = withPositions(t)
  ui.select(lena)
  ui.choosePosition(lena)
  await laidOut(ui._map)
  t.ok(has('Send a position to Lena'))
  t.ok(has('where your radio is'))
  t.ok(has('Private: only you and Lena'))
  await tap('Send')
  t.equal(ui.page, 'thread', 'back to the chat')
  t.equal(
    messenger.thread(lena).at(-1)!.text,
    '📍 https://www.openstreetmap.org/?mlat=46.36000&mlon=14.11000'
  )

  const sofia = messenger.contacts.all().find((c) => c.channel && c.nicks.length > 0)!
  ui.where.set('!0a11ce01', { lat: 46.36123, lon: 14.11456, about: 0, at: Date.now() })
  ui.select(sofia)
  ui.choosePosition(sofia)
  await laidOut(ui._map)
  t.ok(has('Not private: '))
  await tap('Send')
  const rough = '📍 https://www.openstreetmap.org/?mlat=46.36&mlon=14.11'
  t.equal(messenger.thread(sofia).at(-1)!.text, rough)

  ui.choosePosition(sofia)
  await tap('Exact')
  await tap('Send')
  t.ok(messenger.thread(sofia).at(-1)!.text.includes('46.36123'), 'only once asked for')
})

test('a position moved off your radio, or with no radio, is a rough area', async (t) => {
  const { messenger, ui, has, tap, lena } = withPositions(t)
  ui.select(lena)
  ui.choosePosition(lena)
  await laidOut(ui._map)
  ui._map.move(-400, 0)
  t.ok(has('A rough area'))
  t.notOk(has('where your radio is'))
  await tap('Send')
  t.ok(/mlat=46\.\d\d&mlon=14\.\d\d$/.test(messenger.thread(lena).at(-1)!.text))

  ui.where.own = null
  ui.where.spots.clear()
  ui.choosePosition(lena)
  t.ok(has('Zoom in to pick an area'))
  t.equal(pressable(ui._map._panel, 'Send'), null, 'nothing to send from far out')
  ui.goBack()
  ui.open('map')
  t.notOk(has('zoom in to pick an area'), 'left, the map is only a map again')
})

test('a position is not sent when its chat stopped being private under the tap', async (t) => {
  const { messenger, ui, has, tap, lena } = withPositions(t)
  // Held, as drawing can take longer than two quick taps are apart.
  let now = Date.now()
  messenger.now = () => now
  ui.select(lena)
  ui.choosePosition(lena)
  await laidOut(ui._map)
  t.ok(has('Private: only'))
  const before = messenger.thread(lena).length
  const send = pressable(ui._map._panel, 'Send')!
  messenger.routeFor = () => 'irc'
  send.emit('pointerdown', { x: 5, y: 5 })
  send.emit('pointerup', { x: 5, y: 5 })
  await new Promise((r) => setTimeout(r, 50))
  t.equal(messenger.thread(lena).length, before)
  t.ok(has('Not private: '), 'said first')
  await tap('Send')
  t.equal(messenger.thread(lena).length, before, 'nor by the second of two quick taps')
  now += 650
  await tap('Send')
  t.equal(messenger.thread(lena).length, before + 1)
})

test('exact chosen while private is not kept once others can read it', async (t) => {
  const { messenger, ui, has, tap, lena } = withPositions(t)
  ui.where.set('!0a11ce01', { lat: 46.36123, lon: 14.11456, about: 0, at: Date.now() })
  ui.select(lena)
  ui.choosePosition(lena)
  await laidOut(ui._map)
  await tap('Exact')
  // Close enough for the area to be wider than the cross.
  ui._map.zoom(8)
  const ring = ui._map._cross.style.width
  messenger.routeFor = () => 'irc'
  t.ok(has('not private: '), 'drawn again before any tap')
  t.ok(ui._map._cross.style.width > ring, 'and the ring is as wide as the area')
  await new Promise((r) => setTimeout(r, 650))
  await tap('Send')
  t.ok(messenger.thread(lena).at(-1)!.text.endsWith('?mlat=46.36&mlon=14.11'))
})

test('choosing a position ends when the map is opened for anything else, or cancelled', async (t) => {
  const { ui, has, lena } = withPositions(t)
  ui.setCompact(false)
  ui.where.spots.clear()
  ui.select(lena)
  ui.choosePosition(lena)
  t.ok(has('Zoom in to pick an area'))
  ui.open('map')
  t.notOk(has('send a position to Lena'))
  ui.choosePosition(lena)
  ui.showPosition(HUT, 'Lena')
  t.ok(has('Sent by Lena'))
  t.notOk(has('send a position to Lena'))
  ui.choosePosition(lena)
  const cancel = pressable(ui._map._panel, 'Cancel')!
  cancel.emit('pointerdown', { x: 5, y: 5 })
  cancel.emit('pointerup', { x: 5, y: 5 })
  await new Promise((r) => setTimeout(r, 50))
  t.notOk(has('send a position to Lena'), 'with no back button to do it')
  t.equal(ui.page, 'thread')
})

test("an iPhone's shared position: where that radio is, once ours has heard it", async (t) => {
  const { messenger, ui, stream, has, tap } = withPositions(t)
  stream.serve(
    ':Ridge_relay|mt!u@host PRIVMSG #hills :📍 Ridge relay has shared their position with you.\r\n'
  )
  const sofia = messenger.contacts.all().find((c) => c.channel && c.nicks.length > 0)!
  ui.select(sofia)
  t.ok(has("Your radio hasn't heard the position"))

  ui.presence.node({ id: '!51d6e0aa', longName: 'Ridge relay', shortName: null })
  await new Promise((r) => setTimeout(r, 200))
  ui.where.set('!51d6e0aa', { lat: 46.38, lon: 14.16, about: 0, at: Date.now() })
  await until(() => texts(ui.root).some((s) => s.includes('4.4 km away')))
  t.ok(
    texts(ui.root).some((s) => s.includes('4.4 km away')),
    'by itself, as it comes right after the line'
  )
  await tap('46.38, 14.16 · 4.4 km away')
  t.equal(ui.page, 'map')
  t.deepStrictEqual(ui._map.picked, { kind: 'radio', id: '!51d6e0aa' })
})

test("an iPhone's line shows the radio that wrote it, and when its place is from", (t) => {
  const { messenger, ui, stream, has } = withPositions(t)
  const line =
    '📍 Ridge relay has shared their position and requested a response with your position.'
  stream.serve(':Ridge_relay|mt!u@host PRIVMSG dom :' + line + '\r\n')
  const ridge = messenger.contacts.byNick('Ridge_relay|mt')!
  messenger.link(ridge, { nick: 'Hut_radio|mt' })
  ridge.nicks.reverse()
  ui.presence.node({ id: '!00000abc', longName: 'Hut radio', shortName: null })
  ui.presence.node({ id: '!51d6e0aa', longName: 'Ridge relay', shortName: null })
  ui.where.set('!00000abc', { lat: 46.9, lon: 14.9, about: 0, at: Date.now() })
  ui.where.set('!51d6e0aa', { lat: 46.38, lon: 14.16, about: 0, at: Date.now() })
  ui.select(ridge)
  t.ok(has('46.38, 14.16'), 'not the other radio of theirs')
  t.notOk(has('· from '))
  messenger.thread(ridge)[0].time -= 3 * 24 * 3_600_000
  t.ok(has('· from today'), 'a place heard long after is not what was shared')
})

// The networks marked under a node, in order.
function marks(node: any): string[] {
  const own = node.network === undefined ? [] : [node.network]
  return [...own, ...(node.children ?? []).flatMap(marks)]
}

test("an icon of the network takes the place of a name's ending, in chats, a channel and info", (t) => {
  const stream = new FakeStream()
  const messenger = new Messenger({ ircChannels: ['#hills'] })
  messenger.setIrc(new Irc(stream as never, { nick: 'maya' }))
  stream.serve(':irc.example.net 001 maya :Welcome\r\n')
  stream.serve(':maya!u@h JOIN #hills\r\n')
  const ui = new Ui(messenger, actions(), { compact: true })
  const window = new Window(320, 800)
  window.content(ui.root)
  window.show()
  t.teardown(() => window.hide())

  for (const from of ['rowan|mt', 'rowan|mc', 'rowan']) {
    stream.serve(
      ':' + from + '!u@h PRIVMSG #hills :hello from ' + from.length + from.at(-1) + '\r\n'
    )
  }
  const hills = messenger.contacts.get('#hills')!
  ui.select(hills)
  const list = () => ui._thread._list.content
  t.equal(texts(list()).filter((v) => v === 'rowan').length, 3, 'by name alone')
  t.deepStrictEqual(marks(list()), ['meshtastic', 'meshcore'], 'told apart; none on irc itself')

  stream.serve(':rowan|mc!u@h PRIVMSG maya :just us\r\n')
  const rowan = messenger.contacts.byNick('rowan|mc')!
  messenger.save(rowan, true)
  stream.serve(':rowan|mt!u@h PRIVMSG #hills :off now\r\n')
  ui.back()
  ui.render()
  const chats = ui._chats._list.content
  t.notOk(texts(chats).some((v) => v.includes('|m')))
  t.ok(texts(chats).includes('rowan: off now'))
  // Whose words they are, in a room: the room itself says on what network.
  t.deepStrictEqual(marks(chats), ['meshcore'], 'after a person’s name, and only there')

  ui.select(rowan)
  t.ok(texts(ui.root).includes('rowan'))
  t.deepStrictEqual(marks(ui._thread.root), ['meshcore'], 'beside the name at the top')
  messenger.send(rowan, 'hi')
  t.ok(stream.lines.includes('PRIVMSG rowan|mc :hi'), 'written to by the whole nick')

  ui.showInfo(rowan)
  const info = texts(ui._contact.root)
  t.ok(
    info.some((v) => v.includes('on MeshCore')),
    'what the icon means, in words'
  )
  t.ok(info.includes('rowan|mc'), 'and the whole nick')
  t.ok(info.includes('Whois'))
})

test('turned off in settings, names show as they come, with no icon', async (t) => {
  const stream = new FakeStream()
  const messenger = new Messenger({ ircChannels: ['#hills'] })
  messenger.setIrc(new Irc(stream as never, { nick: 'maya' }))
  stream.serve(':irc.example.net 001 maya :Welcome\r\n')
  stream.serve(':maya!u@h JOIN #hills\r\n')
  stream.serve(':rowan|mc!u@h PRIVMSG #hills :hello\r\n')
  const ui = new Ui(messenger, actions(), { compact: true, setup: fresh() })
  const window = new Window(320, 800)
  window.content(ui.root)
  window.show()
  t.teardown(() => window.hide())
  const hills = messenger.contacts.get('#hills')!
  ui.select(hills)
  t.deepStrictEqual(marks(ui._thread.root), ['meshcore'])

  let saved = 0
  ui.on('networkIcons', () => saved++)
  ui.back()
  ui.open('settings')
  ui.open('look')
  await tapped(pressable(ui.root, 'The network someone is on, by their name'))
  t.equal(saved, 1, 'kept')
  t.equal(ui.networkIcons, false)
  t.ok(texts(ui.root).includes('Names show as they come, such as lena|mt'))
  ui.select(hills)
  t.ok(texts(ui._thread.root).includes('rowan|mc'))
  t.deepStrictEqual(marks(ui._thread.root), [])
  ui.open('chats')
  t.ok(texts(ui._chats.root).includes('rowan|mc: hello'))
  t.deepStrictEqual(marks(ui._chats.root), [])
})

test('a chat whose days come round again shows each under its own heading', (t) => {
  // As lines missed yesterday do, coming from another device after today's.
  const day = 24 * 60 * 60_000
  let now = new Date(2026, 5, 10, 12).getTime()
  const messenger = new Messenger({ ircChannels: ['#hills'], now: () => now })
  const stream = new FakeStream()
  messenger.setIrc(new Irc(stream as never, { nick: 'maya' }))
  stream.serve(':irc.example.net 001 maya :Welcome\r\n')
  const ui = new Ui(messenger, actions(), { compact: true, setup: fresh() })
  const said = () =>
    texts(ui._thread._list.content).filter((s) => /^(Today|Yesterday|one|two|three|four)$/.test(s))
  const say = (words: string) => stream.serve(`:rowan!u@h PRIVMSG #hills :${words}\r\n`)

  say('one')
  now -= day
  say('two')
  now += day
  say('three')
  ui.select(messenger.contacts.get('#hills')!)
  const today = 'Today'
  const before = 'Yesterday'
  t.deepStrictEqual(said(), [today, 'one', before, 'two', today, 'three'])
  // Long enough after to be no paste.
  now += 60_000
  say('four')
  ui.render()
  t.deepStrictEqual(said(), [today, 'one', before, 'two', today, 'three', 'four'])
})

test('a network icon follows who someone turns out to be, and quotes keep the whole nick', (t) => {
  const stream = new FakeStream()
  const messenger = new Messenger({ ircChannels: ['#hills'] })
  messenger.setIrc(new Irc(stream as never, { nick: 'maya' }))
  stream.serve(':irc.example.net 001 maya :Welcome\r\n')
  stream.serve(':maya!u@h JOIN #hills\r\n')
  const ui = new Ui(messenger, actions(), { compact: true })
  const window = new Window(320, 800)
  window.content(ui.root)
  window.show()
  t.teardown(() => window.hide())

  stream.serve(':rowan|mt!u@h PRIVMSG #hills :the hut is open today\r\n')
  stream.serve(':rowan|mc!u@h PRIVMSG #hills :that path is shut today\r\n')
  stream.serve(':ana!u@h PRIVMSG #hills :↩️ "rowan|mt: the hut...": good\r\n')
  stream.serve(':kit!u@h PRIVMSG #hills :↩️ "rowan|mc: that path...": oh no\r\n')
  ui.select(messenger.contacts.get('#hills')!)
  const said = texts(ui._thread._list.content)
  t.ok(said.includes('↩\uFE0E rowan|mt: the hut is open today'), 'no icon there, so whole')
  t.ok(said.includes('↩\uFE0E rowan|mc: that path is shut today'))

  // Someone on the radio turns out to be on IRC too: no longer on one network.
  const tomas = messenger.contacts.add({ node: '!5b0d2c44', name: 'Tomas', saved: true })
  messenger.send(tomas, 'hi')
  ui.open('chats')
  ui.render()
  const chats = () => marks(ui._chats._list.content)
  t.ok(chats().includes('meshtastic'))
  messenger.link(tomas, { nick: 'tomas' })
  ui.render()
  t.notOk(low(chats()).includes('meshtastic'))

  // In a list of people, as who they are, who is there and the setting change.
  const find = ui._chats._find
  const hill = messenger.contacts.add({ node: '!a1b2c3d4', name: 'Hill', saved: true })
  ui.presence.node({ id: '!a1b2c3d4', longName: 'Hill', shortName: 'HL' })
  find.render('hill')
  t.deepStrictEqual(marks(find.root), ['meshtastic'])
  messenger.link(hill, { nick: 'tom' })
  find.render('hill')
  t.deepStrictEqual(marks(find.root), [])
  ui.presence.names('#hills', ['fern|mc'])
  find.render('fern')
  t.deepStrictEqual(marks(find.root), ['meshcore'])
  ui.presence.names('#hills', ['fern|bc'])
  find.render('fern')
  t.deepStrictEqual(marks(find.root), ['bitchat'])
  ui.presence.names('#hills', ['fern|bc', 'fern|mc'])
  ui.setNetworkIcons(false)
  find.render('fern')
  t.deepStrictEqual(marks(find.root), [])
  t.ok(texts(find.root).includes('fern|bc') && texts(find.root).includes('fern|mc'))
})

// The whole page of the chat just opened, drawn a few at a time.
async function laid(ui: Ui): Promise<void> {
  const thread = ui._thread as any
  for (let i = 0; i < 250; i++) {
    await new Promise((resolve) => setTimeout(resolve, 20))
    if (thread._laying === null) return
  }
}

test('a room waits only for a way that is on its way', (t) => {
  const messenger = new Messenger({ ircChannels: ['#hills'] })
  const ui = new Ui(messenger, actions({}), { compact: true })
  t.teardown(() => ui.root.destroy())
  const hills = messenger.contacts.get('#hills')!
  t.equal(ui.waitsFor(hills), null, 'irc is off')
  ui.irc.state = 'connecting'
  t.equal(ui.waitsFor(hills), 'irc')
  ui.irc.state = 'waiting'
  t.equal(ui.waitsFor(hills), 'irc')
  ui.irc.state = 'failed'
  t.equal(ui.waitsFor(hills), null, 'refused, it is not coming')

  const place = messenger.followPlace('u10j0')
  ui.setup.nostr = true
  t.equal(ui.waitsFor(place), 'internet')
  ui.setup.nostr = false
  t.equal(ui.waitsFor(place), null)
})

test('the map with no background to draw comes to rest', async (t) => {
  const ui = new Ui(new Messenger(), actions({}), { compact: true })
  t.teardown(() => ui.root.destroy())
  t.equal(ui.ground, null)
  ui.open('map')
  let drawn = 0
  const render = ui._map.render
  ui._map.render = function () {
    drawn++
    render.call(this)
  }
  await new Promise((r) => setTimeout(r, 400))
  t.ok(drawn < 4, drawn + ' times')
})

// On IRC through a linked device, its connection live or not.
function viaPi(messenger: Messenger): any {
  const pi = { name: 'irc via pi', network: 'irc', up: true, live: () => pi.up }
  Object.assign(pi, {
    state: 'on',
    caps: {},
    peers: () => [],
    reaches: () => 'no',
    on() {},
    off() {}
  })
  messenger.paths.carriers.push(pi as never)
  return pi
}

test('irc settings: a channel is joined by typing its name, whoever holds the nick', async (t) => {
  const messenger = new Messenger()
  const setup = { ...fresh(), irc: true, channels: ['#hills'] }
  messenger.addChannel('#hills')
  messenger.send(messenger.contacts.get('#hills')!, 'hello')
  const ui: any = new Ui(
    messenger,
    actions({
      toggleChannel(name: string) {
        const on = setup.channels.includes(name)
        setup.channels = on ? setup.channels.filter((c) => c !== name) : [...setup.channels, name]
        if (on) messenger.removeChannel(name)
        else messenger.addChannel(name)
      }
    }) as never,
    { compact: true, setup }
  )
  const window = new Window(380, 800)
  window.content(ui.root)
  window.show()
  t.teardown(() => window.hide())
  viaPi(messenger)
  ui.open('setup')
  const page = ui._setup
  const type = (value: string) => {
    page._name.value = value
    page._name.emit('submit', { value })
  }

  type('town')
  t.deepStrictEqual(setup.channels, ['#hills', '#town'])
  t.equal(page._name.value, '')
  t.equal(ui.selected.id, '#town', 'and opens')
  ui.goBack()
  t.equal(ui.page, 'setup')
  t.ok(texts(ui.root).includes('#town'))

  type('two words')
  t.ok(texts(ui.root).includes('A name is one word, such as #hiking'))
  t.equal(page._name.value, 'two words', 'what was typed stays, to put right')
  type('#Hills')
  t.equal(ui.selected.id, '#hills', 'one you are in only opens')
  ui.goBack()
  t.equal(setup.channels.length, 2)

  await tapped(pressable(ui.root, 'Leave')!)
  t.deepStrictEqual(setup.channels, ['#town'])
  ui.render()
  t.ok(pressable(ui.root, 'Undo') !== null, 'and joined again with a tap')
  await tapped(pressable(ui.root, '#town')!)
  t.equal(ui.selected.id, '#town', 'its name opens it')
})

test('find channels: the busiest first, joined with a tap, and never a dead end', async (t) => {
  const messenger = new Messenger()
  const setup = { ...fresh(), irc: true, channels: [] as string[] }
  let asked = 0
  const ui: any = new Ui(
    messenger,
    actions({
      listChannels: () => asked++,
      toggleChannel(name: string) {
        setup.channels = [...setup.channels, name]
        messenger.addChannel(name)
      }
    }) as never,
    { compact: true, setup }
  )
  const window = new Window(380, 800)
  window.content(ui.root)
  window.show()
  t.teardown(() => window.hide())

  ui.open('setup')
  t.equal(pressable(ui.root, 'Find channels'), null, 'nobody to ask while logged out')
  const pi = viaPi(messenger)
  ui.render()
  await tapped(pressable(ui.root, 'Find channels')!)
  t.equal(ui.page, 'channels')
  t.equal(asked, 1)

  ui.setServerChannels(null, 'failed')
  ui.render()
  await tapped(pressable(ui.root, 'Try again')!)
  t.equal(asked, 2)

  ui.setServerChannels(null, 'old')
  ui.render()
  t.ok(texts(ui.root).includes('Update ekho on pi to see them. You can still join by name.'))
  await tapped(pressable(ui.root, 'Join by name')!)
  t.equal(ui.page, 'setup')

  pi.up = false
  const all = Array.from({ length: 40 }, (_, i) => ({
    name: '#c' + i,
    users: 40 - i,
    topic: i === 0 ? 'Walks On Sunday' : ''
  }))
  ui.setServerChannels(all)
  ui.findChannels()
  ui.render()
  const shown = texts(ui.root)
  t.ok(shown.includes('40 here · Walks On Sunday'))
  t.notOk(shown.includes('#c30'))
  await tapped(pressable(ui.root, 'Show 10 more')!)
  t.ok(texts(ui.root).includes('#c39'))

  await tapped(pressable(ui.root, '#c1')!)
  t.deepStrictEqual(setup.channels, ['#c1'])
  t.equal(ui.selected.id, '#c1', 'joined, and open')
  ui.goBack()
  t.equal(ui.page, 'channels', 'back to the list')
  t.ok(texts(ui.root).includes('Joined'))
  await tapped(pressable(ui.root, '#c1')!)
  t.deepStrictEqual(setup.channels, ['#c1'])
  t.equal(ui.selected.id, '#c1', 'one you are in opens')
})

test('a linked device joins and finds channels through the phone', async (t) => {
  const messenger = new Messenger()
  messenger.relay = () => {}
  messenger.addChannel('#hills')
  const toggled: string[] = []
  let asked = 0
  const ui: any = new Ui(
    messenger,
    actions({ toggleChannel: (name: string) => toggled.push(name), listChannels: () => asked++ }),
    { compact: true }
  )
  ui.setLinking({ ...ui.linking, role: 'linked', online: true, error: null })
  const window = new Window(380, 800)
  window.content(ui.root)
  window.show()
  t.teardown(() => window.hide())

  ui.open('settings')
  await tapped(pressable(ui.root, 'IRC')!)
  t.equal(ui.page, 'setup')
  t.equal(pressable(ui.root, 'Log in'), null, "the login is the phone's")
  t.ok(texts(ui.root).includes('#hills'))
  ui._setup._name.value = 'town'
  ui.setTheme('night')
  t.equal(ui._setup._name.value, 'town', 'what is typed outlives a new look')
  ui._setup._name.emit('submit', { value: 'town' })
  t.deepStrictEqual(toggled, ['#town'])
  await tapped(pressable(ui.root, 'Find channels')!)
  t.equal(asked, 1)
  ui.setServerChannels([{ name: '#lake', users: 4, topic: '' }])
  ui.render()
  await tapped(pressable(ui.root, '#lake')!)
  t.equal(ui.page, 'channels', 'the phone is asked')
  // Each update from the phone makes the contacts anew.
  messenger.setContacts(messenger.contacts.toJSON())
  ui.render()
  messenger.addChannel('#lake')
  ui.render()
  t.equal(ui.selected.id, '#lake', 'opened once the phone says so')

  ui.open('setup')
  ui._setup._name.emit('submit', { value: (ui._setup._name.value = '#town') })
  ui.open('settings')
  ui.render()
  ui.open('setup')
  messenger.addChannel('#town')
  ui.render()
  t.equal(ui.page, 'setup', 'not opened over where you went since')
  t.ok(texts(ui.root).includes('#town'))
})

test('/join opens the channel', async (t) => {
  const messenger = new Messenger()
  messenger.addChannel('#hills')
  const ui: any = new Ui(
    messenger,
    actions({ toggleChannel: (name: string) => messenger.addChannel(name) }),
    { compact: true }
  )
  const window = new Window(380, 800)
  window.content(ui.root)
  window.show()
  t.teardown(() => window.hide())

  for (const [typed, opened] of [
    ['/join #town', '#town'],
    ['/join #hills', '#hills'],
    ['/join #Hills', '#hills']
  ]) {
    ui.select(messenger.contacts.get('#hills')!)
    ui._thread._input.value = typed
    ui._thread._send()
    t.equal(ui.selected.id, opened, typed)
    t.equal(ui._thread._input.value, '')
    t.equal(ui._thread._note.style.display, 'none', 'nothing left to say')
  }
})
