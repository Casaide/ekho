import tap from 'bare-tap'
import native from 'bare-native'
import os from 'bare-os'
import path from 'bare-path'
import Messenger from '../lib/messenger.ts'
import Profiling from '../lib/profiling.ts'
import Ui from '../lib/ui/index.ts'
import { fresh } from '../lib/setup.ts'
import { FakeNostr, FakeRadio, SettableRadio, settle } from './helpers.ts'

const { test } = tap
const { Window, TextInput } = native

const KEY = 'ab'.repeat(32)
const TOPIC = 'https://ntfy.example/alerts'
const DOWN = { uri: 'content://down', name: 'Download', here: true }

// The app is redrawn whenever a radio is heard, a relay connects or a message
// comes in: whatever is typed in meanwhile stays under the cursor, and the
// phone's keyboard stays open.
test('a field keeps the cursor while the app is redrawn, on every screen', async (t) => {
  const { ui, messenger, backups } = open(t)
  const kit = messenger.contacts.add({ nick: 'kit', node: '!5b0d2c44', name: 'Kit' })
  const topic = messenger.contacts.get(TOPIC)!

  const keeps = async (screen: string, fields: any[]) => {
    ui.render()
    await settle()
    t.equal(shownFields(ui.root).length, fields.length, screen + ': all its fields')
    for (const field of fields) {
      const at = screen + ', ' + field.placeholder
      // GTK may have put it there by itself.
      field.blur()
      let on = false
      field.on('focus', () => (on = true))
      field.focus()
      t.ok(on, at + ': has the cursor')
      field.value = 'hil'
      field.selection = { start: 2, end: 2 }
      let left = 0
      const lost = () => left++
      field.on('blur', lost)
      for (let i = 0; i < 2; i++) {
        backups.shown = 'redraw ' + backups.redraws++
        // What a redraw most often comes with: rows more or fewer above it.
        ui.setup.relays = i === 0 ? ['wss://one.example', 'wss://two.example'] : []
        messenger.heard.mark('!0000000' + i)
        ui.render()
        await settle()
      }
      field.off('blur', lost)
      t.equal(left, 0, at + ': keeps the cursor')
      t.equal(field.value, 'hil', at + ': and what was typed')
      t.deepStrictEqual(field.selection, { start: 2, end: 2 }, at + ': where it was')
      field.value = ''
    }
  }

  const page = async (name: string, fields: any[]) => {
    ui.open(name)
    await keeps(name, fields)
  }
  await page('channel', [ui._channel._name])
  const settable = new SettableRadio(messenger)
  const { radio } = messenger
  messenger.setRadio(settable as never)
  ui.setUpRadio('country')
  await keeps('countries', [ui._radioSetup._search])
  ui.setUpRadio('name')
  await keeps("the radio's name", [ui._radioSetup._long, ui._radioSetup._short])
  messenger.setRadio(radio!)
  await page('nostr', [ui._nostr._relay])
  await page('swap', [ui._swap._key, ui._swap._name])
  await page('ntfy', [ui._ntfy._topic])
  await page('places', [ui._places._cell])
  await page('devices', [ui.linkCard._code])
  await page('bitchat', [ui._near._name])
  await page('machines', [ui._machines._link])
  ui._machines._link.value = KEY
  ui._machines._paste()
  await keeps('a room to control', [ui._machines._name])
  const { form } = ui
  await page('setup', [form.host, form.port, form.nick, form.password, ui._setup._name])
  await page('profile', [ui._profile.form._name, ui._profile.form._about])
  ui.open('backup')
  ui._backup._seen = true
  await keeps('backup', [ui._backup._words, ui._backup.form._words])
  const { folder } = ui._backup
  ui.backupFolder = {
    shown: '',
    picks: true,
    newest: null,
    busy: false,
    state: { failed: null },
    picked: DOWN
  }
  folder._seen = true
  folder.step = 'words'
  await keeps('words for a folder', [folder._words])
  folder.step = 'check'
  await keeps('those words typed again', [folder._typed])
  ui.backupFolder = null

  const about = ui._contact
  ui.showInfo(topic)
  await keeps('a topic', [about._post])
  ui.showInfo(kit)
  ui.render()
  about._edit()
  await keeps('someone', [about._alias, about._link, about._same])
  // On the way to a second word, it's their name and a space.
  about._edit()
  messenger.rename(kit, 'Kit')
  ui.render()
  about._edit()
  about._alias.value += ' '
  ui.render()
  t.equal(about._alias.value, 'Kit ', 'someone: a space typed after their name stays')

  messenger.send(kit, 'hi')
  const [msg] = messenger.thread(kit)
  msg.state = 'received'
  ui.select(kit)
  const { _thread: chat } = ui
  chat._toggle(msg)
  chat._sheet.emoji = true
  await keeps('a message', [chat._emoji, chat._input])
})

test('a field keeps the cursor on the first run too', async (t) => {
  const { ui } = open(t, { onboarded: false })
  const first = ui._onboarding
  const steps = {
    link: [first._code],
    you: [first._profile._name],
    irc: [ui.form.host],
    restore: [first._restore._words]
  }
  for (const [step, [field]] of Object.entries(steps)) {
    first.goTo(step)
    ui.render()
    await settle()
    field.blur()
    let on = false
    field.on('focus', () => (on = true))
    field.focus()
    t.ok(on, step + ': has the cursor')
    let left = 0
    field.on('blur', () => left++)
    ui.backups.shown = 'redraw at ' + step
    ui.render()
    await settle()
    t.equal(left, 0, step + ': keeps it')
  }
})

// Every page with a field, in a window, with what each needs to show it.
function open(t: any, opts: object = {}) {
  const nostr = new FakeNostr() as FakeNostr & { publicKey: string }
  nostr.publicKey = 'b'.repeat(64)
  const messenger = new Messenger({ mesh: true, ircChannel: '#sofia', nostr: nostr as never })
  const radio = Object.assign(new FakeRadio(), { addChannel: async () => 1 })
  messenger.setRadio(radio as never)
  messenger.followTopic(TOPIC)
  const setup = { ...fresh(), ntfy: [TOPIC] }
  const ui = new Ui(messenger, { cover() {} } as never, { compact: true, setup, ...opts }) as any
  const dir = path.join(os.tmpdir(), 'ekho-fields-' + Math.random().toString(16).slice(2))
  ui.setProfiles(new Profiling(messenger, { dir }))
  const backups = {
    on() {},
    cancel() {},
    suggestion: () => 'eight words to write down',
    picks: true,
    picked: 'ekho.backup',
    restoring: 'asking',
    wrong: null,
    made: null,
    shown: '',
    redraws: 0
  }
  ui.backups = backups
  ui.machines = { here: true }
  ui.fleets = {}
  const window = new Window(380, 800)
  window.content(ui.root)
  window.show()
  t.teardown(() => window.hide())
  return { ui, messenger, backups }
}

function shownFields(node: any): any[] {
  if (node.style?.display === 'none') return []
  if (node instanceof TextInput) return [node]
  return (node.children ?? []).flatMap(shownFields)
}
