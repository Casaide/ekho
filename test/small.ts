import tap from 'bare-tap'
import b4a from 'b4a'
import native from 'bare-native'
import Messenger from '../lib/messenger.ts'
import Ui from '../lib/ui/index.ts'
import RadioChoice from '../lib/radio-choice.ts'
import Notes from '../lib/notes.ts'
import { fresh } from '../lib/setup.ts'
import { usesIn } from '../lib/radio-plan.ts'
import Towns from '../lib/towns.ts'
import Trimmer from '../lib/trimmer.ts'
import townList from '../lib/towns.txt' with { type: 'binary' }
import Player from '../lib/player.ts'
import Recorder from '../lib/recorder.ts'
import {
  FakeBitchat,
  FakeGeo,
  FakeMic,
  FakeNostr,
  FakeRadio,
  FakeSpeaker,
  SettableRadio,
  texts
} from './helpers.ts'

const { test } = tap
const { Window } = native

// On the narrowest phone, 320 points across, nothing sticks out of the side of
// a screen, and no words are squeezed away.
for (const look of ['day', 'night']) {
  test('every screen fits a small phone: ' + look, async (t) => {
    const nostr = new FakeNostr() as FakeNostr & { publicKey: string }
    nostr.publicKey = 'b'.repeat(64)
    const messenger = new Messenger({
      mesh: true,
      ircChannel: '#sofia',
      geo: new FakeGeo() as never,
      nostr: nostr as never,
      places: ['sx2ty', 'sx8dfsy'],
      towns: new Towns(townList)
    })
    const radio = new FakeRadio()
    messenger.setRadio(radio as never)
    messenger.setKeys({
      nostr: { publicKey: nostr.publicKey, secretKey: new Uint8Array(32).fill(1) },
      ble: { publicKey: new Uint8Array(32), secretKey: new Uint8Array(64) },
      irc: null
    })
    const setup = fresh()
    setup.places = ['sx2ty', 'sx8dfsy']
    setup.relays = ['wss://one.example']
    setup.channels = ['#a-channel-with-a-name-as-long-as-one-can-get-here']
    const choice = new RadioChoice()
    choice.connected({ node: '!0a11ce01', name: 'Hilltop', ble: 'aa', via: 'bluetooth' })
    const ui = new Ui(messenger, { wore() {} } as never, { compact: true, setup, choice })
    ui.setNotes(new Notes())
    ui.setWidth(320)
    const near = new FakeBitchat()
    messenger.setBitchat(near as never)
    setup.bitchat = true
    const boro = {
      address: '7'.repeat(64),
      name: 'Boro from the other end of the hall',
      linked: true
    }
    ui.bitchat = {
      state: 'on',
      carrier: near,
      links: { refused: true },
      people: () => [boro]
    } as never
    const nearby = messenger.openNear()
    const window = new Window(320, 568)
    window.content(ui.root)
    window.show()
    t.teardown(() => window.hide())
    const kit = messenger.contacts.add({ nick: 'kit', node: '!5b0d2c44', name: 'Kit' })
    messenger.send(kit, 'hi')
    const noor = messenger.addContact({
      name: 'Noor Aleksandrova',
      nostr: 'a'.repeat(64),
      ble: ['c'.repeat(64)],
      conversations: [
        { id: 'one', logs: [{ key: 'd'.repeat(64), encryptionKey: 'e'.repeat(64) }] }
      ] as never,
      saved: true
    })
    const file = { id: 'a', name: 'IMG_2041 from the ridge.jpg', size: 3_400_000 }
    const photo = { file: 'none', large: 'none', width: 1, height: 1 }
    messenger.contacts.get('geo:sx2ty')!.alias = 'Bansko weekend walkers and friends'
    for (const node of ['!00000001', '!00000002', '!00000003']) messenger.heard.mark(node)

    const fits = async (name: string) => {
      ui.render()
      await new Promise((r) => setTimeout(r, 60))
      t.deepStrictEqual(sticksOut(ui.root, 320), [], name)
    }
    ui.setTheme(look)
    ui.setServerChannels([
      { name: setup.channels[0], users: 12, topic: 'Weekend walks, and what the weather does' },
      { name: '#a-channel-with-a-name-as-long-as-another-can-get', users: 3, topic: '' }
    ])
    ui.trimmer = new Trimmer(messenger)
    noor.kept = 'all'
    // As long as what's said there gets.
    setup.server = { host: 'irc.a-long-name.example.net', port: 6697, tls: true } as never
    ;(ui as any)._chats.connected = true
    await fits('connections')
    ;(ui as any)._chats.connected = false
    for (const page of [
      'chats',
      'settings',
      'profile',
      'radio',
      'devices',
      'messages',
      'look',
      'about',
      'nostr',
      'ntfy',
      'machines',
      'channel',
      'swap',
      'notes',
      'notes-info',
      'places',
      'bluetooth',
      'bitchat',
      'meet',
      'setup',
      'channels',
      'log',
      'muted',
      'whats-new'
    ] as const) {
      ui.open(page)
      t.equal(ui.page, page)
      await fits(look + ': ' + page)
    }
    // As long as its settings get: a private channel to move, and a link.
    const settable = new SettableRadio(messenger, { name: 'Our valley', psk: b4a.alloc(32, 7) })
    settable.settings.longName = 'Relay 🇧🇬 of Old Anna 🏔️ 42a'
    messenger.setRadio(settable as never)
    ui.radio.state = 'on'
    await fits(look + ': a radio not set up')
    ui.setUpRadio('country')
    await fits(look + ': countries')
    const { _radioSetup: screen } = ui
    screen._pick('Bosnia and Herzegovina')
    await fits(look + ': a country')
    screen._pick('Bulgaria')
    screen._use = usesIn('Bulgaria')[2]
    settable.settings.region = 1
    ;(screen as any)._all = (screen as any)._more = true
    await fits(look + ': all that changes')
    for (const what of ['speed', 'position', 'name', 'share'] as const) {
      ui.setUpRadio(what)
      await fits(look + ': ' + what)
    }
    for (const state of ['restarting', 'failed', 'done'] as const) {
      ui.radioSetup._set(state, 'AWAY')
      await fits(look + ': ' + state)
    }
    ui.radioSetup.clear()
    ui.open('radio')
    await fits(look + ': a radio set up')
    messenger.setRadio(radio as never)
    messenger.setRadioChannels([])
    ui.radio.state = 'off'

    ui.select(kit)
    await until(() => (ui._thread as any)._laying === null)
    await fits(look + ': a chat')
    // As long a name as a radio can have (39 bytes), learned once its line is here.
    const channel = messenger.channel!
    const heard = { from: '!00000007', name: '!00000007', text: 'hello', snr: 1, rssi: -90 }
    radio.emit('message', { ...heard, hops: 0, direct: false, channel: 0, id: 7 })
    radio.emit('message', { ...heard, text: 'https://a.example', hops: 0, direct: false, id: 8 })
    ui.select(channel)
    await until(() => (ui._thread as any)._laying === null)
    await fits(look + ': someone not named yet')
    const tall = (ui._thread as any)._list.content.measure().height
    const longName = 'Relay 🇧🇬 of Old Anna 🏔️ 42a'
    messenger.nameRadios([{ id: '!00000007', longName, shortName: 'WHRA' }])
    ui.render()
    await until(() => (ui._thread as any)._laying === null)
    await fits(look + ': someone with a long name')
    t.ok(texts(ui.root).includes(longName))
    // An emoji's font can be a point taller than the words': a line more is ten.
    const taller = (ui._thread as any)._list.content.measure().height - tall
    t.ok(taller < 5, 'and takes no line more: ' + taller)
    ui.showInfo(nearby)
    await fits(look + ': about everyone close by')
    ui.showInfo(messenger.nearPerson(boro.address, boro.name))
    await fits(look + ': about someone close by')
    ui.showInfo(kit)
    await fits(look + ': about someone')
    // What's done most has a line of its own, and the rest share one.
    const rows: string[] = []
    const read = (node: any) => {
      rows.push(texts(node).join(' '))
      for (const child of node.children ?? []) read(child)
    }
    read(ui._contact._body.content)
    t.ok(rows.includes('Message'))
    t.ok(rows.includes('Save Ask to connect'))
    ui.showInfo(noor)
    await fits(look + ': about someone added in person')
    ui.showInfo(messenger.addByKey('5'.repeat(64), 'Marguerite from the winter course'))
    await fits(look + ': about someone who has to add you back')
    const relays = ['wss://a-long-name-for-a-relay-at-home.example.org', 'wss://nos.lol']
    const nas = messenger.addMachine({ key: '8'.repeat(64), name: 'nas', relays })
    ui.setup.nostr = true
    ui.showInfo(nas)
    ui._contact._choosing = true
    await fits(look + ': picking the relay for its pictures')
    t.ok(texts(ui.root).some((s) => s.includes('at-home')))
    ui.attachments = {
      photo: () => photo,
      coming: () => false,
      look() {},
      of: () => null,
      offered: () => false
    } as never
    const thread = messenger.thread(noor)
    thread.length = 0
    messenger.send(noor, 'a photo')
    for (let i = 0; i < 4; i++) thread.push({ ...thread[0], id: -1 - i, file })
    ui.showGallery()
    await fits(look + ': what was shared')
    ui.openKept(noor)
    await fits(look + ': how long a chat is kept')
    ui.open('kept')
    // One old enough to be asked about.
    noor.kept = null
    Object.assign(messenger.thread(noor)[0], { time: 0, state: 'sent' })
    ui._kept._choose(null, 'month')
    t.notEqual(ui._kept._sure, null)
    await fits(look + ': how long chats are kept')
    ui.showPhoto(thread[1], photo)
    await fits(look + ': a photo')
    const voices = {
      on() {},
      connects: () => false,
      byRelay: () => false,
      why: () => null,
      longest: () => 60_000,
      voice: () => null,
      sendNote: async () => {}
    }
    Object.assign(ui.attachments!, voices)
    const recorder = new Recorder(new FakeMic(), { fresh: () => '/dev/null', drop: async () => {} })
    ui.setVoice(new Player(new FakeSpeaker()), recorder)
    t.teardown(() => recorder.cancel())
    const voice = { ms: 754_000, shape: '0123456789abcdef'.repeat(2) }
    const note = { id: '4'.repeat(32), name: 'voice.m4a', size: 9, voice }
    const theirs = { state: 'received', text: '🎤 voice note · 12:34', heard: undefined }
    thread.push({ ...thread[0], id: -8, file: note })
    thread.push({ ...thread[0], id: -9, file: { ...note, id: '5'.repeat(32) }, ...theirs } as never)
    ui.select(noor)
    await fits(look + ': voice notes')
    ui.recordNote(noor)
    await fits(look + ': recording a voice note')
    recorder.cancel()
    ui.attachments = null
  })
}

// What's past either side of a screen this wide or runs out of what holds it,
// under what's beside it; and words with no room at all.
function sticksOut(root: any, width: number): string[] {
  const found: string[] = []
  const look = (node: any, x: number, room: number): void => {
    const own = node.style ?? {}
    if (own.display === 'none') return
    // Words with a link in them are drawn as one.
    if (node._layout === undefined) return
    const { left, width: wide } = node._layout.layout
    const words = texts(node).join(' ').slice(0, 60)
    if (x + left < -1 || x + left + wide > width + 1) found.push('past the side: ' + words)
    // A margin less than nothing is on purpose: a button's room to be tapped.
    if (own.position !== 'absolute' && left + wide + (own.marginRight ?? 0) > room + 1) {
      found.push('out of its place: ' + words)
    }
    if (wide === 0 && words !== '' && node.children.length === 0) found.push('squeezed: ' + words)
    for (const child of node.children) look(child, x + left, wide)
  }
  look(root, 0, width)
  return found
}

async function until(done: () => boolean): Promise<void> {
  for (let i = 0; i < 100 && !done(); i++) await new Promise((r) => setTimeout(r, 50))
}
