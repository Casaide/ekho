import EventEmitter from 'bare-events'
import { pieces } from './pieces.ts'
import { readable } from './radio-link.ts'
import b4a from 'b4a'
import type { Duplex } from 'bare-stream'

// IRC lines are capped at 512 bytes including the command and target, so
// text is split well under that.
export const MAX_TEXT = 400

interface Parsed {
  // IRCv3 message tags, unescaped. A key starting with + is a client's.
  tags: Record<string, string>
  nick: string | null
  command: string
  params: string[]
}

// A small IRC client over any duplex stream: a TLS socket in the app, a fake
// in tests. It speaks just what ekho needs - log in, NickServ, join, and
// private messages to nicks and channels.
//
// Events: ready, line (each line the server sends), message ({ from, to, text,
// direct }), notice ({ from, text }), channels ([{ name, users, topic }]),
// login (account), reclaim (account), nick (nick), error, close.
// Who's where: names (channel, nicks), join, part ({ nick, channel }),
// quit ({ nick }), rename ({ from, to }) for nicks other than ours.
// realname ({ nick, realname }), whenever the server says someone's: in a whois,
// in the answer to `who`, and, where it can, as they join or change it.
// whois (nick, Whois | null), the answer to `whois`, null for no such nick.
// An action (`/me`) arrives as a message whose text is `* nick does`.
//
// With a password it logs in during the handshake with SASL PLAIN, and falls
// back to NickServ IDENTIFY where the server doesn't offer SASL. A wrong
// password is an error with code `LOGIN_FAILED`.
//
// A server silent for `quiet` ms is pinged; one silent a further `giveUp` ms is
// taken as gone: closed at once, and the stream destroyed.
//
// A nick left behind by a dropped connection is reclaimed when the password
// is known: log in as `nick_`, ask NickServ to GHOST the old session, then
// take the nick back.
export default class Irc extends EventEmitter {
  stream: Duplex
  nick: string
  account: string
  password: string | null
  realname: string
  channels: string[]
  ready: boolean
  quitting: boolean
  loggedIn: boolean
  quiet: number
  // How long a ping may go unanswered before giving up.
  giveUp: number
  // Whether close has been emitted: once, by the socket or by giving up.
  closed: boolean
  reclaim: () => boolean

  _buffer: string
  _reclaiming: boolean
  _sasl: 'none' | 'asking' | 'done'
  _caps: string[]
  // Whether the server labels messages with the sender's account: a
  // message without one then says they're not logged in.
  accounts: boolean
  // Whether we can change our real name without connecting again.
  setname: boolean
  // CAP REQs not yet answered.
  _asked: number
  _watchdog: ReturnType<typeof setTimeout> | null
  _listing: { name: string; users: number; topic: string }[]
  // When LIST went out or its last line came, 0 once it's answered.
  _listed: number
  _names: Map<string, string[]>
  _whois: Map<string, Whois | null>
  // Channels to ask WHO about: the first is being answered.
  _whos: string[]
  _reclaimTimer: ReturnType<typeof setTimeout> | null

  constructor(
    stream: Duplex,
    opts: {
      nick: string
      password?: string | null
      realname?: string
      channels?: string[]
      quiet?: number
      giveUp?: number
      // Whether a session holding the nick may be taken over: not when it's
      // one of our own linked devices, which holds it for us all.
      reclaim?: () => boolean
    }
  ) {
    super()

    this.stream = stream
    this.nick = opts.nick
    this.account = opts.nick
    this.password = opts.password ?? null
    this.realname = opts.realname ?? opts.nick
    this.channels = opts.channels ?? []
    this.ready = false
    this.quitting = false
    this.loggedIn = false
    this.quiet = opts.quiet ?? 120_000
    this.giveUp = opts.giveUp ?? 30_000
    this.closed = false
    this.reclaim = opts.reclaim ?? (() => true)

    this._buffer = ''
    this._reclaiming = false
    this._reclaimTimer = null
    this._sasl = 'none'
    this._caps = []
    this._asked = 0
    this.accounts = false
    this.setname = false
    this._watchdog = null
    this._listing = []
    this._listed = 0
    this._names = new Map()
    this._whois = new Map()
    this._whos = []

    stream.on('data', (data: Uint8Array) => this._ondata(data))
    // Once closed, what the socket says as it goes is old news.
    stream.on('error', (err: Error) => {
      if (!this.closed) this.emit('error', err)
    })
    stream.on('close', () => this._closed())
  }

