import tap from 'bare-tap'
import EventEmitter from 'bare-events'
import fs from 'bare-fs'
import os from 'bare-os'
import path from 'bare-path'
import b4a from 'b4a'
import crypto from 'hypercore-crypto'
import FileRelay, { LARGEST, PIECE, piecesOf } from '../lib/file-relay.ts'
import Files, { KEPT, stored } from '../lib/files.ts'
import type { FileRecord, FilesOptions } from '../lib/files.ts'
import { Folder } from '../lib/downloads.ts'

const { test } = tap
const URL = 'wss://ours.test'

// A relay holding the newest under each key and `d` tag, that takes some down
// when asked by the same key.
class Relay {
  events: Map<string, any>
  sockets: any[]
  // What it says to one, null to take it.
  no: string | null
  // How many it takes before it hangs up.
  takes: number
  frames: any[]
  silent: boolean

  constructor() {
    this.events = new Map()
    this.sockets = []
    this.no = null
    this.takes = Infinity
    this.frames = []
    this.silent = false
  }

  connect(): any {
    const socket: any = new EventEmitter()
    socket.write = (frame: string) => {
      setTimeout(() => this._on(socket, JSON.parse(frame)), 1)
    }
    this.sockets.push(socket)
    return socket
  }

  hangUp() {
    for (const socket of this.sockets.splice(0)) socket.emit('close')
  }

  _on(socket: any, frame: any[]) {
    if (!this.sockets.includes(socket) || this.silent) return
    const [type, a, b] = frame
    this.frames.push(frame)
    const say = (...said: any[]) => socket.emit('data', JSON.stringify(said))
    if (type === 'EVENT' && a.kind === 5) {
      for (const [name, at] of a.tags) {
        if (name === 'a' && at.split(':')[1] === a.pubkey) this.events.delete(at)
      }
      say('OK', a.id, true, '')
    } else if (type === 'EVENT') {
      if (this.no !== null) return say('OK', a.id, false, this.no)
      if (this.takes-- <= 0) return this.hangUp()
      this.events.set([a.kind, a.pubkey, a.tags[0][1]].join(':'), a)
      say('OK', a.id, true, '')
    } else if (type === 'REQ') {
      for (const e of this.events.values()) {
        const asked = b.authors.includes(e.pubkey) && b['#d'].includes(e.tags[0][1])
        if (asked) say('EVENT', a, e)
      }
      say('EOSE', a)
    }
  }
}

async function until(done: () => boolean, ms = 10_000) {
  const end = Date.now() + ms
  while (!done()) {
    if (Date.now() > end) throw new Error('never happened')
    await new Promise((resolve) => setTimeout(resolve, 5))
  }
}

const settle = (ms = 80) => new Promise((resolve) => setTimeout(resolve, ms))

let folders = 0
function folder(t: any) {
  const dir = path.join(os.tmpdir(), 'ekho-relay-' + Date.now() + '-' + folders++)
  fs.mkdirSync(dir, { recursive: true })
  t.teardown(() => fs.rmSync(dir, { recursive: true, force: true }))
  return dir
}

// Someone's phone. What it says waits for the other's ekho to be open, as on
// a relay.
class Phone {
  name: string
  root: string
  relay!: FileRelay
  files!: Files
  records: FileRecord[]
  said: any[]
  waits: string[]
  other: Phone | null
  open!: boolean
  url: string | null
  t: any
  opts: FilesOptions
  answer: number

  constructor(t: any, name: string, opts: FilesOptions = {}) {
    this.t = t
    this.name = name
    this.root = folder(t)
    this.records = []
    this.said = []
    this.waits = []
    this.other = null
    this.url = URL
    this.opts = opts
    this.answer = 5000
    this.start()
    t.teardown(() => this.files.close())
  }

  start() {
    this.open = true
    this.relay = new FileRelay({ answer: this.answer })
    this.files = new Files(
      path.join(this.root, 'moving'),
      new Folder(path.join(this.root, 'got')),
      {
        records: JSON.parse(JSON.stringify(this.records)),
        save: (all) => {
          this.records = JSON.parse(JSON.stringify(all))
        },
        say: (_to, body) => {
          this.said.push(JSON.parse(body))
          this.other!.waits.push(body)
          setTimeout(() => this.other!.hear(), 1)
          return true
        },
        relay: this.relay,
        through: () => this.url,
        every: 1e6,
        ...this.opts
      }
    )
    this.hear()
  }

