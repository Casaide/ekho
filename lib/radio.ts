import bluetooth from 'bare-bluetooth'
import meshtastic from 'bare-meshtastic'
import type { Radio } from './types.ts'
import { FatalError } from './link.ts'
import type { Stopping } from './link.ts'
import scan from './scan.ts'
import type RadioChoice from './radio-choice.ts'
import type { Via } from './radio-choice.ts'
import sync from './sync.ts'
import type { Sync } from './sync.ts'

const { Central } = bluetooth
const { Mailbox } = meshtastic

// Meshtastic asks clients for an MTU of 512, so a whole packet fits in one
// read. Android starts at 23 and reads come back cut short without it; Apple
// negotiates on its own, and `requestMtu` is a no-op there.
const MTU = 512

// Say so when no radio turns up for this long: one paired with another phone
// doesn't advertise.
const HINT_AFTER = 20_000

// How long the radio has to answer at first: the first connection asks for
// its PIN, which takes a person a while to type.
const FIRST = {
  ms: 90_000,
  reason: "the radio didn't answer: if your phone asked for its PIN, type it next time"
}

// Scan for the radio chosen (lib/radio-choice.ts) over Bluetooth, connect, and resolve
// with a bare-meshtastic Client once its node database has synced. Follows
// the BLE example in the bare-meshtastic README, plus what it leaves out:
// picking the Meshtastic service by UUID (Android lists them all), and the
// MTU.
//
// Any failure rejects once and hangs up: the radio is disconnected and the
// scan stopped, so it advertises again and the next attempt can find it.
// Android calls throw when they fail outright (no permission, Bluetooth off);
// those reject the same way. `onstatus` hears each step.
//
// The T1000-E pairs with one device at a time, so the Meshtastic app must be
// disconnected from it first.
// An open radio connection, in the shape a Link expects: `close` hangs up,
// and `close` is emitted when the radio goes, asked or not.
export interface RadioConnection {
  client: Radio
  via: Via
  // What the system calls it over Bluetooth; null over USB.
  ble: string | null
  close(): void
  on(event: 'close', fn: () => void): unknown
}

