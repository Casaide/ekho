import tap from 'bare-tap'
import fs from 'bare-fs'
import os from 'bare-os'
import path from 'bare-path'
import b4a from 'b4a'
import crypto from 'hypercore-crypto'
import createTestnet from 'hyperdht/testnet'
import Files, { KEPT, TYPE, clean } from '../lib/files.ts'
import type { FileRecord } from '../lib/files.ts'
import { Folder, free, pickedAt } from '../lib/downloads.ts'
import { BLOCK } from '../lib/file-core.ts'

const { test } = tap

async function until(done: () => boolean, ms = 20_000) {
  const end = Date.now() + ms
  while (!done()) {
    if (Date.now() > end) throw new Error('never happened')
    await new Promise((resolve) => setTimeout(resolve, 10))
  }
}

const settle = (ms = 150) => new Promise((resolve) => setTimeout(resolve, ms))

let folders = 0
function folder(t: any) {
  const dir = path.join(os.tmpdir(), 'ekho-files-' + Date.now() + '-' + folders++)
  fs.mkdirSync(dir, { recursive: true })
  t.teardown(() => fs.rmSync(dir, { recursive: true, force: true }))
  return dir
}

// Where files get saved: in memory, with what a disk could do wrong.
class Downloads {
  saved: Map<string, Uint8Array>
  half: Map<string, Uint8Array[]>
  full: boolean
  n: number
  onwrite: () => void
  oncommit: () => void

  constructor() {
    this.saved = new Map()
    this.half = new Map()
    this.full = false
    this.n = 0
    this.onwrite = () => {}
    this.oncommit = () => {}
  }

  async create(name: string) {
    const ref = ++this.n + '/' + name
    const parts: Uint8Array[] = []
    this.half.set(ref, parts)
    return {
      ref,
      write: async (chunk: Uint8Array) => {
        this.onwrite()
        if (this.full) throw new Error('ENOSPC')
        parts.push(b4a.from(chunk))
      },
      commit: async () => {
        this.oncommit()
        this.half.delete(ref)
        this.saved.set(name, b4a.concat(parts))
        return ref
      },
      close: () => {}
    }
  }

  async discard(ref: string) {
    this.half.delete(ref)
  }
}

// Someone's phone: what it says goes to whoever it's `beside`, while
// there's a way to say it.
class Phone {
  name: string
  root: string
  place: Downloads
  files: Files
  other: Phone | null
  online: boolean
  free: number
  time: number
  written: string
  broken: boolean
  said: string[]
  woken: number
  warnings: string[]

  constructor(t: any, name: string) {
    this.name = name
    this.root = folder(t)
    this.place = new Downloads()
    this.other = null
    this.online = true
    this.free = Infinity
    this.time = 0
    this.written = '[]'
    this.broken = false
    this.said = []
    this.woken = 0
    this.warnings = []
    this.files = this.start()
    t.teardown(() => this.files.close())
  }

  start(records: FileRecord[] = [], complete = true) {
    this.files = new Files(this.root, this.place, {
      records,
      complete,
      save: (all) => {
        if (this.broken) throw new Error('disk')
        this.written = JSON.stringify(all)
      },
      say: (_contact, body) => {
        if (!this.online || !this.other!.online) return false
        this.said.push(JSON.parse(body).is)
        const { other } = this
        setTimeout(() => other!.files.hear(this.name, body), 1)
        return true
      },
      free: async () => this.free,
      now: () => Date.now() + this.time,
      every: 50
    })
    this.files.on('wake', () => this.woken++)
    this.files.on('warning', (err) => this.warnings.push((err as Error).message))
    return this.files
  }

  // As after ekho was killed: only what was written down is left.
  async restart() {
    const written = this.written
    await this.files.close()
    this.start(JSON.parse(written))
  }

  get only(): FileRecord {
    return this.files.records[0]
  }

  folders() {
    return fs.readdirSync(this.root).length
  }
}

function pair(t: any) {
  const ann = new Phone(t, 'ann')
  const bob = new Phone(t, 'bob')
  ann.other = bob
  bob.other = ann
  return { ann, bob }
}

