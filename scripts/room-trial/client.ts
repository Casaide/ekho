// ekho's side of a room with no screen, to see that one is reached from
// another network: waits to be let in, runs what a team would see, and ends
// well once the room said it happened.
//
//   bare client.ts <the room's key>
import HyperDHT from 'hyperdht'
import Fleets from '../../lib/fleets.ts'
import type { Happened } from '../../lib/fleets.ts'
import unreachable from '../../lib/unreachable.ts'

const key = Bare.argv[2]
const dht = new HyperDHT()
unreachable(dht)
const fleets = new Fleets({ dht, need() {}, done() {} }, null)
const started = Date.now()
const said: string[] = []
const say = (words: string) => console.log(((Date.now() - started) / 1000).toFixed(1) + 's', words)

fleets.on('happened', ((_key: string, { text }: Happened) => {
  said.push(text)
  say('happened: ' + text)
}) as never)
fleets.on('ran', ((_key: string, thing: any, name: string) =>
  say('ran ' + name + ': ' + thing.runs.get(name).state)) as never)
fleets.use([key])

const until = async (what: string, done: () => boolean) => {
  while (!done()) {
    if (Date.now() - started > 180_000) {
      say('never: ' + what)
      Bare.exit(1)
    }
    await new Promise((resolve) => setTimeout(resolve, 50))
  }
  say(what)
}

await until('connected', () => fleets.role(key) !== null)
await until('let in', () => fleets.role(key) === 'user')
await until('sees the puzzle', () => fleets.things(key)[0]?.online === true)
const thing = fleets.things(key)[0].key
fleets.run(key, thing, 'signIn', {})
await until('signed in', () => said.includes('a team signed in'))
fleets.run(key, thing, 'reset', {})
await until('reset', () => said.includes('reset for the next team'))
fleets.close()
await dht.destroy()
