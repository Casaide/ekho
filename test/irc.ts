import tap from 'bare-tap'
import Irc, { isWhois } from '../lib/irc.ts'
import { whoisText } from '../lib/ui/whois.ts'
import { FakeStream } from './helpers.ts'

const { test } = tap

function client(opts = {}) {
  const stream = new FakeStream()
  const irc = new Irc(stream as never, { nick: 'dom', ...opts })
  return { stream, irc }
}

test('without SASL, identifies with NickServ and joins once welcomed', (t) => {
  const { stream, irc } = client({ password: 'secret', channels: ['#sofiamesh'] })

  let ready = false
  irc.on('ready', () => (ready = true))

  irc.connect()
  t.deepStrictEqual(stream.lines, ['CAP LS 302', 'NICK dom', 'USER dom 0 * :dom'])

  // No SASL on offer: end negotiation, and fall back to NickServ.
  stream.serve(':irc.motaba.net CAP * LS :multi-prefix\r\n')
  t.equal(stream.lines.at(-1), 'CAP END')

  stream.serve(':irc.motaba.net 001 dom :Welcome\r\n')

  t.ok(ready)
  t.ok(irc.ready)
  t.deepStrictEqual(stream.lines.slice(-2), [
    'PRIVMSG NickServ :IDENTIFY secret',
    'JOIN #sofiamesh'
  ])
  irc.quit()
})

test('answers PING', (t) => {
  const { stream } = client()

  stream.serve('PING :irc.motaba.net\r\n')

  t.deepStrictEqual(stream.lines, ['PONG :irc.motaba.net'])
})

test('emits direct and channel messages, across split chunks', (t) => {
  const { stream, irc } = client()
  const messages: unknown[] = []
  irc.on('message', (m) => messages.push(m))

  stream.serve(':ivanp!u@host PRIVMSG dom :hello the')
  stream.serve('re\r\n:georgi!u@host PRIVMSG #sofiamesh :new node up\r\n')

  t.deepStrictEqual(messages, [
    { from: 'ivanp', to: 'dom', text: 'hello there', direct: true },
    { from: 'georgi', to: '#sofiamesh', text: 'new node up', direct: false }
  ])
})

test('registers with NickServ', (t) => {
  const { stream, irc } = client({ password: 'secret' })

  irc.register('dom@example.com')

  t.deepStrictEqual(stream.lines, ['PRIVMSG NickServ :REGISTER secret dom@example.com'])
})

test('reports a nick in use as an error', (t) => {
  const { stream, irc } = client()
  let code = null
  irc.on('error', (err: Error & { code: string }) => (code = err.code))

  stream.serve(':irc.motaba.net 433 * dom :Nickname is already in use\r\n')

  t.equal(code, 'NICK_IN_USE')
})

test('splits long text across lines', (t) => {
  const { stream, irc } = client()

  t.equal(irc.privmsg('ivanp', 'x'.repeat(450)), 2)
  t.equal(stream.lines.length, 2)
})

test('emits every line the server sends', (t) => {
  const { stream, irc } = client()
  const lines: string[] = []
  irc.on('line', (line: string) => lines.push(line))

  stream.serve(':irc.motaba.net 900 dom dom!~dom@host dom :You are now logged in as dom\r\n')

  t.deepStrictEqual(lines, [
    ':irc.motaba.net 900 dom dom!~dom@host dom :You are now logged in as dom'
  ])
})

test('reclaims a nick left behind by a dropped connection', async (t) => {
  const { stream, irc } = client({ password: 'secret' })
  const nicks: string[] = []
  irc.on('nick', (nick: string) => nicks.push(nick))

  irc.connect()
  stream.serve(':irc.motaba.net 433 * dom :Nickname is already in use\r\n')
  t.equal(stream.lines.at(-1), 'NICK dom_')

  stream.serve(':irc.motaba.net 001 dom_ :Welcome\r\n')
  t.deepStrictEqual(stream.lines.slice(-2), [
    'PRIVMSG NickServ :IDENTIFY dom secret',
    'PRIVMSG NickServ :GHOST dom secret'
  ])

  await new Promise((resolve) => setTimeout(resolve, 2100))
  t.equal(stream.lines.at(-1), 'NICK dom')

  stream.serve(':dom_!~dom@host NICK :dom\r\n')
  t.equal(irc.nick, 'dom')
  t.deepStrictEqual(nicks, ['dom'])
})

