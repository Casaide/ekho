import tap from 'bare-tap'
import EventEmitter from 'bare-events'
import RadioChoice, { connectChosen } from '../lib/radio-choice.ts'
import type { Chosen } from '../lib/radio-choice.ts'
import connectRadio from '../lib/radio.ts'
import type { RadioConnection } from '../lib/radio.ts'
import { FatalError } from '../lib/link.ts'
import { fakeTimers } from './helpers.ts'

const { test } = tap

const HILL: Chosen = { ble: 'aa', node: '!00001f2e', usb: null, name: 'Hilltop' }

// A choice listened with: what it connects to is kept.
function looking(chosen: Chosen | null) {
  const timers = fakeTimers()
  const choice = new RadioChoice(chosen, { timers })
  const taken: string[] = []
  const stop = choice.look((id) => taken.push(id))
  return { timers, choice, taken, stop }
}

test('radio choice: the only radio around is taken, with nothing to ask', (t) => {
  const { timers, choice, taken } = looking(null)
  choice.hear('aa', 'Hill_1f2e')
  choice.hear('aa', null)
  t.deepStrictEqual(taken, [], 'others have a moment to turn up')
  timers.tick(3_000)
  choice.hear('aa', 'Hill_1f2e')
  t.deepStrictEqual(taken, ['aa'], 'once')
  t.notOk(choice.asking)
})

test('radio choice: with several around and none chosen, it asks', (t) => {
  const { timers, choice, taken } = looking(null)
  choice.hear('aa', null)
  choice.hear('bb', 'Bike_90ab')
  timers.tick(3_000)
  t.ok(choice.asking)
  choice.hear('aa', 'Hill_1f2e')
  choice.hear('aa', null)
  t.deepStrictEqual(
    choice.found.map((f) => f.name),
    ['Hill_1f2e', 'Bike_90ab'],
    'a name that comes late is shown, and kept'
  )
  timers.tick(60_000)
  t.deepStrictEqual(taken, [])
})

test('radio choice: another radio is never taken for the one chosen, however long it is away', (t) => {
  const { timers, choice, taken } = looking(HILL)
  choice.hear('bb', 'Bike_90ab')
  timers.tick(3_600_000)
  choice.hear('bb', 'Bike_90ab')
  t.deepStrictEqual(taken, [])
  t.notOk(choice.asking, 'and nothing is asked')
  choice.hear('aa', null)
  t.deepStrictEqual(taken, ['aa'], 'back: taken at once')
})

test('radio choice: one used over usb, or on another phone, is known over bluetooth by its name', (t) => {
  const { choice, taken } = looking({ ...HILL, ble: null })
  choice.hear('bb', 'Bike_90ab')
  choice.hear('cc', 'Hill_1F2E')
  t.deepStrictEqual(taken, ['cc'])
})

test('radio choice: stopped before it settled, nothing is taken or asked', (t) => {
  const { timers, choice, taken, stop } = looking(null)
  choice.hear('aa', 'Hill_1f2e')
  choice.hear('bb', 'Bike_90ab')
  stop()
  timers.tick(60_000)
  t.deepStrictEqual(taken, [])
  t.notOk(choice.asking)
})

test('radio choice: picking another changes it for good; closing the list keeps it', (t) => {
  const { choice, taken } = looking(HILL)
  choice.ask()
  choice.hear('aa', 'Hill_1f2e')
  choice.hear('bb', 'Bike_90ab')
  t.deepStrictEqual(taken, [], 'not even its own while the user picks')
  choice.keep()
  t.deepStrictEqual(choice.chosen, HILL)

  choice.ask()
  choice.hear('bb', 'Bike_90ab')
  choice.pick(choice.found[0])
  t.deepStrictEqual(choice.chosen, { ble: 'bb', node: null, usb: null, name: 'Bike_90ab' })
  choice.connected({ node: '!000090ab', name: 'Bike', ble: 'bb', via: 'bluetooth' })
  choice.connected({ node: '!000090ab', name: 'Bike', ble: null, via: 'usb' })
  t.deepStrictEqual(
    choice.chosen,
    { ble: 'bb', node: '!000090ab', usb: null, name: 'Bike' },
    'plugged in, it is still known over bluetooth'
  )
})

