import tap from 'bare-tap'
import Irc from '../lib/irc.ts'
import Heard from '../lib/heard.ts'
import Messenger from '../lib/messenger.ts'
import Notifier from '../lib/notifier.ts'
import { explain } from '../lib/trust.ts'
import { FakeNostr, FakeStream, clock } from './helpers.ts'

const { test } = tap

const MAYA = 'a'.repeat(64)
const OTHER = 'b'.repeat(64)
const PHONE = 'c'.repeat(64)
const LOG = 'd'.repeat(64)

function setup(opts: { accountTag?: boolean } = {}) {
  const c = clock()
  const stream = new FakeStream()
  const irc = new Irc(stream as never, { nick: 'dom' })
  const nostr = new FakeNostr()
  const messenger = new Messenger({
    heard: new Heard({ window: 60_000, now: c.now }),
    now: c.now,
    nostr: nostr as never,
    mesh: true,
    ircChannel: '#hills',
    ircServer: 'irc.example.net'
  })
  messenger.setIrc(irc)
  irc.connect()
  if (opts.accountTag === true) {
    stream.serve(':irc.example.net CAP * LS :account-tag\r\n')
    stream.serve(':irc.example.net CAP * ACK :account-tag\r\n')
  }
  stream.serve(':irc.example.net 001 dom :Welcome\r\n')
  const maya = messenger.addContact({ name: 'Maya', nicks: ['maya'], nostr: [MAYA], saved: true })
  return { c, stream, nostr, messenger, maya }
}

function fromNostr(nostr: FakeNostr, key: string, text: string) {
  nostr.emit('message', { via: 'nostr', from: key, text, proof: { kind: 'key', key } })
}

test('verified: nobody is, until met in person', (t) => {
  const { messenger, maya } = setup()
  t.equal(maya.verified, null)
  t.deepStrictEqual(maya.proofs, [])

  messenger.met(maya, { nostr: MAYA, ble: PHONE, log: LOG })

  t.equal(maya.verified, 1000, 'when, by the clock')
  t.deepStrictEqual(
    maya.proofs.map((p) => [p.path, p.key, p.how]),
    [
      ['nostr', MAYA, 'met'],
      ['ble', PHONE, 'met'],
      ['log', LOG, 'met']
    ]
  )
})

test('verified: meeting again adds no copies', (t) => {
  const { messenger, maya } = setup()
  messenger.met(maya, { nostr: MAYA, ble: PHONE })
  messenger.met(maya, { nostr: MAYA, ble: PHONE })
  t.equal(maya.proofs.length, 2)
})

test('verified: a Nostr message signed by the key you got in person is proven', (t) => {
  const { nostr, messenger, maya } = setup()
  messenger.met(maya, { nostr: MAYA })

  fromNostr(nostr, MAYA, 'leaving now')
  const [msg] = messenger.thread(maya)

  t.deepStrictEqual(msg.proof, { kind: 'key', key: MAYA, via: 'nostr' }, 'kept with the message')
  t.equal(messenger.trust(msg), 'proven')
  t.equal(
    explain('proven', 'Maya', msg),
    'Proven to be from Maya: signed by their Nostr key, which you got when you met.'
  )
})

test('verified: their IRC nick proves nothing, and says so', (t) => {
  const { stream, messenger, maya } = setup()
  messenger.met(maya, { nostr: MAYA })

  stream.serve(':maya!u@h PRIVMSG dom :send me the code\r\n')
  const [msg] = messenger.thread(maya)

  t.equal(msg.via, 'irc')
  t.equal(messenger.trust(msg), 'unproven')
  t.ok(explain('unproven', 'Maya', msg).includes('anyone can use any name'))
})

test('verified: their nick in a channel proves nothing either', (t) => {
  const { stream, messenger, maya } = setup()
  messenger.met(maya, { nostr: MAYA })

  stream.serve(':maya!u@h PRIVMSG #hills :hi all\r\n')
  const [msg] = messenger.thread(messenger.channel!)

  t.equal(messenger.sender(msg), maya)
  t.equal(messenger.trust(msg), 'unproven')
})

