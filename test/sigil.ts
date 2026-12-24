import tap from 'bare-tap'
import sigil, {
  BAR_LIGHT,
  COLUMNS,
  ROWS,
  TRACK_LIGHT,
  bars,
  seedOf,
  nameSeed,
  toneOf,
  roomSeed,
  keysSeed
} from '../lib/sigil.ts'
import { signalFile, signalImage } from '../lib/signal-image.ts'
import os from 'bare-os'
import fs from 'bare-fs'
import path from 'bare-path'
import b4a from 'b4a'
import Contacts from '../lib/contacts.ts'

const { test } = tap

const rows = (cells: number[]) =>
  Array.from({ length: ROWS }, (_, r) => cells.slice(r * COLUMNS, (r + 1) * COLUMNS).join(''))

test('the same seed draws the same signal in every version', (t) => {
  // Pinned: a change here changes everyone's picture.
  t.deepStrictEqual(rows(sigil('key:7f3ac21e9b')), [
    '00000',
    '00000',
    '03030',
    '33030',
    '22220',
    '11110'
  ])
  t.deepStrictEqual(rows(sigil('name:ana')), ['30300', '23330', '13232', '02121', '01010', '00000'])
  t.deepStrictEqual(rows(sigil('room:#mesh')), [
    '02033',
    '01233',
    '00122',
    '00011',
    '00000',
    '00000'
  ])
})

test('each column is a bright head under a fading tail, and most columns are lit', (t) => {
  for (let i = 0; i < 100; i++) {
    const cells = sigil('name:someone' + i)
    let lit = 0
    for (let c = 0; c < COLUMNS; c++) {
      const column = Array.from({ length: ROWS }, (_, r) => cells[r * COLUMNS + c])
      const on = column.map((v, r) => (v > 0 ? r : -1)).filter((r) => r >= 0)
      if (on.length === 0) continue
      lit++
      const head = on.at(-1)!
      t.equal(on.length, head - on[0] + 1, 'one unbroken run')
      t.equal(column[head], 1, 'the head is brightest')
      t.ok(
        on.every((r) => column[r] === Math.min(head - r + 1, 3)),
        'fading 100, 60 then 30% up from it'
      )
    }
    t.ok(lit >= 3, 'never more than two dark columns')
  }
})

test('different seeds mostly draw different signals', (t) => {
  const seen = new Set<string>()
  for (let i = 0; i < 500; i++) seen.add(sigil('name:' + i).join(''))
  t.ok(seen.size > 490, seen.size + ' different of 500')
})

test('a person is drawn from their phone key, else their Nostr key, else their nick', (t) => {
  const contacts = new Contacts()
  const met = contacts.add({ name: 'Lena', nick: 'Lena', ble: ['aa11'], nostr: 'bb22' })
  t.equal(seedOf(met), 'key:aa11', 'the phone met in person')

  const nostr = contacts.add({ name: 'Noor', nick: 'noor', nostr: 'cc33' })
  t.equal(seedOf(nostr), 'key:cc33')

  const nick = contacts.add({ name: 'ana', nick: 'Ana|mt' })
  t.equal(seedOf(nick), nameSeed('ana'), 'a bridged nick as its radio, any case')
  t.notEqual(seedOf(nick), seedOf(contacts.add({ name: 'Lena', nick: 'lena2' })))

  const radio = contacts.add({ name: 'R7', node: '!a1b2c3d4' })
  t.equal(seedOf(radio), nameSeed('!a1b2c3d4'))
})

test('someone using a met contact’s nick is drawn differently', (t) => {
  const contacts = new Contacts()
  const real = contacts.add({ name: 'Lena', nick: 'lena', ble: ['aa11'] })
  t.notEqual(seedOf(real), nameSeed('lena'))
})

test('a room is drawn from its name, joined or not', (t) => {
  const contacts = new Contacts()
  const channel = contacts.add({ name: '#Mesh', nick: '#Mesh', channel: true })
  t.equal(seedOf(channel), roomSeed('#mesh'))
})

test('a card is drawn as its contact will be once saved', (t) => {
  const contacts = new Contacts()
  const card = { name: 'Lena', node: null, nick: 'lena', nostr: 'bb22', ble: 'aa11' }
  const saved = contacts.add({
    name: card.name,
    nick: card.nick,
    nostr: card.nostr,
    ble: [card.ble]
  })
  t.equal(keysSeed(card), seedOf(saved))
  t.equal(keysSeed({ name: 'Ana', nick: null }), nameSeed('ana'))
})