  // Send the login. The server answers with 001 when it has accepted the
  // nick, which emits `ready`.
  connect(): void {
    // Ask what the server offers first, for SASL and account tags; one that
    // doesn't know CAP ignores it.
    this._send('CAP LS 302')
    this._send('NICK ' + this.nick)
    this._send('USER ' + this.nick + ' 0 * :' + this.realname)
    this._listen()
  }

  // Is the server still there? A PING, answered by any line within
  // `timeout`. Lines buffered while the app was paused count. No answer:
  // the stream is destroyed, so the connection closes and can be replaced.
  probe(timeout = 5000): Promise<boolean> {
    return new Promise((resolve) => {
      const done = (alive: boolean) => {
        clearTimeout(timer)
        this.off('line', answered)
        resolve(alive)
      }
      const answered = () => done(true)
      const timer = setTimeout(() => {
        done(false)
        this._giveUp()
      }, timeout)
      this.on('line', answered)
      this._send('PING :ekho')
    })
  }

  // Say goodbye and close, as the Link connection interface asks.
  close(): void {
    this.quit()
  }

  // One-off NickServ registration. Servers differ on whether an email is
  // required; pass one when they do.
  register(email: string | null = null): void {
    this.privmsg('NickServ', 'REGISTER ' + this.password + (email ? ' ' + email : ''))
  }

  // Names the account when logged in under another nick, as when reclaiming.
  identify(): void {
    const account = this.nick === this.account ? '' : this.account + ' '
    this.privmsg('NickServ', 'IDENTIFY ' + account + this.password)
  }

  // The channels we're in are only the ones joined here: any other the
  // server puts us in is left as soon as it does (see JOIN below).
  join(channel: string): void {
    if (!this._ours(channel)) this.channels = [...this.channels, channel]
    this._send('JOIN ' + channel)
  }

  part(channel: string): void {
    this.channels = this.channels.filter((c) => c.toLowerCase() !== channel.toLowerCase())
    this._send('PART ' + channel)
  }

  _ours(channel: string): boolean {
    return this.channels.some((c) => c.toLowerCase() === channel.toLowerCase())
  }

  // Ask for the server's channels; they arrive as one `channels` event. Asked
  // again while they're arriving, that one answers both.
  list(): void {
    if (Date.now() - this._listed < LISTS) return
    this._listed = Date.now()
    this._listing = []
    this._send('LIST')
  }

  // Returns how many lines the text took.
  privmsg(target: string, text: string): number {
    const lines = split(text)
    for (const line of lines) this._send('PRIVMSG ' + target + ' :' + line)
    return lines.length
  }

  // An action, as `/me` sends it.
  action(target: string, text: string): void {
    this._send('PRIVMSG ' + target + ' :\x01ACTION ' + pieces(text, MAX_TEXT)[0] + '\x01')
  }

  // Everyone in a channel by their real name, each a `realname` event.
  // One channel is asked about at a time, so a server doesn't take joining
  // many as a flood. Nothing for one we aren't in.
  who(channel: string): void {
    if (!this._ours(channel)) return
    this._whos.push(channel)
    if (this._whos.length === 1) this._send('WHO ' + channel)
  }

  // Our real name from now on. False when this server takes one only as we
  // connect.
  goBy(realname: string): boolean {
    this.realname = realname
    if (!this.setname) return false
    this._send('SETNAME :' + realname)
    return true
  }

  // Who a nick is, answered as a `whois` event.
  whois(nick: string): void {
    this._whois.set(nick.toLowerCase(), {
      nick,
      user: null,
      host: null,
      realname: null,
      server: null,
      account: null,
      channels: [],
      idle: null,
      away: null
    })
    this._send('WHOIS ' + nick)
  }

  quit(reason = 'bye'): void {
    this.quitting = true
    if (this._watchdog !== null) clearTimeout(this._watchdog)
    this._watchdog = null
    this._send('QUIT :' + reason)
    this.stream.end()
  }