test('a nick held by one of our own linked devices is never taken over', (t) => {
  const stream = new FakeStream()
  const irc = new Irc(stream as never, { nick: 'dom', password: 'secret', reclaim: () => false })
  let code = null
  irc.on('error', (err: Error & { code: string }) => (code = err.code))

  irc.connect()
  stream.serve(':irc.motaba.net 433 * dom :Nickname is already in use\r\n')

  t.equal(code, 'NICK_IN_USE', 'it waits its turn instead')
  t.notOk(stream.lines.some((l) => l.includes('GHOST') || l === 'NICK dom_'))
})

test('without a password, a nick in use is an error', (t) => {
  const { stream, irc } = client()
  let code = null
  irc.on('error', (err: Error & { code: string }) => (code = err.code))

  irc.connect()
  stream.serve(':irc.motaba.net 433 * dom :Nickname is already in use\r\n')

  t.equal(code, 'NICK_IN_USE')
})

test('lists the server channels, and joins and leaves them', (t) => {
  const { stream, irc } = client()
  let channels: unknown = null
  irc.on('channels', (list: unknown) => (channels = list))

  irc.list()
  irc.join('#sofia')
  irc.part('#sofia')
  stream.serve(':irc.motaba.net 322 dom #sofia 12 :Sofia mesh\r\n')
  stream.serve(':irc.motaba.net 322 dom #varna 3 :\r\n')
  stream.serve(':irc.motaba.net 323 dom :End of /LIST\r\n')

  t.deepStrictEqual(stream.lines, ['LIST', 'JOIN #sofia', 'PART #sofia'])
  t.deepStrictEqual(channels, [
    { name: '#sofia', users: 12, topic: 'Sofia mesh' },
    { name: '#varna', users: 3, topic: '' }
  ])
})

test('asked for the channels again while they arrive, one list answers both', (t) => {
  const { stream, irc } = client()
  const lists: { name: string }[][] = []
  irc.on('channels', (list: { name: string }[]) => lists.push(list))

  irc.list()
  stream.serve(':s 322 dom #sofia 12 :\r\n')
  irc.list()
  stream.serve(':s 322 dom #varna 3 :\r\n:s 323 dom :End\r\n')
  t.deepStrictEqual(stream.lines, ['LIST'])
  t.deepStrictEqual(
    lists.map((l) => l.length),
    [2]
  )

  irc.list()
  stream.serve(':s 263 dom LIST :Try again later\r\n')
  irc.list()
  t.deepStrictEqual(stream.lines, ['LIST', 'LIST', 'LIST'], 'refused, it can be asked again')
})

test('logs in with SASL during the handshake', (t) => {
  const { stream, irc } = client({ password: 'secret', channels: ['#bulgaria'] })
  const logins: string[] = []
  irc.on('login', (account: string) => logins.push(account))

  irc.connect()
  stream.serve(':irc.motaba.net CAP * LS * :multi-prefix\r\n')
  stream.serve(':irc.motaba.net CAP * LS :sasl=PLAIN server-time\r\n')
  t.equal(stream.lines.at(-1), 'CAP REQ :sasl')

  stream.serve(':irc.motaba.net CAP * ACK :sasl\r\n')
  t.equal(stream.lines.at(-1), 'AUTHENTICATE PLAIN')

  stream.serve('AUTHENTICATE +\r\n')
  // base64 of "dom\0dom\0secret"
  t.equal(stream.lines.at(-1), 'AUTHENTICATE ZG9tAGRvbQBzZWNyZXQ=')

  stream.serve(':irc.motaba.net 900 dom dom!~dom@host dom :You are now logged in as dom\r\n')
  stream.serve(':irc.motaba.net 903 dom :SASL authentication successful\r\n')
  t.equal(stream.lines.at(-1), 'CAP END')

  stream.serve(':irc.motaba.net 001 dom :Welcome\r\n')
  // Logged in already, so no NickServ IDENTIFY.
  t.equal(stream.lines.at(-1), 'JOIN #bulgaria')
  t.deepStrictEqual(logins, ['dom'])
  t.ok(irc.loggedIn)
  irc.quit()
})

test('a wrong password is a LOGIN_FAILED error', (t) => {
  const { stream, irc } = client({ password: 'wrong' })
  let code = null
  irc.on('error', (err: Error & { code: string }) => (code = err.code))

  irc.connect()
  stream.serve(':irc.motaba.net CAP * LS :sasl\r\n')
  stream.serve(':irc.motaba.net CAP * ACK :sasl\r\n')
  stream.serve('AUTHENTICATE +\r\n')
  stream.serve(':irc.motaba.net 904 dom :SASL authentication failed\r\n')

  t.equal(code, 'LOGIN_FAILED')
  irc.quit()
})

