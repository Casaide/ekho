import tap from 'bare-tap'
import native from 'bare-native'
import Messenger from '../lib/messenger.ts'
import Ui from '../lib/ui/index.ts'
import { connections } from '../lib/ui/connections.ts'
import Link from '../lib/link.ts'
import { fresh } from '../lib/setup.ts'
import { FakeRadio, press, texts } from './helpers.ts'

const { test } = tap
const { Window } = native

function open(t: any) {
  const messenger = new Messenger()
  const setup = fresh()
  setup.nostr = false
  const radio = new Link('radio', () => new Promise(() => {}))
  const ui = new Ui(messenger, { wore() {} } as never, { compact: true, setup, radio })
  ui.onboarded = true
  const window = new Window(380, 800)
  window.content(ui.root)
  window.show()
  t.teardown(() => window.hide())
  t.teardown(() => radio.stop())
  ui.render()
  const chats = (ui as any)._chats
  // The icons, and the name they're under.
  const over = (node: any, tapped: any = null): any => {
    if (node === chats._ways) return tapped
    const on = node.listenerCount?.('pointerdown') > 0 ? node : tapped
    for (const child of node.children ?? []) {
      const found = over(child, on)
      if (found !== null) return found
    }
    return null
  }
  const tap = () => over(ui.root)
  return { ui, messenger, setup, chats, tap }
}

async function hit(node: any): Promise<void> {
  node.emit('pointerdown', { x: 2, y: 2 })
  node.emit('pointerup', { x: 2, y: 2 })
  await new Promise((resolve) => setTimeout(resolve, 20))
}

test('a tap on the icons over chats shows how each way stands, and another shuts it', async (t) => {
  const { ui, tap } = open(t)
  t.notOk(texts(ui.root).includes('Internet'))
  await hit(tap())
  t.equal(ui.page, 'chats', 'on the same page')
  const said = texts(ui.root)
  t.ok(said.includes('Radio'))
  t.ok(said.includes('Not connected'))
  t.ok(said.includes('Internet'))
  t.ok(said.includes('Off'))
  t.notOk(said.includes('IRC'), 'nothing of a server nobody named')
  await hit(tap())
  t.notOk(texts(ui.root).includes('Internet'))
})

test('it follows what happens while open', async (t) => {
  const { ui, messenger, setup, tap } = open(t)
  await hit(tap())
  setup.nostr = true
  setup.relays = ['wss://one.example', 'wss://two.example']
  setup.server = { host: 'irc.example.net', port: 6697, tls: true } as never
  messenger.setRadio(new FakeRadio() as never)
  ui.render()
  const said = texts(ui.root)
  t.ok(said.some((words) => words.includes('2 relays')))
  t.ok(said.includes('IRC'))
})

test('each opens its own page, and back is chats with it shut', async (t) => {
  const { ui, tap } = open(t)
  await hit(tap())
  await press(ui, 'Radio')
  t.equal(ui.page, 'radio')
  ui.goBack()
  t.equal(ui.page, 'chats')
  t.notOk(texts(ui.root).includes('Internet'))
})

test('back shuts it before it leaves ekho', async (t) => {
  const { ui, tap } = open(t)
  await hit(tap())
  t.ok(ui.goBack())
  t.notOk(texts(ui.root).includes('Internet'))
  t.notOk(ui.goBack())
})

test('on a linked device they are the phone’s', async (t) => {
  const { ui, tap } = open(t)
  ui.setLinking({ ...ui.linking, role: 'linked', online: false, error: null })
  await hit(tap())
  const said = texts(ui.root)
  t.ok(said.includes('Your phone'))
  t.ok(said.includes("Can't be reached"))
  t.notOk(said.includes('Internet'))
})

test('a ring is whole where the way works, with nobody in range too', async (t) => {
  const { ui, messenger, setup } = open(t)
  const radio = () => connections(ui).find(({ name }) => name === 'radio')!
  t.notOk(radio().up)
  messenger.setRadio(new FakeRadio() as never)
  t.ok(radio().up)
  const bluetooth = () => connections(ui).find(({ name }) => name === 'bluetooth')
  t.equal(bluetooth(), undefined, 'none on a device without it')
  ui.nearby = { radio: 'on', bt: { state: 'on' }, looking: false, linked: () => [] } as never
  t.ok(bluetooth()!.up)
  setup.bluetooth = false
  t.notOk(bluetooth()!.up)
  t.equal(bluetooth()!.says, 'off')
})

test('a linked device knows nothing until its phone has said', async (t) => {
  const { ui, messenger } = open(t)
  ui.setLinking({ ...ui.linking, role: 'linked', online: true, error: null })
  t.deepStrictEqual(
    connections(ui).map(({ name, says }) => [name, says]),
    [['your phone', 'syncing']]
  )
  messenger.remote = { route: 'lora', heard: 2, radio: true, irc: false } as never
  const up = connections(ui)
    .filter((one) => one.up)
    .map(({ name }) => name)
  t.deepStrictEqual(up, ['radio'], 'an older phone, which lists no ways')
})

test('search and requests shut it, and turning dark does not', async (t) => {
  const { ui, chats, tap } = open(t)
  await hit(tap())
  chats.search(true)
  chats.search(false)
  t.notOk(texts(ui.root).includes('Internet'))
  await hit(tap())
  ui.showRequests(true)
  t.notOk(texts(ui.root).includes('Internet'))
  ui.showRequests(false)
  await hit(tap())
  ui.setTheme('night')
  t.ok(texts(ui.root).includes('Internet'))
  ui.setTheme('day')
})
