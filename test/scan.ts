import tap from 'bare-tap'
import scan from '../lib/scan.ts'
import { fakeTimers } from './helpers.ts'

const { test } = tap

const RADIO = '6ba1b218-15a8-461f-9fa8-5dcae273eafd'
const PHONES = 'ce1a0004-0000-1000-8000-00805f9b34fb'

// Android's Bluetooth, as one app sees it: 5 scan starts in any 30 seconds
// for all its centrals together. One more is dropped, and nobody is told.
class Android {
  timers: ReturnType<typeof fakeTimers>
  starts: number[]

  constructor(timers: ReturnType<typeof fakeTimers>) {
    this.timers = timers
    this.starts = []
  }

  central() {
    const central = {
      hears: null as string | null,
      startScan: ([uuid]: string[]) => {
        const now = this.timers.now()
        if (this.starts.length === 5 && now - this.starts[0] < 30_000) return
        this.starts = [...this.starts, now].slice(-5)
        central.hears = uuid
      },
      stopScan: () => void (central.hears = null)
    }
    return central
  }
}

test('scan: gets through once Android has room, though it dropped the first in silence', (t) => {
  const timers = fakeTimers()
  const android = new Android(timers)
  const phones = android.central()
  for (let i = 0; i < 5; i++) {
    phones.stopScan()
    phones.startScan([PHONES])
    timers.tick(5_000)
  }

  const radio = android.central()
  const stop = scan(radio, RADIO, { onfail: (err) => t.fail(err.message), timers })
  t.equal(radio.hears, null, 'dropped, and it was not told')
  timers.tick(15_000)
  t.equal(radio.hears, RADIO)
  stop()
})

test('scan: alone, it never runs out of starts, however long the radio is away', (t) => {
  const timers = fakeTimers()
  const radio = new Android(timers).central()
  const stop = scan(radio, RADIO, { onfail: (err) => t.fail(err.message), timers })
  let deaf = 0
  for (let i = 0; i < 240; i++) {
    timers.tick(15_000)
    if (radio.hears === null) deaf++
  }
  t.equal(deaf, 0)
  stop()
})

test('scan: stopped, it leaves the scan alone', (t) => {
  const timers = fakeTimers()
  const radio = new Android(timers).central()
  scan(radio, RADIO, { onfail: (err) => t.fail(err.message), timers })()
  radio.stopScan()
  timers.tick(60_000)
  t.equal(radio.hears, null)
})

test('scan: a start that throws later on says so once, and ends it', (t) => {
  const timers = fakeTimers()
  const radio = new Android(timers).central()
  const failed: string[] = []
  scan(radio, RADIO, { onfail: (err) => failed.push(err.message), timers })
  radio.startScan = () => {
    throw new Error('BT Adapter is not turned on')
  }
  timers.tick(60_000)
  t.deepStrictEqual(failed, ['BT Adapter is not turned on'])
})
