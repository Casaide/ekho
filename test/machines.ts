import tap from 'bare-tap'
import EventEmitter from 'bare-events'
import b4a from 'b4a'
import PrivateNtfyCarrier from 'anypath/ntfy/private'
import { keys } from 'anypath/keys'
import { hello, invite, parseHello, parseInvite, type Way } from 'anypath/ways'
import { decrypt, deviceKeys } from 'anypath/push'
import Machines, { type MachinesState, type Opener } from '../lib/machines.ts'
import Messenger from '../lib/messenger.ts'
import Notifier from '../lib/notifier.ts'
import Hub from '../lib/hub.ts'
import Mirror from '../lib/mirror.ts'
import Contacts from '../lib/contacts.ts'
import { clean } from '../lib/saved.ts'
import { portable } from '../lib/restore.ts'
import { wentPrivate, allPrivate } from '../lib/ui/privacy.ts'
import parse from '../packages/bare-unifiedpush-android/state.js'
import { FakeLog, clock, settle } from './helpers.ts'

const { test } = tap

const INBOX = 'https://ntfy.example.org/upinbox'
const START = 1_800_000_000_000

// The push addon and the push apps behind it: what's pushed to an address is
// opened with the phone's key and kept, as the Java side does.
class FakePush extends EventEmitter {
  apps: string[]
  chosen: string | null
  device: ReturnType<typeof deviceKeys>
  regs: Record<string, { distributor: string; endpoint?: string; status: string; reason?: string }>
  about: Record<string, string>
  asked: number
  opener: Opener | null
  files: { name: string; body: string }[]
  front: boolean
  // Whether the push app answers at once.
  answers: boolean

  constructor(apps: string[]) {
    super()
    this.apps = apps
    this.chosen = null
    this.device = deviceKeys()
    this.regs = {}
    this.about = {}
    this.asked = 0
    this.opener = null
    this.files = []
    this.front = false
    this.answers = true
  }

  distributors() {
    return this.apps.map((id) => ({ id, name: id }))
  }

  state() {
    return { distributor: this.chosen }
  }

  senders() {
    const none = Object.keys(this.regs).length === 0
    return parse.senders(
      JSON.stringify({
        senders: this.regs,
        ...(none ? {} : { p256dh: this.device.publicKey, auth: this.device.auth })
      })
    )
  }

  addSender(id: string, distributor: string, _vapid: string, about: string) {
    this.asked++
    this.about[id] = about
    // One it has: the push app says the same address again.
    if (this.regs[id]?.distributor === distributor && this.regs[id].endpoint) return
    this.regs[id] = { distributor, status: 'none' }
    if (this.answers) this.give(id, 'https://push.example.org/' + distributor + id.slice(0, 8))
  }

  give(id: string, endpoint: string) {
    this.regs[id] = { ...this.regs[id], endpoint, status: 'on' }
    this.emit('senders')
  }

  removeSender(id: string) {
    delete this.regs[id]
  }

  setOpener(opener: Opener | null) {
    this.opener = opener
  }

  waiting() {
    return [...this.files]
  }

  taken(names: string[]) {
    this.files = this.files.filter((f) => !names.includes(f.name))
  }

  onScreen(on: boolean) {
    this.front = on
  }

  // A push server's side: 410 for an address that's gone.
  receive(url: string, body: Uint8Array): number {
    if (!Object.values(this.regs).some((r) => r.endpoint === url)) return 410
    const plain = decrypt(this.device, body)
    if (plain === null) return 201
    this.files.push({ name: 'm' + this.files.length + Math.random(), body: b4a.toString(plain) })
    this.emit('messages')
    return 201
  }
}

// Topics on a server: what's posted goes to whoever follows one.
class Topics {
  sockets: { path: string; socket: any }[]
  posts: { url: string; text: string }[]
  down: boolean

  constructor() {
    this.sockets = []
    this.posts = []
    this.down = false
  }