test('pings a quiet server, and gives up on a silent one', async (t) => {
  const { stream, irc } = client({ quiet: 20 })
  let destroyed: Error | null = null
  ;(stream as any).destroy = (err: Error) => (destroyed = err)
  stream.silent = true

  irc.connect()
  await new Promise((resolve) => setTimeout(resolve, 40))
  t.equal(stream.lines.at(-1), 'PING :ekho')

  // An answer resets the timer.
  stream.serve(':irc.motaba.net PONG irc.motaba.net :ekho\r\n')
  t.equal(destroyed, null)
  irc.quit()
})

test('gives up on a silent server even when its socket never says it closed', async (t) => {
  // A TLS socket over a dead link can wait a long time to close once
  // destroyed: the client mustn't wait with it, still saying it's on.
  const { stream, irc } = client({ quiet: 20, giveUp: 20 })
  let destroyed: Error | null = null
  ;(stream as any).destroy = (err: Error) => (destroyed = err)
  stream.silent = true
  const said: string[] = []
  irc.on('error', (err: Error) => said.push('error: ' + err.message))
  irc.on('close', () => said.push('close'))
  // Two timers, one started by the other: waited for, as a slow machine can
  // be late with the first.
  const closed = new Promise<void>((resolve) => irc.on('close', () => resolve()))

  irc.connect()
  stream.serve(':irc.motaba.net 001 dom :Welcome\r\n')
  t.equal(irc.ready, true)
  await closed
  t.equal(destroyed!.message, 'the server stopped answering')
  t.deepStrictEqual(said, ['error: the server stopped answering', 'close'])
  t.equal(irc.ready, false)

  // The socket's own close, whenever it comes, says nothing more.
  stream.emit('close')
  t.deepStrictEqual(said, ['error: the server stopped answering', 'close'])
})

test('a probe with no answer closes at once too', async (t) => {
  const { stream, irc } = client()
  ;(stream as any).destroy = () => {}
  stream.silent = true
  let closed = 0
  irc.on('error', () => {})
  irc.on('close', () => closed++)
  t.equal(await irc.probe(20), false)
  t.equal(closed, 1)
})

test('reports who is in each channel, and who comes and goes', (t) => {
  const { stream, irc } = client()
  const seen: unknown[] = []
  irc.on('names', (channel: string, nicks: string[]) => seen.push(['names', channel, nicks]))
  for (const event of ['join', 'part', 'quit', 'rename']) {
    irc.on(event, (e: unknown) => seen.push([event, e]))
  }

  stream.serve(':irc.motaba.net 353 dom = #bulgaria :@motaba Dom|mt +ivanp\r\n')
  stream.serve(':irc.motaba.net 353 dom = #bulgaria :sho|mc dom\r\n')
  stream.serve(':irc.motaba.net 366 dom #bulgaria :End of /NAMES list\r\n')
  stream.serve(':georgi!~g@host JOIN #bulgaria\r\n')
  stream.serve(':ivanp!~i@host PART #bulgaria :bye\r\n')
  stream.serve(':sho|mc!~s@host QUIT :gone\r\n')
  stream.serve(':georgi!~g@host NICK :georgi_\r\n')

  t.deepStrictEqual(seen, [
    ['names', '#bulgaria', ['motaba', 'Dom|mt', 'ivanp', 'sho|mc', 'dom']],
    ['join', { nick: 'georgi', channel: '#bulgaria' }],
    ['part', { nick: 'ivanp', channel: '#bulgaria' }],
    ['quit', { nick: 'sho|mc' }],
    ['rename', { from: 'georgi', to: 'georgi_' }]
  ])
})

test('a probe passes on any answer, and drops a connection that gives none', async (t) => {
  const { stream, irc } = client()
  let destroyed: Error | null = null
  ;(stream as any).destroy = (err: Error) => (destroyed = err)
  stream.silent = true
  const errors: string[] = []
  irc.on('error', (err: Error) => errors.push(err.message))

  const alive = irc.probe(50)
  t.equal(stream.lines.at(-1), 'PING :ekho')
  stream.serve(':irc.motaba.net PONG irc.motaba.net :ekho\r\n')
  t.equal(await alive, true)
  t.equal(destroyed, null)

  t.equal(await irc.probe(20), false)
  t.equal(destroyed!.message, 'the server stopped answering')
  t.deepStrictEqual(errors, ['the server stopped answering'])
  irc.quit()
})

