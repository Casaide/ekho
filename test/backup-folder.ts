import tap from 'bare-tap'
import os from 'bare-os'
import path from 'bare-path'
import fs from 'bare-fs'
import b4a from 'b4a'
import sodium from 'sodium-universal'
import BackupFolder, { KEPT } from '../lib/backup-folder.ts'
import type { BackupFolderJSON, BackupFolderOptions } from '../lib/backup-folder.ts'
import Backups from '../lib/backups.ts'
import { Shelf, folderAt, pickedAt } from '../lib/downloads.ts'
import Notes, { backedUp } from '../lib/notes.ts'
import { takeOver } from '../lib/restore.ts'
import { clean } from '../lib/saved.ts'

const { test } = tap

const WORDS = 'amber otter pebble lagoon'
const DAY = 24 * 60 * 60_000

function folder(): string {
  const dir = path.join(os.tmpdir(), 'ekho-test-folder-' + Math.random().toString(16).slice(2))
  fs.mkdirSync(dir, { recursive: true })
  return dir
}

const last = (dir: string) => fs.readdirSync(dir).sort().at(-1) as string

// An ekho that saves to `dir`, on a clock of its own. `shelf`: the folder, to
// break it.
function ekho(dir: string, opts: Partial<BackupFolderOptions> = {}) {
  const at = { now: new Date(2026, 0, 2, 9, 5, 7).getTime(), chats: 1, saves: 0 }
  const shelf = new Shelf(dir)
  const released: string[] = []
  const folder = new BackupFolder({
    shelves: {
      pick: async () => ({ uri: dir, name: 'backups', here: true }),
      at: () => shelf,
      release: (uri) => void released.push(uri)
    },
    saved: () => ({ files: { 'state.json': { chats: at.chats } }, done: () => {} }),
    save: () => ++at.saves > 0,
    now: () => at.now,
    ...opts
  })
  return { at, shelf, folder, released }
}

async function on(dir: string, opts: Partial<BackupFolderOptions> = {}) {
  const made = ekho(dir, opts)
  await made.folder.pick()
  await made.folder.turnOn(WORDS)
  return made
}

// What a new phone has of one of those files.
async function restored(file: string, words = WORDS) {
  const dir = folder()
  const backups = new Backups({
    dir,
    saved: () => ({}),
    place: new Shelf(folder()),
    pick: async () => pickedAt(file)
  })
  await backups.choose()
  await backups.restore(words)
  if (backups.wrong !== null) return backups.wrong
  takeOver(dir)
  const read = (name: string) =>
    fs.existsSync(path.join(dir, name))
      ? JSON.parse(b4a.toString(fs.readFileSync(path.join(dir, name)) as Uint8Array))
      : null
  return { state: read('state.json'), notes: read('notes.json') }
}

test('nothing is saved until a folder is picked and has its passphrase', async (t) => {
  const dir = folder()
  const { folder: backups, at } = ekho(dir)
  await backups.check()
  await backups.pick()
  await backups.check()
  t.deepStrictEqual(fs.readdirSync(dir), [])
  t.equal(backups.newest, null)

  t.equal(await backups.turnOn(WORDS), true)
  t.equal(backups.folder!.name, 'backups')
  t.equal(backups.newest, at.now, 'the first one is saved at once')
  t.deepStrictEqual(fs.readdirSync(dir), ['ekho-auto-2026-01-02-090507.ekho'])
})

test('each day one more is saved, that only the passphrase opens, which is nowhere', async (t) => {
  const dir = folder()
  const { folder: backups, at } = await on(dir)
  at.chats = 2
  at.now += DAY / 2
  await backups.check()
  t.equal(fs.readdirSync(dir).length, 1, 'not yet')
  at.now += DAY / 2
  await backups.check()
  t.equal(fs.readdirSync(dir).length, 2)

  t.equal(((await restored(path.join(dir, last(dir)))) as any).state.chats, 2)
  t.equal(await restored(path.join(dir, last(dir)), 'something else'), 'WRONG_PASSPHRASE')
  t.notOk(JSON.stringify(backups).includes('otter'))
  t.equal(await backups.opensWith('Amber otter  pebble lagoon'), true)
  t.equal(await backups.opensWith('amber otter'), false)
})

