import tap from 'bare-tap'
import native from 'bare-native'
import Messenger from '../lib/messenger.ts'
import Ui from '../lib/ui/index.ts'
import RadioChoice from '../lib/radio-choice.ts'
import Notes from '../lib/notes.ts'
import style from '../lib/ui/style.ts'
import { fresh } from '../lib/setup.ts'
import Towns from '../lib/towns.ts'
import Trimmer from '../lib/trimmer.ts'
import townList from '../lib/towns.txt' with { type: 'binary' }
import { FakeGeo, FakeNostr, FakeRadio, texts } from './helpers.ts'

const { test } = tap
const { Window } = native

// On the narrowest phone, 320 points across, nothing sticks out of the side of
// a screen, and no words are squeezed away.
for (const look of ['calm', 'signal']) {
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
    const choice = new RadioChoice()
    choice.connected({ node: '!0a11ce01', name: 'Hilltop', ble: 'aa', via: 'bluetooth' })
    const ui = new Ui(messenger, {} as never, { compact: true, setup, choice })
    ui.setNotes(new Notes())
    ui.setWidth(320)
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
    ui.setLook(look as never)
    ui.trimmer = new Trimmer(messenger)
    noor.kept = 'all'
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
      'notes',
      'notes-info',
      'places',
      'bluetooth',
      'meet',
      'setup',
      'log',
      'muted',
      'whats-new'
    ] as const) {
      ui.open(page)
      t.equal(ui.page, page)
      await fits(look + ': ' + page)
    }
    ui.select(kit)
    await until(() => (ui._thread as any)._laying === null)
    await fits(look + ': a chat')
    ui.showInfo(kit)
    await fits(look + ': about someone')
    // What's done most has a line of its own, and the rest share one.
    const rows = ui._contact._body.content.children.map((row: any) => texts(row).join(' '))
    const first = rows.indexOf(style.say('message'))
    t.equal(rows[first + 1], style.say('save') + ' ' + style.say('connect'))
    ui.showInfo(noor)
    await fits(look + ': about someone added in person')
    ui.attachments = { photo: () => photo, of: () => null, offered: () => false } as never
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
