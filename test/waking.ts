import tap from 'bare-tap'
import EventEmitter from 'bare-events'
import Waking from '../lib/waking.ts'
import type { PushSetup, PushState } from '../lib/wakes.ts'

const { test } = tap

// A push app on the phone, as the addon shows it.
class FakePush extends EventEmitter {
  apps: { id: string; name: string }[]
  current: {
    distributor: string | null
    endpoint: string | null
    p256dh?: string
    auth?: string
    status: string
  }
  registered: { distributor: string; vapid: string }[]
  unregistered: number

  constructor(apps: string[]) {
    super()
    this.apps = apps.map((id) => ({ id, name: id }))
    this.current = { distributor: null, endpoint: null, status: 'none' }
    this.registered = []
    this.unregistered = 0
  }

  distributors() {
    return this.apps
  }

  state() {
    return this.current
  }

  register(distributor: string, vapid: string) {
    this.registered.push({ distributor, vapid })
    this.current = { ...this.current, distributor, p256dh: 'BKEY', auth: 'AUTH', status: 'none' }
  }

  unregister() {
    this.unregistered++
    this.current = { distributor: null, endpoint: null, status: 'none' }
  }

  give(endpoint: string) {
    this.current = { ...this.current, endpoint, status: 'on' }
    this.emit('endpoint', endpoint)
  }
}

function waking(apps: string[], opts: { keeper?: boolean; remote?: PushState | null } = {}) {
  const push = new FakePush(apps)
  const handed: (PushSetup | null)[] = []
  let remote = opts.remote ?? null
  const w = new Waking(push, (s) => handed.push(s), {
    rules: () => ({ names: ['kai'], saved: ['bo'] }),
    keeper: () => opts.keeper ?? true,
    remote: () => remote
  })
  return { push, handed, w, setRemote: (r: PushState | null) => (remote = r) }
}

test('with no device that stays on, it says so and does nothing', (t) => {
  const { w, push } = waking(['ntfy'], { keeper: false })
  w.start()
  t.equal(w.status(), 'keeper')
  t.equal(push.registered.length, 0)
})

test('no push app: it says to install one', (t) => {
  const { w } = waking([])
  w.start()
  t.equal(w.status(), 'app')
})

test('one push app is used without asking; the endpoint goes to the keeper', (t) => {
  const { w, push, handed, setRemote } = waking(['ntfy'])
  w.start()
  t.equal(push.registered[0].distributor, 'ntfy')
  t.equal(push.registered[0].vapid, w.state.vapid!.publicKey, 'signed with our own key')
  t.equal(w.status(), 'starting')
  push.give('https://push.example.net/up/1')
  t.equal(w.status(), 'starting', 'until the keeper says it has it')
  setRemote('waiting')
  t.equal(w.status(), 'on')
  t.deepStrictEqual(handed, [
    {
      endpoint: 'https://push.example.net/up/1',
      p256dh: 'BKEY',
      auth: 'AUTH',
      vapid: w.state.vapid,
      names: ['kai'],
      saved: ['bo']
    }
  ])
})

test('several push apps: the user chooses', (t) => {
  const { w, push } = waking(['ntfy', 'sunup'])
  w.start()
  t.equal(w.status(), 'choose')
  w.use('sunup')
  t.equal(push.registered[0].distributor, 'sunup')
})

test('stopped when the push app or the keeper says so', (t) => {
  const { w, push, handed, setRemote } = waking(['ntfy'])
  w.start()
  push.give('https://push.example.net/up/1')
  setRemote('gone')
  t.equal(w.status(), 'stopped')
  w.use('ntfy')
  t.equal(push.unregistered, 1, 'set up again from scratch, for a new endpoint')
  setRemote('on')
  push.current.status = 'gone'
  push.emit('unregistered')
  t.equal(w.status(), 'stopped')
  t.equal(handed.at(-1), null, 'the keeper stops pushing')
})

test('off: unregisters, stops the keeper, and makes new keys next time', (t) => {
  const { w, push, handed } = waking(['ntfy'])
  w.start()
  push.give('https://push.example.net/up/1')
  const first = w.state.vapid!.publicKey
  w.turnOff()
  t.equal(push.unregistered, 1)
  t.equal(handed.at(-1), null)
  t.equal(w.status(), 'off')
  w.use('ntfy')
  t.notEqual(w.state.vapid!.publicKey, first)
})
