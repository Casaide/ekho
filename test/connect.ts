import tap from 'bare-tap'
import Irc from '../lib/irc.ts'
import Messenger from '../lib/messenger.ts'
import Ui from '../lib/ui/index.ts'
import { invite, invited, newCode } from '../lib/connect.ts'
import Agreements, { TYPE, say, standing } from '../lib/agreements.ts'
import { brief } from '../lib/brief.ts'
import style from '../lib/ui/style.ts'
import { EACH, directly, whatConnects, whyConnect } from '../lib/ui/contact.ts'
import { npub } from '../lib/npub.ts'
import { FakeNostr, FakeRadio, FakeStream, press, texts } from './helpers.ts'
import { low } from './low.ts'

const { test } = tap

const WAITING = 'Once they say yes, new messages are private.'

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
    nostr: { publicKey: key, secretKey: new Uint8Array(32).fill(1) },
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

test('someone taken off a contact takes their asking with them', (t) => {
  const { ana, bo, toBo } = pair()
  const cy = bo.messenger.contacts.add({ nick: 'cy' })
  bo.messenger.link(cy, { nick: 'ana' })
  ana.messenger.connect(toBo)
  deliver(ana, bo)
  t.ok(bo.messenger.asking(cy))

  bo.messenger.takeOff(cy, { nick: 'ana' })
  t.equal(bo.messenger.asking(cy), null, 'saying yes would give cy the key of ana')
})