  hear() {
    if (!this.open) return
    for (const body of this.waits.splice(0)) this.files.hear(this.other!.name, body)
  }

  async close() {
    this.open = false
    await this.files.close()
  }

  // On the relay again, and past the wait after it failed.
  online(relay: Relay) {
    this.relay.attach(URL, relay.connect())
    this.files._rests.clear()
    this.files.go()
  }

  offer(data: Uint8Array, name = 'dog.jpg') {
    const chunks = (async function* () {
      yield data
    })()
    return this.files.offer(this.other!.name, { name, size: data.byteLength, chunks, close() {} })
  }
}

function pair(t: any, opts: FilesOptions = {}) {
  const ana = new Phone(t, 'ana', opts)
  const bo = new Phone(t, 'bo', opts)
  ana.other = bo
  bo.other = ana
  return { ana, bo, relay: new Relay() }
}

const got = (p: Phone) => fs.readFileSync(p.files.records[0].saved!) as Uint8Array

test('a photo goes by the relay two keep to, neither waiting for the other', async (t: any) => {
  const { ana, bo, relay } = pair(t)
  const data = crypto.randomBytes(5 * PIECE + 77)
  await bo.close()
  ana.online(relay)
  const sent = await ana.offer(data)
  await until(() => stored(sent))
  t.equal(relay.events.size, 6)
  t.equal(sent.state, 'offered')
  t.equal(sent.have, 0, 'not with them yet')
  await ana.close()

  bo.start()
  bo.online(relay)
  await until(() => bo.files.records[0]?.held === true)
  t.equal(bo.files.records[0].state, 'offered', 'nothing comes before a yes')
  t.notOk(relay.frames.some(([type]) => type === 'REQ'))
  bo.files.want(bo.files.records[0])
  t.deepStrictEqual(bo.files.waiting(), [], 'no reason to connect')
  await until(() => bo.files.records[0].state === 'done')
  t.ok(b4a.equals(got(bo), data))
  await until(() => relay.events.size === 0)
  t.pass('and is taken down')

  ana.start()
  ana.online(relay)
  await until(() => ana.files.records[0].state === 'done')
  await until(() => fs.readdirSync(path.join(ana.root, 'moving')).length === 0)
})

test('the relay sees no name, no key of theirs and nothing of what it holds', async (t: any) => {
  const { ana, relay } = pair(t)
  ana.online(relay)
  const sent = await ana.offer(b4a.alloc(PIECE * 2, 'secret words '))
  await until(() => stored(sent))
  for (const event of relay.events.values()) {
    const content = b4a.from(event.content, 'base64')
    t.equal(b4a.toString(content, 'latin1').indexOf('secret'), -1)
    t.notOk(JSON.stringify(event).includes(sent.encryption))
    t.notOk(JSON.stringify(event).includes('dog.jpg'))
    t.ok(JSON.stringify(['EVENT', event]).length < 60_000, 'small enough for a relay')
    const [, until] = event.tags.find(([name]: string[]) => name === 'expiration')
    t.ok(Math.abs(Number(until) * 1000 - Date.now() - KEPT) < 60_000)
  }
  const [first, second] = [...relay.events.values()]
  t.notEqual(first.content, second.content)
})

test('with no relay kept to, nothing goes to any', async (t: any) => {
  const { ana, bo, relay } = pair(t)
  ana.url = bo.url = null
  ana.online(relay)
  bo.online(relay)
  await ana.offer(crypto.randomBytes(100))
  await until(() => bo.files.records.length === 1)
  bo.files.want(bo.files.records[0])
  await until(() => ana.files.records[0].state === 'wanted')
  await settle()
  t.equal(relay.frames.length, 0)
  t.deepStrictEqual(ana.files.waiting(), ['bo'], 'it takes connecting')
})

test('one too big for a small server goes straight', async (t: any) => {
  const { ana } = pair(t)
  t.equal(ana.files.relayFor('bo', LARGEST), URL)
  t.equal(ana.files.relayFor('bo', LARGEST + 1), null)
})