async function linker(t: any) {
  const testnet = await createTestnet(3)
  const [a, b] = [testnet.createNode(), testnet.createNode()]
  t.teardown(async () => {
    await a.destroy()
    await b.destroy()
    await testnet.destroy()
  })
  return async (
    ann: Phone,
    bob: Phone,
    kind: 'direct' | 'bluetooth' = 'direct',
    before = (_mine: any) => {}
  ) => {
    const keys = crypto.keyPair()
    const server = b.createServer()
    const theirs = new Promise<any>((resolve) => server.once('connection', resolve))
    await server.listen(keys)
    const mine = a.connect(keys.publicKey)
    mine.on('error', () => {})
    const conn = await theirs
    conn.on('error', () => {})
    before(mine)
    ann.files.add(mine, 'bob', kind)
    bob.files.add(conn, 'ann', kind)
    return async () => {
      mine.destroy()
      conn.destroy()
      await server.close()
      await settle()
    }
  }
}

function picked(bytes: Uint8Array, name = 'trip.jpg') {
  return {
    name,
    size: bytes.byteLength,
    close: () => {},
    chunks: (async function* () {
      for (let i = 0; i < bytes.byteLength; i += 100_000) yield bytes.subarray(i, i + 100_000)
    })()
  }
}

test('a file is offered, got once they say yes, saved and cleared', async (t: any) => {
  const { ann, bob } = pair(t)
  const link = await linker(t)
  const bytes = crypto.randomBytes(3 * 1024 * 1024 + 77)
  await ann.files.offer('bob', picked(bytes))
  await until(() => bob.files.records.length === 1)
  t.equal(bob.only.name, 'trip.jpg')
  t.equal(bob.only.size, bytes.byteLength)

  await link(ann, bob)
  await settle()
  t.equal(bob.only.have, 0, 'nothing comes before a yes')
  t.deepStrictEqual(bob.files.waiting(), [])

  bob.files.want(bob.only)
  t.deepStrictEqual(bob.files.waiting(), ['ann'], 'worth connecting for')
  await until(() => ann.only.state === 'done')
  t.equal(bob.only.state, 'done')
  t.ok(b4a.equals(bob.place.saved.get('trip.jpg')!, bytes), 'every byte')
  await until(() => ann.folders() === 0 && bob.folders() === 0)
  t.pass('the space is free on both')
  t.deepStrictEqual(ann.warnings.concat(bob.warnings), [])
})

test('it goes on from where it was after the link drops and both restart', async (t: any) => {
  const { ann, bob } = pair(t)
  const link = await linker(t)
  const bytes = crypto.randomBytes(12 * 1024 * 1024)
  await ann.files.offer('bob', picked(bytes, 'film.mp4'))
  await until(() => bob.files.records.length === 1)
  bob.files.want(bob.only)
  const drop = await link(ann, bob)
  await until(() => bob.only.have > 5 * 1024 * 1024)
  await drop()
  const { have } = bob.only
  t.ok(have < bytes.byteLength)
  t.equal(bob.place.saved.size, 0, 'part of it is never taken for all of it')
  t.notEqual(ann.only.state, 'done')

  await ann.restart()
  await bob.restart()
  let least = Infinity
  bob.files.on('update', () => (least = Math.min(least, bob.only.have)))
  await link(ann, bob)
  await until(() => ann.only.state === 'done')
  t.ok(least > 4 * 1024 * 1024, 'not from the start')
  t.ok(b4a.equals(bob.place.saved.get('film.mp4')!, bytes))
})

test('how far one got moves with it on both sides, and never ahead', async (t: any) => {
  const { ann, bob } = pair(t)
  const link = await linker(t)
  // No bigger than a photo: all of it is asked for at once.
  const bytes = crypto.randomBytes(3_000_000)
  await ann.files.offer('bob', picked(bytes))
  await until(() => bob.files.records.length === 1)
  const got: string[] = []
  ann.files.on('got', (record) => got.push((record as FileRecord).id))
  // What's handed to the connection stays there until it's let out.
  let out = () => {}
  const held = new Promise<void>((resolve) => (out = resolve))
  const seen: number[] = []
  bob.files.on('update', () => seen.push(bob.only.have))
  bob.files.want(bob.only)
  let asked = 0
  await link(ann, bob, 'direct', (mine) => {
    const flush = mine.flush.bind(mine)
    mine.flush = async () => {
      asked++
      await held
      return flush()
    }
  })
  await until(() => asked > 0)
  t.equal(ann.only.have, 0, 'not counted while it is still here')
  out()
  await until(() => ann.only.state === 'done')
  t.equal(ann.only.have, bytes.byteLength)
  t.deepStrictEqual(got, [ann.only.id], 'said once')
  t.ok(
    seen.some((have) => have > 0 && have < 1_500_000),
    'not nothing, then all of it'
  )
  t.deepStrictEqual(
    seen,
    [...seen].sort((a, b) => a - b)
  )
})

