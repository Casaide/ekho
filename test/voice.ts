import tap from 'bare-tap'
import fs from 'bare-fs'
import os from 'bare-os'
import path from 'bare-path'
import b4a from 'b4a'
import EventEmitter from 'bare-events'
import Player from '../lib/player.ts'
import Recorder from '../lib/recorder.ts'
import Voices from '../lib/voices.ts'
import * as voice from '../lib/voice.ts'
import type { FileRecord } from '../lib/files.ts'
import { FakeMic, FakeSpeaker, sound } from './helpers.ts'

const { test } = tap

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
const ID = 'ab'.repeat(16)
const record = (way: 'in' | 'out', id = ID) => ({ way, id }) as FileRecord

test('voice: a shape from what was heard, as loud as its loudest', (t) => {
  const quiet = voice.shapeOf(Array.from({ length: 64 }, (_, n) => (n === 10 ? 0.2 : 0)))
  t.equal(quiet.length, voice.LEVELS)
  t.equal(quiet[5], 'f')
  t.equal(quiet[6], '0')
  t.equal(voice.shapeOf([]), '0'.repeat(voice.LEVELS))
  t.equal(voice.shapeOf([1]), 'f'.repeat(voice.LEVELS), 'shorter than its shape')
  t.equal(voice.shapeOf([0, 0, 0]), '0'.repeat(voice.LEVELS), 'silence stays low')
  t.deepStrictEqual(voice.levelsOf('0f'), [0, 1])
  t.deepStrictEqual(voice.levelsOf(''), [])
})

test('voice: only what a note can be is read from what someone says', (t) => {
  const shape = '0123456789abcdef'.repeat(2)
  t.deepStrictEqual(voice.readVoice({ ms: 4000, shape, more: 1 }), { ms: 4000, shape })
  t.deepStrictEqual(voice.readVoice({ ms: 4000, shape: '' }), { ms: 4000, shape: '' })
  const wrong = [
    null,
    'x',
    {},
    { ms: 0, shape },
    { ms: -5, shape },
    { ms: 1.5, shape },
    { ms: 1e12, shape },
    { ms: 4000 },
    { ms: 4000, shape: shape + '0' },
    { ms: 4000, shape: 'z'.repeat(32) },
    { ms: 4000, shape: [shape] }
  ]
  for (const said of wrong) t.equal(voice.readVoice(said), null, JSON.stringify(said))
})

test('voice: how long, in words and in a file', (t) => {
  t.equal(voice.lasts(7_400), '0:07')
  t.equal(voice.lasts(0), '0:00')
  t.equal(voice.lasts(750_000), '12:30')
  t.equal(voice.noteName(new Date(2026, 0, 5, 9, 3, 7).getTime()), 'voice_20260105_090307.m4a')
  t.equal(voice.soundLength(sound(7_000)), 7_000)
  t.equal(voice.soundLength(b4a.from('hello')), null)
  t.equal(voice.soundLength(new Uint8Array(0)), null)
  const cut = sound(7_000)
  for (let n = 0; n < cut.byteLength; n++) voice.soundLength(cut.subarray(0, n))
  t.equal(voice.longest(100_000), 36_723, 'what fits in a message on Bitchat')
  t.equal(voice.longest(1e9), voice.LONGEST)
})

function folder(t: any): string {
  const dir = path.join(os.tmpdir(), 'ekho-voice-' + Date.now() + '-' + Math.random())
  t.teardown(() => fs.rmSync(dir, { recursive: true, force: true }))
  return dir
}

test('voices: kept while their lines are, and found again next run', async (t) => {
  const dir = folder(t)
  const voices = new Voices(dir)
  const fresh = voices.fresh()
  fs.writeFileSync(fresh, 'mine')
  await voices.keep(() => new Set())
  t.ok(fs.existsSync(fresh), 'one being recorded is left alone')
  await voices.add(record('out'), fresh)
  t.equal(fs.readFileSync(voices.get('out', ID)!, 'utf8'), 'mine')
  t.equal(voices.get('in', ID), null)

  const saving = await voices.create('../x.m4a', record('in'))
  await saving.write(b4a.from('theirs'))
  t.equal(voices.get('in', ID), null, 'not before it is whole')
  await saving.commit()
  t.equal(fs.readFileSync(voices.get('in', ID)!, 'utf8'), 'theirs')

  fs.writeFileSync(voices.fresh(), 'left by a crash')
  const again = new Voices(dir)
  t.ok(again.has('in-' + ID))
  await again.keep(() => new Set(['in-' + ID]))
  t.deepStrictEqual(fs.readdirSync(dir), ['in-' + ID + '.m4a'])
  await again.clear(['in-' + ID, 'in-other'])
  t.deepStrictEqual(fs.readdirSync(dir), [])
  t.equal(again.get('in', ID), null)
})

function recorder(t: any, opts: { granted?: boolean } = {}) {
  const mic = new FakeMic(opts.granted ?? true)
  const voices = new Voices(folder(t))
  const clock = { now: 1000 }
  const rec = new Recorder(mic, voices, { now: () => clock.now, every: 5 })
  t.teardown(() => rec.cancel())
  return { mic, voices, clock, rec }
}