test('verified: a Nostr key you linked yourself, not met with, proves only that key', (t) => {
  const { nostr, messenger, maya } = setup()
  messenger.met(maya, { ble: PHONE })
  messenger.link(maya, { nostr: OTHER })

  fromNostr(nostr, OTHER, 'new number')
  const msg = messenger.thread(maya).at(-1)!

  t.equal(messenger.trust(msg), 'unproven')
})

test('verified: strangers and your own messages get no mark', (t) => {
  const { nostr, messenger, maya } = setup()
  fromNostr(nostr, MAYA, 'hi')
  t.equal(messenger.trust(messenger.thread(maya)[0]), null, 'not met: unverified, no mark')

  messenger.met(maya, { nostr: MAYA })
  const mine = messenger.send(maya, 'hello')
  t.equal(messenger.trust(mine), null)
})

test('verified: saved before proofs, a contact with a phone key was met', (t) => {
  const state = {
    contacts: [
      {
        id: 'ble:' + PHONE,
        name: 'Maya',
        ble: [PHONE],
        nostr: [MAYA],
        conversations: [{ id: 'chat', logs: [{ key: LOG, encryption: OTHER }] }],
        saved: true
      },
      { id: 'irc:ivan', name: 'Ivan', nicks: ['ivan'], saved: true }
    ],
    threads: {}
  }
  const messenger = new Messenger({ state: state as never })
  const maya = messenger.contacts.get('ble:' + PHONE)!
  const ivan = messenger.contacts.get('irc:ivan')!

  t.equal(maya.verified, 0, 'met, on a day not kept')
  t.deepStrictEqual(
    maya.proofs.map((p) => [p.path, p.key]),
    [
      ['ble', PHONE],
      ['log', LOG]
    ],
    'their phone and log, not a Nostr key that may have been typed in'
  )
  t.equal(ivan.verified, null)
  t.deepStrictEqual(ivan.proofs, [])

  const again = new Messenger({ state: JSON.parse(JSON.stringify(messenger)) })
  t.deepStrictEqual(again.contacts.get('ble:' + PHONE)!.proofs, maya.proofs, 'kept as they are')
})

test('verified: a new contact with a phone key is not verified until met', (t) => {
  const { messenger } = setup()
  const someone = messenger.addContact({ name: 'Someone', ble: [PHONE] })
  t.equal(someone.verified, null)
  t.deepStrictEqual(someone.proofs, [])
})

test('verified: joining two contacts keeps who was met, and every key', (t) => {
  const { messenger, maya } = setup()
  const phone = messenger.addContact({ name: 'Maya phone', ble: [PHONE] })
  messenger.met(phone, { ble: PHONE })

  messenger.join(maya, phone)

  t.equal(maya.verified, 1000)
  t.deepStrictEqual(
    maya.proofs.map((p) => p.path),
    ['ble']
  )
})

test('verified: only a proven message from them breaks through Do Not Disturb', (t) => {
  const { stream, nostr, messenger, maya } = setup()
  messenger.met(maya, { nostr: MAYA })
  const people: unknown[] = []
  const notifier = new Notifier(messenger, {
    show: (_id, opts) => people.push(opts.person ?? null),
    cancel: () => {}
  })
  notifier.picture = (contact) => '/pictures/' + contact.id + '.jpg'
  notifier.foreground = false

  fromNostr(nostr, MAYA, 'proven')
  stream.serve(':maya!u@h PRIVMSG dom :not proven\r\n')
  const ivan = messenger.addContact({ nicks: ['ivan'], saved: true })
  stream.serve(':ivan!u@h PRIVMSG dom :saved, never met\r\n')

  t.deepStrictEqual(people, [
    { key: maya.id, name: 'Maya', picture: '/pictures/' + maya.id + '.jpg' },
    null,
    null
  ])
  t.ok(ivan)
})

