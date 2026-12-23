import tap from 'bare-tap'
import b4a from 'b4a'
import { lastExit } from '../lib/last-exit.ts'
import { bytes, varint } from '../lib/raw.ts'

const { test } = tap

const AT = Date.UTC(2026, 0, 2, 3, 4, 5)
const text = (num: number, value: string) => bytes(num, b4a.from(value))
const all = (...parts: Uint8Array[]) => b4a.concat(parts)

function thread(id: number, name: string, ...frames: [string, string, number][]): Uint8Array {
  const stack = frames.map(([file, fn, offset]) =>
    bytes(4, all(text(4, fn), varint(5, offset), text(6, file)))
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
    thread(107, 'Thread-9', ['libart.so', 'Abort', 12], ['libhwui.so', 'decode', 300])
  )
  const exit = { reason: 'native crash', status: 6, description: 'crash', at: AT }
  t.deepStrictEqual(lastExit(exit, trace).split('\n'), [
    'ended by itself at 2026-01-02T03:04:05.000Z: native crash (6, crash)',
    'SIGABRT SI_TKILL',
    'JNI ERROR (app bug): global reference table overflow',
    'on Thread-9',
    '  libart.so Abort+12',
    '  libhwui.so decode+300'
  ])
})

test('an exception nothing caught is told with its stack', (t) => {
  const stack = 'on Thread-9: java.lang.OutOfMemoryError: no room\n\tat a.B.c(B.java:3)\n'
  const said = lastExit({ reason: 'crash', status: 0, description: '', at: AT, stack }, null)
  t.deepStrictEqual(said.split('\n'), [
    'ended by itself at 2026-01-02T03:04:05.000Z: crash (0)',
    'on Thread-9: java.lang.OutOfMemoryError: no room',
    '\tat a.B.c(B.java:3)'
  ])
})

test('a freeze is told with what the screen was waiting for', (t) => {
  const trace =
    '----- pid 9 -----\n"other" tid=2\n  at x.y\n\n"main" tid=1 Blocked\n  at a.b\n\n"z" tid=3\n'
  const exit = { reason: 'froze', status: 0, description: 'Input dispatching timed out', at: AT }
  t.deepStrictEqual(lastExit(exit, b4a.from(trace)).split('\n').slice(1), [
    '"main" tid=1 Blocked',
    '  at a.b'
  ])
})

test('one with nothing more written of it is a line', (t) => {
  const exit = { reason: 'low memory', status: 9, description: '', at: AT }
  t.equal(lastExit(exit, null).split('\n').length, 1)
  t.equal(lastExit({ ...exit, reason: 'native crash' }, b4a.from('')).split('\n').length, 1)
})
