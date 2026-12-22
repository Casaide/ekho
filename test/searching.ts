import tap from 'bare-tap'
import EventEmitter from 'bare-events'
import Searching from '../lib/searching.ts'

const { test } = tap

const PHONES = 'ce1a0004-0000-1000-8000-00805f9b34fb'

// The phone's Bluetooth: what it scans for now, if anything.
function fake() {
  const phone = { scanning: null as string | null, mode: 0, on: true }
  class Central extends EventEmitter {
    static SCAN_MODE_LOW_LATENCY = 2

    startScan([uuid]: string[], opts: { scanMode?: number } = {}) {
      if (!phone.on) throw new Error('BT Adapter is not turned on')
      phone.scanning = uuid
      phone.mode = opts.scanMode ?? 0
    }

    stopScan() {
      phone.scanning = null
    }
  }
  const searching = new Searching({ Central, Server: class {} } as never)
  return { phone, searching }
}

test('searching: ble-swarm asks for its scan, and none runs until it is wanted', (t) => {
  const { phone, searching } = fake()
  const { Central } = searching.backend as any
  const central = new Central()
  central.startScan([PHONES], { scanMode: Central.SCAN_MODE_LOW_LATENCY })
  t.equal(phone.scanning, null)

  searching.search(true)
  t.equal(phone.scanning, PHONES, 'at once, not at its next round')
  t.equal(phone.mode, 2, 'as ble-swarm asked for it')
  central.stopScan()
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