test('it goes on from where it was, whoever drops', async (t: any) => {
  const { ana, bo, relay } = pair(t)
  const data = crypto.randomBytes(20 * PIECE)
  relay.takes = 9
  ana.online(relay)
  const sent = await ana.offer(data)
  await until(() => relay.sockets.length === 0)
  await settle()
  t.equal(sent.up, 8)
  await ana.close()

  relay.takes = Infinity
  relay.frames.length = 0
  ana.start()
  ana.online(relay)
  await until(() => stored(ana.files.records[0]))
  t.equal(relay.frames.filter(([type]) => type === 'EVENT').length, 12, 'only the rest')

  bo.online(relay)
  bo.files.want(bo.files.records[0])
  await until(() => bo.files.records[0].have >= 8 * PIECE)
  relay.hangUp()
  await bo.close()
  relay.frames.length = 0
  bo.start()
  bo.online(relay)
  await until(() => bo.files.records[0].state === 'done')
  t.ok(b4a.equals(got(bo), data))
  const first = relay.frames.find(([type]) => type === 'REQ')
  t.notOk(first[2]['#d'].includes('0'), 'not from the start')
})

test('wanted before all of it is there, it comes once it is', async (t: any) => {
  const { ana, bo, relay } = pair(t)
  await ana.offer(crypto.randomBytes(3 * PIECE))
  await until(() => bo.files.records.length === 1)
  bo.online(relay)
  t.equal(bo.files.records[0].held, false)
  bo.files.want(bo.files.records[0])
  await until(() => ana.files.records[0].state === 'wanted')
  ana.online(relay)
  await until(() => bo.files.records[0].state === 'done')
  t.pass()
})

test('lost by the relay, it is left there anew, but not for ever', async (t: any) => {
  const { ana, bo, relay } = pair(t)
  ana.online(relay)
  bo.online(relay)
  const data = crypto.randomBytes(3 * PIECE)
  const sent = await ana.offer(data)
  await until(() => bo.files.records[0]?.held === true)
  relay.events.clear()
  bo.files.want(bo.files.records[0])
  await until(() => bo.files.records[0].state === 'done')
  t.ok(b4a.equals(got(bo), data))

  // One that says it has them and never does.
  relay.events.set = () => relay.events
  const second = await ana.offer(data)
  await until(() => bo.files.records.length === 2 && bo.files.records[1].held === true)
  bo.files.want(bo.files.records[1])
  await until(() => ana.files.relayed(second) === null)
  t.equal(ana.files.relayFor('bo', 1), URL, 'others may still')
  await until(() => bo.files.records[1].held === undefined)
  t.equal(second.state, 'wanted')
  t.deepStrictEqual(ana.files.waiting(), ['bo'], 'straight, then')
  t.deepStrictEqual(bo.files.waiting(), ['ana'])
})

test('a relay that will not have files is not asked again, one that is busy is', async (t: any) => {
  const { ana, bo, relay } = pair(t)
  relay.no = 'rate-limited: slow down'
  ana.online(relay)
  const sent = await ana.offer(crypto.randomBytes(3 * PIECE))
  await until(() => ana.files._rests.size === 1)
  t.equal(ana.files.relayed(sent), URL)
  relay.no = 'blocked: no such kind'
  ana.files._rests.clear()
  ana.files.go()
  await until(() => ana.files.relayed(sent) === null)
  await until(() => bo.files.records[0]?.held === undefined)
  t.pass('and they hear it comes another way')
})

test('one that says nothing holds up neither closing nor the next try', async (t: any) => {
  const { ana, relay } = pair(t)
  await ana.close()
  ana.answer = 300
  ana.start()
  relay.silent = true
  ana.online(relay)
  await ana.offer(crypto.randomBytes(PIECE))
  await until(() => ana.files._rests.size === 1)
  ana.files._rests.clear()
  ana.files.go()
  const from = Date.now()
  await ana.close()
  t.ok(Date.now() - from < 200)
})

test('stopped or refused, it is taken down', async (t: any) => {
  const { ana, bo, relay } = pair(t)
  ana.online(relay)
  bo.online(relay)
  await ana.offer(crypto.randomBytes(3 * PIECE))
  await until(() => bo.files.records[0]?.held === true)
  bo.files.stop(bo.files.records[0])
  await until(() => relay.events.size === 0)

  const second = await ana.offer(crypto.randomBytes(3 * PIECE))
  await until(() => stored(second))
  ana.files.stop(second)
  await until(() => relay.events.size === 0)
  t.pass()
})

