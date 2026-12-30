import tap from 'bare-tap'
import native from 'bare-native'
import Messenger from '../lib/messenger.ts'
import type { Contact } from '../lib/types.ts'
import Ui from '../lib/ui/index.ts'
import { fresh } from '../lib/setup.ts'
import { FakeBitchat, press, settle, texts } from './helpers.ts'
import { low } from './low.ts'

const { test } = tap
const { Window } = native

const BORO = 'b0'.repeat(32)

function open(t: any, { on = true, people = [BORO] } = {}) {
  const messenger = new Messenger()
  const carrier = new FakeBitchat()
  messenger.setBitchat(carrier as never)
  const did: unknown[] = []
  const actions = {
    setBitchat: (value: boolean) => did.push(value),
    nameBitchat: (name: string) => did.push(name)
  }
  const setup = { ...fresh(), bitchat: on, nick: 'ana' }
  const ui = new Ui(messenger, actions as never, { compact: true, setup })
  for (const key of people) carrier.near.add(key)
  const near = {
    state: on ? 'on' : 'off',
    carrier,
    links: { refused: false },
    people: () => people.map((address) => ({ address, name: 'boro', linked: true }))
  }
  ui.bitchat = near as never
  const window = new Window(380, 800)
  window.content(ui.root)
  window.show()
  t.teardown(() => window.hide())
  const shown = async () => {
    ui.render()
    await settle()
    return texts(ui.root).join('\n').toLowerCase()
  }
  return { ui, messenger, carrier, did, shown, near }
}

test('bitchat is a way to send in settings, off until turned on', async (t) => {
  const { ui, did, shown } = open(t, { on: false, people: [] })
  ui.open('settings')
  t.ok((await shown()).includes('chat with everyone close by'))
  ui.open('bitchat')
  const words = await shown()
  t.ok(words.includes('phones near you can see your name'))
  t.notOk(low(words).includes('here now'), 'and nothing more until then')
  await press(ui, 'Chat with everyone close by')
  t.deepStrictEqual(did, [true])
})

test('on, its page says who is near, each a tap from a chat with them', async (t) => {
  const { ui, messenger, shown } = open(t)
  ui.open('settings')
  t.ok((await shown()).includes('1 person close by'))
  ui.open('bitchat')
  t.ok((await shown()).includes('here now · 1'))
  await press(ui, 'boro')
  t.equal(ui.page, 'thread')
  t.deepStrictEqual((ui.selected as Contact).bitchat, [BORO])
  t.equal(messenger.routeFor(ui.selected!), 'bitchat')
  t.ok((await shown()).includes('only you and boro can read it.'))
})

test('its chat says anyone near can read it, and is live while someone is', async (t) => {
  const { ui, messenger, carrier, shown } = open(t)
  ui.open('bitchat')
  await shown()
  await press(ui, 'Open the chat')
  t.equal(ui.page, 'thread')
  const chat = ui.selected!
  const words = await shown()
  t.ok(words.includes('anyone close by can read it.'))
  t.ok(words.includes('everyone close by'))
  t.ok(ui.isLive(chat))

  carrier.say(BORO, 'hello all', { name: 'boro' })
  t.ok((await shown()).includes('hello all'))
  ui.showInfo(chat)
  t.ok((await shown()).includes('boro'))
  t.equal(messenger.thread(chat).length, 1)
})

test('a line that went to nobody can be tried again', async (t) => {
  const { ui, messenger, carrier, shown } = open(t, { people: [] })
  const chat = messenger.openNear()
  const msg = messenger.send(chat, 'anyone?')
  t.equal(msg.state, 'failed')
  ui.select(chat)
  ;(ui as any)._thread._toggle(msg)
  t.ok((await shown()).includes('retry'))
  t.notOk((await shown()).includes('retry by radio'))
  carrier.near.add(BORO)
  await press(ui, 'Retry')
  t.equal(messenger.thread(chat).at(-1)!.state, 'sent')
})

test('turned off from its details', async (t) => {
  const { ui, messenger, did, shown } = open(t)
  ui.showInfo(messenger.openNear())
  await shown()
  await press(ui, 'Turn off')
  t.deepStrictEqual(did, [false])
})

test('your name there is as you are known until you give one', async (t) => {
  const { ui, did, shown } = open(t)
  ui.open('bitchat')
  await shown()
  const field = (ui as any)._near._name
  t.equal(field.placeholder, 'ana')
  field.value = ' Ana M '
  field.emit('submit')
  t.deepStrictEqual(did, ['Ana M'])
})

test('people close by come up where you look for people', async (t) => {
  const { ui, shown } = open(t)
  ;(ui as any)._chats?.search?.()
  const find = (ui as any)._chats._find
  find.render('')
  t.ok(texts(find.root).includes('boro'))
  await shown()
})

test('someone met there: how to go on once apart, and that they can', async (t) => {
  const { ui, messenger, carrier, shown } = open(t)
  const boro = messenger.nearPerson(BORO, 'boro')
  ui.showInfo(boro)
  t.ok((await shown()).includes('save boro here, and ask them to favourite you'))
  messenger.save(boro, true)
  t.ok((await shown()).includes('ask them to favourite you'))
  t.notOk((await shown()).includes('save boro here'))
  carrier.route(BORO, '01'.repeat(32))
  messenger.contacts.setFar(boro, BORO, { told: '09'.repeat(32) })
  const words = await shown()
  t.ok(words.includes('to their bitchat, when apart'))
  t.notOk(low(words).includes('make you a favourite'))
})
