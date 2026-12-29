import tap from 'bare-tap'
import EventEmitter from 'bare-events'
import b4a from 'b4a'
import { CHARACTERISTIC, SERVICE } from 'anypath/bitchat'
import BitchatLinks from '../lib/bitchat-links.ts'
import { fakeTimers } from './helpers.ts'

const { test } = tap

// The phone's Bluetooth, as bare-bluetooth gives it on Android: phones are
// found, connected to and written to when the test says.
function phone() {
  const timers = fakeTimers()
  const air = {
    timers,
    central: null as any,
    server: null as any,
    scanning: null as number | null,
    starts: 0,
    dialed: [] as string[],
    hungUp: [] as string[],
    advertised: null as string[] | null,
    notified: [] as { to: string; bytes: string }[],
    answered: 0,
    refuses: false
  }
  class Central extends EventEmitter {
    static SCAN_MODE_LOW_POWER = 0
    static SCAN_MODE_BALANCED = 1
    constructor() {
      super()
      air.central = this
    }

    startScan([uuid]: string[], opts: { scanMode: number }) {
      if (uuid !== SERVICE) throw new Error('not that')
      air.scanning = opts.scanMode
      air.starts++
    }

    stopScan() {
      air.scanning = null
    }

    connect(found: { id: string }) {
      air.dialed.push(found.id)
    }

    disconnect(end: { id: string }) {
      air.hungUp.push(end.id)
    }

    destroy() {}
  }
  class Server extends EventEmitter {
    static ATT_SUCCESS = 0
    constructor() {
      super()
      air.server = this
    }

    addService(service: { uuid: string }) {
      this.emit('serviceAdd', service.uuid)
    }

    startAdvertising({ serviceUUIDs }: { serviceUUIDs: string[] }) {
      if (air.refuses) return this.emit('error', failed('ADVERTISE_FAILED'))
      air.advertised = serviceUUIDs
    }

    stopAdvertising() {
      air.advertised = null
    }

    respondToRequest() {
      air.answered++
    }

    notifyCharacteristicChanged(to: string, _: unknown, confirm: boolean, bytes: Uint8Array) {
      air.notified.push({ to, bytes: b4a.toString(bytes) })
      return true
    }

    destroy() {
      air.advertised = null
    }
  }
  class Named {
    uuid: string
    constructor(uuid: string) {
      this.uuid = uuid
    }
  }
  const links = new BitchatLinks(
    { Central, Server, Service: Named, Characteristic: Named } as never,
    { timers, now: timers.now }
  )
  const came: any[] = []
  links.on('link', (link: any) => {
    link.heard = []
    link.ended = false
    link.on('data', (data: Uint8Array) => link.heard.push(b4a.toString(data)))
    link.on('close', () => (link.ended = true))
    came.push(link)
  })
  links.on('warning', () => {})
  return {
    ...{ air, links, came, timers },
    power(state: string) {
      air.server.emit('stateChange', state)
      air.central.emit('stateChange', state)
    }
  }
}

function failed(code: string, id?: string): Error {
  return Object.assign(new Error(code), { code, id })
}

// Another phone with Bitchat, as one connected to: what it's asked, and its
// answers, given at once.
class Theirs extends EventEmitter {
  id: string
  wrote: string[]
  silent: boolean
  mtu: number
  services: string[]

  constructor(id: string, opts: { mtu?: number; services?: string[] } = {}) {
    super()
    this.id = id
    this.wrote = []
    this.silent = false
    this.mtu = opts.mtu ?? 517
    // Android tells of every service there is.
    this.services = opts.services ?? ['1800', SERVICE.toUpperCase()]
  }

  requestMtu() {
    if (this.mtu === 0) this.emit('error', failed('MTU_CHANGE_FAILED'))
    else this.emit('mtuChanged', this.mtu)
  }

  discoverServices() {
    this.emit(
      'servicesDiscover',
      this.services.map((uuid) => ({ uuid }))
    )
  }

  discoverCharacteristics(service: { uuid: string }) {
    this.emit('characteristicsDiscover', service, [{ uuid: CHARACTERISTIC }])
  }

  subscribe(characteristic: unknown) {
    this.emit('notifyState', characteristic, true)
  }

  write(characteristic: unknown, bytes: Uint8Array) {
    this.wrote.push(b4a.toString(bytes))
    if (!this.silent) this.emit('write', characteristic)
  }
}

function up() {
  const p = phone()
  p.links.start()
  p.power('poweredOn')
  return p
}

function meet(p: ReturnType<typeof phone>, id: string, opts = {}): Theirs {
  p.air.central.emit('discover', { id })
  const theirs = new Theirs(id, opts)
  p.air.central.emit('connect', theirs)
  return theirs
}

