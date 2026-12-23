import meshtastic from 'bare-meshtastic'
import b4a from 'b4a'
import type { RadioConnection } from './radio.ts'
import { FatalError } from './link.ts'
import type { Stopping } from './link.ts'
import sync from './sync.ts'
import type { Sync } from './sync.ts'

const { Framed } = meshtastic

// Meshtastic radios talk at this rate over USB.
const BAUD = 115200

// A port where nothing answers in this long isn't a radio, or the radio
// isn't listening. Once it answers, syncing a big node list takes as long
// as it takes.
const TIMEOUT = 10_000

// What official clients send first: enough of the frame's second start
// byte to wake a radio that was asleep or printing its debug log.
const WAKE = b4a.alloc(32, 0xc3)

// The serial ports a Meshtastic radio plugged in over USB shows as, from a
// folder's names: on a Mac the call-out device of a USB modem or serial
// chip (`cu.usbmodem1101`), on Linux `ttyACM0` or `ttyUSB0`. Sorted, so the
// same radio is tried first each time.
export function radioPorts(names: string[], platform: string): string[] {
  const pattern =
    platform === 'darwin'
      ? /^cu\.(usbmodem|usbserial|SLAB_USBtoUART|wchusbserial)/
      : platform === 'linux' || platform === 'android'
        ? /^tty(ACM|USB)\d+$/
        : null
  if (pattern === null) return []
  return names
    .filter((name) => pattern.test(name))
    .sort()
    .map((name) => '/dev/' + name)
}

// A stream to a serial port, opened at the radio's rate.
export type Open = (path: string, opts: { baudRate: number }) => any

// Connect to a Meshtastic radio on a serial port and resolve with a client
// once its node database has synced, as over Bluetooth (lib/radio.ts). Any
// failure rejects once and closes the port.
export default function connectSerial(
  path: string,
  open: Open,
  opts: {
    onstatus?: (status: string) => void
    timeout?: number
    stopping?: Stopping
    // The only radio wanted, by node ID: any other is let go as soon as it
    // says who it is, however long its node list.
    node?: string | null
  } = {}
): Promise<RadioConnection> {
  const status = opts.onstatus ?? (() => {})
  const timeout = opts.timeout ?? TIMEOUT

  return new Promise((resolve, reject) => {
    let port: any = null
    let client: any = null
    let settled = false
    let closed = false
    let syncing: Sync | null = null

    // Once, however it ends: asked, failed, or the radio gone. The port is
    // always freed, so the next attempt can open it.
    const close = () => {
      if (closed) return
      closed = true
      if (syncing !== null) syncing.stop()
      if (client !== null) client.destroy()
      // At once, not once the stream above it gets round to it: the port
      // is free for the next attempt.
      if (port !== null) port.destroy()
    }

    const fail = (cause: Error) => {
      if (settled) return
      settled = true
      try {
        close()
      } catch {
        // Closing after a failure can fail too; the first error is the one
        // to report.
      }
      reject(explain(cause, path))
    }

    if (opts.stopping?.stopped) return fail(new Error('stopped'))
    if (opts.stopping) opts.stopping.onstop = () => fail(new Error('stopped'))

    try {
      port = open(path, { baudRate: BAUD })
    } catch (err) {
      return fail(err as Error)
    }
    // Before it's ready these fail the attempt; after, they end the
    // connection, and the client's close tells the link.
    port.on('error', (err: Error) => (settled ? close() : fail(err)))
    const framed = new Framed(port)
    syncing = sync(framed, {
      onstatus: status,
      onstall: fail,
      first: { ms: timeout, reason: 'no meshtastic radio answered on ' + path }
    })
    client = syncing.client
    // After the client's own listener, so it knows its own number by now.
    const node = opts.node ?? null
    framed.on('data', () => {
      if (node === null || settled || client.nodeNum === 0 || client.id === node) return
      fail(new Error('another radio, ' + client.id))
    })
    client.once('ready', () => {
      if (settled) return
      settled = true
      status('synced')
      resolve({
        client,
        via: 'usb',
        ble: null,
        close,
        on: (event: 'close', fn: () => void) => client.on(event, fn)
      })
    })
    client.on('error', (err: Error) => (settled ? close() : fail(err)))
    client.on('close', () => (settled ? close() : fail(new Error('the radio was unplugged'))))

    status('connecting over usb')
    port.write(WAKE)
    client.sync()
  })
}

// Failures only the user can fix, in words they can act on.
function explain(err: Error, path: string): Error {
  const code = (err as Error & { code?: string }).code
  if (code === 'EBUSY') {
    return new FatalError('another app has the radio open over usb: close it, then connect')
  }
  if (code === 'EACCES') {
    return new FatalError("ekho isn't allowed to open " + path + ': check its permissions')
  }
  if (code === 'ENOENT' || code === 'ENXIO') return new Error('the radio was unplugged')
  return err
}
