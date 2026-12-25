import tap from 'bare-tap'
import b4a from 'b4a'
import { fits, lockFor, lockUp, normal, open, seal, suggest } from '../lib/backup.ts'
import type { Lock, Pair, Part } from '../lib/backup.ts'

const { test } = tap

// The least a key can cost, so tests are quick.
const cheap = { ops: 1, memory: 8192 }
const WORDS = 'amber otter pebble lagoon'

async function made(parts: Part[], by: string | Lock = WORDS): Promise<Uint8Array> {
  const pieces: Uint8Array[] = []
  for await (const piece of seal(parts, by, cheap)) pieces.push(piece)
  return b4a.concat(pieces)
}

// As a file comes in: in pieces that say nothing about what's in it.
async function* chunks(file: Uint8Array, size = 1000) {
  for (let at = 0; at < file.byteLength; at += size) yield file.subarray(at, at + size)
}

async function opened(file: Uint8Array, by: string | Pair = WORDS): Promise<Part[]> {
  const parts: Part[] = []
  for await (const part of open(chunks(file), by)) parts.push(part)
  return parts
}

const why = (file: Uint8Array, passphrase = WORDS) =>
  opened(file, passphrase).then(
    () => 'opened',
    (err: Error) => err.message
  )

const parts = [
  { name: 'state.json', bytes: b4a.alloc(150_000, 'chats ') },
  { name: 'empty.json', bytes: b4a.alloc(0) },
  { name: 'rooms.json', bytes: b4a.from('{}') }
]

test('a backup opens with its passphrase, and says nothing without it', async (t) => {
  const file = await made(parts)
  t.equal(b4a.indexOf(file, 'chats'), -1, 'what it holds is hidden')
  t.equal(b4a.indexOf(file, 'state.json'), -1, 'and so is what there is')
  const back = await opened(file)
  t.deepStrictEqual(
    back.map((p) => p.name),
    ['state.json', 'empty.json', 'rooms.json']
  )
  t.ok(back.every((p, i) => b4a.equals(p.bytes, parts[i].bytes)))
  t.equal(await why(file, 'amber otter pebble lotus'), 'WRONG_PASSPHRASE')
})

test('a passphrase is the same however a keyboard spaced or capitalised it', async (t) => {
  t.equal(await why(await made(parts), ' Amber  otter pebble\nLagoon '), 'opened')
  t.equal(normal('  Ябълка  Е '), 'ябълка е')
})

test('a damaged, cut off or added to backup says so', async (t) => {
  const file = await made(parts)
  const changed = b4a.from(file)
  changed[100_000] ^= 1
  t.equal(await why(changed), 'DAMAGED')
  t.equal(await why(file.subarray(0, 100_000)), 'DAMAGED', 'cut off in a piece')
  t.equal(await why(file.subarray(0, file.byteLength - 21)), 'DAMAGED', 'missing only its end')
  t.equal(await why(b4a.concat([file, b4a.from('x')])), 'DAMAGED', 'with something after it')
  t.equal(await why(b4a.alloc(5000, 'a holiday photo')), 'NOT_A_BACKUP')
  t.equal(await why(b4a.alloc(0)), 'NOT_A_BACKUP')
  const newer = b4a.from(file)
  newer[12] = 3
  t.equal(await why(newer), 'NEWER')
})

test('a backup locked without its passphrase opens with it, and with nothing the phone keeps', async (t) => {
  const [lock, pair] = await lockFor(WORDS, cheap)
  const kept = lockUp(lock, b4a.from('a key'))
  const file = await made([...parts, { name: 'key', bytes: kept, locked: true }], lock)
  t.equal(b4a.indexOf(file, 'chats'), -1, 'what it holds is hidden')
  t.equal(b4a.indexOf(file, b4a.from(lock.public, 'hex')), -1, 'nor does it say what locked it')
  t.notOk(JSON.stringify(lock).includes(b4a.toString(pair.secret, 'hex')))

  for (const by of [WORDS, ' Amber  otter pebble\nLagoon ', pair]) {
    const back = await opened(file, by)
    t.ok(parts.every((p, i) => p.name === back[i].name && b4a.equals(p.bytes, back[i].bytes)))
    t.equal(b4a.toString(back[3].bytes), 'a key', 'what was locked before is open too')
  }
  t.equal(await why(file, 'amber otter pebble lotus'), 'WRONG_PASSPHRASE')
  t.equal(await fits(lock, 'Amber otter pebble lagoon'), true)
  t.equal(await fits(lock, 'amber otter pebble lotus'), false)
})

test('a damaged one locked that way never says the passphrase is wrong', async (t) => {
  const [lock] = await lockFor(WORDS, cheap)
  const file = await made(parts, lock)
  for (const at of [20, 30, 45, 130, 145, 170, 190, 100_000]) {
    const changed = b4a.from(file)
    changed[at] ^= 1
    t.equal(await why(changed), 'DAMAGED', 'at ' + at)
  }
  for (const size of [40, 100, 180, 100_000, file.byteLength - 21]) {
    t.equal(await why(file.subarray(0, size)), 'DAMAGED', 'cut off at ' + size)
  }
})

test('a backup made today opens with every later ekho', async (t) => {
  // Made by the first version with backups.
  // And by the first that saved them by itself.
  for (const made of [FIRST, FIRST_LOCKED]) {
    const [part] = await opened(b4a.from(made, 'base64'))
    t.equal(part.name, 'state.json')
    t.equal(b4a.toString(part.bytes), '{"onboarded":true}')
  }
})

test('a suggested passphrase is eight words, new each time', (t) => {
  t.equal(suggest().split(' ').length, 8)
  t.notEqual(suggest(), suggest())
})

const FIRST =
  'ZWtobyBiYWNrdXAKAbi5Lpj2eds8HajhgqOV3CoBAAAAACAAAO1pIlv1nUFrSpkXinkMjI6a99hD7pGrMzAA' +
  'AAAhooKgqpUwYTO3EwP8MQvTFHTyFaWSldaaKSaLcMwoOe36qo2LfWQ1ZW5yc5Td5H8jAAAAz2qPCNInzHSf' +
  'hHYPcBLkoAQkCfJtYH2734ir/9HZWiJi94ARAAAAcxdoxAskNQAtoiaesyt2GlQ='

const FIRST_LOCKED =
  'ZWtobyBiYWNrdXAKArp7SjOnObnBM2OsUCVebyMBAAAAACAAALX3KSYW+nPb0QZccjiWZtlHXAfR+/Zey1ux' +
  'F4wrg383Dgzctw5sziJs5752XxEgqpma9KLT+ynzUZW4Pz94xLEYYWILyVlbVdl/kwwmvMUqoxr2aIeQvUnD' +
  'LToIejrwB3EcRbkSsGDyaZgtEAUnYn9D18oTbiTnMyx6VdxPNM9wADLfdNUyrD0wAAAA6420sVOqchUhd/vN' +
  '8nB2h8jEeLYsIm4wMcaW25vA+hBvloMVYYtGPgoWDFEucX7WIwAAAHO8LiSAFIv3Id/EGepopSOC1DK/MUB6' +
  'Mtmm6eC9ZTBU1kFGEQAAAMnI7xoqMltDHseMPlTHXAxw'