test('recorder: from hold to let go', async (t) => {
  const { rec, mic, clock } = recorder(t)
  const states: string[] = []
  rec.on('change', () => states.push(rec.state))
  t.equal(await rec.start(60_000), true)
  clock.now += 3000
  mic.loud = 0.5
  await wait(20)
  const { file, voice: said } = (await rec.finish())!
  t.equal(said.ms, 3000)
  t.equal(said.shape.length, 32)
  t.ok(fs.existsSync(file))
  t.equal(mic.file, null, 'the microphone is let go of')
  t.deepStrictEqual(states, ['recording', 'off'])
})

test('recorder: nothing is recorded before the microphone was allowed', async (t) => {
  const { rec, mic } = recorder(t, { granted: false })
  mic.allows = true
  t.equal(await rec.start(60_000), false)
  t.equal(rec.state, 'off')
  t.deepStrictEqual(mic.files, [])
  t.equal(await rec.start(60_000), true)
  rec.cancel()

  const other = recorder(t, { granted: false })
  await t.rejects(other.rec.start(60_000), { message: 'NOT_ALLOWED' })
  t.equal(other.rec.state, 'off')
})

test('recorder: too short, taken back, or with no microphone, leaves nothing', async (t) => {
  const { rec, mic, voices, clock } = recorder(t)
  await rec.start(60_000)
  clock.now += 300
  t.equal(await rec.finish(), null)
  await rec.start(60_000)
  clock.now += 3000
  rec.cancel()
  await wait(30)
  t.deepStrictEqual(fs.readdirSync(voices.dir), [])

  mic.busy = true
  await t.rejects(rec.start(60_000), { message: 'NO_MIC' })
  t.equal(rec.state, 'off')
  mic.busy = false
  await rec.start(60_000)
  clock.now += 3000
  mic.breaks = true
  await t.rejects(rec.finish(), { message: 'NO_MIC' })
  await wait(30)
  t.deepStrictEqual(fs.readdirSync(voices.dir), [])
  mic.breaks = false
  t.equal(await rec.start(60_000), true, 'and the next one works')
})

test('recorder: let go while it starts, the next is another', async (t) => {
  const { rec, mic, clock } = recorder(t)
  const first = rec.start(60_000)
  rec.cancel()
  const second = rec.start(60_000)
  await Promise.all([first, second])
  t.equal(rec.state, 'recording')
  clock.now += 2000
  const { file } = (await rec.finish())!
  t.equal(file, mic.files[1])
  t.ok(fs.existsSync(file))
})

test('recorder: a call that comes in ends it, and what was said waits for a yes', async (t) => {
  const { rec, mic, clock } = recorder(t)
  await rec.start(60_000)
  clock.now += 2000
  mic.emit('interrupted')
  t.equal(rec.state, 'held')
  await wait(20)
  t.equal((await rec.finish())!.voice.ms, 2000)
})

test('recorder: as long as it may be, it waits for a yes', async (t) => {
  const { rec, clock } = recorder(t)
  let full = 0
  rec.on('full', () => full++)
  await rec.start(5000)
  clock.now += 9000
  await wait(20)
  t.equal(rec.state, 'held')
  t.equal(full, 1)
  clock.now += 60_000
  t.equal((await rec.finish())!.voice.ms, 5000)
})

function player(opts = {}) {
  const speaker = new FakeSpeaker()
  const own = new Player(speaker, { every: 5, ...opts })
  const heard: string[] = []
  for (const event of ['change', 'end', 'failed', 'speed']) {
    own.on(event, (key: any) => heard.push(key === undefined ? event : event + ' ' + key))
  }
  return { speaker, player: own, heard }
}

test('player: one at a time, each going on from where it was', async (t) => {
  const { speaker, player: own, heard } = player()
  await own.play('a', '/a')
  speaker.ms = 1200
  t.equal(own.at('a'), 1200)
  await own.play('b', '/b')
  t.equal(own.key, 'b')
  t.equal(own.at('a'), 1200)
  t.equal(own.at('b'), 0)
  await own.play('a', '/a')
  t.deepStrictEqual(speaker.played.at(-1), ['/a', { at: 1200, speed: 1 }])
  speaker.emit('end')
  t.equal(own.key, null)
  t.equal(own.at('a'), 0, 'from the start again')
  t.equal(heard.at(-1), 'end a')
  own.stop()
  t.equal(heard.at(-1), 'end a', 'nothing to stop')
})

test('player: faster, and as fast the next time', async (t) => {
  const { speaker, player: own } = player({ speed: 1.5 })
  await own.play('a', '/a')
  t.equal(speaker.played[0][1].speed, 1.5)
  own.faster()
  t.equal(speaker.speed, 2)
  own.faster()
  t.equal(speaker.speed, 1)
  t.equal(player({ speed: 9 }).player.speed, 1, 'only one of its own')
})

test('player: one that cannot be played, and something else that has to be heard', async (t) => {
  const { speaker, player: own, heard } = player()
  speaker.fails = true
  await own.play('a', '/a')
  t.equal(own.key, null)
  t.equal(heard.at(-1), 'failed a')
  speaker.fails = false
  await own.play('a', '/a')
  speaker.ms = 700
  speaker.emit('interrupted')
  t.equal(own.key, null)
  t.equal(own.at('a'), 700)
  t.ok(speaker.stopped > 0)
  t.ok(speaker instanceof EventEmitter)
})
