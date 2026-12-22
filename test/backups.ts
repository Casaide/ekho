import tap from 'bare-tap'
import os from 'bare-os'
import path from 'bare-path'
import fs from 'bare-fs'
import b4a from 'b4a'
import Backups from '../lib/backups.ts'
import { Folder, pickedAt } from '../lib/downloads.ts'
import { takeOver } from '../lib/restore.ts'

const { test } = tap

const WORDS = 'amber otter pebble lagoon'

function folder(): string {
  const dir = path.join(os.tmpdir(), 'ekho-test-backups-' + Math.random().toString(16).slice(2))
  fs.mkdirSync(dir, { recursive: true })
  return dir
}

// An ekho with its own folder, all saving to the same downloads.
function ekho(downloads: string, saved: Record<string, unknown> = {}) {
  const dir = folder()
  let file = ''
  const backups = new Backups({
    dir,
    saved: () => saved,
    place: new Folder(downloads),
    pick: async () => (file === '' ? null : pickedAt(file)),
    now: () => Date.UTC(2026, 0, 2)
  })
  return { dir, backups, picks: (name: string) => void (file = path.join(downloads, name)) }
}

test('a backup made on one phone is restored on another', async (t) => {
  const downloads = folder()
  const old = ekho(downloads, { 'state.json': { chats: 3 }, 'rooms.json': null })
  await old.backups.make(WORDS)
  t.equal(old.backups.made, 'ekho-backup-2026-01-02.ekho')
  t.deepStrictEqual(fs.readdirSync(downloads), ['ekho-backup-2026-01-02.ekho'])

  const { dir, backups, picks } = ekho(downloads)
  await backups.choose()
  t.equal(backups.restoring, 'none', 'none picked')
  picks('ekho-backup-2026-01-02.ekho')
  await backups.choose()
  t.equal(backups.restoring, 'asking')
  t.equal(backups.picked, 'ekho-backup-2026-01-02.ekho')
  await backups.restore('something else')
  t.equal(backups.restoring, 'asking', 'and can be tried again')
  t.equal(backups.wrong, 'WRONG_PASSPHRASE')
  await backups.restore(WORDS)
  t.equal(backups.restoring, 'ready')
  t.equal(backups.wrong, null)
  t.deepStrictEqual(fs.readdirSync(dir), ['restoring'], 'nothing else is left behind')
  t.equal(takeOver(dir), true)
  t.equal(b4a.toString(fs.readFileSync(path.join(dir, 'state.json')) as Uint8Array), '{"chats":3}')
})

test('a restore can be called off until ekho is opened again', async (t) => {
  const downloads = folder()
  await ekho(downloads, { 'state.json': {} }).backups.make(WORDS)
  const { dir, backups, picks } = ekho(downloads)
  picks('ekho-backup-2026-01-02.ekho')
  await backups.choose()
  await backups.restore(WORDS)
  backups.cancel()
  t.equal(backups.restoring, 'none')
  t.equal(takeOver(dir), false)
  t.deepStrictEqual(fs.readdirSync(dir), [])
})

test('any other file is turned down as soon as it is picked', async (t) => {
  const downloads = folder()
  fs.writeFileSync(path.join(downloads, 'photo.jpg'), b4a.alloc(3_000_000, 'jpg'))
  fs.writeFileSync(path.join(downloads, 'short'), 'ekho')
  const { dir, backups, picks } = ekho(downloads)
  for (const name of ['photo.jpg', 'short']) {
    picks(name)
    await backups.choose()
    t.equal(backups.restoring, 'none')
    t.equal(backups.wrong, 'NOT_A_BACKUP')
  }
  t.deepStrictEqual(fs.readdirSync(dir), [])
})

test("one that can't be saved says so and leaves nothing", async (t) => {
  const downloads = folder()
  const { backups } = ekho(downloads, {
    get 'state.json'() {
      throw new Error('ENOSPC')
    }
  })
  await backups.make(WORDS)
  t.equal(backups.failed, 'ENOSPC')
  t.equal(backups.made, null)
  t.equal(backups.making, false)
  t.deepStrictEqual(fs.readdirSync(downloads), [])
})
