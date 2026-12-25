import tap from 'bare-tap'
import os from 'bare-os'
import path from 'bare-path'
import fs from 'bare-fs'
import b4a from 'b4a'
import Backups from '../lib/backups.ts'
import { Folder, pickedAt } from '../lib/downloads.ts'
import { takeOver } from '../lib/restore.ts'

const { test } = tap

const NAME = 'ekho-backup-2026-01-02-090507.ekho'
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
    here: () => ({ wakeups: 'undone' }),
    now: () => new Date(2026, 0, 2, 9, 5, 7)
  })
  return { dir, backups, picks: (name: string) => void (file = path.join(downloads, name)) }
}

test('a backup made on one phone is restored on another', async (t) => {
  const downloads = folder()
  const old = ekho(downloads, { 'state.json': { chats: 3 }, 'rooms.json': null })
  await old.backups.make(WORDS)
  t.equal(old.backups.made, NAME)
  t.deepStrictEqual(fs.readdirSync(downloads), [NAME])

  const { dir, backups, picks } = ekho(downloads)
  await backups.choose()
  t.equal(backups.restoring, 'none', 'none picked')
  picks(NAME)
  await backups.choose()
  t.equal(backups.restoring, 'asking')
  t.equal(backups.picked, NAME)
  await backups.restore('something else')
  t.equal(backups.restoring, 'asking', 'and can be tried again')
  t.equal(backups.wrong, 'WRONG_PASSPHRASE')
  await backups.restore(WORDS)
  t.equal(backups.restoring, 'ready')
  t.equal(backups.wrong, null)
  t.deepStrictEqual(fs.readdirSync(dir), ['restoring'], 'nothing else is left behind')
  t.equal(takeOver(dir), true)
  t.equal(
    b4a.toString(fs.readFileSync(path.join(dir, 'state.json')) as Uint8Array),
    '{"chats":3,"wakeups":"undone"}'
  )
})

test('a restore can be called off until ekho is opened again', async (t) => {
  const downloads = folder()
  await ekho(downloads, { 'state.json': {} }).backups.make(WORDS)
  const { dir, backups, picks } = ekho(downloads)
  picks(NAME)
  await backups.choose()
  await backups.restore(WORDS)
  backups.cancel()
  t.equal(backups.restoring, 'none')
  t.equal(takeOver(dir), false)
  t.deepStrictEqual(fs.readdirSync(dir), [])
})

test('one called off while it opens never takes over', async (t) => {
  const downloads = folder()
  await ekho(downloads, { 'state.json': {} }).backups.make(WORDS)
  const { dir, backups, picks } = ekho(downloads)
  picks(NAME)
  await backups.choose()
  const opening = backups.restore(WORDS)
  backups.cancel()
  await opening
  t.equal(backups.restoring, 'none')
  t.deepStrictEqual(fs.readdirSync(dir), [])
  await backups.choose()
  await backups.restore(WORDS)
  t.equal(backups.restoring, 'ready', 'and it can be done again')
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

test('one that fails after another says nothing was made, and the first stays', async (t) => {
  const downloads = folder()
  let full = false
  const { backups } = ekho(downloads, {
    get 'state.json'() {
      if (full) throw new Error('ENOSPC')
      return {}
    }
  })
  let made = 0
  backups.on('made', () => made++)
  await backups.make(WORDS)
  t.equal(made, 1)
  full = true
  await backups.make('other words than those')
  t.equal(backups.failed, 'ENOSPC')
  t.equal(made, 1)
  t.equal(backups.made, NAME)
  t.equal(backups.opens, WORDS)
})

test('a backup whose secrets were not unlocked is not begun, and one with them asks for more words', async (t) => {
  const downloads = folder()
  let strong = false
  const backups = new Backups({
    dir: folder(),
    saved: async () => {
      throw new Error('SECRETS_LOCKED')
    },
    place: new Folder(downloads),
    pick: null,
    strong: () => strong
  })
  await backups.make(WORDS)
  t.equal(backups.failed, 'SECRETS_LOCKED')
  t.deepStrictEqual(fs.readdirSync(downloads), [])
  t.equal(backups.suggestion().split(' ').length, 8)
  strong = true
  const words = backups.suggestion()
  t.equal(words.split(' ').length, 12)
  t.equal(backups.suggestion(), words, 'the same until another is asked for')
})

test('only the key to the secrets is taken from one, and said when it has none', async (t) => {
  const downloads = folder()
  const vault = {
    public: 'ab'.repeat(32),
    name: null,
    sealed: null,
    open: 'cd'.repeat(32),
    backed: true
  }
  await ekho(downloads, { 'state.json': {}, 'notes.json': { vault } }).backups.make(WORDS)
  const { dir, backups, picks } = ekho(downloads)
  picks(NAME)
  await backups.choose({ forKey: true })
  t.ok(backups.forKey)
  t.equal(await backups.key('something else'), null)
  t.equal(backups.wrong, 'WRONG_PASSPHRASE')
  t.deepStrictEqual(await backups.key(WORDS), { public: vault.public, open: vault.open })
  backups.cancel()
  t.deepStrictEqual(fs.readdirSync(dir), [], 'and nothing of it is left')

  for (const notes of [
    { vault: { ...vault, open: null } },
    { vault: { open: vault.open } },
    { vault: null },
    {}
  ]) {
    const other = folder()
    await ekho(other, { 'state.json': {}, 'notes.json': notes }).backups.make(WORDS)
    const next = ekho(other)
    next.picks(NAME)
    await next.backups.choose({ forKey: true })
    t.equal(await next.backups.key(WORDS), null)
    t.equal(next.backups.wrong, 'NO_KEY')
  }
})

test('one made without the key to the secrets says so', async (t) => {
  let lacks = true
  const backups = new Backups({
    dir: folder(),
    saved: () => ({ 'state.json': {} }),
    place: new Folder(folder()),
    pick: null,
    lacks: () => lacks
  })
  await backups.make(WORDS)
  t.ok(backups.lacking)
  lacks = false
  await backups.make(WORDS)
  t.notOk(backups.lacking)
})