test('the newest seven stay, one for each day, whatever else is in the folder', async (t) => {
  const dir = folder()
  fs.writeFileSync(path.join(dir, 'ekho-auto-2020-01-01-000000.ekho'), 'someone else’s')
  const { folder: backups, at } = await on(dir)
  for (let i = 0; i < 9; i++) {
    at.now += DAY
    await backups.check()
  }
  t.equal(fs.readdirSync(dir).length, KEPT + 1)
  t.ok(fs.existsSync(path.join(dir, 'ekho-auto-2020-01-01-000000.ekho')))

  const before = fs.readdirSync(dir).length
  at.now += 60_000
  await backups.saveNow()
  at.now += 60_000
  await backups.saveNow()
  t.equal(fs.readdirSync(dir).length, before, 'again the same day takes its place')
})

test('a save that fails takes nothing with it, says why, and is tried again', async (t) => {
  for (const breaks of ['create', 'write', 'commit', 'read'] as const) {
    const dir = folder()
    const { folder: backups, at, shelf } = await on(dir)
    const [good] = fs.readdirSync(dir)
    const first = backups.newest
    const { create, read } = shelf
    if (breaks === 'create') shelf.create = () => Promise.reject(new Error('NO_FOLDER'))
    else if (breaks === 'read') {
      // All there but for a byte.
      shelf.read = (ref) => {
        const bytes = fs.readFileSync(ref) as Uint8Array
        bytes[200] ^= 1
        fs.writeFileSync(ref, bytes)
        return read.call(shelf, ref)
      }
    } else {
      shelf.create = async (name) => {
        const saving = await create.call(shelf, name)
        const full = () => Promise.reject(new Error('ENOSPC'))
        if (breaks === 'write') saving.write = full
        else {
          saving.commit = () => {
            saving.close()
            return full()
          }
        }
        return saving
      }
    }
    at.now += DAY
    await backups.check()
    t.ok(backups.state.failed, breaks)
    t.equal(backups.newest, first)
    t.deepStrictEqual(fs.readdirSync(dir), [good])

    Object.assign(shelf, { create, read })
    at.now += 60_000
    await backups.check()
    t.equal(backups.newest, first, 'not at once')
    at.now += 60 * 60_000
    await backups.check()
    t.equal(backups.newest, at.now)
    t.equal(backups.state.failed, null)
  }
})

test('one that never began to work isn’t on, and leaves the one before as it was', async (t) => {
  const dir = folder()
  const { folder: backups, shelf } = await on(dir)
  const before = JSON.stringify(backups.state.on)
  shelf.read = () => {
    throw new Error('gone')
  }
  t.equal(await backups.turnOn('some other words'), false)
  t.equal(JSON.stringify(backups.state.on), before)
  t.equal(await backups.opensWith(WORDS), true)
  t.equal(fs.readdirSync(dir).length, 1)
})

test('one cut short goes once the next is there, and not before', async (t) => {
  const dir = folder()
  const { folder: backups, at, shelf } = await on(dir)
  const cut = path.join(dir, 'ekho-auto-2026-01-03-000000.ekho')
  fs.writeFileSync(cut, 'half of')
  const state: BackupFolderJSON = JSON.parse(JSON.stringify(backups))
  state.writing.push(cut)

  const next = ekho(dir, { state })
  next.at.now = at.now + DAY
  const { create } = shelf
  next.shelf.create = () => Promise.reject(new Error('NO_FOLDER'))
  await next.folder.check()
  t.ok(fs.existsSync(cut))
  next.shelf.create = create
  next.at.now += DAY
  await next.folder.check()
  t.notOk(fs.existsSync(cut))
  t.equal(fs.readdirSync(dir).length, 2)
})