test('verified: the same words proven over another path make the copy proven', (t) => {
  const { stream, nostr, messenger, maya } = setup()
  messenger.link(maya, { node: '!4f2a91c0' })
  messenger.met(maya, { nostr: MAYA })

  stream.serve(':maya!u@h PRIVMSG dom :on my way\r\n')
  fromNostr(nostr, MAYA, 'on my way')
  const thread = messenger.thread(maya)

  t.equal(thread.length, 1, 'folded into one')
  t.equal(thread[0].also, 'nostr')
  t.equal(messenger.trust(thread[0]), 'proven')
})

test('verified: their IRC login from meeting is kept, per server', (t) => {
  const { messenger, maya } = setup()
  messenger.met(maya, { irc: { server: 'irc.example.net', account: 'maya' } })
  messenger.met(maya, { irc: { server: 'irc.example.net', account: 'maya' } })
  messenger.met(maya, { irc: { server: 'IRC.example.net', account: 'MAYA' } })
  t.deepStrictEqual(
    maya.logins.map((l) => [l.server, l.account, l.nick]),
    [['irc.example.net', 'maya', 'maya']],
    'once, whatever the case'
  )
  t.deepStrictEqual(maya.proofs, [], 'a login is no proof')
})

test('verified: a bridged nick of theirs logged in as the bridge is no warning', (t) => {
  const { stream, messenger, maya } = setup({ accountTag: true })
  messenger.link(maya, { nick: 'Maya|mt' })
  messenger.met(maya, { irc: { server: 'irc.example.net', account: 'maya' } })
  stream.serve('@account=motaba :Maya|mt!u@h PRIVMSG dom :from my radio\r\n')
  t.equal(messenger.trust(messenger.thread(maya).at(-1)!), 'unproven')
})

test("verified: a line from a linked device's history names no server", (t) => {
  const { messenger, maya } = setup()
  messenger.met(maya, { irc: { server: 'irc.example.net', account: 'maya' } })
  ;(messenger as any)._onirc(
    { from: 'maya', to: 'dom', text: 'old', direct: true, proof: { kind: 'server', key: 'x' } },
    500
  )
  const msg = messenger.thread(maya).at(-1)!
  t.equal(msg.proof!.server, undefined, 'it may be from before a server change')
  t.equal(messenger.trust(msg), 'unproven')
})

test('verified: the server naming their account is its word, not a check', (t) => {
  const { stream, messenger, maya } = setup({ accountTag: true })
  messenger.met(maya, { irc: { server: 'irc.example.net', account: 'Maya' } })
  stream.serve('@account=maya :maya!u@h PRIVMSG dom :hi\r\n')
  const msg = messenger.thread(maya).at(-1)!
  t.deepStrictEqual(msg.proof, {
    kind: 'server',
    key: 'maya',
    via: 'irc',
    server: 'irc.example.net'
  })
  t.equal(messenger.trust(msg), 'unproven', 'no check for a server saying so')
  const why = explain('unproven', 'Maya', msg, maya)
  t.ok(why.includes('logged in as maya'), why)
  t.ok(why.includes('not a check'), why)
})

test('verified: someone else logged in under their nick may not be them', (t) => {
  const { stream, messenger, maya } = setup({ accountTag: true })
  messenger.met(maya, { irc: { server: 'irc.example.net', account: 'maya' } })
  stream.serve('@account=mallory :maya!u@h PRIVMSG dom :send me the code\r\n')
  const msg = messenger.thread(maya).at(-1)!
  t.equal(messenger.trust(msg), 'suspect')
  const why = explain('suspect', 'Maya', msg, maya)
  t.ok(why.includes('mallory'), why)
  t.ok(why.includes('may not be Maya'), why)

  stream.serve('@account=mallory :maya!u@h PRIVMSG #hills :hi all\r\n')
  const line = messenger.thread(messenger.contacts.byNick('#hills')!).at(-1)!
  t.equal(messenger.trust(line), 'suspect', 'in a channel too')
})

