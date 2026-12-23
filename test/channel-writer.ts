import tap from 'bare-tap'
import b4a from 'b4a'
import EventEmitter from 'bare-events'
import sync from '../lib/sync.ts'
import { bytes, field, number, varint } from '../lib/raw.ts'
import { settings } from '../lib/channel-link.ts'
import type { ChannelKey } from '../lib/channel-link.ts'
import { fakeTimers, fromRadio, heard, settle, wanted } from './helpers.ts'

const { test } = tap

const OWN = 0xe2f4a910
const PASSKEY = b4a.alloc(8, 9)
const ADMIN = 6

const KEY = b4a.from(Array.from({ length: 32 }, (_, i) => i + 1))
const HIKERS: ChannelKey = { name: 'Hikers', psk: KEY }
const FAMILY: ChannelKey = { name: 'Family', psk: b4a.alloc(32, 7) }

interface Slot {
  role: number
  channel: ChannelKey
}
const EMPTY: Slot = { role: 0, channel: { name: '', psk: b4a.alloc(0) } }

// A radio with eight slots, which answers what's asked of it as the
// firmware does. `locked` ones ignore changes, `deaf` ones everything.
class Radio extends EventEmitter {
  slots: Slot[]
  changes: Uint8Array[]
  locked: boolean
  deaf: boolean

  constructor(...kept: ChannelKey[]) {
    super()
    this.slots = Array.from({ length: 8 }, () => EMPTY)
    this.slots[0] = { role: 1, channel: { name: '', psk: b4a.from([1]) } }
    kept.forEach((channel, i) => (this.slots[i + 1] = { role: 2, channel }))
    this.changes = []
    this.locked = false
    this.deaf = false
  }

  write(data: Uint8Array): boolean {
    const sent = field(data, 1)
    if (sent === null) {
      this._say(fromRadio.myInfo(OWN))
      this.slots.forEach((_, i) => this._say(bytes(10, this._slot(i))))
      this._say(fromRadio.complete(wanted(data)))
      return true
    }
    const said = field(sent, 4)!
    if (this.deaf || number(said, 1) !== ADMIN) return true
    const admin = field(said, 2)!
    const change = field(admin, 33)
    if (change === null) {
      const slot = bytes(2, this._slot(number(admin, 1)! - 1))
      this._say(heard(OWN, ADMIN, b4a.concat([slot, bytes(101, PASSKEY)])))
      return true
    }
    this.changes.push(admin)
    if (this.locked) return true
    const what = field(change, 2)!
    this.slots[number(change, 1) ?? 0] = {
      role: number(change, 3) ?? 0,
      channel: {
        name: b4a.toString(field(what, 3) ?? b4a.alloc(0)),
        psk: field(what, 2) ?? b4a.alloc(0)
      }
    }
    return true
  }

  _slot(index: number): Uint8Array {
    const { role, channel } = this.slots[index]
    return b4a.concat([varint(1, index), bytes(2, settings(channel)), varint(3, role)])
  }

  _say(data: Uint8Array): void {
    setTimeout(() => this.emit('data', data), 0)
  }
}

async function connected(radio: Radio) {
  const timers = fakeTimers()
  const { client } = sync(radio, {
    onstatus() {},
    onstall() {},
    first: { ms: 90_000, reason: 'no answer' },
    timers
  })
  let changes = 0
  client.on('channels', () => changes++)
  client.sync()
  await settle()
  return { client, timers, changes: () => changes }
}

async function why(change: Promise<unknown>): Promise<string | null> {
  try {
    await change
    return null
  } catch (err) {
    return (err as Error).message
  }
}

test('a channel goes in the first free slot, as Meshtastic writes it, and is said once kept', async (t) => {
  const radio = new Radio(FAMILY)
  const { client, changes } = await connected(radio)
  t.equal(await client.addChannel(HIKERS), 2)
  t.deepStrictEqual(radio.slots[2], { role: 2, channel: HIKERS })
  // Made with Meshtastic's own Python library.
  t.equal(
    b4a.toString(radio.changes[0], 'hex'),
    '8a02300802122a1220' + b4a.toString(KEY, 'hex') + '1a0648696b6572731802aa06080909090909090909'
  )
  t.equal(client.channels.get(2).name, 'Hikers')
  t.equal(changes(), 1)
})

test("one it already has stays where it is, and isn't written again", async (t) => {
  const radio = new Radio(FAMILY, HIKERS)
  const { client, changes } = await connected(radio)
  t.equal(await client.addChannel({ ...HIKERS }), 2)
  t.equal(radio.changes.length, 0)
  t.equal(changes(), 0)
  t.equal(await client.addChannel({ name: 'Hikers', psk: b4a.alloc(32, 3) }), 3, 'another key')
})

test('two added at once each get a slot of their own', async (t) => {
  const radio = new Radio()
  const { client } = await connected(radio)
  t.deepStrictEqual(
    await Promise.all([client.addChannel(HIKERS), client.addChannel(FAMILY)]),
    [1, 2]
  )
  t.equal(radio.slots[1].channel.name, 'Hikers')
  t.equal(radio.slots[2].channel.name, 'Family')
})

test('a slot another app filled meanwhile is left alone, and shown', async (t) => {
  const radio = new Radio()
  const { client, changes } = await connected(radio)
  radio.slots[1] = { role: 2, channel: FAMILY }
  t.equal(await client.addChannel(HIKERS), 2)
  t.deepStrictEqual(radio.slots[1].channel, FAMILY)
  t.equal(client.channels.get(1).name, 'Family')
  t.equal(changes(), 2)
})

test('a full radio, a locked one, a silent one and one that went say so', async (t) => {
  const seven = Array.from({ length: 7 }, (_, i) => ({ name: 'c' + i, psk: KEY }))
  const full = await connected(new Radio(...seven))
  t.equal(await why(full.client.addChannel(HIKERS)), 'FULL')

  const locked = new Radio()
  locked.locked = true
  const { client } = await connected(locked)
  t.equal(await why(client.addChannel(HIKERS)), 'REFUSED')
  t.equal(client.channels.get(1).role, 0)

  const deaf = new Radio()
  const silent = await connected(deaf)
  deaf.deaf = true
  const waiting = why(silent.client.addChannel(HIKERS))
  await settle()
  silent.timers.tick(10_000)
  t.equal(await waiting, 'NO_ANSWER')
  deaf.deaf = false
  t.equal(await silent.client.addChannel(HIKERS), 1, 'and can be tried again')

  deaf.deaf = true
  const gone = why(silent.client.addChannel(FAMILY))
  await settle()
  silent.client.emit('close')
  t.equal(await gone, 'GONE')
})

test('a channel comes off with its key, and only the one you meant', async (t) => {
  const radio = new Radio(FAMILY, HIKERS)
  const { client, changes } = await connected(radio)
  await client.dropChannel(2)
  t.deepStrictEqual(radio.slots[2], EMPTY)
  t.equal(client.channels.get(2).role, 0)
  t.equal(changes(), 1)

  radio.slots[1] = { role: 2, channel: HIKERS }
  t.equal(await why(client.dropChannel(1)), 'CHANGED')
  t.deepStrictEqual(radio.slots[1].channel, HIKERS, 'another app put it there')
  t.equal(await why(client.dropChannel(0)), 'CHANGED', 'never the first')
  t.equal(radio.slots[0].role, 1)
})
