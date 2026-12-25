import tap from 'bare-tap'
import crypto from 'hypercore-crypto'
import Keeping from '../lib/keeping.ts'
import Messenger from '../lib/messenger.ts'
import Mirror from '../lib/mirror.ts'
import { unlessClosed } from '../lib/closed.ts'
import { FakeLog, settle } from './helpers.ts'

const { test } = tap

// A core whose blocks are still on their way when it closes.
class Closing extends FakeLog<any> {
  _fail: ((err: Error) => void)[] = []

  async get(): Promise<any> {
    return new Promise((_, reject) => this._fail.push(reject))
  }

  close(): void {
    for (const fail of this._fail) fail(coded('REQUEST_CANCELLED'))
  }
}

// As Hypercore's own errors are.
function coded(code: string): Error {
  return Object.assign(new Error(code), { code })
}

test('closing with a read on its way is quiet', async (t) => {
  const feed = new Closing()
  const log = new Closing()
  new Mirror(new Messenger(), feed as never, new FakeLog() as never)
  new Keeping(log as never, crypto.keyPair())
  await feed.append({})
  await log.append({})
  t.equal(feed._fail.length + log._fail.length, 2, 'both reading')

  feed.close()
  log.close()
  await settle()
  t.pass('nothing thrown')
})

test('any other failure is not hidden', (t) => {
  unlessClosed(coded('SESSION_CLOSED'))
  let thrown: unknown = null
  const err = new Error('unreadable')
  try {
    unlessClosed(err)
  } catch (e) {
    thrown = e
  }
  t.equal(thrown, err)
})
