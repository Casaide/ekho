import tap from 'bare-tap'
import EventEmitter from 'bare-events'
import crypto from 'bare-crypto'
import BitchatCarrier from 'anypath/bitchat'
import BitchatNear from '../lib/bitchat-near.ts'
import { fakeTimers } from './helpers.ts'

const { test } = tap

// The connections, as lib/bitchat-links.ts gives them.
class Links extends EventEmitter {
  state = 'off'
  full = false
  asleep = false
  dropped: unknown[] = []
  refuses = false

  start() {
    if (this.refuses) throw new Error('no bluetooth')
    this.state = 'on'
  }

  stop() {
    this.state = 'off'
  }

  away(on: boolean) {
    this.asleep = on
  }

  drop(link: unknown) {
    this.dropped.push(link)
  }
}

// Given time to happen, each connection's bytes a turn at a time.
async function until(done: () => boolean): Promise<void> {
  for (let i = 0; i < 200 && !done(); i++) await new Promise((resolve) => setTimeout(resolve, 5))
  if (!done()) throw new Error('never happened')
}

class End extends EventEmitter {
  max = 509
  other: End | null = null

  send(bytes: Uint8Array) {
    setImmediate(() => this.other!.emit('data', bytes))
  }
}

function wire(): [End, End] {
  const [a, b] = [new End(), new End()]
  a.other = b
  b.other = a
  return [a, b]
}

function make() {
  const timers = fakeTimers()
  const links = new Links()
  const carrier = new BitchatCarrier(crypto.randomBytes(32), { nick: 'ana' })
  const near = new BitchatNear(carrier, links as never, { timers })
  return { timers, links, carrier, near }
}

// Someone else's Bitchat, connected over a link of ours.
function someone(links: Links, nick: string, carrier?: BitchatCarrier) {
  const other = carrier ?? new BitchatCarrier(crypto.randomBytes(32), { nick })
  other.start()
  const [ours, theirs] = wire()
  links.emit('link', ours)
  other.add(theirs)
  return { other, ours, theirs }
}

test('on, whoever connects shows as near, and what they say arrives', async (t) => {
  const { near, links, carrier } = make()
  t.deepStrictEqual([near.state, near.people()], ['off', []])
  near.start()
  t.equal(near.state, 'on')

  const { other } = someone(links, 'boro')
  await until(() => near.people().length === 1)
  t.deepStrictEqual(near.people(), [{ address: other.address, name: 'boro', linked: true }])

  const heard: any[] = []
  carrier.on('message', (m: any) => heard.push(m))
  other.send({ channel: true, addresses: { bitchat: ['nearby'] } } as never, { text: 'hi all' })
  await until(() => heard.length === 1)
  t.equal(heard[0].text, 'hi all')
})

test('off, they hear it left before the connections close', async (t) => {
  const { near, links, timers } = make()
  near.start()
  const { other } = someone(links, 'boro')
  await until(() => other.peers().some((p) => p.reach === 'now') && near.people().length === 1)

  near.stop()
  t.deepStrictEqual([near.state, near.people()], ['off', []])
  t.equal(links.state, 'on', 'a moment to say so')
  await until(() => !other.peers().some((p) => p.reach === 'now'))
  timers.tick(500)
  t.equal(links.state, 'off')
})

test('turned on again at once, it stays on', (t) => {
  const { near, links, timers } = make()
  near.start()
  near.stop()
  near.start()
  timers.tick(5000)
  t.deepStrictEqual([near.state, links.state], ['on', 'on'])
})

test("without bluetooth it says so, and isn't on", (t) => {
  const { near, links, carrier } = make()
  links.refuses = true
  t.throws(() => near.start())
  t.deepStrictEqual([near.active, near.state, carrier.state], [false, 'off', 'off'])
})

test('two connections to one phone: one goes only once there is no room', async (t) => {
  const { near, links, timers } = make()
  near.start()
  const { other } = someone(links, 'boro')
  const { ours } = someone(links, 'boro', other)
  await until(() => near.people().length === 1)
  await until(() => (near.carrier.whose(ours as never) ?? '') === other.address)
  timers.tick(60_000)
  t.equal(links.dropped.length, 0)

  links.full = true
  timers.tick(30_000)
  t.deepStrictEqual(links.dropped, [ours])
})