  _oncap(msg: Parsed): void {
    const sub = msg.params[1]
    const last = msg.params[msg.params.length - 1]

    if (sub === 'LS') {
      this._caps.push(...last.split(' '))
      // `*` before the list means more lines follow.
      if (msg.params[2] === '*') return
      const offered = (cap: string) => this._caps.some((c) => c === cap || c.startsWith(cap + '='))
      const want: string[] = []
      for (const cap of ['account-tag', 'extended-join', 'setname']) {
        if (offered(cap)) want.push(cap)
      }
      if (this.password && offered('sasl')) want.push('sasl')
      this._asked = want.length
      for (const cap of want) {
        if (cap === 'sasl') this._sasl = 'asking'
        this._send('CAP REQ :' + cap)
      }
      return this._endCaps()
    }

    // One answer per request, naming what it asked for.
    const caps = last.trim().split(' ')
    if (sub === 'ACK') {
      this._asked--
      if (caps.includes('account-tag')) this.accounts = true
      if (caps.includes('setname')) this.setname = true
      if (caps.includes('sasl')) return this._send('AUTHENTICATE PLAIN')
      return this._endCaps()
    }

    if (sub === 'NAK') {
      this._asked--
      if (caps.includes('sasl')) this._sasl = 'none'
      this._endCaps()
    }
  }

  // Negotiation ends once every request is answered and SASL, if asked,
  // is through.
  _endCaps(): void {
    if (this._asked === 0 && this._sasl !== 'asking') this._send('CAP END')
  }

  // Reset the silence timer: ping after `quiet`, give up 30 s after that.
  _listen(pinged = false): void {
    if (this._watchdog !== null) clearTimeout(this._watchdog)
    if (this.quitting) return
    this._watchdog = setTimeout(
      () => {
        this._watchdog = null
        if (pinged) return this._giveUp()
        this._send('PING :ekho')
        this._listen(true)
      },
      pinged ? this.giveUp : this.quiet
    )
    // The socket keeps the app alive; this timer alone shouldn't.
    this._watchdog.unref()
  }

  // The server stopped answering: closed now, not once the socket says so,
  // as a TLS socket over a dead link can take hours to.
  _giveUp(): void {
    const err = new Error('the server stopped answering')
    this.stream.destroy(err)
    if (this.closed) return
    this.emit('error', err)
    this._closed()
  }

  _closed(): void {
    if (this.closed) return
    this.closed = true
    this.ready = false
    if (this._reclaimTimer !== null) clearTimeout(this._reclaimTimer)
    if (this._watchdog !== null) clearTimeout(this._watchdog)
    this._watchdog = null
    this.emit('close')
  }

  _send(line: string): void {
    this.stream.write(b4a.from(line + '\r\n'))
  }

  _ondata(data: Uint8Array): void {
    this._buffer += b4a.toString(data)

    let i
    while ((i = this._buffer.indexOf('\n')) !== -1) {
      const line = this._buffer.slice(0, i).replace(/\r$/, '')
      this._buffer = this._buffer.slice(i + 1)
      if (line === '') continue
      this._listen()
      this.emit('line', line)
      this._online(parse(line))
    }
  }

