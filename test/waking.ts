import tap from 'bare-tap'
import EventEmitter from 'bare-events'
import Waking from '../lib/waking.ts'
import parse from '../packages/bare-unifiedpush-android/state.js'
import type { Vapid } from '../lib/push.ts'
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
    reason?: string
  }
  registered: { distributor: string; vapid: string }[]
  unregistered: number
  refuse: boolean

  constructor(apps: string[]) {
    super()
    this.apps = apps.map((id) => ({ id, name: id }))
    this.current = { distributor: null, endpoint: null, status: 'none' }
    this.registered = []
    this.unregistered = 0
    this.refuse = false
  }

  distributors() {
    return this.apps
  }

  // As Android's JSON has it: nothing at all where there's nothing.
  state() {
    const { distributor, endpoint, ...rest } = this.current
    return parse(
      JSON.stringify({
        distributor: distributor ?? undefined,
        endpoint: endpoint ?? undefined,
        ...rest
      })
    )
  }

  // Refused by the addon unless both are strings.
  register(distributor: string, vapid: string) {
    if (typeof distributor !== 'string' || typeof vapid !== 'string') {
      throw new Error('push: expected a string')
    }
    this.registered.push({ distributor, vapid })
    this.current = { ...this.current, distributor, p256dh: 'BKEY', auth: 'AUTH', status: 'none' }
  }

  unregister() {
    if (this.refuse) return void this.emit('broken', 'no keystore')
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
    keeper?: boolean | (() => boolean)
    remote?: PushState | null
    on?: boolean
    vapid?: Vapid
    undo?: boolean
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
      state: { on: opts.on ?? true, vapid: opts.vapid ?? null, undo: opts.undo },
      rules: () => ({ names: ['kai'], saved: ['bo'] }),
      keeper: () => (typeof opts.keeper === 'function' ? opts.keeper() : (opts.keeper ?? true)),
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
  t.equal(w.status(), 'telling', 'until the keeper says it has it')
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

test('turned on in an older ekho, with nothing registered: set up on start', async (t) => {
  const { w, push, handed } = waking(['ntfy'], { vapid: { publicKey: 'PUB', privateKey: 'PRIV' } })
  await w.start()
  t.equal(w.error, null)
  t.deepStrictEqual(push.registered, [{ distributor: 'ntfy', vapid: 'PUB' }], 'the saved key kept')
  t.equal(handed.length, 0, 'nothing handed over before there is an endpoint')
  push.give('https://push.example.net/up/1')
  t.equal(handed.length, 1)
})

test('registered by an older ekho: the same push app is kept', async (t) => {
  const { w, push } = waking(['ntfy', 'sunup'], { remote: 'on' })
  push.current = {
    distributor: 'sunup',
    endpoint: 'https://push.example.net/up/1',
    p256dh: 'BKEY',
    auth: 'AUTH',
    status: 'on'
  }
  await w.start()
  t.equal(push.registered[0].distributor, 'sunup')
  t.equal(w.error, null)
})

test('the push app chosen was removed: another one takes over, or it says so', async (t) => {
  const gone = {
    distributor: 'removed',
    endpoint: 'https://push.example.net/up/1',
    p256dh: 'BKEY',
    auth: 'AUTH',
    status: 'on'
  }
  const one = waking(['ntfy'], { remote: 'on' })
  one.push.current = { ...gone }
  await one.w.start()
  t.equal(one.push.registered[0].distributor, 'ntfy')

  const two = waking(['ntfy', 'sunup'], { remote: 'on' })
  two.push.current = { ...gone }
  await two.w.start()
  t.equal(two.w.status(), 'choose')

  const none = waking([], { remote: 'on' })
  none.push.current = { ...gone }
  await none.w.start()
  t.equal(none.w.status(), 'app')
})

test('asking a broken addon how it is does not go round for ever', async (t) => {
  const { w, push } = waking(['ntfy'])
  await w.start()
  let asked = 0
  push.state = () => {
    asked++
    push.emit('broken', 'no key store')
    return { distributor: null, endpoint: null, reason: null, status: 'broken' }
  }
  push.distributors = () => {
    push.emit('broken', 'no package manager')
    return []
  }
  w.on('change', () => {
    if (asked > 50) return
    push.state()
    push.distributors()
  })
  t.equal(w.status(), 'broken')
  t.ok(asked < 5)
  t.equal(w.error, 'no key store', 'the first reason is the one kept')
})

// A registration as it is once it works.
const WORKING = {
  distributor: 'ntfy',
  endpoint: 'https://push.example.net/up/1',
  p256dh: 'BKEY',
  auth: 'AUTH',
  status: 'on'
}

test('the only device that stays on is forgotten: what it knew stops working', async (t) => {
  let keeper = true
  const { w, push } = waking(['ntfy'], { keeper: () => keeper })
  await w.start()
  push.give('https://push.example.net/up/1')
  const { vapid } = w.state

  keeper = false
  await w.renew()
  t.equal(push.unregistered, 1)
  t.equal(push.registered.length, 1, 'nothing new while there is none to use it')

  keeper = true
  await w.start()
  t.equal(push.registered.length, 2, 'linked again: set up again by itself')
  t.notEqual(w.state.vapid!.publicKey, vapid!.publicKey, 'with a new key')
})

test('one of two is forgotten: the other gets a new endpoint and keys', async (t) => {
  const { w, push, handed } = waking(['ntfy', 'sunup'])
  await w.use('ntfy')
  push.give('https://push.example.net/up/1')
  await w.renew()
  t.equal(push.unregistered, 1)
  t.equal(push.registered.at(-1)!.distributor, 'ntfy', 'the same push app, without asking')
  push.give('https://push.example.net/up/2')
  t.equal(handed.at(-1)!.endpoint, 'https://push.example.net/up/2')
  t.notEqual(handed.at(-1)!.vapid.publicKey, handed[0]!.vapid.publicKey)
})

test('forgotten but not undone, as when ekho was closed first: done on the next start', async (t) => {
  const { w, push } = waking(['ntfy'], { keeper: false })
  push.current = { ...WORKING }
  push.refuse = true
  await w.renew()
  t.equal(w.state.undo, true, 'still to do')
  t.equal(push.registered.length, 0)

  const next = waking(['ntfy'], { keeper: false, undo: true })
  next.push.current = { ...WORKING }
  await next.w.start()
  t.equal(next.push.unregistered, 1)
  t.notOk(next.w.state.undo, 'done once')
})

test('forgotten and linked again: the push app chosen of several is used again', async (t) => {
  let keeper = true
  const { w, push } = waking(['ntfy', 'sunup'], { keeper: () => keeper })
  await w.use('sunup')
  keeper = false
  await w.renew()
  keeper = true
  await w.start()
  t.equal(push.registered.at(-1)!.distributor, 'sunup')
  t.equal(push.registered.length, 2)
})

test('forgotten in an older ekho, which left it registered: undone on start', async (t) => {
  const { w, push } = waking(['ntfy'], {
    keeper: false,
    vapid: { publicKey: 'PUB', privateKey: 'PRIV' }
  })
  push.current = { ...WORKING }
  await w.start()
  await w.start()
  t.equal(push.unregistered, 1)
})

test('turned off while the addon is broken: undone once it loads', async (t) => {
  const push = new FakePush(['ntfy'])
  push.current = { ...WORKING }
  let fail = true
  const { w } = waking([], {
    load: async () => {
      if (fail) throw new Error('no addon')
      return push
    }
  })
  await w.start()
  w.turnOff()
  await new Promise((resolve) => setTimeout(resolve, 10))
  t.equal(w.status(), 'off')
  t.equal(w.state.undo, true)
  fail = false
  w.error = null
  await w.start()
  t.equal(push.unregistered, 1)
  t.equal(push.registered.length, 0, 'and still off')
})

test('forgetting one with notifications off loads nothing', async (t) => {
  const { w, loads } = waking(['ntfy'], { on: false })
  await w.renew()
  t.equal(loads(), 0)
})

test('a push app that refuses is said and why, even one that hides itself', async (t) => {
  const { w, push } = waking(['ntfy'])
  const reasons: unknown[] = []
  w.on('refused', (reason) => reasons.push(reason))
  await w.start()
  push.current = { ...push.current, status: 'failed', reason: 'ACTION_REQUIRED' }
  push.apps = []
  push.emit('failed', 'ACTION_REQUIRED')
  t.equal(w.status(), 'refused')
  t.deepStrictEqual(reasons, ['ACTION_REQUIRED'])
  await w.use('ntfy')
  t.equal(push.unregistered, 1, 'tried again from scratch')
})

test('a push server without https is said, and never handed over', async (t) => {
  const { w, push, handed } = waking(['ntfy'])
  await w.start()
  push.give('http://push.example.net/up/1')
  t.equal(w.status(), 'insecure')
  t.equal(handed.length, 0)
  await w.use('ntfy')
  t.equal(push.unregistered, 1, 'from scratch, for an endpoint on the new server')
})

test('the push app never answers: another can be used, without turning it off first', async (t) => {
  const { w, push } = waking(['builtin'])
  await w.start()
  t.equal(w.status(), 'starting')
  push.apps.push({ id: 'ntfy', name: 'ntfy' })
  await w.start()
  t.equal(push.registered.at(-1)!.distributor, 'builtin', 'never switched by itself')
  await w.use('ntfy')
  t.equal(push.registered.at(-1)!.distributor, 'ntfy')
  push.give('https://push.example.net/up/1')
  t.equal(w.status(), 'telling')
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