test('after a drop the count goes on from all that is here', async (t: any) => {
  const { ann, bob } = pair(t)
  const link = await linker(t)
  await ann.files.offer('bob', picked(crypto.randomBytes(3_000_000)))
  await until(() => bob.files.records.length === 1)
  bob.files.want(bob.only)
  // Dropped with half of it here, in no order.
  let conn: any = null
  const across = bob.files._across.bind(bob.files)
  bob.files._across = (run, bytes) => {
    across(run, bytes)
    if (bob.only.have > 1_500_000) conn.destroy()
  }
  const drop = await link(ann, bob, 'direct', (mine) => (conn = mine))
  await until(() => conn.destroyed)
  await drop()
  await settle(300)
  const { have } = bob.only
  t.ok(have < 3_000_000)

  bob.files._across = across
  const seen: number[] = []
  bob.files.on('update', () => seen.push(bob.only.have))
  await link(ann, bob)
  await until(() => ann.only.state === 'done')
  const next = seen.find((n) => n > have)!
  t.ok(next < have + 500_000, 'not standing still until the end')
})

test('one that moves to a faster link is counted by what went over each', async (t: any) => {
  const { ann, bob } = pair(t)
  const slow = await linker(t)
  const fast = await linker(t)
  const bytes = crypto.randomBytes(12_000_000)
  await ann.files.offer('bob', picked(bytes))
  await until(() => bob.files.records.length === 1)
  bob.files.want(bob.only)
  // What goes over the slow one goes a little at a time, over the fast one not
  // until it's let out.
  let out = () => {}
  const held = new Promise<void>((resolve) => (out = resolve))
  let asked = 0
  await slow(ann, bob, 'bluetooth', (mine) => {
    const flush = mine.flush.bind(mine)
    mine.flush = async () => {
      await settle(20)
      return flush()
    }
  })
  await until(() => ann.only.have > 0)
  await fast(ann, bob, 'direct', (mine) => {
    const flush = mine.flush.bind(mine)
    mine.flush = async () => {
      asked++
      await held
      return flush()
    }
  })
  await until(() => asked > 0)
  t.ok(ann.only.have < bytes.byteLength / 2, 'and what it was handed is not counted yet')
  out()
  await until(() => ann.only.state === 'done')
  t.ok(b4a.equals(bob.place.saved.get('trip.jpg')!, bytes))
})

test('a no, a stop and a week of nothing end it on both sides', async (t: any) => {
  const { ann, bob } = pair(t)
  const bytes = crypto.randomBytes(50_000)
  for (const name of ['a', 'b', 'c']) await ann.files.offer('bob', picked(bytes, name))
  await until(() => bob.files.records.length === 3)
  bob.files.stop(bob.files.records[0])
  ann.files.stop(ann.files.records[1])
  await until(() => ann.only.state === 'refused' && bob.files.records[1].state === 'stopped')
  ann.time = KEPT + 1000
  await until(() => ann.files.records[2].state === 'expired')
  await until(() => bob.files.records[2].state === 'stopped')
  await until(() => ann.folders() === 0)
  t.pass('nothing left on the disk')
})

test('what was lost on the way sorts itself out', async (t: any) => {
  const { ann, bob } = pair(t)
  const link = await linker(t)
  bob.online = false
  await ann.files.offer('bob', picked(crypto.randomBytes(40_000)))
  await settle()
  t.equal(bob.files.records.length, 0)
  bob.online = true
  let drop = await link(ann, bob)
  await until(() => bob.files.records.length === 1)
  t.pass('the offer is said again on connecting')
  await drop()

  bob.online = false
  bob.files.stop(bob.only)
  await settle()
  t.equal(ann.only.state, 'offered')
  bob.online = true
  drop = await link(ann, bob)
  await until(() => ann.only.state === 'refused')
  await drop()

  // An old offer comes in again: it's not a new one.
  const { at, name, size, key, encryption, id } = bob.only
  const offer = { v: 1, id, is: 'offer', at, name, size, key, encryption }
  bob.files.hear('ann', JSON.stringify(offer))
  t.equal(bob.files.records.length, 1)
  t.equal(bob.only.state, 'refused')
})

