import tap from 'bare-tap'
import b4a from 'b4a'
import EventEmitter from 'bare-events'
import sync from '../lib/sync.ts'
import { bytes, changed, field, fixed, fixed32, number, varint } from '../lib/raw.ts'
import { settings } from '../lib/channel-link.ts'
import { forCountry, usesIn } from '../lib/radio-plan.ts'
import { fakeTimers, fromRadio, settle, wanted } from './helpers.ts'

const { test } = tap

const OWN = 0xe2f4a910
const ADMIN = 6
const DEVICE = 1
const LORA = 6
const KEY = b4a.alloc(32, 7)
// A field no ekho knows, which has to stay.
const NEWER = varint(900, 7)
const EU_868 = 3
const SHORT_FAST = 6

const shared = (precision: number) => bytes(7, varint(1, precision))
const slot = (index: number, role: number, what: Uint8Array) =>
  b4a.concat([varint(1, index), bytes(2, what), varint(3, role)])
const own = (name: string, precision = 0) =>
  b4a.concat([settings({ name, psk: KEY }), shared(precision)])

// A radio that keeps settings as the firmware does: channels and names at
// once, the rest together when told to. `refuses` a kind of setting keeps what
// it had.
class Radio extends EventEmitter {
  slots: Uint8Array[]
  owner: Uint8Array
  configs: Record<number, Uint8Array>
  told: number[]
  refuses: number | null
  destroyed: boolean

  constructor(first = b4a.concat([settings({ name: '', psk: b4a.from([1]) }), shared(13)])) {
    super()
    this.slots = Array.from({ length: 8 }, (_, i) => varint(1, i))
    this.slots[0] = slot(0, 1, first)
    this.owner = b4a.concat([
      bytes(1, b4a.from('!e2f4a910')),
      bytes(2, b4a.from('Hill')),
      bytes(3, b4a.from('HILL')),
      NEWER
    ])
    this.configs = {
      [DEVICE]: b4a.concat([varint(7, 10800), NEWER]),
      [LORA]: b4a.concat([varint(1, 1), varint(8, 3), varint(10, 20), NEWER])
    }
    this.told = []
    this.refuses = null
    this.destroyed = false
  }

  write(data: Uint8Array): boolean {
    const sent = field(data, 1)
    if (sent === null) {
      this._say(fromRadio.myInfo(OWN))
      this._say(bytes(4, b4a.concat([varint(1, OWN), bytes(2, this.owner)])))
      for (const kind of [DEVICE, LORA]) this._say(bytes(5, bytes(kind, this.configs[kind])))
      for (const said of this.slots) this._say(bytes(10, said))
      this._say(fromRadio.complete(wanted(data)))
      return true
    }
    const said = field(sent, 4)!
    if (number(said, 1) !== ADMIN) return true
    const admin = field(said, 2)!
    const answer = (what: Uint8Array) => {
      const about = [varint(1, ADMIN), bytes(2, what), fixed32(6, fixed(sent, 6)!)]
      this._say(bytes(2, b4a.concat([fixed32(1, OWN), bytes(4, b4a.concat(about))])))
    }
    const channel = number(admin, 1)
    const config = number(admin, 5)
    if (channel !== null) answer(bytes(2, this.slots[channel - 1]))
    else if (number(admin, 3) !== null) answer(bytes(4, this.owner))
    // Zero is left out of what's sent, and is the first kind.
    else if (config !== null) answer(bytes(6, bytes(config + 1, this.configs[config + 1])))
    else this._change(admin)
    return true
  }

  _change(admin: Uint8Array): void {
    for (const num of [32, 33, 34, 64, 65]) {
      const what = num < 64 ? field(admin, num) : number(admin, num)
      if (what === null) continue
      this.told.push(num)
      if (num === 32) this.owner = what as Uint8Array
      if (num === 33) this.slots[number(what as Uint8Array, 1) ?? 0] = what as Uint8Array
      if (num !== 34) continue
      for (const kind of [DEVICE, LORA]) {
        const config = field(what as Uint8Array, kind)
        if (config !== null && kind !== this.refuses) this.configs[kind] = config
      }
    }
  }

  destroy(): void {
    this.destroyed = true
    this.emit('close')
  }

  _say(data: Uint8Array): void {
    setTimeout(() => this.emit('data', data), 0)
  }
}

async function connected(radio: Radio): Promise<any> {
  const { client } = sync(radio, {
    onstatus() {},
    onstall() {},
    first: { ms: 90_000, reason: 'no answer' },
    timers: fakeTimers()
  })
  client.sync()
  await settle()
  return client
}

const why = (change: Promise<unknown>) =>
  change.then(
    () => null,
    (err: Error) => err.message
  )

test('how a radio is set up is read as it syncs', async (t) => {
  const client = await connected(new Radio())
  t.deepStrictEqual(client.settings, {
    region: 0,
    preset: 0,
    hops: 3,
    slot: 0,
    boost: false,
    online: false,
    role: 0,
    passes: 0,
    introduces: 10800,
    longName: 'Hill',
    shortName: 'HILL',
    reads: true,
    position: 13
  })
})

