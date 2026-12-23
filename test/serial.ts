import tap from 'bare-tap'
import b4a from 'b4a'
import EventEmitter from 'bare-events'
import meshtastic from 'bare-meshtastic'
import SerialPort from 'bare-serialport'
import terminals from 'tt-native'
import connectSerial, { radioPorts } from '../lib/serial.ts'
import type { Stopping } from '../lib/link.ts'
import { fromRadio, wanted } from './helpers.ts'

const { test } = tap
const { Framed } = meshtastic

// A message as a radio sends it over USB: two start bytes, then its length.
function frame(message: Uint8Array): Uint8Array {
  return b4a.concat([b4a.from([0x94, 0xc3, 0, message.byteLength]), message])
}

// A serial port nobody answers on: what's written is kept.
class QuietPort extends EventEmitter {
  written: Uint8Array[]
  destroyed: boolean

  constructor() {
    super()
    this.written = []
    this.destroyed = false
  }

  write(data: Uint8Array) {
    this.written.push(data)
    return true
  }

  resume() {}

  destroy() {
    if (this.destroyed) return
    this.destroyed = true
    this.emit('close')
  }
}

test('serial: a radio plugged in over usb is found by its port name', (t) => {
  const dev = [
    'cu.Bluetooth-Incoming-Port',
    'cu.usbmodem1101',
    'tty.usbmodem1101',
    'cu.usbserial-10'
  ]
  t.deepStrictEqual(radioPorts(dev, 'darwin'), ['/dev/cu.usbmodem1101', '/dev/cu.usbserial-10'])
  t.deepStrictEqual(radioPorts(['ttyACM0', 'ttyS0', 'ttyUSB1', 'tty'], 'linux'), [
    '/dev/ttyACM0',
    '/dev/ttyUSB1'
  ])
  t.deepStrictEqual(radioPorts(['cu.usbmodem1101'], 'win32'), [])
})

test('serial: a port where no radio answers wakes it, gives up, and is closed', async (t) => {
  const port = new QuietPort()
  const steps: string[] = []
  try {
    await connectSerial('/dev/cu.usbmodem1101', () => port, {
      timeout: 50,
      onstatus: (s) => steps.push(s)
    })
    t.fail('connected to nothing')
  } catch (err) {
    t.equal((err as Error).message, 'no meshtastic radio answered on /dev/cu.usbmodem1101')
  }
  t.equal(port.written[0].byteLength, 32, 'woken first')
  t.ok(
    port.written[0].every((b) => b === 0xc3),
    'with the start byte'
  )
  t.ok(port.written.length > 1, 'then asked for its nodes')
  t.ok(port.destroyed, 'closed')
  t.deepStrictEqual(steps, ['connecting over usb'])
})

test('serial: a port another app holds says what to do, and stops trying', async (t) => {
  try {
    await connectSerial('/dev/cu.usbmodem1101', () => {
      throw Object.assign(new Error('busy'), { code: 'EBUSY' })
    })
    t.fail('opened')
  } catch (err) {
    t.ok((err as Error & { fatal?: boolean }).fatal, 'not retried')
    t.equal(
      (err as Error).message,
      'another app has the radio open over usb: close it, then connect'
    )
  }
})

test('serial: another radio than the one wanted is let go as soon as it says who it is', async (t) => {
  const port = new QuietPort()
  const connecting = connectSerial('/dev/ttyACM0', () => port, { timeout: 5000, node: '!a7c3e91f' })
  // Its node list never ends: not waited for.
  port.emit('data', frame(fromRadio.myInfo(1)))
  await connecting.then(
    () => t.fail('connected to the wrong radio'),
    (err: Error) => t.equal(err.message, 'another radio, !00000001')
  )
  t.ok(port.destroyed, 'closed')
})

test('serial: a radio unplugged while connecting is said plainly', async (t) => {
  const port = new QuietPort()
  const connecting = connectSerial('/dev/cu.usbmodem1101', () => port, { timeout: 5000 })
  port.emit('error', Object.assign(new Error('EIO'), { code: 'ENXIO' }))
  try {
    await connecting
    t.fail('connected')
  } catch (err) {
    t.equal((err as Error).message, 'the radio was unplugged')
  }
})

test('serial: stopped while it waits for the radio, the port is free at once', async (t) => {
  const port = new QuietPort()
  const stopping: Stopping = { stopped: false, onstop: null }
  const connecting = connectSerial('/dev/ttyACM0', () => port, { stopping })
  stopping.stopped = true
  stopping.onstop!()
  t.ok(port.destroyed)
  await connecting.then(
    () => t.fail('connected to nothing'),
    (err: Error) => t.equal(err.message, 'stopped')
  )
})

// A real port: a pseudo-terminal, which the system opens and reads as it does
// a radio's, so what bare-serialport is built on is tried too.
test('serial: a radio on a real port connects, is heard, and closes', async (t) => {
  const pty = terminals.spawn('sh', ['-c', 'tty; exec sleep 60'])
  const path = await new Promise<string>((resolve) =>
    pty.once('data', (line: Uint8Array) => resolve(line.toString().trim()))
  )
  new Framed(pty).on('data', (request: any) => {
    pty.write(frame(fromRadio.myInfo(1)))
    pty.write(frame(fromRadio.node(2, 'Ana')))
    pty.write(frame(fromRadio.complete(wanted(request))))
  })

  const open = (path: string, opts: { baudRate: number }) => new SerialPort(path, opts)
  const { client, close, on } = await connectSerial(path, open, { timeout: 5000 })
  t.ok(client.nodes!.get(2), 'the radio it knows')

  const closed = new Promise<void>((resolve) => on('close', resolve))
  close()
  await closed
  t.pass('closed')
  pty.destroy()
})