test('whois keeps every other line the server has, in its words', (t) => {
  const { stream, irc } = client()
  const answers: any[] = []
  irc.on('whois', (_nick: string, info: unknown) => answers.push(info))

  irc.whois('Hill|mt')
  stream.serve(':s 311 dom Hill|mt ~h mesh.example * :Hill\r\n')
  stream.serve(':s 320 dom Hill|mt :signal \x0304-7.5 dB\x03, \x02direct\x02\r\n')
  stream.serve(':s 337 dom Hill|mt gateway :Old Mill\r\n')
  stream.serve(':s 320 dom kit :of someone else\r\n')
  stream.serve(':s 320 dom Hill|mt :\x02\r\n')
  stream.serve(':s 318 dom Hill|mt :End of /WHOIS list.\r\n')
  stream.serve(':s 320 dom Hill|mt :too late\r\n')
  t.deepStrictEqual(answers[0].more, ['signal -7.5 dB, direct', 'gateway Old Mill'])
  t.ok(whoisText('Hill|mt', answers[0]).endsWith('\nsignal -7.5 dB, direct\ngateway Old Mill'))
  t.ok(isWhois(JSON.parse(JSON.stringify(answers[0]))), 'taken from another device')
  const { more, ...older } = answers[0]
  t.ok(isWhois(older), 'and from an older one')
  t.notOk(isWhois({ ...older, more: [7] }))

  irc.whois('kit')
  for (let i = 0; i < 50; i++) stream.serve(':s 320 dom kit :' + 'a'.repeat(400) + '\r\n')
  stream.serve(':s 318 dom kit :End of /WHOIS list.\r\n')
  t.equal(answers[1].more.length, 20, 'as many as are worth showing')
  t.equal(answers[1].more[0].length, 250)
})

test('whois gathers its answer, and says when there is no such nick', (t) => {
  const { stream, irc } = client()
  const answers: unknown[] = []
  irc.on('whois', (nick: string, info: unknown) => answers.push([nick, info]))

  irc.whois('mirco')
  t.equal(stream.lines.at(-1), 'WHOIS mirco')
  stream.serve(':s 311 dom mirco ~m 64a18efa92.irc * :Mirco R\r\n')
  stream.serve(':s 312 dom mirco irc.motaba.net :Sofia\r\n')
  stream.serve(':s 319 dom mirco :@#bulgaria #sofia\r\n')
  stream.serve(':s 330 dom mirco mirco :is logged in as\r\n')
  stream.serve(':s 317 dom mirco 42 1764200000 :seconds idle\r\n')
  stream.serve(':s 318 dom mirco :End of /WHOIS list.\r\n')

  irc.whois('nobody')
  stream.serve(':s 401 dom nobody :No such nick/channel\r\n')
  stream.serve(':s 318 dom nobody :End of /WHOIS list.\r\n')

  t.deepStrictEqual(answers, [
    [
      'mirco',
      {
        nick: 'mirco',
        user: '~m',
        host: '64a18efa92.irc',
        realname: 'Mirco R',
        server: 'irc.motaba.net',
        account: 'mirco',
        channels: ['@#bulgaria', '#sofia'],
        idle: 42,
        away: null
      }
    ],
    ['nobody', null]
  ])
})

test('an action goes out as one, and comes in as * nick does', (t) => {
  const { stream, irc } = client()
  const got: string[] = []
  irc.on('message', (m: { text: string }) => got.push(m.text))

  irc.action('#bulgaria', 'waves')
  t.equal(stream.lines.at(-1), 'PRIVMSG #bulgaria :\x01ACTION waves\x01')

  stream.serve(':mirco!m@h PRIVMSG #bulgaria :\x01ACTION waves back\x01\r\n')
  t.deepStrictEqual(got, ['* mirco waves back'])
})

test('a channel the server puts us in, and we never chose, is left at once', (t) => {
  const { stream, irc } = client({ channels: ['#city'] })

  const joins: string[] = []
  irc.on('join', (e: { nick: string; channel: string }) => joins.push(e.channel))

  irc.connect()
  stream.serve(':irc.example.net 001 dom :Welcome\r\n')
  stream.serve(':dom!u@host JOIN #lobby\r\n')
  stream.serve(':dom!u@host JOIN :#City\r\n')

  t.equal(stream.lines.at(-1), 'PART #lobby', 'left the one the server chose')
  t.notOk(stream.lines.includes('PART #City'), 'stayed in ours, whatever the case')
  t.deepStrictEqual(joins, ['#City'], 'only ours are told')

  // Someone else joining a channel is no business of ours to leave.
  stream.serve(':ivan!u@host JOIN #lobby\r\n')
  t.equal(stream.lines.at(-1), 'PART #lobby')
  t.equal(stream.lines.filter((l) => l === 'PART #lobby').length, 1)
  irc.quit()
})