  _online(msg: Parsed): void {
    switch (msg.command) {
      case 'PING':
        this._send('PONG :' + (msg.params[0] ?? ''))
        return

      case 'CAP':
        return this._oncap(msg)

      case 'AUTHENTICATE':
        if (msg.params[0] === '+') {
          const plain = this.account + '\0' + this.account + '\0' + this.password
          this._send('AUTHENTICATE ' + b4a.toString(b4a.from(plain), 'base64'))
        }
        return

      case '900':
        // The account the server logged us in to: a grouped nick's is
        // its group's.
        this.loggedIn = true
        this.emit('login', msg.params[2] ?? this.account)
        return

      case '903':
        this._sasl = 'done'
        return this._endCaps()

      // SASL aborted, or already done: no login this way, but don't hang.
      case '906':
      case '907':
        if (this._sasl !== 'asking') return
        this._sasl = 'none'
        return this._endCaps()

      case '902':
      case '904':
      case '905': {
        this._sasl = 'none'
        this._endCaps()
        const err = new Error(
          'Login failed for ' + this.account + ': wrong nick or password'
        ) as Error & { code: string }
        err.code = 'LOGIN_FAILED'
        this.emit('error', err)
        return
      }

      case '001':
        this.ready = true
        // Logged in during the handshake already, or ask NickServ now.
        if (this.password && this._sasl !== 'done') this.identify()
        if (this._reclaiming) {
          this.privmsg('NickServ', 'GHOST ' + this.account + ' ' + this.password)
          // Give NickServ a moment to drop the old session.
          this._reclaimTimer = setTimeout(() => {
            this._reclaimTimer = null
            this._send('NICK ' + this.account)
          }, 2000)
        }
        for (const channel of this.channels) this._send('JOIN ' + channel)
        this.emit('ready')
        return

      case '433': {
        // Taken while logging in, and we can prove it's ours: log in under
        // another nick for now, and reclaim it once in.
        if (!this.ready && this.password && !this._reclaiming && this.reclaim()) {
          this._reclaiming = true
          this.nick = this.account + '_'
          this._send('NICK ' + this.nick)
          this.emit('reclaim', this.account)
          return
        }

        this._reclaiming = false
        const err = new Error('Nick already in use: ' + this.account) as Error & { code: string }
        err.code = 'NICK_IN_USE'
        this.emit('error', err)
        return
      }

      case '322':
        // Still arriving, however long it takes.
        this._listed = Date.now()
        this._listing.push({
          name: msg.params[1],
          users: Number(msg.params[2]),
          topic: msg.params[3] ?? ''
        })
        return

      case '323':
        this.emit('channels', this._listing)
        this._listing = []
        this._listed = 0
        return

      case 'NICK':
        if (msg.nick === this.nick) {
          this.nick = msg.params[0]
          if (this.nick === this.account) this._reclaiming = false
          this.emit('nick', this.nick)
        } else {
          this.emit('rename', { from: msg.nick, to: msg.params[0] })
        }
        return

      // NAMES: who's in a channel, over several lines, then 366.
      case '353': {
        const channel = msg.params[2]
        const nicks = this._names.get(channel) ?? []
        for (const name of (msg.params[3] ?? '').split(' ')) {
          if (name) nicks.push(name.replace(/^[@+%&~]+/, ''))
        }
        this._names.set(channel, nicks)
        return
      }

      case '366': {
        const channel = msg.params[1]
        this.emit('names', channel, this._names.get(channel) ?? [])
        this._names.delete(channel)
        return
      }

      case 'JOIN':
        // Some servers put everyone in a channel of their choosing. Nothing
        // public is joined unless the user chose it, so we leave.
        if (msg.nick === this.nick && !this._ours(msg.params[0])) {
          this._send('PART ' + msg.params[0])
          return
        }
        this.emit('join', { nick: msg.nick, channel: msg.params[0] })
        // With `extended-join`: the channel, their account, their real name.
        if (msg.params.length > 2) this._real(msg.nick, msg.params[2])
        return

      case 'SETNAME':
        return this._real(msg.nick, msg.params[0])

      // WHO: a line each, the real name after how many servers away they are.
      case '352':
        return this._real(msg.params[5], (msg.params[7] ?? '').replace(/^\d+ ?/, ''))

      case '315':
      case '403':
      case '442':
        if (msg.params[1]?.toLowerCase() === this._whos[0]?.toLowerCase()) this._nextWho()
        return

      // Not now, or not at all, in place of an answer.
      case '263':
      case '421':
        if (msg.params[1]?.toUpperCase() === 'WHO') this._nextWho()
        if (msg.params[1]?.toUpperCase() === 'LIST') this._listed = 0
        return

      case 'PART':
        this.emit('part', { nick: msg.nick, channel: msg.params[0] })
        return

      case 'QUIT':
        this.emit('quit', { nick: msg.nick })
        return

      case 'NOTICE':
        this.emit('notice', { from: msg.nick, text: msg.params[1] ?? '' })
        return

      case 'PRIVMSG': {
        const to = msg.params[0]
        let text = msg.params[1] ?? ''
        const action = /^\x01ACTION (.*?)\x01?$/.exec(text)
        if (action !== null) text = '* ' + msg.nick + ' ' + action[1]
        // The account is the server's word, and only when we asked for it:
        // a nick alone says nothing about who's typing.
        const account = this.accounts ? msg.tags.account : undefined
        this.emit('message', {
          from: msg.nick,
          to,
          text,
          direct: to.toLowerCase() === this.nick.toLowerCase(),
          ...(account ? { account } : {})
        })
        return
      }

      // WHOIS: its answer comes a line at a time, then 318 to end it.
      case '311':
      case '312':
      case '317':
      case '319':
      case '330':
      case '301':
      case '401':
      case '318':
        return this._onwhois(msg)

      // What else a server says of someone asked about, a bridge how their
      // radio is heard: a numeric of its own, to us, then their nick.
      default:
        if (/^\d{3}$/.test(msg.command)) this._onwhois(msg)
    }
  }

  _nextWho(): void {
    this._whos.shift()
    if (this._whos.length > 0) this._send('WHO ' + this._whos[0])
  }