test('only the one it is for has a say in it', async (t: any) => {
  const { ann, bob } = pair(t)
  await ann.files.offer('bob', picked(crypto.randomBytes(40_000)))
  await until(() => bob.files.records.length === 1)
  const { id } = ann.only
  for (const is of ['got', 'no', 'want']) {
    ann.files.hear('eve', JSON.stringify({ v: 1, id, is }))
    t.equal(ann.only.state, 'offered', is + ' from someone else')
  }
  bob.files.hear('eve', JSON.stringify({ v: 1, id, is: 'stop' }))
  t.equal(bob.only.state, 'offered')
  const { at, name, size, key, encryption } = bob.only
  const copy = { v: 1, id: '0'.repeat(32), is: 'offer', at, name, size, key, encryption }
  bob.files.hear('eve', JSON.stringify(copy))
  t.equal(bob.files.records.length, 1, 'a file of someone else is not theirs to offer')
  for (const bad of [
    '',
    '[]',
    'null',
    JSON.stringify({ ...copy, key: '1'.repeat(64), size: -1 })
  ]) {
    bob.files.hear('eve', bad)
  }
  t.equal(bob.files.records.length, 1)
})

test('nothing is told as got until it is saved and written down', async (t: any) => {
  const { ann, bob } = pair(t)
  const link = await linker(t)
  await ann.files.offer('bob', picked(crypto.randomBytes(200_000)))
  await until(() => bob.files.records.length === 1)
  bob.place.full = true
  bob.files.want(bob.only)
  await link(ann, bob)
  await until(() => bob.only.problem === 'save')
  await settle()
  t.equal(ann.only.state, 'wanted')
  t.notOk(bob.said.includes('got'))

  // The disk takes the file, but not that it's there.
  bob.place.full = false
  bob.place.onwrite = () => (bob.broken = true)
  bob.files.want(bob.only)
  await until(() => bob.only.problem === null || bob.broken)
  await until(() => bob.only.problem === 'save')
  t.notOk(bob.said.includes('got'))
  t.equal(ann.only.state, 'wanted')

  bob.broken = false
  bob.place.onwrite = () => {}
  bob.files.want(bob.only)
  await until(() => ann.only.state === 'done')
  t.equal(bob.place.half.size, 0, 'nothing half saved is left')
})

test('no room says so, and goes on once there is', async (t: any) => {
  const { ann, bob } = pair(t)
  const link = await linker(t)
  ann.free = 1000
  try {
    await ann.files.offer('bob', picked(crypto.randomBytes(40_000)))
    t.fail('offered')
  } catch (err) {
    t.equal((err as Error).message, 'NO_SPACE')
  }
  t.equal(ann.files.records.length, 0)
  ann.free = Infinity
  await ann.files.offer('bob', picked(crypto.randomBytes(40_000)))
  await until(() => bob.files.records.length === 1)
  bob.free = 1000
  bob.files.want(bob.only)
  await link(ann, bob)
  await until(() => bob.only.problem === 'space')
  bob.free = Infinity
  bob.files.want(bob.only)
  await until(() => ann.only.state === 'done')
  t.pass('across')
})

test('one that is not as long as it said is dropped', async (t: any) => {
  const { ann, bob } = pair(t)
  const link = await linker(t)
  await ann.files.offer('bob', picked(crypto.randomBytes(BLOCK * 40)))
  await until(() => bob.files.records.length === 1)
  bob.only.size = BLOCK * 10
  bob.files.want(bob.only)
  await link(ann, bob)
  await until(() => bob.only.state === 'failed')
  await until(() => ann.only.state === 'stopped')
  t.equal(bob.place.saved.size, 0)
})

test('with both links up it goes over the internet, and either one is enough', async (t: any) => {
  const { ann, bob } = pair(t)
  const link = await linker(t)
  const bytes = crypto.randomBytes(8 * 1024 * 1024)
  await ann.files.offer('bob', picked(bytes))
  await until(() => bob.files.records.length === 1)
  bob.files.want(bob.only)
  await link(ann, bob, 'bluetooth')
  await until(() => bob.only.have > 0)
  const drop = await link(ann, bob, 'direct')
  await until(() => [...bob.files._runs.values()][0]?.link.kind === 'direct')
  await drop()
  await until(() => ann.only.state === 'done', 60_000)
  t.ok(b4a.equals(bob.place.saved.get('trip.jpg')!, bytes))
})