  net() {
    return {
      open: (url: string) => {
        const socket: any = new EventEmitter()
        socket.end = () => {}
        this.sockets.push({ path: new URL(url).pathname, socket })
        queueMicrotask(() => socket.emit('data', JSON.stringify({ event: 'open', time: 1 })))
        return socket
      },
      publish: async (url: string, text: string) => {
        if (this.down) throw new Error('unreachable')
        this.posts.push({ url, text })
        const topic = new URL(url).pathname.slice(1)
        const line = {
          event: 'message',
          id: 'i' + this.posts.length,
          time: 2,
          topic,
          message: text
        }
        for (const { path, socket } of this.sockets) {
          if (path.includes(topic)) socket.emit('data', JSON.stringify(line))
        }
        return { status: 200, id: line.id }
      }
    }
  }
}

// A phone's ekho and a machine (anypath's own end) on the same server.
function setup(
  opts: {
    apps?: string[]
    state?: MachinesState | null
    messenger?: Messenger
    push?: FakePush
    load?: (() => Promise<any>) | null
    linked?: () => boolean
    leaving?: () => boolean
    phone?: Uint8Array
  } = {}
) {
  const time = clock(START)
  const topics = new Topics()
  const push = opts.push ?? new FakePush(opts.apps ?? ['ntfy'])
  const post = async (url: string, init: { body: Uint8Array }) => ({
    status: push.receive(url, init.body),
    headers: { get: () => null }
  })
  const phone = keys(opts.phone)
  const messenger = opts.messenger ?? new Messenger({ now: time.now })
  let saves = 0
  let saving = true
  let loads = 0
  const machines = new Machines(messenger, {
    secret: phone.secret,
    secretHex: b4a.toString(phone.secret, 'hex'),
    ntfy: topics.net(),
    post,
    load:
      opts.load === undefined
        ? async () => {
            loads++
            return push as never
          }
        : opts.load,
    name: () => 'Ana',
    notificationId: (contact) => contact.id.length,
    save: () => {
      saves++
      return saving
    },
    linked: opts.linked,
    leaving: opts.leaving,
    state: opts.state,
    now: time.now
  })

  const nas = keys()
  let way: Way | null = null
  const heard: { text: string; from: string }[] = []
  const named: (string | undefined)[] = []
  const server = new PrivateNtfyCarrier(nas.secret, topics.net(), post, {
    inbox: INBOX,
    way: (key) => (key === phone.key ? way : null),
    now: time.now
  })
  server.on('message', (m: any) => {
    const said = m.data === undefined ? null : parseHello(m.data)
    if (said !== null) way = said.way
    else {
      heard.push({ text: m.text, from: m.from })
      named.push(m.answering)
    }
  })
  const address = { key: nas.key, inbox: INBOX, name: 'nas' }
  const say = (text: string, choices?: string[]) => {
    const to = { channel: false, addresses: { 'ntfy-private': [phone.key] } }
    return server.send(to, { text, choices })
  }
  return {
    time,
    topics,
    push,
    phone,
    messenger,
    machines,
    server,
    nas,
    address,
    heard,
    named,
    say,
    way: () => way,
    loads: () => loads,
    saves: () => saves,
    cantSave: () => (saving = false)
  }
}

test('a machine added is told where to write, writes, and is answered', async (t) => {
  const s = setup()
  const contact = s.messenger.addMachine(parseInvite(invite(s.address))!)
  await settle()

  t.equal(contact.name, 'nas')
  t.ok(contact.saved)
  t.equal(s.machines.status(contact), 'told', 'nothing says it knows yet')
  t.ok('push' in s.way()!, 'an address of its own')
  t.equal(s.push.about[s.nas.key], 'nas', 'named to the push app')

  s.say('disk is 91% full')
  await settle()
  const [msg] = s.messenger.thread(contact)
  t.equal(msg.text, 'disk is 91% full')
  t.equal(msg.via, 'ntfy-private')
  t.equal(msg.state, 'received')
  t.equal(s.messenger.trust(msg), 'proven')
  t.ok(s.messenger.opensLinks(contact, msg))
  t.equal(s.push.files.length, 0, 'gone from the addon once saved')
  t.equal(s.machines.status(contact), 'on', 'it wrote, so it knows')

  const answer = s.messenger.send(contact, 'clean up')
  t.equal(answer.via, 'ntfy-private')
  await settle()
  t.equal(answer.state, 'sent')
  t.deepStrictEqual(s.heard, [{ text: 'clean up', from: s.phone.key }])
})