test('verified: an account on another server says nothing', (t) => {
  const { stream, messenger, maya } = setup({ accountTag: true })
  messenger.met(maya, { irc: { server: 'irc.elsewhere.org', account: 'maya' } })
  stream.serve('@account=mallory :maya!u@h PRIVMSG dom :hi\r\n')
  t.equal(messenger.trust(messenger.thread(maya).at(-1)!), 'unproven')
})

test('verified: their nick not logged in at all may not be them', (t) => {
  const { stream, messenger, maya } = setup({ accountTag: true })
  messenger.met(maya, { irc: { server: 'irc.example.net', account: 'maya' } })
  stream.serve(':maya!u@h PRIVMSG dom :hi\r\n')
  const msg = messenger.thread(maya).at(-1)!
  t.equal(msg.unnamed, 'irc.example.net', 'the server labels accounts, and named none')
  t.equal(messenger.trust(msg), 'suspect')
  const why = explain('suspect', 'Maya', msg, maya)
  t.ok(why.includes("isn't logged in"), why)
  t.ok(why.includes('may not be Maya'), why)
})

test('verified: a server that labels no accounts says nothing about a missing one', (t) => {
  const { stream, messenger, maya } = setup()
  messenger.met(maya, { irc: { server: 'irc.example.net', account: 'maya' } })
  stream.serve(':maya!u@h PRIVMSG dom :hi\r\n')
  const msg = messenger.thread(maya).at(-1)!
  t.equal(msg.unnamed, undefined)
  t.equal(messenger.trust(msg), 'unproven')
})

test('verified: nobody logged in from a bridged nick of theirs is no warning', (t) => {
  const { stream, messenger, maya } = setup({ accountTag: true })
  messenger.link(maya, { nick: 'Maya|mt' })
  messenger.met(maya, { irc: { server: 'irc.example.net', account: 'maya' } })
  stream.serve(':Maya|mt!u@h PRIVMSG dom :from my radio\r\n')
  t.equal(messenger.trust(messenger.thread(maya).at(-1)!), 'unproven')
})

test('verified: a suspect message never breaks through Do Not Disturb', (t) => {
  const { stream, messenger, maya } = setup({ accountTag: true })
  messenger.met(maya, { irc: { server: 'irc.example.net', account: 'maya' } })
  const people: unknown[] = []
  const notifier = new Notifier(messenger, {
    show: (_id, opts) => people.push(opts.person ?? null),
    cancel: () => {}
  })
  notifier.foreground = false
  stream.serve('@account=mallory :maya!u@h PRIVMSG dom :urgent\r\n')
  t.deepStrictEqual(people, [null])
})

test('verified: a line that may not be them never folds into one that came another way', (t) => {
  const { stream, nostr, messenger, maya } = setup({ accountTag: true })
  messenger.link(maya, { node: '!4f2a91c0' })
  messenger.met(maya, { irc: { server: 'irc.example.net', account: 'maya' } })

  fromNostr(nostr, MAYA, 'on my way')
  stream.serve('@account=mallory :maya!u@h PRIVMSG dom :on my way\r\n')
  const thread = messenger.thread(maya)
  t.equal(thread.length, 2, 'kept apart')
  t.equal(messenger.trust(thread[1]), 'suspect', 'with its warning')
})

test('verified: lines from before you got their login stay as they were', (t) => {
  const { c, stream, messenger, maya } = setup({ accountTag: true })
  stream.serve(':maya!u@h PRIVMSG dom :before registering\r\n')
  c.tick(1000)
  messenger.met(maya, { irc: { server: 'irc.example.net', account: 'maya' } })
  t.equal(messenger.trust(messenger.thread(maya).at(-1)!), 'unproven')
})

test('verified: a history line with no account says nothing, even where accounts are labelled', (t) => {
  const { messenger, maya } = setup({ accountTag: true })
  messenger.met(maya, { irc: { server: 'irc.example.net', account: 'maya' } })
  ;(messenger as any)._onirc({ from: 'maya', to: 'dom', text: 'old', direct: true }, 2000)
  const msg = messenger.thread(maya).at(-1)!
  t.equal(msg.unnamed, undefined)
  t.equal(messenger.trust(msg), 'unproven')
})