test('a clock that was wrong neither stops them nor deletes the newest', async (t) => {
  const dir = folder()
  const { folder: backups, at } = await on(dir)
  for (let i = 0; i < KEPT; i++) {
    at.now += DAY
    await backups.check()
  }
  at.now -= 400 * DAY
  at.chats = 9
  await backups.check()
  t.equal(backups.state.saved, at.now)
  const newest = backups.state.files.at(-1)!.ref
  t.equal(((await restored(newest)) as any).state.chats, 9)
})

test('after something was lost, none of those there is ever deleted', async (t) => {
  const dir = folder()
  const before = await on(dir)
  const [good] = fs.readdirSync(dir)
  const state = JSON.parse(JSON.stringify(before.folder))
  const { folder: backups, at } = ekho(dir, { state })
  backups.forget()
  t.equal(at.saves, 1, 'written down at once')
  for (let i = 0; i < KEPT + 3; i++) {
    at.now += DAY
    await backups.check()
  }
  t.ok(fs.existsSync(path.join(dir, good as string)))
  t.equal(fs.readdirSync(dir).length, KEPT + 1)
})

test('one being saved as something is lost is kept for good too', async (t) => {
  const dir = folder()
  const { folder: backups, at } = await on(dir)
  at.now += DAY
  const saving = backups.saveNow()
  backups.forget()
  await saving
  at.now += 60_000
  await backups.saveNow()
  t.equal(fs.readdirSync(dir).length, 3)
})

test('nothing older goes while what’s there can’t be written down', async (t) => {
  const dir = folder()
  let works = true
  const { folder: backups, at } = await on(dir, { save: () => works })
  works = false
  for (let i = 0; i < KEPT + 2; i++) {
    at.now += DAY
    await backups.check()
  }
  t.equal(fs.readdirSync(dir).length, KEPT + 3)
})

test('turned off, the files stay, and the folder is let go', async (t) => {
  const dir = folder()
  const { folder: backups, at, released } = await on(dir)
  backups.turnOff()
  at.now += DAY
  await backups.check()
  t.equal(fs.readdirSync(dir).length, 1)
  t.deepStrictEqual(released, [dir])
  t.equal(backups.folder, null)
  t.ok(backups.newest !== null, 'and how old the last one is stays known')
})

test('the key to the secrets, asked for once, is in each one, and only its passphrase opens it', async (t) => {
  const mine = b4a.alloc(sodium.crypto_box_PUBLICKEYBYTES)
  const open = b4a.alloc(sodium.crypto_box_SECRETKEYBYTES)
  sodium.crypto_box_keypair(mine, open)
  const [locked, key] = [mine, open].map((bytes) => b4a.toString(bytes, 'hex'))
  const notes = new Notes()
  notes.setVault({ public: locked, name: 'x', sealed: 'ab', open: null, backed: false })
  let secrets = locked
  let asked = 0
  const held: (string | null)[] = []
  const dir = folder()
  const { folder: backups, at } = await on(dir, {
    saved: () => ({
      files: {
        'state.json': {},
        'notes.json': backedUp(JSON.parse(JSON.stringify(notes)))
      },
      done: (with_) => void held.push(with_)
    }),
    secrets: () => secrets,
    key: async () => {
      asked++
      return key
    }
  })
  t.notOk(JSON.stringify(backups).includes(key), 'not on the phone')
  at.now += DAY
  await backups.check()
  t.equal(asked, 1)
  t.equal(backups.lacking, false)
  const { vault } = ((await restored(path.join(dir, last(dir)))) as any).notes
  t.equal(vault.open, key)
  t.equal(vault.backed, true)

  // A new key for them since.
  secrets = 'cd'.repeat(32)
  t.equal(backups.lacking, true)
  at.now += DAY
  await backups.check()
  t.deepStrictEqual(held, [locked, locked, null])

  // Those with the key from before are all that has it.
  for (let i = 0; i < KEPT + 2; i++) {
    at.now += DAY
    await backups.check()
  }
  t.equal(fs.readdirSync(dir).length, 2 + KEPT)
  const [oldest] = fs.readdirSync(dir).sort() as string[]
  t.equal(((await restored(path.join(dir, oldest))) as any).notes.vault.open, key)
})

