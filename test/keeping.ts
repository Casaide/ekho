import tap from 'bare-tap'
import b4a from 'b4a'
import crypto from 'hypercore-crypto'
import Keep from '../lib/keep.ts'
import type { KeepEntry } from '../lib/keep.ts'
import Keeping from '../lib/keeping.ts'
import type { KeepSetup } from '../lib/keeping.ts'
import { deviceKeys, vapidKeys } from '../lib/push.ts'
import { FakeLog } from './helpers.ts'

const { test } = tap

const SETUP: KeepSetup = {
  on: true,
  server: { host: 'irc.example.net', port: 6697, tls: true },
  nick: 'kai',
  password: 'secret',
  channels: ['#mesh']
}

function push() {
  const keys = deviceKeys()
  return {
    endpoint: 'https://push.example.net/up/phone',
    p256dh: keys.publicKey,
    auth: keys.auth,
    vapid: vapidKeys(),
    names: ['kai'],
    saved: ['bo']
  }
}

test('the IRC login and push setup reach only the device they are sealed to', async (t) => {
  const feed = new FakeLog<KeepEntry>()
  const keep = new Keep(feed)
  const pi = crypto.keyPair()
  const mac = crypto.keyPair()
  const toPi = b4a.toString(pi.publicKey, 'hex')
  const setup = push()
  keep.setup(toPi, SETUP)
  keep.push(toPi, setup)
  await new Promise((r) => setTimeout(r, 10))

  t.notOk(
    feed.values.some((v) => v.includes('secret')),
    'no password in the feed'
  )
  t.notOk(
    feed.values.some((v) => v.includes(setup.vapid.privateKey)),
    'nor the push key'
  )

  const keeping = new Keeping(feed, pi)
  const pushes: unknown[] = []
  keeping.on('push', (p: unknown) => pushes.push(p))
  await keeping.update()
  t.deepStrictEqual(keeping.setup, SETUP)
  t.deepStrictEqual(keeping.push, setup)
  t.equal(pushes.length, 1)

  const other = new Keeping(feed, mac)
  await other.update()
  t.equal(other.setup, null, 'another device reads nothing')
  t.equal(other.push, null)

  keep.push(toPi, null)
  await new Promise((r) => setTimeout(r, 10))
  await keeping.update()
  t.equal(keeping.push, null, 'turned off')
  t.deepStrictEqual(pushes, [setup, null])
})

test('a push setup that is not one is ignored', async (t) => {
  const feed = new FakeLog<KeepEntry>()
  const keep = new Keep(feed)
  const pi = crypto.keyPair()
  const toPi = b4a.toString(pi.publicKey, 'hex')
  keep.seal(toPi, { type: 'push', setup: { ...push(), endpoint: 'http://plain.example' } } as never)
  await new Promise((r) => setTimeout(r, 10))
  const keeping = new Keeping(feed, pi)
  await keeping.update()
  t.equal(keeping.push, null)
})

test('it hears whether the phone’s own IRC is up, once per change', async (t) => {
  const log = new FakeLog<KeepEntry>()
  const keep = new Keep(log)
  const keeping = new Keeping(log, crypto.keyPair())
  const heard: boolean[] = []
  keeping.on('irc', (on: any) => heard.push(on))
  for (const on of [true, true, false]) keep.irc(on)
  await keep.flushed()
  await keeping.update()

  t.deepStrictEqual(heard, [true, false])
  t.equal(log.length, 2)
})