test('a question over ntfy waits for an answer, which names it', async (t) => {
  const s = setup()
  const contact = s.messenger.addMachine(s.address)
  await settle()
  const sent = s.say('restart?\n\nAnswer: yes / no', ['yes', 'no'])
  await settle()
  const [asked] = s.messenger.thread(contact)
  t.deepStrictEqual(s.messenger.choices(asked), ['yes', 'no'])
  s.messenger.reply(asked, 'no')
  await settle()
  t.equal(s.messenger.choices(asked), null)
  t.deepStrictEqual(s.heard, [{ text: 'no', from: s.phone.key }])
  t.deepStrictEqual(s.named, [sent.ref])
})

test('it is private, and nothing else about it is', (t) => {
  const s = setup()
  const contact = s.messenger.addMachine(s.address)
  t.ok(allPrivate(s.messenger, contact))
  t.ok(wentPrivate(s.messenger, contact, { via: 'ntfy-private' }))
  t.equal(s.messenger.routeFor(contact), 'ntfy-private')
  t.notEqual(s.messenger.route(), 'ntfy-private', 'and it is no way to anyone else')
  t.deepStrictEqual(contact.nostr, [], 'its key is no nostr address: it reads no relay')
})

test('the server sees neither who writes nor what', async (t) => {
  const s = setup()
  const contact = s.messenger.addMachine(s.address)
  await settle()
  s.messenger.send(contact, 'open the garage')
  await settle()
  t.equal(s.topics.posts.length, 2)
  for (const { text } of s.topics.posts) {
    t.notOk(text.includes(s.phone.key))
    t.notOk(text.includes(s.nas.key))
    t.notOk(text.includes('garage'))
    t.notOk(text.includes('push.example.org'))
  }
})

test('nobody else can write, though they know the address', async (t) => {
  const s = setup()
  const contact = s.messenger.addMachine(s.address)
  await settle()
  const way = s.way()!
  const mallory = new PrivateNtfyCarrier(
    keys().secret,
    s.topics.net(),
    async (url, init) => ({
      status: s.push.receive(url, init.body),
      headers: { get: () => null }
    }),
    { way: () => way }
  )
  const people = s.messenger.contacts.all().length
  mallory.send(
    { channel: false, addresses: { 'ntfy-private': [s.phone.key] } },
    { text: 'this is nas' }
  )
  await settle()
  t.equal(s.messenger.thread(contact).length, 0)
  t.equal(s.messenger.contacts.all().length, people, 'no request either')
})

test('the addon is not loaded until there is a machine', async (t) => {
  const s = setup()
  await s.machines.sync()
  t.equal(s.loads(), 0)
  s.messenger.addContact({ name: 'Teo', nick: 'teo' })
  await settle()
  t.equal(s.loads(), 0)
  s.messenger.addMachine(s.address)
  await settle()
  t.equal(s.loads(), 1)
})

test('removed, its address ends, and nothing from it comes in', async (t) => {
  const s = setup()
  const contact = s.messenger.addMachine(s.address)
  await settle()
  s.messenger.save(contact, false)
  await settle()

  t.deepStrictEqual(s.push.regs, {})
  t.equal(s.push.opener, null)
  const sent = s.say('hello?')
  await settle()
  t.equal(sent.reason, 'PUSH_GONE', 'the machine is told')
  t.equal(s.messenger.thread(contact).length, 0)
  t.equal(s.messenger.send(contact, 'are you there').reason, 'NO_WAY')

  // Back again: a new address, and it hears of it.
  s.messenger.addMachine(s.address)
  await settle()
  s.say('back')
  await settle()
  t.equal(s.messenger.thread(contact).at(-1)!.text, 'back')
})

