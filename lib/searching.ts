type Bluetooth = typeof import('bare-bluetooth')

// bare-bluetooth for ble-swarm, scanning only while told to. ble-swarm scans
// for as long as it's started, and can't be found or keep a link when it
// isn't; held back here, the phone can still be found and its links stay up.
export default class Searching {
  on: boolean
  backend: Bluetooth

  _central: { search(on: boolean): void } | null

  constructor(bluetooth: Bluetooth) {
    this.on = false
    this._central = null

    const searching = this
    this.backend = {
      ...bluetooth,
      // ble-swarm makes a new one after the phone's Bluetooth was off.
      Central: class Central extends bluetooth.Central {
        // The scan ble-swarm has running, as far as it knows.
        _scan: Parameters<InstanceType<Bluetooth['Central']>['startScan']> | null

        constructor() {
          super()
          this._scan = null
          searching._central = this
        }

        startScan(...scan: Parameters<InstanceType<Bluetooth['Central']>['startScan']>) {
          this._scan = scan
          if (searching.on) super.startScan(...scan)
        }

        stopScan() {
          this._scan = null
          super.stopScan()
        }

        search(on: boolean) {
          if (!on) super.stopScan()
          else if (this._scan !== null) super.startScan(...this._scan)
        }
      }
    }
  }

  // Throws if the phone's Bluetooth is off: ble-swarm scans again once it's
  // back, and by then this is on.
  search(on: boolean): void {
    if (on === this.on) return
    this.on = on
    this._central?.search(on)
  }
}