test('someone whose ekho knows nothing of it is connected to', async (t: any) => {
  const { ana, bo, relay } = pair(t)
  bo.url = null
  ana.online(relay)
  await ana.offer(crypto.randomBytes(3 * PIECE))
  await until(() => bo.files.records.length === 1)
  bo.files.want(bo.files.records[0])
  await until(() => ana.files.records[0].plain === true)
  t.deepStrictEqual(ana.files.waiting(), ['bo'])
})

test('how a file is sealed and signed for a relay stays the same', async (t: any) => {
  const relay = new Relay()
  const files = new FileRelay({ now: () => 1_700_000_000_000 })
  files.attach(URL, relay.connect())
  await files.put(URL, 'ab'.repeat(32), 3, b4a.from('hello'), 1_700_000_000_000 + KEPT)
  const [event] = relay.events.values()
  t.equal(piecesOf(PIECE + 1), 2)
  t.equal(event.pubkey, '1401a93a81ebe2f07c2aa1be1421cf1fb444febfd7d3a4264d22648158c09b39')
  t.equal(event.content, '4Vr3rnJUuZVQi25Ln8TEkcsrsjaQ')
  t.deepStrictEqual(await files.get(URL, 'ab'.repeat(32), 3, 1), [b4a.from('hello')])
  t.deepStrictEqual(await files.get(URL, 'ab'.repeat(32), 2, 2), [], 'up to the first missing')
})

test('offers heard in another order than said leave it as it was said last', async (t: any) => {
  const { ana, bo, relay } = pair(t)
  await bo.close()
  ana.online(relay)
  const sent = await ana.offer(crypto.randomBytes(3 * PIECE))
  await until(() => stored(sent))
  await ana.close()
  t.equal(bo.waits.length, 2)
  bo.waits.reverse()
  bo.start()
  bo.online(relay)
  t.equal(bo.files.records[0].held, true)
  bo.files.want(bo.files.records[0])
  await until(() => bo.files.records[0].state === 'done')
})

test('once it takes no files, all of them are heard to come straight', async (t: any) => {
  const { ana, bo, relay } = pair(t)
  relay.no = 'blocked: no such kind'
  for (let i = 0; i < 3; i++) await ana.offer(crypto.randomBytes(100 + i))
  await until(() => bo.files.records.length === 3)
  t.ok(bo.files.records.every((r) => r.held === false))
  ana.online(relay)
  await until(() => bo.files.records.every((r) => r.held === undefined))
  t.pass()
})

test('kept to it, not, and again: they hear it each time', async (t: any) => {
  const { ana, bo, relay } = pair(t)
  ana.online(relay)
  const sent = await ana.offer(crypto.randomBytes(PIECE))
  await until(() => bo.files.records[0]?.held === true)
  ana.url = null
  ana.files.go()
  await until(() => bo.files.records[0].held === undefined)
  ana.url = URL
  ana.files.go()
  await until(() => bo.files.records[0].held === true)
  t.equal(sent.up, 1)
  const said = ana.said.length
  ana.files.go()
  t.equal(ana.said.length, said, 'nothing new, nothing said')
})

test('one that hangs up on every piece is given up on for that file', async (t: any) => {
  const { ana, bo, relay } = pair(t)
  relay.takes = 0
  const sent = await ana.offer(crypto.randomBytes(PIECE))
  let tries = 0
  while (ana.files.relayed(sent) !== null && tries++ < 20) {
    ana.online(relay)
    await until(() => relay.sockets.length === 0 && ana.files._runs.size === 0)
  }
  t.equal(tries, 6)
  await until(() => bo.files.records[0].held === undefined)
  t.equal(ana.files.relayFor('bo', 1), URL)
})

test('stopped while the relay is away, it is taken down once it is back', async (t: any) => {
  const { ana, relay } = pair(t)
  ana.online(relay)
  const sent = await ana.offer(crypto.randomBytes(2 * PIECE))
  await until(() => stored(sent))
  relay.hangUp()
  ana.files.stop(sent)
  t.equal(relay.events.size, 2)
  await ana.close()
  ana.start()
  ana.online(relay)
  await until(() => relay.events.size === 0)
  await until(() => ana.files.records[0].down === undefined)
  t.pass()
})

