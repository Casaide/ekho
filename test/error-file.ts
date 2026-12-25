import tap from 'bare-tap'
import fs from 'bare-fs'
import os from 'bare-os'
import path from 'bare-path'
import ErrorFile from '../lib/error-file.ts'

const { test } = tap

function dir(): string {
  return path.join(os.tmpdir(), 'ekho-test-errors-' + Math.random().toString(16).slice(2))
}

test('a run’s errors are there for the next one to read', (t) => {
  const at = dir()
  new ErrorFile(at).add('it broke')

  const next = new ErrorFile(at)
  next.add('again')
  t.deepStrictEqual(next.before(40), ['it broke'])
  t.deepStrictEqual(new ErrorFile(at).before(40), ['again'])
})

test('nothing from before, and only the last lines asked for', (t) => {
  const at = dir()
  const first = new ErrorFile(at)
  t.deepStrictEqual(first.before(40), [])

  for (const line of ['one', 'two', 'three']) first.add(line)
  t.deepStrictEqual(new ErrorFile(at).before(2), ['two', 'three'])
})

test('a run with errors without end keeps the newest, in two files of a limited size', (t) => {
  const errors = new ErrorFile(dir(), { most: 100 })
  for (let i = 100; i < 200; i++) errors.add('error ' + i)

  t.ok(fs.statSync(errors.file).size <= 100)
  t.ok(fs.statSync(errors.previous).size <= 100)
  t.ok(String(fs.readFileSync(errors.file)).endsWith('error 199\n'))
  t.equal(errors.before(1)[0].slice(0, 7), 'error 1', 'the lines before those are still there')
})

test('a file from before there was a limit is cut to its end', (t) => {
  const at = dir()
  fs.mkdirSync(at, { recursive: true })
  fs.writeFileSync(path.join(at, 'errors.log'), 'old line\n'.repeat(1000) + 'the last\n')

  const errors = new ErrorFile(at, { most: 100 })
  t.equal(fs.statSync(errors.previous).size, 100)
  t.deepStrictEqual(errors.before(1), ['the last'])
})
