import tap from 'bare-tap'
import os from 'bare-os'
import path from 'bare-path'
import fs from 'bare-fs'
import b4a from 'b4a'
import Store from '../lib/store.ts'

const { test } = tap

test('saves and loads state, and starts empty', (t) => {
  const file = path.join(os.tmpdir(), 'ekho-test-' + Date.now(), 'state.json')
  const store = new Store(file)

  t.equal(store.load(), null)

  store.save({ irc: { nick: 'dom' } })

  t.deepStrictEqual(new Store(file).load(), { irc: { nick: 'dom' } })
})

test('a damaged file is kept aside, and ekho starts empty', (t) => {
  const dir = path.join(os.tmpdir(), 'ekho-test-damaged-' + Date.now())
  const file = path.join(dir, 'state.json')
  fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(file, '{"messenger": {"conta')

  const store = new Store(file)
  t.equal(store.load(), null)
  t.ok(store.damaged, 'says it was damaged')
  const kept = fs.readdirSync(dir).filter((f: string) => f.startsWith('state.json.damaged-'))
  t.equal(kept.length, 1, 'the damaged file is kept')
  t.equal(b4a.toString(fs.readFileSync(path.join(dir, kept[0]))), '{"messenger": {"conta')
})

test('keep copies the saved file aside before a part of it is dropped', (t) => {
  const dir = path.join(os.tmpdir(), 'ekho-test-keep-' + Date.now())
  const file = path.join(dir, 'state.json')
  const store = new Store(file)
  store.save({ messenger: 'odd' })

  store.keep('messenger')
  store.keep('messenger')

  const kept = fs.readdirSync(dir).filter((f: string) => f.startsWith('state.json.messenger-'))
  t.equal(kept.length, 1, 'kept once per reason')
  t.deepStrictEqual(JSON.parse(b4a.toString(fs.readFileSync(path.join(dir, kept[0])))), {
    messenger: 'odd'
  })
})