test('channels joined and left later are kept as ours', (t) => {
  const { stream, irc } = client()

  irc.connect()
  stream.serve(':irc.example.net 001 dom :Welcome\r\n')
  irc.join('#city')
  stream.serve(':dom!u@host JOIN #city\r\n')
  t.deepStrictEqual(irc.channels, ['#city'])
  t.notOk(stream.lines.includes('PART #city'))

  irc.part('#city')
  t.deepStrictEqual(irc.channels, [])
  irc.quit()
})

test('asks for account tags, with or without a password', (t) => {
  const { stream, irc } = client()
  irc.connect()
  t.equal(stream.lines[0], 'CAP LS 302', 'even without a password')

  stream.serve(':irc.example.net CAP * LS :multi-prefix account-tag sasl\r\n')
  t.equal(stream.lines.at(-1), 'CAP REQ :account-tag', 'no password: no sasl asked')
  stream.serve(':irc.example.net CAP * ACK :account-tag\r\n')
  t.equal(stream.lines.at(-1), 'CAP END')
  irc.quit()
})

test('account tags and SASL together end negotiation once both are done', (t) => {
  const { stream, irc } = client({ password: 'secret' })
  irc.connect()
  stream.serve(':irc.example.net CAP * LS :account-tag sasl=PLAIN\r\n')
  t.deepStrictEqual(stream.lines.slice(-2), ['CAP REQ :account-tag', 'CAP REQ :sasl'])

  stream.serve(':irc.example.net CAP * ACK :account-tag\r\n')
  stream.serve(':irc.example.net CAP * ACK :sasl\r\n')
  t.equal(stream.lines.at(-1), 'AUTHENTICATE PLAIN')
  stream.serve('AUTHENTICATE +\r\n')
  stream.serve(':irc.example.net 900 dom dom!~dom@host dom :You are now logged in as dom\r\n')
  t.notOk(stream.lines.includes('CAP END'), 'not before the login is through')
  stream.serve(':irc.example.net 903 dom :SASL authentication successful\r\n')
  t.equal(stream.lines.filter((l) => l === 'CAP END').length, 1)
  irc.quit()
})

test('login names the account the server logged us in to', (t) => {
  const { stream, irc } = client({ password: 'secret' })
  const logins: string[] = []
  irc.on('login', (account: string) => logins.push(account))
  irc.connect()
  stream.serve(':irc.example.net 900 dom dom!~dom@host domgroup :You are now logged in\r\n')
  t.deepStrictEqual(logins, ['domgroup'])
  irc.quit()
})

test('an aborted SASL still ends negotiation', (t) => {
  const { stream, irc } = client({ password: 'secret' })
  irc.connect()
  stream.serve(':irc.example.net CAP * LS :sasl\r\n')
  stream.serve(':irc.example.net CAP * ACK :sasl\r\n')
  stream.serve(':irc.example.net 906 dom :SASL authentication aborted\r\n')
  t.equal(stream.lines.at(-1), 'CAP END')
  irc.quit()
})

test('a refused account tag still ends negotiation', (t) => {
  const { stream, irc } = client()
  irc.connect()
  stream.serve(':irc.example.net CAP * LS :account-tag\r\n')
  stream.serve(':irc.example.net CAP * NAK :account-tag\r\n')
  t.equal(stream.lines.at(-1), 'CAP END')
  irc.quit()
})

test('a message says the account the server names, and only that', (t) => {
  const { stream, irc } = client()
  const got: any[] = []
  irc.on('message', (m: any) => got.push(m))
  irc.connect()
  stream.serve(':irc.example.net CAP * LS :account-tag\r\n')
  stream.serve(':irc.example.net CAP * ACK :account-tag\r\n')
  stream.serve(':irc.example.net 001 dom :Welcome\r\n')

  stream.serve('@account=maya;time=2026-12-20T10:00:00Z :maya!m@host PRIVMSG dom :hi\r\n')
  stream.serve(':maya!m@host PRIVMSG dom :not logged in\r\n')
  // A tag a client chose starts with +: never the server's word.
  stream.serve('@+account=maya :mallory!m@host PRIVMSG dom :trust me\r\n')
  stream.serve('@account=a\\sb\\:c :x!x@host PRIVMSG dom :escaped\r\n')

  t.equal(got[0].account, 'maya')
  t.equal(got[0].text, 'hi')
  t.equal(got[1].account, undefined)
  t.equal(got[2].account, undefined)
  t.equal(got[3].account, 'a b;c')
  irc.quit()
})