export default function connectRadio(
  choice: RadioChoice,
  opts: {
    onstatus?: (status: string) => void
    onlog?: (line: string) => void
    stopping?: Stopping
    // The system's Bluetooth; tests bring their own.
    central?: () => any
  } = {}
): Promise<RadioConnection> {
  const status = opts.onstatus ?? (() => {})
  // Detail for the log that would only confuse on screen.
  const note = opts.onlog ?? (() => {})

  return new Promise((resolve, reject) => {
    let central: any = null
    let peripheral: any = null
    let client: any = null
    let syncing: Sync | null = null
    let hint: ReturnType<typeof setTimeout> | null = null
    let stopLooking: (() => void) | null = null
    let stopChoosing: (() => void) | null = null
    // Heard so far, by id, as `connect` takes them.
    const heard = new Map<string, any>()
    let settled = false

    // Hangs up the radio and ends the Bluetooth central, once. The client's
    // mailbox asks again as it closes, a tick later or never (a write the
    // radio never answers holds it open): that second time does nothing,
    // where it used to hang up on a destroyed central, thrown where
    // nothing catches it ("Central is destroyed").
    let hungUp = false
    const hangUp = () => {
      if (hungUp) return
      hungUp = true
      try {
        if (peripheral !== null) central.disconnect(peripheral)
        central.stopScan()
        central.destroy()
      } catch {
        // Already gone on the radio's side.
      }
    }

    const disconnect = () => {
      if (hint !== null) clearTimeout(hint)
      hint = null
      stopLooking?.()
      stopChoosing?.()
      if (syncing !== null) syncing.stop()
      if (client !== null) client.destroy()
      if (central !== null) hangUp()
    }

    const fail = (cause: Error) => {
      if (settled) return
      settled = true
      const err = explain(cause)
      try {
        disconnect()
      } catch {
        // Hanging up after a failure can fail too; the first error is the one
        // to report.
      }
      reject(err)
    }

    // Once connected, the end of the connection however it's reported: the
    // client's close tells the link. Going out of range is reported as an
    // error (Android: "GATT error 8", the link supervision timeout), not as
    // a disconnect, so both end it.
    const lost = (cause: Error) => {
      if (!settled) return fail(cause)
      note('lost: ' + cause.message)
      try {
        disconnect()
      } catch {
        // Already gone on the radio's side; the client's close still comes.
      }
    }

    const step = (fn: () => void) => {
      try {
        fn()
      } catch (err) {
        fail(err as Error)
      }
    }

    if (opts.stopping?.stopped) return fail(new Error('stopped'))
    if (opts.stopping) opts.stopping.onstop = () => fail(new Error('stopped'))

    step(() => {
      central = opts.central?.() ?? new Central()

      central.on('error', lost)

      central.on('stateChange', (state: string) => {
        status('bluetooth ' + state)
        if (state === 'poweredOff') return fail(new FatalError('turn Bluetooth on, then connect'))
        if (state === 'unauthorized') return fail(new Error('permission'))
        if (state === 'unsupported') {
          return fail(new FatalError('this device has no Bluetooth Low Energy'))
        }
        if (state !== 'poweredOn' || settled) return
        stopLooking?.()
        step(() => {
          stopLooking = scan(central, meshtastic.SERVICE_UUID, { onfail: fail })
        })
        if (settled) return
        const wanted = choice.chosen?.name ?? null
        status(wanted === null ? 'scanning for a meshtastic radio' : 'looking for ' + wanted)
        hint = setTimeout(
          () =>
            status(
              'still looking: is ' +
                (wanted ?? 'the radio') +
                ' on, and disconnected from the Meshtastic app?'
            ),
          HINT_AFTER
        )
      })

      // Told once: a radio is often reported again as the scan stops, and
      // connecting twice fails on Android with GATT error 133.
      stopChoosing = choice.look((id) => {
        const discovered = heard.get(id)
        clearTimeout(hint!)
        hint = null
        stopLooking!()
        status('found ' + (discovered.name ?? discovered.id) + ', connecting')
        step(() => {
          central.stopScan()
          central.connect(discovered)
        })
      })

      central.on('discover', (discovered: any) => {
        if (settled) return
        // Linux says every device it knows of, a headset too.
        if (
          Bare.platform === 'linux' &&
          !discovered.serviceUUIDs.some((uuid: string) => same(uuid, meshtastic.SERVICE_UUID))
        ) {
          return
        }
        heard.set(discovered.id, discovered)
        choice.hear(discovered.id, discovered.name)
      })

      central.on('connect', (connected: any) => {
        peripheral = connected
        status('connected, discovering services')

        // Before it's ready these are a failed attempt; after, the end of the
        // connection.
        peripheral.on('error', lost)
        peripheral.on('disconnect', () => lost(new Error('the radio disconnected')))
        peripheral.on('mtuChanged', (mtu: number) => note('packet size ' + mtu))

        let service: any = null

        peripheral.on('servicesDiscover', (services: any[]) => {
          service = services.find((s) => same(s.uuid, meshtastic.SERVICE_UUID)) ?? null
          if (service === null) {
            const list = services.map((s) => s.uuid).join(', ') || 'none'
            return fail(new Error('No Meshtastic service on this radio. Services: ' + list))
          }
          step(() => peripheral.discoverCharacteristics(service))
        })

        peripheral.on('characteristicsDiscover', (from: any, characteristics: any[]) => {
          if (from !== null && service !== null && !same(from.uuid, service.uuid)) return

          step(() => {
            const find = (uuid: string) => characteristics.find((c) => same(c.uuid, uuid))
            const toRadio = find(meshtastic.TO_RADIO_UUID)
            const fromRadio = find(meshtastic.FROM_RADIO_UUID)
            const fromNum = find(meshtastic.FROM_NUM_UUID)

            if (!toRadio || !fromRadio || !fromNum) {
              const list = characteristics.map((c) => c.uuid).join(', ') || 'none'
              throw new Error('Meshtastic characteristics missing. Found: ' + list)
            }

            // Queued in order by bare-bluetooth: the MTU first, then the
            // subscription, then the config request the sync writes.
            peripheral.requestMtu(MTU)

            const mailbox = new Mailbox(
              peripheral,
              { toRadio, fromRadio, fromNum },
              { close: hangUp }
            )

            syncing = sync(mailbox, {
              onstatus: status,
              onstall: lost,
              // Known only by its name, which any radio can have: checked.
              node: peripheral.id === choice.chosen?.ble ? null : choice.chosen?.node,
              first: FIRST,
              ask: () => step(() => peripheral.read(fromRadio)),
              acks: true
            })
            client = syncing.client

            client.once('ready', () => {
              if (settled) return
              settled = true
              status('synced')
              resolve({
                client,
                via: 'bluetooth',
                ble: peripheral.id,
                close: disconnect,
                on: (event: 'close', fn: () => void) => client.on(event, fn)
              })
            })
            client.on('error', lost)

            status('waiting for the radio: type its PIN if your phone asks')

            // On iOS, subscribing is what triggers pairing.
            peripheral.subscribe(fromNum)
            client.sync()
          })
        })

        step(() => peripheral.discoverServices([meshtastic.SERVICE_UUID]))
      })
    })
  })
}

// UUIDs compare without case, whichever way the platform writes them.
function same(a: string, b: string): boolean {
  return a.toLowerCase() === b.toLowerCase()
}

// Failures only the user can fix become FatalErrors, in words they can act on.
function explain(err: Error): Error {
  if ((err as Error & { fatal?: boolean }).fatal) return err
  if (/SecurityException|permission/i.test(err.message)) {
    return new FatalError(
      'Bluetooth is blocked: open Settings › Apps › ekho › Permissions, allow Nearby devices, then connect'
    )
  }
  if (/not turned on|BT Adapter/i.test(err.message)) {
    return new FatalError('turn Bluetooth on, then connect')
  }
  return err
}
