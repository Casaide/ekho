type Bluetooth = typeof import('bare-bluetooth')
type Scan = Parameters<InstanceType<Bluetooth['Central']>['startScan']>

// bare-bluetooth for ble-swarm, scanning only while told to. ble-swarm scans
// for as long as it's started, and can't be found or keep a link when it
// isn't; held back here, the phone can still be found and its links stay up.
//
// ble-swarm also starts its scan over every 5 seconds. With `limited`
// (Android, which allows an app 5 starts in 30 seconds) it does so only every
// 15 seconds, leaving starts for the radio's. Not never: Android may have
// dropped the last one, and says nothing.
const AGAIN = 15_000

export default class Searching {
  on: boolean
  limited: boolean
  now: () => number
  backend: Bluetooth

  _central: { search(on: boolean): void } | null

  constructor(bluetooth: Bluetooth, opts: { limited?: boolean; now?: () => number } = {}) {
    this.on = false
    this.limited = opts.limited ?? false
    this.now = opts.now ?? Date.now
    this._central = null

    const searching = this
    this.backend = {
      ...bluetooth,
      // ble-swarm makes a new one after the phone's Bluetooth was off.
      Central: class Central extends bluetooth.Central {
        // The scan ble-swarm last asked for.
        _scan: Scan | null
        _running: boolean
        _started: number
        _stopping: boolean

        constructor() {
          super()
          this._scan = null
          this._running = false
          this._started = 0
          this._stopping = false
          searching._central = this
        }

        startScan(...scan: Scan) {
          this._scan = scan
          if (!searching.on) return
          this._stopping = false
          const now = searching.now()
          if (this._running) {
            if (searching.limited && now - this._started < AGAIN) return
            super.stopScan()
          }
          super.startScan(...scan)
          this._running = true
          this._started = now
        }

        // Starting over stops and starts in one go, so a stop waits to see.
        stopScan() {
          this._stopping = true
          queueMicrotask(() => {
            if (this._stopping) this._stop()
          })
        }

        connect(peripheral: Parameters<InstanceType<Bluetooth['Central']>['connect']>[0]) {
          this._stop()
          super.connect(peripheral)
        }

        search(on: boolean) {
          if (!on) this._stop()
          else if (this._scan !== null) this.startScan(...this._scan)
        }

        _stop() {
          this._stopping = false
          if (!this._running) return
          this._running = false
          try {
            super.stopScan()
          } catch {
            // Gone with the phone's Bluetooth.
          }
        }
      }
    } as Bluetooth
  }

  // Throws if the phone's Bluetooth is off: ble-swarm scans again once it's
  // back, and by then this is on.
  search(on: boolean): void {
    if (on === this.on) return
    this.on = on
    this._central?.search(on)
  }
}