test('an account tag the client never asked for is ignored', (t) => {
  const { stream, irc } = client()
  const got: any[] = []
  irc.on('message', (m: any) => got.push(m))
  irc.connect()
  stream.serve(':irc.example.net CAP * LS :multi-prefix\r\n')
  stream.serve(':irc.example.net 001 dom :Welcome\r\n')
  stream.serve('@account=maya :maya!m@host PRIVMSG dom :hi\r\n')
  t.equal(got[0].account, undefined)
  irc.quit()
})

test('says whether the server labels messages with accounts', (t) => {
  const { stream, irc } = client()
  irc.connect()
  t.equal(irc.accounts, false)
  stream.serve(':irc.example.net CAP * LS :account-tag\r\n')
  stream.serve(':irc.example.net CAP * ACK :account-tag\r\n')
  t.equal(irc.accounts, true)
  irc.quit()
})

test('a long line is split by bytes, never through a letter', (t) => {
  const { stream, irc } = client()
  irc.connect()
  stream.serve(':irc.example.net 001 dom :Welcome\r\n')
  const from = stream.lines.length
  irc.privmsg('joe', 'ж'.repeat(450))
  const sent = stream.lines.slice(from).map((l: string) => l.slice('PRIVMSG joe :'.length))
  t.equal(sent.length, 3)
  t.equal(sent.join('').trim(), 'ж'.repeat(450))
  irc.quit()
})

test('says the real names a server gives, a channel at a time', (t) => {
  const { stream, irc } = client({ channels: ['#one', '#two', '#three'] })
  const reals: unknown[] = []
  irc.on('realname', (r) => reals.push(r))

  irc.who('#one')
  irc.who('#two')
  t.deepStrictEqual(stream.lines, ['WHO #one'], 'the next waits its turn')
  stream.serve(':s 352 dom #one ~ana host s ana H :0 ekho:abc\r\n')
  stream.serve(':s 352 dom #one ~bo host s bo H@ :3 Bo Li\r\n:s 315 dom #one :End\r\n')
  t.deepStrictEqual(stream.lines, ['WHO #one', 'WHO #two'])
  stream.serve(':s 315 dom #two :End\r\n')
  t.equal(stream.lines.length, 2)
  irc.who('#left')
  t.equal(stream.lines.length, 2, "not for one we aren't in")
  irc.who('#one')
  irc.who('#two')
  stream.serve(':s 263 dom WHO :Try again later\r\n')
  t.equal(stream.lines.at(-1), 'WHO #two', 'one put off holds up no other')
  irc.who('#three')
  stream.serve(':s 403 dom #two :No such channel\r\n')
  t.equal(stream.lines.at(-1), 'WHO #three')
  stream.serve(':cy!u@h JOIN #one cy :Cy\r\n:di!u@h JOIN #one\r\n:cy!u@h SETNAME :Cyrus\r\n')

  t.deepStrictEqual(reals, [
    { nick: 'ana', realname: 'ekho:abc' },
    { nick: 'bo', realname: 'Bo Li' },
    { nick: 'cy', realname: 'Cy' },
    { nick: 'cy', realname: 'Cyrus' }
  ])
})

test('changes its real name at once only where the server can', (t) => {
  const { stream, irc } = client({ realname: 'Dom' })
  irc.connect()
  t.equal(stream.lines.at(-1), 'USER dom 0 * :Dom')
  t.equal(irc.goBy('x'), false)
  stream.serve(':s CAP * LS :setname extended-join\r\n')
  t.deepStrictEqual(stream.lines.slice(-2), ['CAP REQ :extended-join', 'CAP REQ :setname'])
  stream.serve(':s CAP dom ACK :extended-join\r\n:s CAP dom ACK :setname\r\n')
  t.equal(stream.lines.at(-1), 'CAP END')
  t.equal(irc.goBy('y'), true)
  t.equal(stream.lines.at(-1), 'SETNAME :y')
  irc.quit()
})