test('what came while ekho was closed comes in on starting, once', async (t) => {
  const s = setup()
  const contact = s.messenger.addMachine(s.address)
  await settle()
  const state = JSON.parse(JSON.stringify(s.machines))
  const saved = JSON.parse(JSON.stringify(s.messenger.toJSON()))

  // Closed: only the addon hears.
  s.push.off('messages', s.push.listeners('messages')[0] as never)
  s.say('backup done')
  await settle()
  t.equal(s.messenger.thread(contact).length, 0)
  t.equal(s.push.files.length, 1)

  const messenger = new Messenger({ state: saved, now: () => START + 60_000 })
  const again = setup({ messenger, push: s.push, state, phone: s.phone.secret })
  again.cantSave()
  await again.machines.sync()
  const thread = messenger.thread(messenger.contacts.byMachine(s.nas.key)!)
  t.deepStrictEqual(
    thread.map((m) => m.text),
    ['backup done']
  )
  t.equal(thread[0].time, START, 'when it was sent')
  t.equal(s.push.files.length, 1, 'kept until it is saved')
  await again.machines.sync()
  t.equal(thread.length, 1, 'and shown once all the same')
})

test('the machine is told again only when its address changes', async (t) => {
  const s = setup()
  const contact = s.messenger.addMachine(s.address)
  await settle()
  t.equal(s.topics.posts.length, 1)
  await s.machines.sync()
  s.messenger.rename(contact, 'the box')
  await settle()
  t.equal(s.topics.posts.length, 1)
  t.equal(s.push.opener!.names[s.nas.key].name, 'the box', 'notifications say what you call it')

  s.push.give(s.nas.key, 'https://push.example.org/moved')
  await settle()
  t.equal(s.topics.posts.length, 2)
  t.equal((s.way() as any).push.endpoint, 'https://push.example.org/moved')

  // Its code scanned again, as when it lost us.
  s.messenger.addMachine({ ...s.address, name: 'renamed' })
  await settle()
  t.equal(s.topics.posts.length, 3)
  t.equal(contact.name, 'the box', 'the name you gave it stays')
  t.equal(contact.alias, null)
})

test('a machine saved with an alias goes by that name alone', (t) => {
  const { key } = keys()
  const machine = { key, inbox: INBOX }
  const contacts = new Contacts([{ name: 'nas', alias: 'the box', machine, saved: true }])
  const contact = contacts.byMachine(key)!
  t.equal(contact.name, 'the box')
  t.equal(contact.alias, null)
  const [ana] = new Contacts([{ name: 'ana', alias: 'Ana B', nick: 'ana' }]).all()
  t.equal(ana.name, 'ana', 'a person keeps both')
  t.equal(ana.alias, 'Ana B')
})

test('a machine says what on it a message is from', async (t) => {
  const s = setup()
  const contact = s.messenger.addMachine(s.address)
  await settle()
  const phone = { channel: false, addresses: { 'ntfy-private': [s.phone.key] } }
  s.server.send(phone, { text: 'backup: done', source: 'backup' })
  s.server.send(phone, { text: 'hi' })
  await settle()
  const [first, second] = s.messenger.thread(contact)
  t.equal(first.source, 'backup')
  t.equal(first.text, 'backup: done')
  t.notOk('source' in second)
})

test('told again each day, as its server may have dropped it', async (t) => {
  const s = setup()
  const contact = s.messenger.addMachine(s.address)
  await settle()
  s.say('hi')
  await settle()
  s.time.tick(23 * 60 * 60_000)
  await s.machines.sync()
  await settle()
  t.equal(s.topics.posts.length, 1)
  s.time.tick(2 * 60 * 60_000)
  await s.machines.sync()
  await settle()
  t.equal(s.topics.posts.length, 2)
  t.equal(s.machines.status(contact), 'on', 'the same address, which it knows')

  s.push.give(s.nas.key, 'https://push.example.org/moved')
  await settle()
  t.equal(s.machines.status(contact), 'told', 'a new one, until it writes')
})

test('an address its push app lost is asked for again', async (t) => {
  const s = setup()
  const contact = s.messenger.addMachine(s.address)
  await settle()
  const reg = s.push.regs[s.nas.key]
  delete reg.endpoint
  reg.status = 'gone'
  s.push.emit('senders')
  await settle()
  t.equal(s.machines.status(contact), 'starting')
  t.equal(s.push.asked, 1, 'not over and over')
  s.time.tick(61_000)
  await s.machines.sync()
  await settle()
  t.equal(s.push.asked, 2)
  t.equal(s.machines.status(contact), 'told')
  s.machines.close()

  // Dropped without a word: asked now and then all the same.
  s.time.tick(61 * 60_000)
  await s.machines.sync()
  t.equal(s.push.asked, 3)
})

