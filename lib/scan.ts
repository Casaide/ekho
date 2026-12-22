import type { Timers } from './link.ts'

// How often a scan that has found nothing starts over. Android gives an app
// 5 scan starts in 30 seconds, for all of its Bluetooth together, so this
// leaves room for the scan for phones close by.
const AGAIN = 15_000

export interface Scanner {
  startScan(uuids: string[]): void
  stopScan(): void
}

// Scan for a service until told to stop, starting over while nothing turns up.
//
// One start isn't enough on Android. Past its 5 starts in 30 seconds it
// drops a scan without an error, and one that has run for long it turns into
// one that finds nothing by itself: either way the scan looks fine and hears
// nothing, for good. A start it drops doesn't count towards the 5, so
// starting over gets through once there's room.
//
// Returns what stops it starting over; stopping the scan itself is the
// caller's. `onfail` hears a start that throws later on, the first one
// throws here.
export default function scan(
  central: Scanner,
  uuid: string,
  opts: { onfail: (err: Error) => void; timers?: Timers }
): () => void {
  const timers = opts.timers ?? {
    setTimeout: (fn, ms) => setTimeout(fn, ms),
    clearTimeout: (timer) => clearTimeout(timer as ReturnType<typeof setTimeout>)
  }
  let timer: unknown = null

  const later = () => {
    timer = timers.setTimeout(() => {
      try {
        central.stopScan()
        central.startScan([uuid])
      } catch (err) {
        return opts.onfail(err as Error)
      }
      later()
    }, AGAIN)
  }

  central.startScan([uuid])
  later()

  return () => timers.clearTimeout(timer)
}
