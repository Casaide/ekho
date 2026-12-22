import tap from 'bare-tap'
import Irc from '../lib/irc.ts'
import Messenger from '../lib/messenger.ts'
import Ui from '../lib/ui/index.ts'
import { invite, invited, newCode } from '../lib/connect.ts'
import { npub } from '../lib/npub.ts'
import { FakeNostr, FakeStream } from './helpers.ts'

const { test } = tap

const ANA = '79be667ef9dcbbac55a06295ce870b07029bfcdb2dce28d959f2815b16f81798'
const EVE = 'f9308a019258c31049344f85f89d5229b531c845836f99b08601f113bce036f9'
const BO = 'c6047f9441ed7d6d3045406e95c07cd85c778e4b8cef3ca7abac09b95c709ee5'

// Someone's ekho on IRC, with their Nostr key and a relay on.
function person(nick: string, key: string) {
  const stream = new FakeStream()
  const irc = new Irc(stream as never, { nick })
  const nostr = new FakeNostr()
  const messenger = new Messenger({ nostr: nostr as never })
  messenger.setIrc(irc)
  irc.connect()
  stream.serve(':irc.example.net 001 ' + nick + ' :Welcome\r\n')
  stream.lines.length = 0
  nostr.relay(true)
  messenger.setKeys({
    nostr: { publicKey: key, secretKey: new Uint8Array(32) },
    ble: { publicKey: new Uint8Array(32), secretKey: new Uint8Array(64) },
    irc: null
  })
  return { nick, key, stream, nostr, messenger }
}

type Person = ReturnType<typeof person>

// What one wrote to the other on IRC, delivered.
function deliver(from: Person, to: Person): number {
  const lines = from.stream.lines.filter((l) => l.startsWith('PRIVMSG ' + to.nick + ' '))
  from.stream.lines.length = 0
  for (const line of lines) to.stream.serve(':' + from.nick + '!u@h ' + line + '\r\n')
  return lines.length
}

// What one sent the other over Nostr, sealed, delivered.
function relay(from: Person, to: Person): string[] {
  const sent = from.nostr.sends.splice(0)
  for (const { out } of sent) to.nostr.hearData(from.key, out.data!)
  return sent.map(({ out }) => out.data!.type)
}

function pair() {
  const ana = person('ana', ANA)
  const bo = person('bo', BO)
  return { ana, bo, toBo: ana.messenger.contacts.add({ nick: 'bo' }) }
}

// Bo says yes to what Ana last asked.
function yes(bo: Person) {
  const ana = bo.messenger.contacts.byNick('ana')!
  return bo.messenger.connect(ana, bo.messenger.asking(ana))
}

test('the line asking to connect', (t) => {
  const code = newCode()
  const text = invite({ key: ANA, code })
  t.ok(text.length <= 150, 'fits in one radio message, bridged too')
  t.deepStrictEqual(invited(text), { key: ANA, code })
  t.equal(invited('hi there'), null)
  t.equal(invited('no thanks, but follow nostr:' + npub(BO)), null, "someone's key, mentioned")
  t.equal(invited('nostr:npub1' + 'q'.repeat(58) + ' code ' + code), null, 'a damaged key')
})

test('two people who only know each other from IRC connect once both say yes', (t) => {
  const { ana, bo, toBo } = pair()
  let connected = null
  ana.messenger.on('connected', (key) => (connected = key))
  ana.messenger.connect(toBo)
  t.ok(ana.messenger.asked(toBo))
  t.equal(deliver(ana, bo), 1)

  const toAna = bo.messenger.contacts.byNick('ana')!
  t.ok(bo.messenger.asking(toAna) !== null)
  t.deepStrictEqual(toAna.nostr, [], 'nothing is taken before a tap')
  t.notOk(toAna.saved)

  yes(bo)
  t.deepStrictEqual(toAna.nostr, [ANA])
  t.ok(toAna.saved)
  t.equal(toAna.verified, null)
  t.equal(bo.messenger.routeFor(toAna), 'nostr')
  t.equal(deliver(bo, ana), 0, 'nothing more on IRC')

  t.deepStrictEqual(relay(bo, ana), ['ekho/connect'])
  t.deepStrictEqual(toBo.nostr, [BO])
  t.ok(toBo.saved)
  t.equal(toBo.verified, null)
  t.equal(connected, BO)
})