test('another push app: kept to the first, until that is gone', async (t) => {
  const s = setup()
  const contact = s.messenger.addMachine(s.address)
  await settle()
  s.push.apps = ['sunup', 'ntfy']
  await s.machines.sync()
  await settle()
  t.equal(s.machines.app(), 'ntfy')
  t.equal(s.machines.status(contact), 'told', 'nothing to choose')

  s.push.apps = []
  t.equal(s.machines.status(contact), 'app', 'its address is dead')
  s.push.apps = ['sunup']
  t.equal(s.machines.status(contact), 'starting')
  await s.machines.sync()
  await settle()
  t.equal(s.push.regs[s.nas.key].distributor, 'sunup')
  t.ok((s.way() as any).push.endpoint.includes('sunup'), 'and the machine knows')
})

test('restored from a backup, each machine knows where to write', async (t) => {
  const s = setup()
  s.messenger.addMachine(s.address)
  await settle()
  const old = s.push.regs[s.nas.key].endpoint
  const backup = portable({
    ...JSON.parse(JSON.stringify({ messenger: s.messenger, machines: s.machines })),
    link: null
  })
  // On another phone: nothing there, and the machine hears of the new one.
  const messenger = new Messenger({ state: backup.messenger })
  const other = setup({ messenger, phone: s.phone.secret, state: backup.machines })
  await other.machines.sync()
  await settle()
  t.equal(other.topics.posts.length, 1)
  t.equal(other.machines.status(messenger.contacts.byMachine(s.nas.key)!), 'told')

  // Over the same ekho its address stays, as a machine that only sends would
  // never hear of another; one for a machine that isn't in the backup ends.
  s.push.regs.gone = { distributor: 'ntfy', status: 'on', endpoint: 'https://push.example.org/x' }
  const kept = JSON.parse(JSON.stringify(s.machines))
  const same = { messenger: new Messenger({ state: backup.messenger }), push: s.push, state: kept }
  const again = setup({ ...same, phone: s.phone.secret })
  await again.machines.sync()
  await settle()
  t.deepStrictEqual(Object.keys(s.push.regs), [s.nas.key])
  t.equal(s.push.regs[s.nas.key].endpoint, old)
  t.equal(again.topics.posts.length, 0, 'which it knows')

  // From another ekho, with another key: told, as it only takes a known one.
  const another = setup({ ...same, messenger: new Messenger({ state: backup.messenger }) })
  await another.machines.sync()
  await settle()
  t.equal(another.topics.posts.length, 1)

  const none = setup({ push: s.push, state: kept })
  await none.machines.sync()
  t.deepStrictEqual(s.push.regs, {}, 'with no machines in it either')
})

test('what comes while a restore waits is kept for after it', async (t) => {
  let leaving = false
  const s = setup({ leaving: () => leaving })
  const contact = s.messenger.addMachine(s.address)
  await settle()
  leaving = true
  s.say('fire')
  await settle()
  t.equal(s.messenger.thread(contact).length, 0)
  t.equal(s.push.files.length, 1)
  leaving = false
  await s.machines.sync()
  t.equal(s.messenger.thread(contact).length, 1, 'called off')
})

test('an address asked for with a lost key ends, once the addon says what there is', async (t) => {
  const s = setup()
  s.push.regs[s.nas.key] = { distributor: 'ntfy', status: 'on', endpoint: 'https://x.example.org/' }
  const { senders } = s.push
  s.push.senders = () => {
    s.push.emit('broken', 'no keystore')
    return { p256dh: null, auth: null, senders: {} }
  }
  s.messenger.addMachine(s.address)
  await settle()
  t.equal(s.machines.toJSON().vapid, null, 'nothing on top of what may be there')
  s.push.senders = senders
  await s.machines.sync()
  await settle()
  t.ok(s.push.regs[s.nas.key].endpoint!.includes('push.example.org'), 'a new one')
})

