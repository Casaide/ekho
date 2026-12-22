import tap from 'bare-tap'
import EventEmitter from 'bare-events'
import Searching from '../lib/searching.ts'

const { test } = tap

const PHONES = 'ce1a0004-0000-1000-8000-00805f9b34fb'

// The phone's Bluetooth: what it scans for now, if anything.
function fake(opts = {}) {
  const phone = { scanning: null as string | null, mode: 0, on: true, starts: 0 }
  class Central extends EventEmitter {
    static SCAN_MODE_LOW_LATENCY = 2

    startScan([uuid]: string[], opts: { scanMode?: number } = {}) {
      if (!phone.on) throw new Error('BT Adapter is not turned on')
      phone.scanning = uuid
      phone.starts++
      phone.mode = opts.scanMode ?? 0
    }

    stopScan() {
      phone.scanning = null
    }

    connect() {}
  }
  const searching = new Searching({ Central, Server: class {} } as never, opts)
  return { phone, searching }
}

test('searching: ble-swarm asks for its scan, and none runs until it is wanted', async (t) => {
  const { phone, searching } = fake()
  const { Central } = searching.backend as any
  const central = new Central()
  central.startScan([PHONES], { scanMode: Central.SCAN_MODE_LOW_LATENCY })
  t.equal(phone.scanning, null)

  searching.search(true)
  t.equal(phone.scanning, PHONES, 'at once, not at its next round')
  t.equal(phone.mode, 2, 'as ble-swarm asked for it')
  central.stopScan()
  await null
  t.equal(phone.scanning, null, 'its own rounds go on')
  central.startScan([PHONES])
  t.equal(phone.scanning, PHONES)

  searching.search(false)
  t.equal(phone.scanning, null)
  central.stopScan()
  central.startScan([PHONES])
  t.equal(phone.scanning, null, 'and none after')
})

test('searching: wanted before Bluetooth starts, or again after it was off, it scans', (t) => {
  const { phone, searching } = fake()
  const { Central } = searching.backend as any
  searching.search(true)
  new Central().startScan([PHONES])
  t.equal(phone.scanning, PHONES)

  searching.search(false)
  phone.on = false
  t.throws(() => searching.search(true))
  phone.on = true
  new Central().startScan([PHONES])
  t.equal(phone.scanning, PHONES)
})

// ble-swarm's round, every 5 seconds.
async function round(central: any) {
  central.stopScan()
  central.startScan([PHONES])
  await null
}

test('searching: on Android it starts over every 15 seconds, not every 5', async (t) => {
  for (const limited of [true, false]) {
    let now = 0
    const { phone, searching } = fake({ limited, now: () => now })
    const central = new (searching.backend as any).Central()
    central.startScan([PHONES])
    searching.search(true)
    for (now = 5_000; now <= 30_000; now += 5_000) {
      await round(central)
      t.equal(phone.scanning, PHONES)
    }
    t.equal(phone.starts, limited ? 3 : 7)
  }
})

test('searching: one Android dropped in silence is tried again', async (t) => {
  let now = 0
  const { phone, searching } = fake({ limited: true, now: () => now })
  const central = new (searching.backend as any).Central()
  central.startScan([PHONES])
  searching.search(true)
  phone.scanning = null
  now = 15_000
  await round(central)
  t.equal(phone.scanning, PHONES)
})

test('searching: it stops to dial a phone, and goes on after', async (t) => {
  const { phone, searching } = fake({ limited: true })
  const central = new (searching.backend as any).Central()
  central.startScan([PHONES])
  searching.search(true)
  central.stopScan()
  central.connect({})
  t.equal(phone.scanning, null)
  central.startScan([PHONES])
  await null
  t.equal(phone.scanning, PHONES)
})