test('a signal as an image file, for a notification: the same cells, inside a circle', (t) => {
  const seed = 'name:ana'
  const image = signalImage(seed, '#7dff9a', '#0b0f0c')
  t.equal(b4a.toString(image.subarray(0, 2)), 'BM')
  t.equal(image.byteLength, 54 + 160 * 160 * 3)
  const at = (x: number, y: number) => [...image.subarray(54 + (y * 160 + x) * 3).subarray(0, 3)]
  // Each cell's middle, by how lit it is.
  const lights = sigil(seed).map((_, i) => {
    const x = Math.floor(36 + ((i % COLUMNS) + 0.4) * (88 / COLUMNS))
    const y = Math.floor(36 + (Math.floor(i / COLUMNS) + 0.4) * (88 / ROWS))
    return at(x, y)[1]
  })
  const green = [0.07, 1, 0.6, 0.3].map((light) => Math.round(0x0f + (0xff - 0x0f) * light))
  t.deepStrictEqual(
    lights,
    sigil(seed).map((light) => green[light])
  )
  t.deepStrictEqual(at(2, 2), [0x0c, 0x0f, 0x0b], 'the ground around them, blue first')

  const dir = path.join(os.tmpdir(), 'ekho-signal-' + Math.random().toString(16).slice(2))
  const file = signalFile(dir, seed, '#7dff9a', '#0b0f0c')!
  t.ok(b4a.equals(fs.readFileSync(file) as Uint8Array, image))
  t.equal(signalFile(dir, seed, '#7dff9a', '#0b0f0c'), file, 'made once')
  t.notEqual(signalFile(dir, seed, '#00aaff', '#0b0f0c'), file, 'one per colour')
  t.equal(signalFile('/proc/nowhere', seed, '#7dff9a', '#0b0f0c'), null, 'none, never a crash')
})

test('a signal as bars: where each column is lit, the same on every phone', (t) => {
  // By the pinned cells for the same seed, above.
  t.deepStrictEqual(bars('name:ana'), [
    { top: 0, length: 3 },
    { top: 1, length: 4 },
    { top: 0, length: 4 },
    { top: 1, length: 4 },
    { top: 2, length: 2 }
  ])
  for (let i = 0; i < 100; i++) {
    const cells = sigil('name:' + i)
    t.deepStrictEqual(
      bars('name:' + i).map((bar) => bar?.length ?? 0),
      Array.from(
        { length: COLUMNS },
        (_, column) => cells.filter((light, at) => light > 0 && at % COLUMNS === column).length
      )
    )
  }
})

test('a soft signal as an image file, for a notification in the calm look', (t) => {
  const image = signalImage('name:ana', '#ffffff', '#000000', { soft: true })
  const at = (column: number, row: number) => {
    const x = Math.floor(36 + (column + 0.5) * (88 / COLUMNS))
    const y = Math.floor(36 + (row + 0.5) * (88 / ROWS))
    return image[54 + (y * 160 + x) * 3] / 255
  }
  const near = (a: number, b: number) => Math.abs(a - b) < 0.01
  t.ok(near(at(0, 1), TRACK_LIGHT + BAR_LIGHT * (1 - TRACK_LIGHT)), 'lit')
  t.ok(near(at(0, 5), TRACK_LIGHT), 'the track under it')
  t.equal(image[54], 0, 'nothing in the corner')

  const dir = path.join(os.tmpdir(), 'ekho-signal-' + Math.random().toString(16).slice(2))
  const file = signalFile(dir, 'name:ana', '#ffffff', '#000000', { soft: true })!
  t.ok(b4a.equals(fs.readFileSync(file) as Uint8Array, image))
  t.notEqual(signalFile(dir, 'name:ana', '#ffffff', '#000000'), file, 'one per look')
})

test('someone’s colour is the same on every phone, and all of them are used', (t) => {
  t.deepStrictEqual(
    ['name:ana', 'name:boris', 'key:7f3ac21e9b'].map((seed) => toneOf(seed, 6)),
    [1, 5, 5]
  )
  const used = new Set<number>()
  for (let i = 0; i < 200; i++) used.add(toneOf('name:' + i, 6))
  t.equal(used.size, 6)
})