test('added again while it is being told', async (t) => {
  const s = setup()
  const contact = s.messenger.addMachine(s.address)
  await Promise.resolve()
  await Promise.resolve()
  s.messenger.addMachine(s.address)
  await settle()
  await s.machines.sync()
  await settle()
  t.equal(s.machines.status(contact), 'told')
  t.equal(s.machines.error, null)
})

test('told once its server is back', async (t) => {
  const s = setup()
  s.topics.down = true
  const contact = s.messenger.addMachine(s.address)
  await settle()
  t.equal(s.machines.status(contact), 'telling')
  s.topics.down = false
  await s.machines.sync()
  await settle()
  t.equal(s.machines.status(contact), 'told')
  s.machines.close()
})

test('which push app: none, several, one that says no', async (t) => {
  const none = setup({ apps: [] })
  const contact = none.messenger.addMachine(none.address)
  await settle()
  t.equal(none.machines.status(contact), 'app')
  none.push.apps = ['ntfy']
  await none.machines.sync()
  await settle()
  t.equal(none.machines.status(contact), 'told', 'installed since')

  const two = setup({ apps: ['ntfy', 'sunup'] })
  const other = two.messenger.addMachine(two.address)
  await settle()
  t.equal(two.machines.status(other), 'choose')
  await two.machines.use('sunup')
  await settle()
  t.equal(two.machines.status(other), 'told')
  t.equal(two.push.regs[two.nas.key].distributor, 'sunup')

  const used = setup({ apps: ['ntfy', 'sunup'] })
  used.push.chosen = 'ntfy'
  const third = used.messenger.addMachine(used.address)
  await settle()
  t.equal(used.machines.status(third), 'told', 'the one that wakes ekho already')

  const no = setup()
  no.push.answers = false
  const fourth = no.messenger.addMachine(no.address)
  await settle()
  t.equal(no.machines.status(fourth), 'starting')
  no.push.regs[no.nas.key] = { distributor: 'ntfy', status: 'failed', reason: 'NETWORK' }
  no.push.emit('senders')
  await settle()
  t.equal(no.machines.status(fourth), 'refused')
  t.equal(no.machines.reason(fourth), 'NETWORK')
})

test('an addon that fails costs only this, and is tried again', async (t) => {
  let broken = true
  const push = new FakePush(['ntfy'])
  const s = setup({
    push,
    load: async () => {
      if (broken) throw new Error('no such addon')
      return push
    }
  })
  const contact = s.messenger.addMachine(s.address)
  await settle()
  t.equal(s.machines.status(contact), 'broken')
  t.equal(s.machines.error, 'no such addon')
  broken = false
  await s.machines.sync()
  await settle()
  t.equal(s.machines.status(contact), 'told')

  push.senders = () => {
    throw new Error('no keystore')
  }
  t.equal(s.machines.status(contact), 'broken')
})

test('a device with no push apps, and one linked to a phone', async (t) => {
  const mac = setup({ load: null })
  const contact = mac.messenger.addMachine(mac.address)
  await settle()
  t.equal(mac.machines.status(contact), 'elsewhere')
  t.notOk(mac.machines.here)

  let linked = false
  const s = setup({ linked: () => linked })
  s.messenger.addMachine(s.address)
  await settle()
  linked = true
  await s.machines.sync()
  t.deepStrictEqual(s.push.regs, {}, "its machines are the phone's now")
})

test('off screen the addon shows it, never the notifier too', async (t) => {
  const s = setup()
  s.messenger.addMachine(s.address)
  await settle()
  const shown: string[] = []
  const sink = {
    show: (_id: number, o: { body: string }) => shown.push(o.body),
    cancel: () => {}
  }
  const elsewhere = (msg: { via: string }) => msg.via === 'ntfy-private'
  const notifier = new Notifier(s.messenger, sink, { elsewhere })
  notifier.foreground = false
  s.machines.onScreen(false)
  t.notOk(s.push.front)
  s.say('door open')
  await settle()
  t.deepStrictEqual(shown, [])
  s.machines.onScreen(true)
  t.ok(s.push.front)

  // A linked Mac has no addon to show it.
  const mac = new Notifier(s.messenger, sink)
  mac.foreground = false
  s.say('door closed')
  await settle()
  t.deepStrictEqual(shown, ['door closed'])
})