test('bitchat links: finds phones with Bitchat, and connects to one', async (t) => {
  const p = up()
  t.equal(p.links.state, 'on')
  t.equal(p.air.scanning, 1)
  t.deepStrictEqual(p.air.advertised, [SERVICE])
  t.equal(p.links.found, true)

  const theirs = meet(p, 'a')
  t.deepStrictEqual(p.air.dialed, ['a'])
  t.equal(p.came.length, 1)
  t.equal(p.came[0].max, 512)
  t.equal(p.links.count, 1)

  await p.came[0].send(b4a.from('hi'))
  t.deepStrictEqual(theirs.wrote, ['hi'])
  theirs.emit('notify', null, b4a.from('hello'))
  t.deepStrictEqual(p.came[0].heard, ['hello'])

  theirs.emit('disconnect')
  t.equal(p.came[0].ended, true)
  t.equal(p.links.count, 0)
  p.air.central.emit('discover', { id: 'a' })
  t.equal(p.air.dialed.length, 1, 'not at once')
  p.timers.tick(5000)
  p.air.central.emit('discover', { id: 'a' })
  t.equal(p.air.dialed.length, 2)
})

test('bitchat links: a phone that takes only small pieces', (t) => {
  const p = up()
  meet(p, 'a', { mtu: 0 })
  t.equal(p.came[0].max, 20)
  meet(p, 'b', { mtu: 185 })
  t.equal(p.came[1].max, 182)
})

test('bitchat links: one that cannot be reached is left alone, longer each time', (t) => {
  const p = up()
  p.air.central.emit('discover', { id: 'a' })
  p.air.central.emit('discover', { id: 'b' })
  t.deepStrictEqual(p.air.dialed, ['a'], 'one at a time')
  p.air.central.emit('error', failed('CONNECTION_FAILED', 'a'))
  p.timers.tick(29_000)
  p.air.central.emit('discover', { id: 'a' })
  t.equal(p.air.dialed.length, 1)
  p.timers.tick(1000)
  p.air.central.emit('discover', { id: 'a' })
  t.equal(p.air.dialed.length, 2)

  // Says nothing at all this time.
  p.timers.tick(15_000)
  t.deepStrictEqual(p.air.hungUp, ['a', 'a'])
  p.timers.tick(45_000)
  p.air.central.emit('discover', { id: 'a' })
  t.equal(p.air.dialed.length, 2, 'a minute now')
})

test('bitchat links: something else under the same name is hung up on', (t) => {
  const p = up()
  meet(p, 'a', { services: ['1800'] })
  t.equal(p.came.length, 0)
  t.deepStrictEqual(p.air.hungUp, ['a'])
})

test('bitchat links: three at most, and it looks again once there is room', (t) => {
  const p = up()
  const [a] = ['a', 'b', 'c'].map((id) => meet(p, id))
  t.equal(p.air.scanning, null)
  p.air.central.emit('discover', { id: 'd' })
  t.equal(p.air.dialed.length, 3)
  p.timers.tick(5 * 60_000)
  t.equal(p.air.scanning, null)
  a.emit('disconnect')
  t.equal(p.air.scanning, 1)

  p.links.drop(p.came[1])
  t.equal(p.came[1].ended, true)
  p.timers.tick(60_000)
  p.air.central.emit('discover', { id: 'b' })
  t.equal(p.air.dialed.length, 3, 'let go on purpose: not back at once')
})

test('bitchat links: a phone that never says it has something is hung up on', async (t) => {
  const p = up()
  const theirs = meet(p, 'a')
  theirs.silent = true
  const sending = p.came[0].send(b4a.from('hi'))
  p.timers.tick(5000)
  await t.rejects(sending)
  t.equal(p.came[0].ended, true)
})

test('bitchat links: phones that connect to us are one link', async (t) => {
  const p = up()
  let joined = 0
  p.air.server.emit('connected', 'a watch')
  t.equal(p.came.length, 0)
  p.air.server.emit('subscribe', 'a', CHARACTERISTIC)
  const [link] = p.came
  link.on('joined', () => joined++)
  t.equal(link.shared, true)
  p.air.server.emit('subscribe', 'b', CHARACTERISTIC)
  t.equal(joined, 1)
  t.equal(p.came.length, 1)
  t.equal(p.links.count, 2)

  p.air.server.emit('writeRequest', [{ data: b4a.from('hey'), responseNeeded: true }])
  p.air.server.emit('writeRequest', [{ data: b4a.from('you'), responseNeeded: false }])
  t.deepStrictEqual(link.heard, ['hey', 'you'])
  t.equal(p.air.answered, 1)

  const sending = link.send(b4a.from('hi'))
  t.deepStrictEqual(
    p.air.notified.map((n) => n.to),
    ['a', 'b']
  )
  p.air.server.emit('notifySent', 'a', 0)
  p.air.server.emit('notifySent', 'b', 0)
  await sending

  p.air.central.emit('discover', { id: 'a' })
  t.equal(p.air.dialed.length, 0, 'connected already')

  p.air.server.emit('disconnected', 'a')
  t.equal(link.ended, false)
  p.air.server.emit('disconnected', 'b')
  t.equal(link.ended, true)
  p.air.server.emit('subscribe', 'b', CHARACTERISTIC)
  t.equal(p.came.length, 2)
})

