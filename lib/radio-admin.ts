import b4a from 'b4a'
import meshtastic from 'bare-meshtastic'
import { bytes, field, fixed, number } from './raw.ts'
import type { Timers } from './link.ts'

const { packet, randomId, PORT_ADMIN } = meshtastic

// Field numbers in Meshtastic's FromRadio, MeshPacket and Data.
const PACKET = 2
const DATA = 4
const PORT = 1
const PAYLOAD = 2
const REQUEST = 6
// In its AdminMessage.
const PASSKEY = 101

// How long the radio has to answer, in ms.
const ANSWER = 10_000

// Asking the radio we're connected to about its own settings, and telling it
// to change them. It does what whoever is connected to it says, unless its
// owner locked it: then it answers nothing at all.
//
// Fails with NO_ANSWER, or GONE when the radio went.
export default class RadioAdmin {
  client: any
  stream: any
  timers: Timers
  // A write is done once the radio has it, as over Bluetooth.
  acks: boolean

  // What the radio last gave to echo in a change.
  _passkey: Uint8Array | null
  // One change after another.
  _tail: Promise<unknown>

  constructor(client: any, stream: any, timers: Timers, acks = false) {
    this.client = client
    this.stream = stream
    this.timers = timers
    this.acks = acks
    this._passkey = null
    this._tail = Promise.resolve()
  }

  // Everything one change takes, with no other in between.
  next<T>(change: () => Promise<T>): Promise<T> {
    const done = this._tail.then(change)
    this._tail = done.catch(noop)
    return done
  }

  // Whether it surely got there: false when nothing says so.
  tell(change: Uint8Array): Promise<boolean> {
    const { client, stream } = this
    const all =
      this._passkey === null ? change : b4a.concat([change, bytes(PASSKEY, this._passkey)])
    return new Promise((resolve) => {
      const onclose = () => resolve(false)
      client.once('close', onclose)
      stream.write(packet(PORT_ADMIN, all, { to: client.nodeNum, hopLimit: 0 }), (err: unknown) => {
        client.off('close', onclose)
        // One waiting as the connection ends is let go as if it went.
        resolve(this.acks && !err && stream.destroying !== true)
      })
    })
  }

  // What it answers under the field `wanted`. Only the answer to this very
  // question counts: one to an earlier try can come late.
  ask(question: Uint8Array, wanted: number): Promise<Uint8Array> {
    const { client, stream, timers } = this
    const id = randomId()
    return new Promise((resolve, reject) => {
      const done = () => {
        timers.clearTimeout(timer)
        stream.off('data', ondata)
        client.off('close', onclose)
      }
      const ondata = (data: Uint8Array) => {
        const said = answerTo(data, id)
        const answer = said === null ? null : field(said, wanted)
        if (answer === null) return
        done()
        this._passkey = field(said!, PASSKEY)
        resolve(answer)
      }
      const onclose = () => {
        done()
        reject(new Error('GONE'))
      }
      const timer = timers.setTimeout(() => {
        done()
        reject(new Error('NO_ANSWER'))
      }, ANSWER)
      stream.on('data', ondata)
      client.on('close', onclose)
      const opts = { to: client.nodeNum, id, wantResponse: true, hopLimit: 0 }
      stream.write(packet(PORT_ADMIN, question, opts))
    })
  }
}

// What the radio answered to a question, by the question's id.
function answerTo(message: Uint8Array, id: number): Uint8Array | null {
  const heard = field(message, PACKET)
  const data = heard === null ? null : field(heard, DATA)
  if (data === null || number(data, PORT) !== PORT_ADMIN || fixed(data, REQUEST) !== id) return null
  return field(data, PAYLOAD)
}

function noop(): void {}