  _real(nick: string | null, realname: string | undefined): void {
    if (nick) this.emit('realname', { nick, realname: realname ?? '' })
  }

  _onwhois(msg: Parsed): void {
    const key = (msg.params[1] ?? '').toLowerCase()
    const info = this._whois.get(key)
    if (info === undefined) return
    const p = msg.params
    if (msg.command === '318') {
      this._whois.delete(key)
      this.emit('whois', p[1], info)
    } else if (info === null) {
      // No such nick: only the end follows.
    } else if (msg.command === '311') {
      info.user = p[2]
      info.host = p[3]
      info.realname = p[5] ?? null
      this._real(p[1], p[5])
    } else if (msg.command === '312') info.server = p[2]
    else if (msg.command === '317') info.idle = Number(p[2])
    else if (msg.command === '319') info.channels = (p[2] ?? '').split(' ').filter(Boolean)
    else if (msg.command === '330') info.account = p[2]
    else if (msg.command === '301') info.away = p[2] ?? null
    else if (msg.command === '401') this._whois.set(key, null)
    else {
      const line = readable(p.slice(2).join(' ').replace(COLOUR, ''))
      const more = (info.more ??= [])
      if (line !== null && more.length < MORE) more.push([...line].slice(0, LONG).join(''))
    }
  }
}

// How long the server may say nothing of its channels before they're asked for again.
const LISTS = 30_000

// How many lines of a whois we don't know are kept, and how much of each: a
// server can send anything.
const MORE = 20
const LONG = 250
// A colour in IRC text: its mark goes with the control characters, not its number.
const COLOUR = /\x03(\d{1,2}(,\d{1,2})?)?/g

export interface Whois {
  nick: string
  user: string | null
  host: string | null
  realname: string | null
  server: string | null
  // The account they're logged in to, when the server says.
  account: string | null
  channels: string[]
  // Seconds since they last said anything.
  idle: number | null
  away: string | null
  // What else the server said, in its words. Older ekhos don't say it.
  more?: string[]
}

// Whether an answer from another device is one.
export function isWhois(value: any): value is Whois {
  const said = (v: unknown) => v === null || (typeof v === 'string' && v.length <= 512)
  return (
    typeof value?.nick === 'string' &&
    [value.nick, value.user, value.host, value.realname].every(said) &&
    [value.server, value.account, value.away].every(said) &&
    Array.isArray(value.channels) &&
    value.channels.every((c: unknown) => typeof c === 'string') &&
    (value.idle === null || typeof value.idle === 'number') &&
    (value.more === undefined ||
      (Array.isArray(value.more) &&
        value.more.length <= MORE &&
        value.more.every((line: unknown) => line !== null && said(line))))
  )
}

function parse(line: string): Parsed {
  // IRCv3 message tags come first when the server sends them.
  const tags: Record<string, string> = {}
  if (line[0] === '@') {
    const i = line.indexOf(' ')
    for (const tag of line.slice(1, i).split(';')) {
      const eq = tag.indexOf('=')
      if (eq === -1) tags[tag] = ''
      else tags[tag.slice(0, eq)] = untag(tag.slice(eq + 1))
    }
    line = line.slice(i + 1)
  }

  let prefix: string | null = null
  if (line[0] === ':') {
    const i = line.indexOf(' ')
    prefix = line.slice(1, i)
    line = line.slice(i + 1)
  }

  const t = line.indexOf(' :')
  const params = (t === -1 ? line : line.slice(0, t)).split(' ').filter(Boolean)
  const command = params.shift()!
  if (t !== -1) params.push(line.slice(t + 2))

  return { tags, nick: prefix === null ? null : prefix.split('!')[0], command, params }
}

const ESCAPES: Record<string, string> = { ':': ';', s: ' ', r: '\r', n: '\n' }

// A tag value as sent: `\:` is `;`, `\s` a space, any other `\x` is x.
function untag(value: string): string {
  return value.replace(/\\(.?)/g, (_, c: string) => ESCAPES[c] ?? c)
}

function split(text: string): string[] {
  const lines = text.split('\n').flatMap((part) => pieces(part, MAX_TEXT))
  return lines.length ? lines : ['']
}

// A nick as IRC compares them (rfc1459): any case, and `[]\~` the same as
// `{}|^`.
export function ircLower(nick: string): string {
  return nick
    .toLowerCase()
    .replace(/\[/g, '{')
    .replace(/\]/g, '}')
    .replace(/\\/g, '|')
    .replace(/~/g, '^')
}