test('a clock put back has neither side say the same for ever', async (t: any) => {
  let ahead = 3_600_000
  const { ana, bo, relay } = pair(t)
  ana.opts = { now: () => Date.now() + ahead }
  await ana.close()
  ana.start()
  await ana.offer(crypto.randomBytes(2 * PIECE))
  await until(() => bo.files.records.length === 1)
  bo.files.want(bo.files.records[0])
  await until(() => ana.files.records[0].state === 'wanted')
  await ana.close()
  ahead = 0
  ana.start()
  ana.online(relay)
  bo.online(relay)
  await until(() => bo.files.records[0].state === 'done')
  t.ok(ana.said.length + bo.said.length < 20)
})

test('wanted before the two kept to a relay, it goes by it once they do', async (t: any) => {
  for (const late of ['ana', 'bo']) {
    const { ana, bo, relay } = pair(t)
    ana.url = bo.url = null
    ana.online(relay)
    bo.online(relay)
    await ana.offer(crypto.randomBytes(2 * PIECE))
    await until(() => bo.files.records.length === 1)
    bo.files.want(bo.files.records[0])
    await until(() => ana.files.records[0].plain === true)
    const order = late === 'ana' ? [bo, ana] : [ana, bo]
    for (const p of order) {
      p.url = URL
      p.files.go()
      await settle(30)
    }
    await until(() => bo.files.records[0].state === 'done')
  }
  t.pass()
})

test('moved to another relay, it is taken off the one before', async (t: any) => {
  const { ana, relay } = pair(t)
  const other = new Relay()
  ana.online(relay)
  const sent = await ana.offer(crypto.randomBytes(2 * PIECE))
  await until(() => stored(sent))
  ana.url = 'wss://other.test'
  ana.relay.attach(ana.url, other.connect())
  ana.files.go()
  await until(() => other.events.size === 2)
  ana.files.go()
  await until(() => relay.events.size === 0)
  t.equal(other.events.size, 2)
})

test('stopped halfway, nothing lands after it was taken down', async (t: any) => {
  for (let i = 0; i < 10; i++) {
    const { ana, relay } = pair(t)
    ana.online(relay)
    const sent = await ana.offer(crypto.randomBytes(8 * PIECE))
    await settle(i * 4)
    ana.files.stop(sent)
    await until(() => sent.down === undefined && ana.files._runs.size === 0)
    await settle(20)
    t.equal(relay.events.size, 0)
  }
})

test('wants heard in another order than said leave it as it was said last', async (t: any) => {
  const { ana, bo, relay } = pair(t)
  bo.url = null
  await ana.offer(crypto.randomBytes(2 * PIECE))
  await until(() => bo.files.records.length === 1)
  await ana.close()
  bo.files.want(bo.files.records[0])
  bo.url = URL
  bo.files.go()
  t.equal(ana.waits.length, 2)
  ana.waits.reverse()
  ana.start()
  t.equal(ana.files.records[0].plain, undefined)
  ana.online(relay)
  bo.online(relay)
  await until(() => bo.files.records[0].state === 'done')
})

test('a piece the relay has already is not a failure', async (t: any) => {
  const { ana, relay } = pair(t)
  relay.no = 'replaced: have newer event'
  ana.online(relay)
  const sent = await ana.offer(crypto.randomBytes(2 * PIECE))
  await until(() => stored(sent))
  t.pass()
})

test('what a relay makes up neither fills the phone nor hides a real piece', async (t: any) => {
  const relay = new Relay()
  const files = new FileRelay()
  const socket = relay.connect()
  files.attach(URL, socket)
  const secret = 'cd'.repeat(32)
  await files.put(URL, secret, 0, b4a.from('hello'), Date.now() + KEPT)
  const [real] = relay.events.values()
  relay.events.set('bad', { ...real, content: '*not base64*' })
  relay.events = new Map([...relay.events].reverse())
  for (let i = 0; i < 500; i++) relay.events.set('more' + i, { ...real })
  relay.events.set('long', { ...real, content: 'A'.repeat(200_000) })
  relay._on(socket, ['EVENT', { kind: 0, id: 'x', pubkey: 'x', tags: [['d', '0']] }])
  let most = 0
  socket.on('data', () => {
    for (const { events } of files._relays.get(URL)!.asked.values()) {
      most = Math.max(most, events.length)
    }
  })
  t.deepStrictEqual(await files.get(URL, secret, 0, 1), [b4a.from('hello')])
  t.equal(most, 3)
  t.deepStrictEqual(await files.get(URL, secret, 1, 1), [])
})
