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

function waking(
  apps: string[],
  opts: {
    keeper?: boolean
    remote?: PushState | null
    on?: boolean
    load?: () => Promise<any>
  } = {}
) {
  const push = new FakePush(apps)
  const handed: (PushSetup | null)[] = []
  let remote = opts.remote ?? null
  let loads = 0
  const w = new Waking(
    opts.load ??
      (async () => {
        loads++
        return push
      }),
    (s) => handed.push(s),
    {
      state: { on: opts.on ?? true, vapid: null },
      rules: () => ({ names: ['kai'], saved: ['bo'] }),
      keeper: () => opts.keeper ?? true,
      remote: () => remote
    }
  )
  return { push, handed, w, loads: () => loads, setRemote: (r: PushState | null) => (remote = r) }
}

test('off until turned on, and the push addon is not even loaded', async (t) => {
  const push = new FakePush(['ntfy'])
  let loads = 0
  const w = new Waking(
    async () => {
      loads++
      return push
    },
    () => {},
    { rules: () => ({ names: [], saved: [] }), keeper: () => true, remote: () => null }
  )
  await w.start()
  t.equal(w.status(), 'off')
  t.equal(loads, 0, 'nothing native runs for someone who never turned it on')
  await w.turnOn()
  t.equal(loads, 1)
  t.equal(push.registered[0].distributor, 'ntfy')
})

test('with no device that stays on, it says so and does nothing', async (t) => {
  const { w, push, loads } = waking(['ntfy'], { keeper: false })
  await w.start()
  t.equal(w.status(), 'keeper')
  t.equal(push.registered.length, 0)
  t.equal(loads(), 0)
})

test('no push app: it says to install one', async (t) => {
  const { w } = waking([])
  await w.start()
  t.equal(w.status(), 'app')
})

test('one push app is used without asking; the endpoint goes to the keeper', async (t) => {
  const { w, push, handed, setRemote } = waking(['ntfy'])
  await w.start()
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

test('several push apps: the user chooses', async (t) => {
  const { w, push } = waking(['ntfy', 'sunup'])
  await w.start()
  t.equal(w.status(), 'choose')
  await w.use('sunup')
  t.equal(push.registered[0].distributor, 'sunup')
})

test('stopped when the push app or the keeper says so', async (t) => {
  const { w, push, handed, setRemote } = waking(['ntfy'])
  await w.start()
  push.give('https://push.example.net/up/1')
  setRemote('gone')
  t.equal(w.status(), 'stopped')
  await w.use('ntfy')
  t.equal(push.unregistered, 1, 'set up again from scratch, for a new endpoint')
  setRemote('on')
  push.current.status = 'gone'
  push.emit('unregistered')
  t.equal(w.status(), 'stopped')
  t.equal(handed.at(-1), null, 'the keeper stops pushing')
})

test('off: unregisters, stops the keeper, and makes new keys next time', async (t) => {
  const { w, push, handed } = waking(['ntfy'])
  await w.start()
  push.give('https://push.example.net/up/1')
  const first = w.state.vapid!.publicKey
  w.turnOff()
  t.equal(push.unregistered, 1)
  t.equal(handed.at(-1), null)
  t.equal(w.status(), 'off')
  await w.use('ntfy')
  t.notEqual(w.state.vapid!.publicKey, first)
})

test('an addon that fails to load is broken, and only it', async (t) => {
  const { w } = waking(['ntfy'], {
    load: async () => {
      throw new Error('no such addon')
    }
  })
  await w.start()
  t.equal(w.status(), 'broken')
  t.equal(w.error, 'no such addon')
})

test('an addon that throws never throws out of here, and trying again recovers', async (t) => {
  const { w, push } = waking(['ntfy'])
  let refuse = true
  const register = push.register.bind(push)
  push.register = (distributor: string, vapid: string) => {
    if (refuse) throw new Error('Unsupported purpose')
    register(distributor, vapid)
  }
  await w.start()
  t.equal(w.status(), 'broken')
  t.equal(w.error, 'Unsupported purpose', 'the reason, for settings')
  push.state = () => {
    throw new Error('state too')
  }
  t.equal(w.status(), 'broken', 'status never throws')
  w.update()
  w.turnOff()
  t.equal(w.status(), 'off')

  push.state = FakePush.prototype.state.bind(push)
  refuse = false
  await w.turnOn()
  t.equal(w.error, null)
  t.equal(push.registered[0].distributor, 'ntfy')
  t.equal(w.status(), 'starting')
})

test('the addon saying it broke shows as broken', async (t) => {
  const { w, push } = waking(['ntfy'])
  await w.start()
  push.emit('broken', 'push: the Java side is missing')
  t.equal(w.status(), 'broken')
})

test('a handover that throws does not throw out either', async (t) => {
  const push = new FakePush(['ntfy'])
  const w = new Waking(
    async () => push,
    () => {
      throw new Error('no hub')
    },
    {
      state: { on: true, vapid: null },
      rules: () => ({ names: [], saved: [] }),
      keeper: () => true,
      remote: () => 'on'
    }
  )
  await w.start()
  push.give('https://push.example.net/up/1')
  t.equal(w.status(), 'broken')
})