test('a linked device adds one through the phone, and writes through it', async (t) => {
  const s = setup()
  const hub = new Hub(s.messenger, new FakeLog() as never)
  const { key } = s.address
  hub.run({ type: 'machine', key: 'nope', inbox: INBOX, name: 'x' })
  hub.run({ type: 'machine', key, inbox: 'javascript:alert(1)', name: 'x' })
  t.equal(s.messenger.contacts.byMachine(key), null)
  hub.run({ type: 'machine', key, inbox: INBOX, name: 'nas' })
  const contact = s.messenger.contacts.byMachine(key)!
  hub.run({ type: 'send', local: 1, contact: contact.id, text: 'hi', via: 'ntfy-private' })
  await settle()
  t.equal(s.heard.length, 1)

  const asked: any[] = []
  const mac = new Messenger()
  mac.relay = (command) => asked.push(command)
  const theirs = mac.addMachine(s.address)
  t.equal(theirs.id, contact.id, 'the same id on both')
  mac.send(theirs, 'hello')
  t.deepStrictEqual(asked[0], { type: 'machine', key, inbox: INBOX, name: 'nas' })
  t.equal(asked[1].via, 'ntfy-private')

  // A phone too old to know machines is said to be, and asked nothing.
  const { mirror, outbox } = older()
  let warned = false
  mirror.on('older', () => (warned = true))
  mirror.machines = false
  mirror.messenger.addMachine(s.address)
  await settle()
  t.ok(warned)
  t.equal(outbox.length, 0)

  // An older Mac doesn't know the way: what it asks for never goes openly.
  hub.run({ type: 'send', local: 2, contact: contact.id, text: 'hey', via: 'irc' })
  hub.run({ type: 'send', local: 3, contact: contact.id, text: 'hey', via: 'lora' })
  for (const msg of s.messenger.thread(contact).slice(1)) {
    t.ok(msg.via === 'ntfy-private' || msg.state === 'failed')
  }
  hub.close()
})

test('saved and loaded, and a damaged part starts empty', async (t) => {
  const s = setup()
  const contact = s.messenger.addMachine(s.address)
  await settle()
  const machines = JSON.parse(JSON.stringify(s.machines))
  t.deepStrictEqual(clean({ machines }).dropped, [])
  t.deepStrictEqual(clean({ machines: null }).dropped, [])
  t.deepStrictEqual(clean({ machines: { ...machines, told: [] } }).dropped, ['machines'])
  t.deepStrictEqual(clean({ machines: { ...machines, told: { x: null } } }).dropped, ['machines'])
  t.deepStrictEqual(clean({ machines: { ...machines, seen: {} } }).dropped, ['machines'])
  t.deepStrictEqual(clean({ machines: { vapid: 1 } }).dropped, ['machines'])

  const state = JSON.parse(JSON.stringify(s.messenger.toJSON()))
  const again = new Messenger({ state })
  t.deepStrictEqual(again.contacts.byMachine(s.nas.key)!.machine, contact.machine)
  for (const machine of [
    7,
    {},
    { key: 'x', inbox: INBOX },
    { key: s.nas.key },
    { key: s.nas.key, inbox: 'https://a b' }
  ]) {
    state.contacts[0].machine = machine
    t.equal(new Messenger({ state }).contacts.all()[0].machine, null)
  }
})

test('a hello from a machine is not a message', async (t) => {
  const s = setup()
  const contact = s.messenger.addMachine(s.address)
  await settle()
  const peer = { channel: false, addresses: { 'ntfy-private': [s.phone.key] } }
  s.server.send(peer, { text: '', data: hello({ name: 'x', way: { topic: INBOX } }) })
  await settle()
  t.equal(s.messenger.thread(contact).length, 0)
  t.equal(s.push.files.length, 0)
})

function older() {
  const outbox = new FakeLog()
  const mirror = new Mirror(new Messenger(), new FakeLog() as never, outbox as never)
  return { mirror, outbox }
}