test('only the code you sent is an answer', (t) => {
  const { ana, toBo } = pair()
  ana.messenger.connect(toBo)
  // Someone else with the nick, or a key mentioned: never taken by itself.
  ana.stream.serve(
    ':bo!u@h PRIVMSG ana :' +
      invite({ key: EVE, code: newCode() }) +
      '\r\n' +
      ':bo!u@h PRIVMSG ana :try nostr:' +
      npub(EVE) +
      '\r\n'
  )
  ana.nostr.hearData(EVE, { type: 'ekho/connect', body: newCode() })
  t.deepStrictEqual(toBo.nostr, [])
  t.notOk(toBo.saved)
})

test('a key they already have is never replaced', (t) => {
  const { ana, bo, toBo } = pair()
  ana.messenger.connect(toBo)
  deliver(ana, bo)
  ana.messenger.link(toBo, { nostr: EVE })
  t.notOk(ana.messenger.canConnect(toBo))
  yes(bo)
  relay(bo, ana)
  t.deepStrictEqual(toBo.nostr, [EVE])
})

test('an answer waits for a relay, and asking again gets it again', (t) => {
  const { ana, bo, toBo } = pair()
  ana.messenger.connect(toBo)
  deliver(ana, bo)
  bo.nostr.relay(false)
  yes(bo)
  t.equal(bo.nostr.sends.length, 0)
  bo.nostr.relay(true)
  t.equal(bo.nostr.sends.length, 1)
  bo.nostr.sends.length = 0 // Lost.

  ana.messenger.connect(toBo)
  deliver(ana, bo)
  relay(bo, ana)
  t.deepStrictEqual(toBo.nostr, [BO])
})

test('someone whose key you have saved: the two chats become theirs', (t) => {
  const { ana, bo } = pair()
  const mira = bo.messenger.contacts.add({ name: 'Mira', nostr: ANA, saved: true })
  ana.messenger.connect(ana.messenger.contacts.byNick('bo')!)
  deliver(ana, bo)
  const toAna = bo.messenger.contacts.byNick('ana')!
  t.equal(bo.messenger.askedAs(bo.messenger.asking(toAna)!), mira)
  t.equal(yes(bo), mira)
  t.equal(bo.messenger.contacts.byNick('ana'), mira)
})

test('their first private message arriving before their answer joins the same chat', (t) => {
  const { ana, bo, toBo } = pair()
  ana.messenger.connect(toBo)
  deliver(ana, bo)
  yes(bo)
  ana.nostr.hear(BO, 'hi, privately')
  t.equal(ana.messenger.requests().length, 1)
  relay(bo, ana)
  t.equal(ana.messenger.requests().length, 0)
  t.equal(ana.messenger.contacts.byNostr(BO), toBo)
  t.ok(ana.messenger.thread(toBo).some((m) => m.text === 'hi, privately'))
})

test("someone met in person, a channel, a bridge's radio and yourself are never asked", (t) => {
  const { ana, toBo } = pair()
  const { contacts } = ana.messenger
  t.ok(ana.messenger.canConnect(toBo))
  t.notOk(ana.messenger.canConnect(ana.messenger.addChannel('#club')))
  t.notOk(ana.messenger.canConnect(contacts.add({ name: 'irc', node: '!a7c3e91f' })))
  toBo.verified = 1
  t.notOk(ana.messenger.canConnect(toBo))
  toBo.verified = null
  ana.stream.serve(':bo!u@h PRIVMSG ana :' + invite({ key: ANA, code: newCode() }) + '\r\n')
  t.equal(ana.messenger.asking(toBo), null)
})

// Every text shown.
function texts(node: any): string[] {
  const found: string[] = typeof node.text === 'string' ? [node.text] : []
  for (const child of node.children ?? []) found.push(...texts(child))
  return found
}

// A tap on what says `words`, and the screen drawn again.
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

test('asked to connect: put off, or taken with a tap', async (t) => {
  const { ana, bo, toBo } = pair()
  bo.messenger.connect(bo.messenger.contacts.add({ nick: 'ana' }))
  deliver(bo, ana)
  const ui = new Ui(ana.messenger, {} as never, { compact: true })
  ui.select(toBo)
  ui.render()
  const asks = () => texts(ui.root).includes('bo wants to connect on ekho')
  t.ok(asks())
  await press(ui, 'not now')
  t.notOk(asks())

  // Still there in their info.
  ui.open('contact')
  ui.render()
  await press(ui, 'connect on ekho')
  t.deepStrictEqual(toBo.nostr, [BO])
  t.notOk(texts(ui.root).includes('ask to connect on ekho'))
})
