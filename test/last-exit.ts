import tap from 'bare-tap'
import b4a from 'b4a'
import { isFault, lastExit } from '../lib/last-exit.ts'
import { bytes, varint } from '../lib/raw.ts'

const { test } = tap

const AT = Date.UTC(2026, 0, 2, 3, 4, 5)
const EXIT = {
  process: 'app',
  status: 6,
  description: 'crash',
  importance: 100,
  memory: 204800,
  at: AT
}
const text = (num: number, value: string) => bytes(num, b4a.from(value))
const all = (...parts: Uint8Array[]) => b4a.concat(parts)

function thread(id: number, name: string, ...frames: [string, string, number][]): Uint8Array {
  const stack = frames.map(([file, fn, offset]) =>
    bytes(4, all(varint(1, 0x1a0), text(4, fn), varint(5, offset), text(6, file)))
  )
  return bytes(16, all(varint(1, id), bytes(2, all(varint(1, id), text(2, name), ...stack))))
}

test('a native crash is told with its message and where its own thread was', (t) => {
  const trace = all(
    varint(5, 100),
    varint(6, 107),
    bytes(10, all(varint(1, 6), text(2, 'SIGABRT'), text(4, 'SI_TKILL'))),
    text(14, 'JNI ERROR (app bug): global reference table overflow'),
    thread(100, 'main', ['libc.so', 'epoll_wait', 8]),
    thread(107, 'Thread-9', ['libart.so', 'Abort', 12], ['libhwui.so', '', 0])
  )
  const exit = { ...EXIT, reason: 'native crash' }
  t.deepStrictEqual(lastExit(exit, trace).split('\n'), [
    'app ended at 2026-01-02T03:04:05.000Z: native crash (status 6, importance 100, 200 MB, crash)',
    'SIGABRT SI_TKILL',
    'JNI ERROR (app bug): global reference table overflow',
    'on Thread-9',
    '  libart.so 0x1a0 Abort+12',
    '  libhwui.so 0x1a0'
  ])
})

test('an exception nothing caught is told with its stack', (t) => {
  const stack = 'on Thread-9: java.lang.OutOfMemoryError: no room\n\tat a.B.c(B.java:3)\n'
  const said = lastExit({ ...EXIT, reason: 'crash', description: '', stack }, null)
  t.deepStrictEqual(said.split('\n'), [
    'app ended at 2026-01-02T03:04:05.000Z: crash (status 6, importance 100, 200 MB)',
    'on Thread-9: java.lang.OutOfMemoryError: no room',
    '\tat a.B.c(B.java:3)'
  ])
})

test('a freeze is told with what the screen was waiting for', (t) => {
  const trace =
    '----- pid 9 -----\n"other" tid=2\n  at x.y\n\n"main" tid=1 Blocked\n  at a.b\n\n"z" tid=3\n'
  const exit = { ...EXIT, reason: 'froze' }
  t.deepStrictEqual(lastExit(exit, b4a.from(trace)).split('\n').slice(1), [
    '"main" tid=1 Blocked',
    '  at a.b'
  ])
})

test('one with nothing more written of it is a line', (t) => {
  const exit = { ...EXIT, reason: 'low memory' }
  t.equal(lastExit(exit, null).split('\n').length, 1)
  t.equal(lastExit({ ...exit, reason: 'native crash' }, b4a.from('')).split('\n').length, 1)
})

test('Android taking back a process beside the main one is no fault', (t) => {
  const main = { ...EXIT, reason: 'low memory' }
  t.ok(isFault(main))
  t.ok(isFault({ ...main, reason: 'other' }))
  t.notOk(isFault({ ...main, process: 'app:pick' }))
  t.notOk(isFault({ ...main, process: 'app:pick', reason: 'other' }))
  t.ok(isFault({ ...main, process: 'app:pick', reason: 'native crash' }))
  t.notOk(isFault({ ...main, reason: 'closed' }))
})