test('bitchat links: one that takes nothing holds up nobody', async (t) => {
  const p = up()
  p.air.server.emit('subscribe', 'deaf', CHARACTERISTIC)
  p.air.server.emit('subscribe', 'b', CHARACTERISTIC)
  const [link] = p.came
  for (let i = 0; i < 2; i++) {
    const sending = link.send(b4a.from('hi'))
    p.air.server.emit('notifySent', 'b', 0)
    p.timers.tick(5000)
    await sending
  }
  p.air.notified.length = 0
  const sending = link.send(b4a.from('hi'))
  p.air.server.emit('notifySent', 'b', 0)
  await sending
  t.deepStrictEqual(
    p.air.notified.map((n) => n.to),
    ['b']
  )
  p.timers.tick(60_000)
  link.send(b4a.from('hi')).catch(() => {})
  t.equal(p.air.notified.length, 3, 'tried again after a while')
})

test('bitchat links: a phone that cannot be found still finds others', (t) => {
  const p = phone()
  p.air.refuses = true
  p.links.start()
  p.power('poweredOn')
  t.equal(p.links.found, false)
  t.equal(p.links.state, 'on')
  meet(p, 'a')
  t.equal(p.came.length, 1)
  p.air.refuses = false
  p.timers.tick(2 * 60_000)
  t.equal(p.links.found, true, 'tried again')
  t.equal(p.links.refused, false)
})

test('bitchat links: a request from just before bluetooth went off does no harm', (t) => {
  const p = up()
  p.air.server.respondToRequest = () => {
    throw new Error('GATT server unavailable')
  }
  p.air.server.emit('readRequest', {})
  p.air.server.emit('writeRequest', [{ data: new Uint8Array(1) }])
  t.equal(p.links.state, 'on')
})

test('bitchat links: bluetooth off and on again, and stopped', (t) => {
  const p = up()
  meet(p, 'a')
  p.air.server.emit('subscribe', 'b', CHARACTERISTIC)
  p.power('turningOff')
  p.power('poweredOff')
  t.equal(p.links.state, 'waiting')
  t.deepStrictEqual(
    p.came.map((l) => l.ended),
    [true, true]
  )
  t.equal(p.links.count, 0)
  t.equal(p.air.scanning, null)
  const { central, server } = p.air
  p.timers.tick(30_000)
  p.power('poweredOn')
  p.timers.tick(0)
  t.notEqual(p.air.central, central, 'made anew')
  t.notEqual(p.air.server, server)
  server.emit('error', failed('ADVERTISE_FAILED'))
  t.equal(p.links.refused, false, 'nothing late from the old one')
  p.power('poweredOn')
  t.equal(p.air.scanning, 1)
  t.deepStrictEqual(p.air.advertised, [SERVICE])
  meet(p, 'a')
  t.equal(p.links.count, 1)

  p.links.stop()
  t.equal(p.links.state, 'off')
  t.equal(p.came[2].ended, true)
  p.timers.tick(10 * 60_000)
  t.equal(p.air.scanning, null)
  p.links.start()
  p.power('poweredOn')
  t.equal(p.air.scanning, 1)
})

test('bitchat links: starts its scan over seldom, and off screen rests', (t) => {
  const p = up()
  p.timers.tick(5 * 60_000)
  t.ok(p.air.starts <= 9, p.air.starts + ' starts in five minutes')
  t.equal(p.air.scanning, 1)

  p.timers.tick(30_000)
  p.links.away(true)
  for (let i = 0; i < 30 && p.air.scanning === null; i++) p.timers.tick(1000)
  t.equal(p.air.scanning, 0)
  p.timers.tick(20_000)
  t.equal(p.air.scanning, null)
  t.deepStrictEqual(p.air.advertised, [SERVICE], 'found by others all the while')
  p.timers.tick(2 * 60_000)
  t.equal(p.air.scanning, 0)
  p.links.away(false)
  p.timers.tick(30_000)
  t.equal(p.air.scanning, 1)

  // In and out of ekho again and again.
  const { starts } = p.air
  for (let i = 0; i < 15; i++) {
    p.links.away(i % 2 === 0)
    p.timers.tick(2000)
  }
  t.ok(p.air.starts - starts <= 2, 'and never in a hurry')
})
