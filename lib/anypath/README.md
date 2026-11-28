# anypath

Every way a device can reach someone: which carriers are up, what each can carry, who each can reach now, and which to use for a message.

Lives in ekho while its shape settles; it moves to its own repo once it has carried more than IRC and LoRa. The design, and what comes next (Hyperswarm, Bluetooth, sound, replication), is in the [design doc](https://claude.ai/artifact/NzQhg8EcLfeWXZP593HU8H).

## Usage

```js
import AnyPath from './anypath/index.ts'
import LoraCarrier from './anypath/lora.ts'
import IrcCarrier from './anypath/irc.ts'

const lora = new LoraCarrier(heard)
const irc = new IrcCarrier()
const paths = new AnyPath([lora, irc], { prefer: ['lora', 'irc'] })

lora.attach(radio) // a bare-meshtastic Client, once connected
irc.attach(client) // an Irc, once connecting

const ivan = { channel: false, addresses: { lora: ['!a7c3e91f'], irc: ['ivanp'] } }

paths.options(ivan) // [{ carrier: 'lora', reach: 'now', caps }, { carrier: 'irc', ... }]
const sent = paths.send(ivan, { text: 'on the ridge' })
sent.via // 'lora'
sent.next // ['irc']: what the user can choose if it fails

paths.on('sent', (sent) => {}) // a LoRa ack came: delivered, relayed or failed
paths.peers() // everyone any carrier sees, one entry per someone
```

## API

#### `const paths = new AnyPath(carriers, opts = {})`

- `prefer`: carrier names, in the order to try them. Others come after, as passed.
- `disabled`: carriers to start turned off.
- `identify(carrier, address)`: which someone an address belongs to, or `null`. Groups `peers()`.

#### `paths.list()`

Every carrier: `{ name, state, live, enabled, caps, peers }`.

#### `paths.options(peer, { size })`

The carriers that could take a message of `size` bytes to `peer`, those reaching them `now` before those that `maybe` could, each in preferred order.

#### `paths.route()`

The first enabled carrier that is live, else the last enabled one, else `null`.

#### `paths.send(peer, { text, action }, { via })`

Over `via`, or the best option, or the route. Returns a `Sent`: `{ id, via, state, reason, address, as, next }`. It never falls back by itself; `next` names the other options.

#### `paths.enable(name, on)`, `paths.enabled(name)`

Turn a carrier on or off without removing it.

#### `paths.peers()`

Everyone any carrier sees: `{ id, name, best, reach, since, via }`, most recently heard first. `via` holds each carrier's view, with its `detail` (signal and hops on LoRa, channels and network on IRC).

#### Events

`update` when any carrier's state or peers change; `sent` when a send changes state.

## Carriers

A carrier implements `Carrier` in `types.ts`: `name`, `state`, `caps`, `live()`, `reaches(peer)`, `send(peer, out)`, `peers()`, and the `update` and `sent` events.

- `LoraCarrier(heard)`: Meshtastic. Reaches a node the radio knows while any node is heard in the window. Direct messages end `delivered`, channel ones `relayed`.
- `IrcCarrier()`: IRC. Reaches anyone with a nick while logged in; sends end `sent`.

## Tests

`npm run test:anypath` runs them with brittle on Bare. They also run on Node 22.18+: `npx brittle-node test/anypath/index.ts test/anypath/lora.ts test/anypath/irc.ts`.