test('coming back on screen wakes the other side, not over and over', async (t: any) => {
  const { ann, bob } = pair(t)
  await ann.files.offer('bob', picked(crypto.randomBytes(40_000)))
  await until(() => bob.files.records.length === 1)
  bob.files.want(bob.only)
  await until(() => ann.woken === 1)
  ann.files.again()
  await settle()
  t.equal(bob.woken, 1, 'its own yes only: just said')
  ann.time = 61_000
  ann.files.again()
  await until(() => bob.woken === 2)
  ann.files.again()
  await settle()
  t.equal(bob.woken, 2)
  await ann.restart()
  await until(() => bob.woken === 3)
  t.pass('and on starting')
  t.notOk(ann.files.moving, 'nothing keeps a phone awake for someone away')
})

test('ekho closed while copying says so, and leaves nothing behind', async (t: any) => {
  const { ann } = pair(t)
  let first = () => {}
  const reading = new Promise<void>((resolve) => (first = resolve))
  const chunks = (async function* () {
    yield crypto.randomBytes(2 * 1024 * 1024)
    first()
    await settle(300)
    yield crypto.randomBytes(1000)
  })()
  const offering = ann.files.offer('bob', { name: 'a', size: null, chunks, close: () => {} })
  await reading
  t.ok(ann.files.moving)
  ann.files.stop(ann.only)
  await offering
  t.equal(ann.only.state, 'stopped')
  await until(() => ann.folders() === 0)

  fs.mkdirSync(path.join(ann.root, 'left'))
  await ann.files.close()
  ann.start([], false)
  await settle()
  t.equal(ann.folders(), 1, 'not when what it knew of was lost')
  await ann.files.close()
  ann.start()
  await until(() => ann.folders() === 0)
})

test('closing waits for a file still being copied', async (t: any) => {
  const { ann } = pair(t)
  let first = () => {}
  const reading = new Promise<void>((resolve) => (first = resolve))
  const chunks = (async function* () {
    yield crypto.randomBytes(2 * 1024 * 1024)
    first()
    await settle(300)
    yield crypto.randomBytes(1000)
  })()
  let released = false
  const close = () => (released = true)
  const offering = ann.files.offer('bob', { name: 'a', size: null, chunks, close })
  await reading
  await ann.files.close()
  t.equal(ann.only.state, 'failed')
  t.equal(ann.folders(), 0, 'and nothing of it is left')
  await offering
  t.ok(released)
})

test('names are safe to show and to save', (t: any) => {
  t.equal(clean('../../etc/passwd'), 'passwd')
  t.equal(clean('C:\\a\\b.txt'), 'b.txt')
  t.equal(clean('.hidden'), 'hidden')
  t.equal(clean('photo\u202egpj.apk'), 'photogpj.apk')
  t.equal(clean('a\n\0b.txt'), 'ab.txt')
  t.equal(clean('..'), 'file')
  t.equal(clean('снимка 1.jpg'), 'снимка 1.jpg')
  const long = clean('x'.repeat(300) + '.jpeg')
  t.equal(long.length, 80)
  t.ok(long.endsWith('.jpeg'))
  t.equal(TYPE, 'ekho/file')
})

test('from a file on one disk to a folder on the other', async (t: any) => {
  const { ann, bob } = pair(t)
  const link = await linker(t)
  const dir = folder(t)
  const bytes = crypto.randomBytes(700_001)
  fs.writeFileSync(path.join(dir, 'notes.pdf'), bytes)
  fs.mkdirSync(path.join(dir, 'to'))
  fs.writeFileSync(path.join(dir, 'to', 'notes.pdf'), 'mine')
  bob.files.place = new Folder(path.join(dir, 'to'))
  await ann.files.offer('bob', pickedAt(path.join(dir, 'notes.pdf')))
  await until(() => bob.files.records.length === 1)
  bob.files.want(bob.only)
  await link(ann, bob)
  await until(() => ann.only.state === 'done')
  t.equal(path.basename(bob.only.saved!), 'notes (1).pdf', 'never over one that is there')
  t.ok(b4a.equals(fs.readFileSync(bob.only.saved!), bytes))
  t.deepStrictEqual(fs.readdirSync(path.join(dir, 'to')).sort(), ['notes (1).pdf', 'notes.pdf'])
  t.ok((await free(dir)) > 0)
})

