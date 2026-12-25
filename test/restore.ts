import tap from 'bare-tap'
import os from 'bare-os'
import path from 'bare-path'
import fs from 'bare-fs'
import b4a from 'b4a'
import { partsOf, portable, stage, takeOver } from '../lib/restore.ts'
import type { Part } from '../lib/backup.ts'

const { test } = tap

function folder(files: Record<string, string> = {}): string {
  const dir = path.join(os.tmpdir(), 'ekho-test-restore-' + Math.random().toString(16).slice(2))
  fs.mkdirSync(dir, { recursive: true })
  for (const [name, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true })
    fs.writeFileSync(path.join(dir, name), text)
  }
  return dir
}

const has = (dir: string, name: string) => fs.existsSync(path.join(dir, name))
const said = (dir: string, name: string) => b4a.toString(fs.readFileSync(path.join(dir, name)))

async function* parts(files: Record<string, string>): AsyncGenerator<Part> {
  for (const [name, text] of Object.entries(files)) yield { name, bytes: b4a.from(text) }
}

const now = {
  'state.json': '{"is":"now"}',
  'rooms.json': '{"is":"now"}',
  'p2p/db': 'logs',
  'files/files.json': '[]',
  'previews/one.jpg': 'picture'
}

test('a restore takes over at the next start, whole', async (t) => {
  const dir = folder(now)
  await stage(dir, parts({ 'state.json': '{"is":"then"}', 'profiles.json': '{"mine":1}' }))
  t.equal(said(dir, 'state.json'), '{"is":"now"}', 'nothing changes while ekho runs')

  t.equal(takeOver(dir), true)
  t.equal(said(dir, 'state.json'), '{"is":"then"}')
  t.equal(said(dir, 'profiles.json'), '{"mine":1}')
  t.notOk(has(dir, 'rooms.json'), 'what the backup had none of is gone')
  t.notOk(has(dir, 'p2p'), 'logs are never written on from an old copy')
  t.notOk(has(dir, 'files'))
  t.ok(has(dir, 'previews/one.jpg'), 'the rest is left')
  t.equal(said(dir, 'replaced/state.json'), '{"is":"now"}', 'what it replaced is kept for a run')

  t.equal(takeOver(dir), false, 'once only')
  t.notOk(has(dir, 'replaced'))
  t.equal(said(dir, 'state.json'), '{"is":"then"}')
})

test('a start cut short at any point goes on at the next', async (t) => {
  const { renameSync } = fs
  const then = { 'state.json': '{"is":"then"}', 'profiles.json': '{"is":"then"}' }
  for (let steps = 0; steps < 7; steps++) {
    const dir = folder(now)
    await stage(dir, parts(then))
    let left = steps
    fs.renameSync = (from: string, to: string) => {
      if (left-- === 0) throw new Error('the battery went')
      renameSync(from, to)
    }
    try {
      takeOver(dir)
    } catch {}
    fs.renameSync = renameSync
    takeOver(dir)
    t.equal(said(dir, 'state.json'), '{"is":"then"}', 'after ' + steps)
    t.equal(said(dir, 'profiles.json'), '{"is":"then"}')
    t.notOk(has(dir, 'rooms.json'))
    t.notOk(has(dir, 'p2p'))
  }
})

test('a backup that turns out damaged changes nothing', async (t) => {
  const dir = folder(now)
  const rejects = (from: AsyncIterable<Part>) =>
    stage(dir, from).then(
      () => 'taken',
      (err: Error) => err.message
    )
  async function* damaged() {
    yield* parts({ 'state.json': '{}' })
    throw new Error('DAMAGED')
  }
  t.equal(await rejects(damaged()), 'DAMAGED')
  t.equal(await rejects(parts({ 'rooms.json': '{}' })), 'DAMAGED', 'nor one with no chats')
  t.equal(await rejects(parts({ 'state.json': 'null' })), 'DAMAGED')
  t.equal(takeOver(dir), false)
  t.equal(said(dir, 'state.json'), '{"is":"now"}')
  t.ok(has(dir, 'p2p/db'))
})