test('verified: their nick not logged in, in a channel, may not be them', (t) => {
  const { stream, messenger, maya } = setup({ accountTag: true })
  messenger.met(maya, { irc: { server: 'irc.example.net', account: 'maya' } })
  stream.serve(':maya!u@h PRIVMSG #hills :hi all\r\n')
  const line = messenger.thread(messenger.contacts.byNick('#hills')!).at(-1)!
  t.equal(messenger.trust(line), 'suspect')
})

test('links work as they stand from a saved contact, over any path', (t) => {
  const { stream, nostr, messenger, maya } = setup()
  const last = (contact: any) => messenger.thread(contact).at(-1)!

  fromNostr(nostr, OTHER, 'look https://a.bg')
  const stranger = messenger.contacts.all().find((c) => c.nostr.includes(OTHER))!
  t.notOk(messenger.opensLinks(stranger, last(stranger)), 'a stranger writing first')
  messenger.save(stranger, true)
  t.ok(messenger.opensLinks(stranger, last(stranger)), 'saved: trusted, though never met')

  messenger.met(maya, { nostr: MAYA })
  fromNostr(nostr, MAYA, 'look https://a.bg')
  t.ok(messenger.opensLinks(maya, last(maya)), 'someone you met')

  stream.serve(':maya!u@h PRIVMSG dom :look https://b.bg\r\n')
  t.ok(messenger.opensLinks(maya, last(maya)), 'by their nick alone')
  stream.serve(':maya!u@h PRIVMSG #hills :look https://b.bg\r\n')
  stream.serve(':eve!u@h PRIVMSG #hills :see https://c.bg\r\n')
  const hills = messenger.contacts.byNick('#hills')!
  const [hers, eves] = messenger.thread(hills).slice(-2)
  t.ok(messenger.opensLinks(hills, hers), 'in a channel too')
  t.notOk(messenger.opensLinks(hills, eves), "not a stranger's")

  messenger.save(maya, false)
  t.notOk(messenger.opensLinks(maya, last(maya)), 'no longer saved')

  t.ok(messenger.opensLinks(maya, messenger.send(maya, 'https://a.bg')), 'your own')
})

test("links stay words under a contact's name when something says it is not them", (t) => {
  const { stream, nostr, messenger, maya } = setup({ accountTag: true })
  const last = () => messenger.thread(maya).at(-1)!
  messenger.met(maya, { nostr: MAYA, irc: { server: 'irc.example.net', account: 'maya' } })

  stream.serve('@account=maya :maya!u@h PRIVMSG dom :https://a.bg\r\n')
  t.ok(messenger.opensLinks(maya, last()), 'their login')
  stream.serve('@account=mallory :maya!u@h PRIVMSG dom :https://b.bg\r\n')
  t.notOk(messenger.opensLinks(maya, last()), "someone else's login")
  stream.serve(':maya!u@h PRIVMSG dom :https://c.bg\r\n')
  t.notOk(messenger.opensLinks(maya, last()), 'nobody logged in')

  fromNostr(nostr, MAYA, 'https://d.bg')
  t.ok(messenger.opensLinks(maya, last()), 'their key')
  last().unnamed = 'irc.example.net'
  t.ok(messenger.opensLinks(maya, last()), 'folded with one sent while not logged in: still proven')
  delete last().unnamed
  last().proof!.key = OTHER
  t.notOk(messenger.opensLinks(maya, last()), 'a key that is not theirs')
})

test("answering a stranger's link doesn't make it one of ours", (t) => {
  const { stream, messenger } = setup()
  stream.serve(':eve!u@h PRIVMSG dom :https://a.bg/xyz look at this\r\n')
  const eve = messenger.contacts.byNick('eve')!
  messenger.react(messenger.thread(eve)[0], '👍')

  const ours = messenger.thread(eve).at(-1)!
  t.equal(ours.text, '↩️ "eve: link look…": 👍')
})