test('stopped while it is put in their downloads: too late, and nobody says otherwise', async (t: any) => {
  const { ann, bob } = pair(t)
  const link = await linker(t)
  await ann.files.offer('bob', picked(crypto.randomBytes(40_000)))
  await until(() => bob.files.records.length === 1)
  bob.place.oncommit = () => {
    bob.files.stop(bob.only)
    bob.files.hear('ann', JSON.stringify({ v: 1, id: bob.only.id, is: 'stop' }))
  }
  bob.files.want(bob.only)
  await link(ann, bob)
  await until(() => ann.only.state === 'done')
  t.equal(bob.only.state, 'done')
  t.equal(bob.place.saved.size, 1)
})

test('one that cannot be read any more is not tried over and over', async (t: any) => {
  const { ann, bob } = pair(t)
  const link = await linker(t)
  const bytes = crypto.randomBytes(40_000)
  await ann.files.offer('bob', picked(bytes, 'a'))
  await ann.files.offer('bob', picked(bytes, 'b'))
  await until(() => bob.files.records.length === 2)
  const [a, b] = bob.files.records
  bob.files.want(a)
  fs.writeFileSync(path.join(bob.root, a.folder!), 'not a folder')
  await link(ann, bob)
  await until(() => a.problem === 'broken')
  await settle()
  t.equal(bob.warnings.length, 1, 'once')
  bob.files.want(a)
  await until(() => a.state === 'done')
  t.pass('from the start, it comes')

  const mine = ann.files.records[1]
  fs.rmSync(path.join(ann.root, mine.folder!), { recursive: true })
  fs.writeFileSync(path.join(ann.root, mine.folder!), 'not a folder')
  bob.files.want(b)
  await until(() => mine.state === 'failed' && b.state === 'stopped')
  t.pass('ours lost: they hear it will not come')
})

test('one far longer than it said is dropped before it fills the disk', async (t: any) => {
  const { ann, bob } = pair(t)
  const link = await linker(t)
  await ann.files.offer('bob', picked(crypto.randomBytes(BLOCK * 800)))
  await until(() => bob.files.records.length === 1)
  bob.only.size = BLOCK * 300
  let across = 0
  bob.files.on('update', () => (across = Math.max(across, bob.only.have)))
  bob.files.want(bob.only)
  await link(ann, bob)
  await until(() => bob.only.state === 'failed')
  t.equal(across, 0)
})

test('someone who lost track of having it is told it is gone', async (t: any) => {
  const { ann, bob } = pair(t)
  await ann.files.offer('bob', picked(crypto.randomBytes(40_000)))
  await until(() => bob.files.records.length === 1)
  ann.files.hear('bob', JSON.stringify({ v: 1, id: ann.only.id, is: 'got' }))
  bob.files.want(bob.only)
  await until(() => bob.only.state === 'stopped')
  t.equal(ann.only.state, 'done')
})

test('what was written down wrong is left out', (t: any) => {
  const { ann } = pair(t)
  const good = { id: '0'.repeat(32), contact: 'bob', way: 'in', name: 'a', size: 5, moved: 1 }
  const keys = { key: '1'.repeat(64), encryption: '2'.repeat(64), folder: null }
  const written = [
    { ...good, ...keys, state: 'offered' },
    { ...good, ...keys, state: 'wanted' },
    { ...good, ...keys, state: 'odd' },
    null
  ]
  const files = new Files(ann.root, ann.place, { records: written as never })
  t.equal(files.records.length, 1)
  return files.close()
})

test('ekho closed while saving saves it on starting, with nobody there', async (t: any) => {
  const { ann, bob } = pair(t)
  const link = await linker(t)
  const bytes = crypto.randomBytes(200_000)
  await ann.files.offer('bob', picked(bytes))
  await until(() => bob.files.records.length === 1)
  let written = ''
  bob.place.onwrite = () => {
    written = written || bob.written
    bob.place.full = true
  }
  bob.files.want(bob.only)
  const drop = await link(ann, bob)
  bob.online = false
  await until(() => bob.only.problem === 'save')
  await drop()

  bob.written = written
  bob.place.onwrite = () => {}
  bob.place.full = false
  await bob.restart()
  t.equal(bob.only.problem, null)
  await until(() => bob.only.state === 'done')
  t.ok(b4a.equals(bob.place.saved.get('trip.jpg')!, bytes))
  bob.online = true
  await until(() => ann.only.state === 'done')
})