test('one half written when the battery went is thrown away', async (t) => {
  const dir = folder({ ...now, 'restoring/state.json': '{}', 'restoring/ready': '' })
  t.equal(takeOver(dir), false)
  t.notOk(has(dir, 'restoring'))
  t.equal(said(dir, 'state.json'), '{"is":"now"}')
})

test('a second restore right after the first replaces all of it too', async (t) => {
  const dir = folder(now)
  await stage(dir, parts({ 'state.json': '{"is":"wrong"}', 'rooms.json': '{}' }))
  takeOver(dir)
  fs.mkdirSync(path.join(dir, 'p2p'))
  await stage(dir, parts({ 'state.json': '{"is":"right"}' }))
  takeOver(dir)
  t.equal(said(dir, 'state.json'), '{"is":"right"}')
  t.notOk(has(dir, 'rooms.json'))
  t.notOk(has(dir, 'p2p'))
  t.equal(said(dir, 'replaced/state.json'), '{"is":"wrong"}')
})

test('a backup writes nowhere but over what ekho saves', async (t) => {
  const dir = folder()
  await stage(dir, parts({ '../outside': 'x', 'later.json': '{}', 'state.json': '{}' }))
  takeOver(dir)
  t.deepStrictEqual(fs.readdirSync(dir).sort(), ['replaced', 'state.json'])
  t.notOk(has(dir, '../outside'))
})

test("what's this phone's alone stays out of a backup", (t) => {
  const line = { id: 1, text: 'hi', via: 'log', reason: null }
  const saved = {
    messenger: {
      mine: { seq: 5 },
      contacts: [{ id: 'ana', direct: { on: true } }],
      threads: {
        ana: [
          { ...line, state: 'sending' },
          { ...line, state: 'delivered' }
        ]
      }
    },
    setup: { nick: 'someone', password: 'secret' },
    link: { hub: 'key' },
    wakeups: { on: true },
    shown: ['here ana'],
    machines: { vapid: {} },
    nostr: 'a',
    ble: 'b',
    direct: 2,
    askedNotifications: true,
    logs: { positions: { theirs: 4 }, written: { c: 3 }, answered: { c: 2 }, sent: { c: [[2, 1]] } }
  }
  const before = JSON.stringify(saved)
  const state = portable(saved, 1000)
  t.equal(JSON.stringify(saved), before, 'what ekho goes on with is left as it is')
  t.equal(state.link, null)
  t.equal(state.wakeups, null)
  t.deepStrictEqual(state.shown, [], 'nor who was around')
  t.equal(state.machines, null)
  t.equal(state.askedNotifications, false, 'a new install asks Android again')
  t.deepStrictEqual(state.logs, { positions: { theirs: 4 }, written: {}, answered: {}, sent: {} })
  t.deepStrictEqual(state.setup, saved.setup)
  t.deepStrictEqual(state.messenger.contacts, saved.messenger.contacts)
  t.equal(state.direct, 3, 'a new key to connect to, told to each contact anew')
  t.equal(state.messenger.mine.seq, 1000, 'above any keys announced since')
  const states = state.messenger.threads.ana.map((m: any) => m.state)
  t.deepStrictEqual(states, ['failed', 'delivered'], 'what waited can be sent again')

  const names = [...partsOf({ 'state.json': state, 'profiles.json': null })].map((p) => p.name)
  t.deepStrictEqual(names, ['state.json'])
})

test('notes are in a backup, and take their place when it is restored', async (t) => {
  const dir = folder({ ...now, 'notes.json': '{"is":"now"}' })
  const names = [...partsOf({ 'state.json': {}, 'notes.json': { is: 'then' } })].map((p) => p.name)
  t.deepStrictEqual(names, ['state.json', 'notes.json'])
  await stage(dir, parts({ 'state.json': '{}', 'notes.json': '{"is":"then"}' }))
  takeOver(dir)
  t.equal(said(dir, 'notes.json'), '{"is":"then"}')
  t.equal(said(dir, 'replaced/notes.json'), '{"is":"now"}')

  const older = folder({ ...now, 'notes.json': '{"is":"now"}' })
  await stage(older, parts({ 'state.json': '{}' }))
  takeOver(older)
  t.equal(said(older, 'notes.json'), '{"is":"now"}', 'kept, with one from before there were notes')
})