// Connecting, with who answers on each usb port, and what was tried.
function connecting(choice: RadioChoice, radios: Record<string, string | Error>) {
  const tried: string[] = []
  const done = connectChosen(choice, {
    ports: Object.keys(radios),
    stopping: { stopped: false, onstop: null },
    async usb(port, node) {
      tried.push(port)
      const radio = radios[port]
      if (radio instanceof Error) throw radio
      if (node !== null && node !== radio) throw new Error('another radio, ' + radio)
      return { via: 'usb' } as RadioConnection
    },
    async bluetooth() {
      tried.push('bluetooth')
      return { via: 'bluetooth' } as RadioConnection
    }
  })
  return { tried, done }
}

test('radio choice: another radio plugged in is passed over for the one chosen', async (t) => {
  const other = connecting(new RadioChoice(HILL), { usb0: '!000090ab' })
  t.equal((await other.done).via, 'bluetooth')
  const both = connecting(new RadioChoice(HILL), { usb0: '!000090ab', usb1: '!00001f2e' })
  t.equal((await both.done).via, 'usb')
  t.deepStrictEqual(both.tried, ['usb0', 'usb1'])
  const any = connecting(new RadioChoice(), { usb0: new Error('no answer'), usb1: '!000090ab' })
  t.equal((await any.done).via, 'usb', 'none chosen: the one plugged in')
})

test('radio choice: one picked over bluetooth is not looked for on usb', async (t) => {
  const { tried, done } = connecting(new RadioChoice({ ...HILL, node: null }), {
    usb0: '!000090ab'
  })
  await done
  t.deepStrictEqual(tried, ['bluetooth'])
})

test('radio choice: while the user picks, usb ports are listed and none opened', async (t) => {
  const choice = new RadioChoice(HILL)
  choice.ask()
  const { tried, done } = connecting(choice, { usb0: '!000090ab' })
  await done
  t.deepStrictEqual(tried, ['bluetooth'])
  choice.pick(choice.found[0])
  const picked = connecting(choice, { usb0: '!000090ab', usb1: '!00001f2e' })
  await picked.done
  t.deepStrictEqual(picked.tried, ['usb0'], 'only the port picked')
})

test('radio choice: a port another app holds stops it only if that may be the one', async (t) => {
  const held = { usb0: new FatalError('another app has the radio open over usb') }
  t.equal((await connecting(new RadioChoice(HILL), held).done).via, 'bluetooth')
  await connecting(new RadioChoice(), held).done.then(
    () => t.fail('went on'),
    (err: Error) => t.ok(err.message.startsWith('another app'))
  )
})

// The system's Bluetooth, as far as finding a radio goes.
class FakeCentral extends EventEmitter {
  connected: string[]

  constructor() {
    super()
    this.connected = []
  }

  startScan() {}
  stopScan() {}
  destroy() {}

  connect(radio: { id: string }) {
    this.connected.push(radio.id)
  }
}

test('radio choice: over bluetooth, only the radio chosen is connected to, and once', async (t) => {
  const central = new FakeCentral()
  const stopping = { stopped: false, onstop: null as (() => void) | null }
  const connecting = connectRadio(new RadioChoice(HILL), { central: () => central, stopping })
  central.emit('stateChange', 'poweredOn')
  central.emit('discover', { id: 'bb', name: 'Bike_90ab' })
  t.deepStrictEqual(central.connected, [])
  central.emit('discover', { id: 'aa', name: 'Hill_1f2e' })
  central.emit('discover', { id: 'aa', name: 'Hill_1f2e' })
  t.deepStrictEqual(central.connected, ['aa'])
  stopping.onstop!()
  await connecting.then(
    () => t.fail('connected to nothing'),
    (err: Error) => t.equal(err.message, 'stopped')
  )
})