test('the line asking to connect', (t) => {
  const code = newCode()
  const text = invite({ key: ANA, code })
  t.ok(text.length <= 150, 'fits in one radio message, bridged too')
  t.deepStrictEqual(invited(text), { key: ANA, code })
  t.equal(invited('hi there'), null)
  t.equal(invited('no thanks, but follow nostr:' + npub(BO)), null, "someone's key, mentioned")
  t.equal(invited('fwd: ' + text), null)
  t.equal(invited(text.replace(npub(ANA), 'npub1' + 'q'.repeat(58))), null, 'a damaged key')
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

test('over the radio, they answer as the node you asked', (t) => {
  const { ana, bo } = pair()
  const radio = new FakeRadio()
  bo.messenger.setRadio(radio as never)
  bo.messenger.node = '!b0b0b0b0'
  const node = ana.messenger.contacts.add({ name: 'Bo', node: '!b0b0b0b0' })
  ana.messenger.connect(node)
  radio.emit('message', {
    from: '!a0a0a0a0',
    name: 'Ana',
    text: ana.messenger.thread(node)[0].text,
    direct: true
  })
  const toAna = bo.messenger.contacts.byNode('!a0a0a0a0')!
  // Saying yes later, with the radio away.
  bo.messenger.node = null
  bo.messenger.connect(toAna, bo.messenger.asking(toAna))
  relay(bo, ana)
  t.deepStrictEqual(node.nostr, [BO])
})

test('a month later their yes still counts', async (t) => {
  const { ana, bo, toBo } = pair()
  ana.messenger.connect(toBo)
  deliver(ana, bo)
  ana.messenger.trim([toBo], ana.messenger.now() + 1000)
  t.equal(ana.messenger.thread(toBo).length, 1, 'the asking stays')
  yes(bo)
  relay(bo, ana)
  t.deepStrictEqual(toBo.nostr, [BO])
  ana.messenger.trim([toBo], ana.messenger.now() + 1000)
  t.equal(ana.messenger.thread(toBo).length, 0, 'answered, it goes as any other')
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

test('a line passed on to somebody else connects nobody', (t) => {
  const { ana, bo } = pair()
  const { contacts } = ana.messenger
  // Bo is saved already, or a stranger: the same.
  const saved = contacts.byNick('bo')!
  ana.messenger.link(saved, { nostr: BO })
  ana.messenger.save(saved, true)
  bo.messenger.link(bo.messenger.contacts.add({ nick: 'ana', saved: true }), { nostr: ANA })

  const eve = contacts.add({ nick: 'eve' })
  ana.messenger.connect(eve)
  const line = ana.stream.lines.find((l) => l.startsWith('PRIVMSG eve'))!
  bo.stream.serve(':ana!u@h ' + line.replace('PRIVMSG eve', 'PRIVMSG bo') + '\r\n')
  t.deepStrictEqual(relay(bo, ana), ['ekho/connect'], 'his ekho answers what looks like hers')
  t.equal(contacts.byNick('eve'), eve)
  t.deepStrictEqual(eve.nostr, [])
  t.deepStrictEqual(saved.nicks, ['bo'])
})

test('an answer with the key of someone saved is said, and joins nobody', (t) => {
  const { ana, bo, toBo } = pair()
  const mira = ana.messenger.contacts.add({ name: 'Mira', nostr: BO, saved: true })
  ana.messenger.connect(toBo)
  deliver(ana, bo)
  yes(bo)
  relay(bo, ana)
  t.equal(ana.messenger.contacts.byNick('bo'), toBo)
  t.equal(ana.messenger.contacts.byNostr(BO), mira)
  t.ok(ana.messenger.thread(toBo).some((m) => m.notice && m.text.includes('Mira')))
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
  // Ours shows as failed, though it arrived.
  for (const m of ana.messenger.thread(toBo)) m.state = 'failed'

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

test('met in person and taken off your contacts: nobody saying they are them becomes them', (t) => {
  const { ana, bo, toBo } = pair()
  const { contacts } = bo.messenger
  const mira = contacts.add({ name: 'Mira', nostr: ANA })
  mira.verified = 5
  mira.proofs = [{ path: 'nostr', key: ANA, how: 'met' }] as never
  const eve = contacts.add({ nick: 'eve' })
  bo.stream.serve(':eve!u@h PRIVMSG bo :' + invite({ key: ANA, code: newCode() }) + '\r\n')
  const ask = bo.messenger.asking(eve)!
  t.equal(bo.messenger.askedAs(ask), mira, 'named before you say yes')
  t.ok(whatConnects(bo.messenger, ask).includes('Mira, who you met in person'))

  // A yes with her key joins nobody by itself.
  const other = ana.messenger.contacts.add({ name: 'Mira', nostr: BO })
  other.verified = 5
  ana.messenger.connect(toBo)
  deliver(ana, bo)
  yes(bo)
  relay(bo, ana)
  t.equal(ana.messenger.contacts.byNostr(BO), other)
  t.equal(toBo.verified, null)
  t.ok(ana.messenger.thread(toBo).some((m) => m.notice && m.text.includes('who you met in person')))

  // Yes to her: hers, saved again, under her name.
  t.equal(bo.messenger.connect(eve, ask), mira)
  t.ok(mira.saved)
  t.equal(mira.name, 'Mira')
})

test('someone met in a private channel, unsaved, is named too', (t) => {
  const { bo } = pair()
  const mira = bo.messenger.contacts.add({ name: 'Mira', nostr: EVE })
  mira.room = 'trail crew'
  const eve = bo.messenger.contacts.add({ nick: 'eve' })
  bo.stream.serve(':eve!u@h PRIVMSG bo :' + invite({ key: EVE, code: newCode() }) + '\r\n')
  t.equal(bo.messenger.askedAs(bo.messenger.asking(eve)!), mira)
})

test('their first private message arriving before their answer joins the same chat', (t) => {
  const { ana, bo, toBo } = pair()
  ana.messenger.connect(toBo)
  deliver(ana, bo)
  yes(bo)
  ana.nostr.hear(BO, 'hi, privately')
  t.equal(ana.messenger.requests().length, 0, 'not known yet')
  relay(bo, ana)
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

test('asked to connect: put off, or taken with a tap', async (t) => {
  const { ana, bo, toBo } = pair()
  bo.messenger.connect(bo.messenger.contacts.add({ nick: 'ana' }))
  deliver(bo, ana)
  const ui = new Ui(ana.messenger, {} as never, { compact: true })
  ui.select(toBo)
  ui.render()
  const asks = () => texts(ui.root).includes('bo wants to connect on ekho')
  t.notOk(asks(), 'said once, by its card')
  // Further up once they write again.
  bo.messenger.send(bo.messenger.contacts.byNick('ana')!, 'are you there?')
  deliver(bo, ana)
  ui.render()
  t.ok(asks())
  await press(ui, 'Not now')
  t.notOk(asks())

  // Still there in their info.
  ui.open('contact')
  ui.render()
  await press(ui, 'Connect on ekho')
  t.deepStrictEqual(toBo.nostr, [BO])
  t.notOk(low(texts(ui.root)).includes('ask to connect on ekho'))
})

test('asking to connect shows as a card on both sides, and says once they say yes', async (t) => {
  const { ana, bo, toBo } = pair()
  const ui = new Ui(ana.messenger, {} as never, { compact: true })
  ui.select(toBo)
  ana.messenger.connect(toBo)
  ui.render()
  const list = (of: Ui) => texts(of._thread._list)
  t.ok(list(ui).includes('You asked bo to connect on ekho'))
  t.ok(list(ui).includes(WAITING))
  t.notOk(
    list(ui).some((s) => s.includes('npub')),
    'not the line that went'
  )
  const [line] = ana.messenger.thread(toBo)
  ui._thread._hold(line)
  ui._thread._sheet.facts = true
  ui.render()
  t.ok(texts(ui._thread._detail).includes(line.text), 'which is in its details')

  deliver(ana, bo)
  const toAna = bo.messenger.contacts.byNick('ana')!
  const theirs = new Ui(bo.messenger, {} as never, { compact: true })
  theirs.select(toAna)
  theirs.render()
  t.ok(list(theirs).includes('ana asked to connect on ekho'))
  t.ok(list(theirs).includes(style.say(whatConnects(bo.messenger, bo.messenger.asking(toAna)!))))
  t.notOk(low(list(ui)).includes('connect'), 'nothing for the one who asked to tap')

  await press(theirs, 'Connect')
  t.deepStrictEqual(toAna.nostr, [ANA])
  relay(bo, ana)
  ui.render()
  theirs.render()
  t.ok(list(ui).includes('Connected. You can chat privately over the internet now'))
  t.ok(list(theirs).includes('Connected. You can chat privately over the internet now'))
  t.notOk(list(ui).includes(WAITING))
  t.notOk(low(list(theirs)).includes('connect'), 'answered')
})

test('asked by someone with a radio, which may be private already, it says what more there is', (t) => {
  const { messenger } = person('ana', ANA)
  const byRadio = messenger.contacts.add({ name: 'bo', node: '!a7c3e91f' })
  const why = whyConnect(byRadio)
  t.equal(why, 'you can chat privately over the internet too.')
  t.ok(messenger.canConnect(byRadio))
})

test('two quick taps on connect say yes once, and keep the chat', (t) => {
  const { ana, bo, toBo } = pair()
  ana.messenger.connect(toBo)
  deliver(ana, bo)
  const { messenger } = bo
  const toAna = messenger.contacts.byNick('ana')!
  const ask = messenger.asking(toAna)!
  t.equal(messenger.connect(toAna, ask), toAna)
  t.equal(messenger.connect(toAna, ask), toAna)
  t.equal(messenger.contacts.get(toAna.id), toAna)
  t.deepStrictEqual(toAna.nostr, [ANA])
  t.ok(messenger.thread(toAna).includes(ask))
  t.deepStrictEqual(relay(bo, ana), ['ekho/connect'])
  messenger.join(toAna, toAna)
  t.ok(messenger.thread(toAna).includes(ask), 'nor is anyone joined to themselves')
})

test('only the last of two asks has the button, and none with nostr off', (t) => {
  const { ana, bo, toBo } = pair()
  const toAna = bo.messenger.contacts.add({ nick: 'ana' })
  const ui = new Ui(ana.messenger, {} as never, { compact: true })
  ui.select(toBo)
  bo.messenger.connect(toAna)
  bo.messenger.connect(toAna)
  deliver(bo, ana)
  ui.render()
  const buttons = () => texts(ui._thread._list).filter((s) => s === 'Connect').length
  t.equal(buttons(), 1)
  ui.setup.nostr = false
  ui.render()
  t.equal(buttons(), 0)
  t.ok(texts(ui._thread._list).includes('Turn on Nostr'))
})

test('the card says they said yes with the radio still the way to them', (t) => {
  const { ana, bo, toBo } = pair()
  ana.messenger.setRadio(new FakeRadio() as never)
  const ui = new Ui(ana.messenger, {} as never, { compact: true })
  ui.select(toBo)
  ana.messenger.connect(toBo)
  deliver(ana, bo)
  // Heard by the radio since: the way to them is the same before and after.
  ana.messenger.link(toBo, { node: '!b0b0b0b0' })
  ana.messenger.heard.mark('!b0b0b0b0')
  ui.render()
  t.ok(
    texts(ui._thread._list).includes(
      'Once they say yes, you can chat privately over the internet too.'
    )
  )
  t.equal(ana.messenger.routeFor(toBo), 'lora')
  yes(bo)
  relay(bo, ana)
  t.equal(ana.messenger.routeFor(toBo), 'lora')
  ui.render()
  t.ok(texts(ui._thread._list).includes('Connected. You can chat privately over the internet now'))
})

test('how an ask stands is never more than is known', (t) => {
  const { ana, toBo } = pair()
  const { messenger } = ana
  const last = () => messenger.thread(toBo).at(-1)!
  const say = (text: string) => ana.stream.serve(':bo!u@h PRIVMSG ana :' + text + '\r\n')
  say(invite({ key: BO, code: newCode() }))
  t.equal(messenger.askStands(toBo, last()), 'waiting')
  messenger.connect(toBo, messenger.asking(toBo))
  t.equal(messenger.askStands(toBo, last()), 'yes')
  say(invite({ key: EVE, code: newCode() }))
  t.equal(messenger.askStands(toBo, last()), 'open', 'with another key: not connected to it')
  say(invite({ key: ANA, code: newCode() }))
  t.equal(messenger.askStands(toBo, last()), null, 'your own line, sent back')
  say('hi')
  t.equal(messenger.askStands(toBo, last()), null)

  // Answered with the key of someone else you know.
  const one = pair()
  one.ana.messenger.contacts.add({ name: 'Mira', nostr: BO, saved: true })
  one.ana.messenger.connect(one.toBo)
  const [ask] = one.ana.messenger.thread(one.toBo)
  t.equal(one.ana.messenger.askStands(one.toBo, ask), 'waiting')
  const updated: unknown[] = []
  one.ana.messenger.on('update', (msg: unknown) => updated.push(msg))
  deliver(one.ana, one.bo)
  yes(one.bo)
  relay(one.bo, one.ana)
  t.equal(one.ana.messenger.askStands(one.toBo, ask), 'open', 'no longer waiting')
  t.ok(updated.includes(ask), 'said to linked devices too')
})

test('asked to connect directly: said what it shows, and taken with a tap', async (t) => {
  const { ana, toBo } = pair()
  ana.messenger.link(toBo, { nostr: BO })
  ana.messenger.save(toBo, true)
  const agreements = new Agreements(ana.messenger, new Uint8Array(32), '0'.repeat(64))
  const ui = new Ui(ana.messenger, {} as never, { compact: true })
  ui.select(toBo)
  ui.render()
  const asks = () => texts(ui.root).includes('bo wants to send photos and files directly')
  t.notOk(asks())
  const ask = say({ on: true, at: 5, wish: 5, seen: 0, acked: 0, by: BO }, null)
  ana.nostr.hearData(BO, { type: TYPE, body: ask })
  ui.render()
  t.ok(asks())
  t.ok(texts(ui.root).includes(style.say(EACH)))
  await press(ui, 'Not now')
  t.notOk(asks())

  ui.open('contact')
  ui.render()
  const way = texts(ui.root)
  t.ok(way.includes('Direct'), 'in the list of how they are reached')
  t.notOk(switched(ui).shows)
  t.ok(way.includes('For photos and files'), 'no messages: they were not met in person')
  t.ok(
    way.some((words) => words.startsWith(style.say(EACH))),
    'and what it means'
  )
  await flip(ui)
  t.equal(standing(toBo), 'both')
  t.ok(switched(ui).shows)
  ana.messenger.across = new Set([toBo.id])
  ui.render()
  t.ok(texts(ui.root).includes('Connected now'))
  await flip(ui)
  t.equal(toBo.direct!.on, false)
  ui._contact._edit()
  t.notOk(low(texts(ui.root)).includes('direct'), 'not while editing')
  ui._contact._edit()
  await flip(ui)
  t.deepStrictEqual(agreements.people(), [], 'they have not said which key yet')
})

test('in a list or a notification an ask is said in words, without its code', (t) => {
  t.equal(brief(invite({ key: BO, code: newCode() })), 'an ask to connect on ekho')
  t.equal(brief('I use ekho to chat privately'), 'I use ekho to chat privately')
})

test('how a direct connection stands, in words', (t) => {
  const { toBo } = pair()
  const now = { connected: false, reach: null }
  t.ok(directly(toBo, 'bo', now).includes('bo has to agree too'))
  const said = { on: true, key: 0, by: ANA, at: 5, wish: 5 }
  toBo.direct = { on: true, no: 0, said, sent: 0, seen: 0, owed: false, has: 0, theirs: null }
  t.ok(directly(toBo, 'bo', now).includes("hasn't been asked yet"))
  toBo.direct.sent = 5
  t.ok(directly(toBo, 'bo', now).includes("hasn't got it yet"))
  toBo.direct.seen = 5
  t.ok(directly(toBo, 'bo', now).includes('waiting for bo'))
  toBo.direct.theirs = { on: true, at: 6, wish: 6, by: BO, key: BO }
  t.ok(directly(toBo, 'bo', now).endsWith('when you chat and both have ekho open.'))
  t.ok(directly(toBo, 'bo', { ...now, reach: 'blocked' }).startsWith("couldn't connect"))
  t.ok(directly(toBo, 'bo', { ...now, reach: 'away' }).includes('once bo opens ekho'))
  t.ok(directly(toBo, 'bo', { ...now, connected: true }).startsWith('connected straight'))
})

// The one switch on the page.
// The switch on someone's page.
function switched(ui: any): any {
  const find = (node: any): any =>
    node.shows !== undefined
      ? node
      : (node.children ?? []).reduce((found: any, child: any) => found ?? find(child), null)
  return find(ui._contact.root)
}

async function flip(ui: any): Promise<void> {
  const find = (node: any): any =>
    (node.children ?? []).some((child: any) => child.shows !== undefined)
      ? node
      : (node.children ?? []).reduce((found: any, child: any) => found ?? find(child), null)
  const node = find(ui._contact.root)
  node.emit('pointerdown', { x: 2, y: 2 })
  node.emit('pointerup', { x: 2, y: 2 })
  await new Promise((resolve) => setTimeout(resolve, 50))
  ui.render()
}