test('it isn’t on until that’s written down', async (t) => {
  const dir = folder()
  let works = false
  let done = 0
  const { folder: backups } = ekho(dir, {
    save: () => works,
    saved: () => ({ files: { 'state.json': {} }, done: () => void done++ })
  })
  await backups.pick()
  t.equal(await backups.turnOn(WORDS), false)
  t.equal(backups.folder, null)
  t.equal(backups.state.failed!.why, 'NOT_SAVED')
  t.deepStrictEqual(fs.readdirSync(dir), [])
  t.equal(done, 0, 'nothing counts as backed up')
  works = true
  t.equal(await backups.turnOn(WORDS), true, 'the folder is still picked')
  t.equal(done, 1)
})

test('a cut one that can’t be deleted yet goes once the next is there', async (t) => {
  const dir = folder()
  const { folder: backups, at, shelf } = await on(dir)
  const { read, discard } = shelf
  shelf.read = () => {
    throw new Error('gone')
  }
  shelf.discard = () => Promise.reject(new Error('gone'))
  at.now += DAY
  await backups.check()
  t.equal(fs.readdirSync(dir).length, 2)
  Object.assign(shelf, { read, discard })
  at.now += DAY
  await backups.check()
  t.equal(backups.newest, at.now)
  t.equal(fs.readdirSync(dir).length, 2)
})

test('how old the newest is counts those made by hand, and no date to come', async (t) => {
  const { folder: backups, at, shelf } = await on(folder())
  shelf.create = () => Promise.reject(new Error('NO_FOLDER'))
  at.now += 8 * DAY
  await backups.check()
  t.equal(backups.stale, 8)
  backups.madeByHand()
  t.equal(backups.stale, null)
  at.now -= 4 * DAY
  t.equal(backups.newest, backups.state.saved, 'a date to come is not the newest')
  backups.madeByHand()
  t.equal(backups.newest, at.now)
})

test('a folder picked and changed is let go, and one picked again is not', async (t) => {
  const uris = ['a', 'b', 'b']
  const released: string[] = []
  const { folder: backups } = ekho(folder(), {
    shelves: {
      pick: async () => ({ uri: uris.shift()!, name: 'x', here: true }),
      at: () => new Shelf(folder()),
      release: (uri) => void released.push(uri)
    }
  })
  await backups.pick()
  await backups.pick()
  await backups.pick()
  t.deepStrictEqual(released, ['a'])
})

test('a folder on Android goes by the name it’s known by, and whether it’s on the phone', async (t) => {
  const at = (id: string) => {
    const { name, here } = folderAt('content://x/tree/' + encodeURIComponent(id))
    return [name, here]
  }
  t.deepStrictEqual(at('primary:Documents/ekho'), ['Documents/ekho', true])
  t.deepStrictEqual(at('home:ekho'), ['Documents/ekho', true])
  t.deepStrictEqual(at('home:'), ['Documents', true])
  t.deepStrictEqual(at('1A2B-3C4D:ekho'), ['ekho', false])
})

test('its state is read back at the next start, and a part that isn’t in shape is dropped', async (t) => {
  const { folder: backups } = await on(folder())
  const saved = JSON.parse(JSON.stringify({ backups }))
  t.deepStrictEqual(clean(saved).dropped, [])
  const { lock } = saved.backups.on
  saved.backups.on.lock = { ...lock, ops: 99 }
  t.deepStrictEqual(clean(saved).dropped, ['backups'], 'it would make files that don’t open')
  saved.backups.on.lock = { ...lock, public: 'no' }
  t.deepStrictEqual(clean(saved).dropped, ['backups'])
})