test('a country is set in one restart, and what ekho does not know of is kept', async (t) => {
  const radio = new Radio()
  const client = await connected(radio)
  const change = forCountry('Bulgaria', { use: usesIn('Bulgaria')[0] })
  t.equal(await client.change(change), true)
  t.ok(radio.destroyed, 'the connection ends, as it restarts')
  t.equal(radio.told.filter((num) => num === 64).length, 1)
  t.equal(radio.told.at(-1), 65)
  const [device, lora] = [radio.configs[DEVICE], radio.configs[LORA]]
  t.equal(number(lora, 7), EU_868)
  t.equal(number(lora, 2), SHORT_FAST)
  t.equal(number(lora, 9), 1, 'it sends')
  t.equal(number(lora, 10), 20, 'its power as it was')
  t.equal(number(device, 1), 1)
  for (const kept of [device, lora, radio.owner]) t.equal(number(kept, 900), 7)

  const again = await connected(radio)
  radio.told = []
  t.equal(await again.change(change), false, 'the same again changes nothing')
  t.deepStrictEqual(radio.told, [])
})

test('a radio that keeps something else is put back as it was', async (t) => {
  const radio = new Radio()
  const { [DEVICE]: device } = radio.configs
  radio.refuses = LORA
  const client = await connected(radio)
  t.equal(await why(client.change({ region: EU_868, role: 1 })), 'REFUSED')
  t.deepStrictEqual(radio.configs[DEVICE], device)
  t.equal(radio.told.at(-1), 65)
})

test('a new name takes at once, and says so', async (t) => {
  const radio = new Radio()
  const client = await connected(radio)
  let said = 0
  client.on('settings', () => said++)
  t.equal(await client.change({ longName: 'Хълм', shortName: '🌲' }), false)
  t.equal(b4a.toString(field(radio.owner, 2)!), 'Хълм')
  t.equal(client.settings.shortName, '🌲')
  t.equal(number(radio.owner, 900), 7)
  t.equal(said, 1)
  t.notOk(radio.destroyed)
})

test('a relay nobody reads says so, and one in a pocket again takes it back', async (t) => {
  const radio = new Radio()
  const client = await connected(radio)
  await client.change({ reads: false })
  t.equal(number(radio.owner, 9), 1)
  await client.change({ reads: true })
  t.equal(number(radio.owner, 9), 0, 'said outright: left out, a radio keeps what it had')
})

test('where a radio is, is told no finer on any other channel than on its first', async (t) => {
  const radio = new Radio()
  radio.slots[1] = slot(1, 2, own('Family', 32))
  radio.slots[2] = slot(2, 2, own('Hikers'))
  const client = await connected(radio)
  await client.change({ position: 0 })
  t.deepStrictEqual([...client.precisions.values()].slice(0, 3), [0, 0, 0])
  await client.change({ position: 32 })
  t.deepStrictEqual([...client.precisions.values()].slice(0, 3), [32, 0, 0])
  const family = field(radio.slots[1], 2)!
  t.deepStrictEqual(field(family, 2), KEY, 'and the channel is as it was')
})

test('a private first channel makes way whole for the public one, said once', async (t) => {
  const radio = new Radio(own('Family', 32))
  radio.slots[1] = slot(1, 2, settings({ name: 'Bulgaria', psk: b4a.from([1]) }))
  const client = await connected(radio)
  let said = 0
  client.on('channels', () => said++)
  await client.change({ standard: true })
  t.equal(client.channels.get(0).name || '', '')
  t.equal(client.channels.get(2).name, 'Family')
  t.deepStrictEqual(field(field(radio.slots[2], 2)!, 2), KEY)
  t.equal(client.precisions.get(0), 0, 'where it is stays with the family')
  t.equal(client.precisions.get(2), 32)
  t.equal(said, 1)
  radio.told = []
  await client.change({ standard: true })
  t.deepStrictEqual(radio.told, [])
})

test('a full radio keeps its first channel', async (t) => {
  const radio = new Radio(own('Family'))
  for (let i = 1; i < 8; i++) radio.slots[i] = slot(i, 2, own('c' + i))
  const client = await connected(radio)
  t.equal(await why(client.change({ standard: true, region: EU_868 })), 'FULL')
  t.equal(radio.told.length, 0)
})

test('changing some fields keeps the others, in full', (t) => {
  const was = b4a.concat([varint(1, 5), fixed32(2, 9), bytes(3, b4a.from('a')), NEWER])
  const now = changed(was, { 1: 0, 3: b4a.from('b') })
  t.equal(number(now, 1), null)
  t.equal(fixed(now, 2), 9)
  t.equal(b4a.toString(field(now, 3)!), 'b')
  t.equal(number(now, 900), 7)
})
