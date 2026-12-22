import { said } from './battery.ts'
import type { Battery } from './battery.ts'

// The radio says its battery about once a minute; the log has it this often.
const EVERY = 30 * 60_000
// A reading wanders by a percent or two; up by more than this, it was charged.
const WANDER = 2

// The radio's battery as lines for the log, now and then, each with how far
// it's down and in how long, so how fast it drains can be read off any one.
// Only from what the radio says anyway: nothing is asked of it.
export default class BatteryLog {
  // Since it was last charged, or first heard.
  _from: Battery | null
  // The lowest since then.
  _low: number
  _said: Battery | null

  constructor() {
    this._from = null
    this._low = 100
    this._said = null
  }

  // A line for this reading, or null when it's too soon for another.
  line(battery: Battery): string | null {
    const charged = level(battery) > this._low + WANDER
    if (this._from === null || battery.plugged || this._from.plugged || charged) {
      this._from = battery
      this._low = level(battery)
    }
    this._low = Math.min(this._low, level(battery))
    const before = this._said
    if (before !== null && before.plugged === battery.plugged && battery.at - before.at < EVERY) {
      return null
    }
    this._said = battery
    const down = level(this._from) - level(battery)
    const took = battery.at - this._from.at
    return 'battery ' + said(battery) + (down > 0 ? ', down ' + down + '% in ' + lasting(took) : '')
  }
}

// Plugged in counts as full.
function level(battery: Battery): number {
  return battery.level ?? 100
}

function lasting(ms: number): string {
  const minutes = Math.round(ms / 60_000)
  const hours = Math.floor(minutes / 60)
  return (hours > 0 ? hours + ' h ' : '') + (minutes % 60) + ' min'
}
