// ekho as an always-on device: no screen, no radio, just IRC kept for your
// other devices (lib/always-on.ts). Run it on a Raspberry Pi or any computer
// that stays on, with Bare:
//
//   bare keeper.ts [--name pi] [--data <folder>] [--no-relay] [code]
//
// Give it a linking code from the phone the first time; after that it starts
// linked. The phone then sends it the IRC login and goes through it, and
// reads what it saw from where it stopped. When the phone turns on
// notifications, it also wakes the phone for messages while ekho there is
// closed.
//
// It also carries the phone's connections to its contacts where their networks
// can't connect, which shows those contacts this device's internet address:
// --no-relay keeps it from that.
//
// Several people can share one always-on device: each runs their own, with
// their own --data and --name (a service each, `ekho-keeper@<name>`).
import tls from 'bare-tls'
import fetch from 'bare-fetch'
import tcp from 'bare-tcp'
import os from 'bare-os'
import path from 'bare-path'
import safetyCatch from 'safety-catch'
import AlwaysOn from './lib/always-on.ts'
import { parse } from './lib/code.ts'

const USAGE = 'Usage: bare keeper.ts [--name pi] [--data <folder>] [--no-relay] [code]'

const args = Bare.argv.slice(2)
if (args.includes('--help') || args.includes('-h')) {
  console.log(USAGE)
  Bare.exit(0)
}
const option = (name: string) => {
  const i = args.indexOf('--' + name)
  return i === -1 ? null : args.splice(i, 2)[1]
}
const name = option('name') ?? os.hostname().slice(0, 40)
const data = option('data') ?? path.join(os.homedir(), '.ekho-keeper')
const relay = !args.includes('--no-relay')
if (!relay) args.splice(args.indexOf('--no-relay'), 1)
const typed = args[0] ?? null
// Anything else starting with a dash is an option we don't know, not a code.
if (typed !== null && typed.startsWith('-')) {
  console.error('Unknown option: ' + typed)
  console.error(USAGE)
  Bare.exit(1)
}

// npm keeps the one an older install had, which can end the process.
if (!safetyCatch.logs) {
  console.error(
    'This install is out of date and may stop by itself. To fix it, in this folder run:'
  )
  console.error('  rm -r node_modules package-lock.json && npm install')
}

const keeper = new AlwaysOn(
  data,
  ({ server: { host, port, tls: secure } }) => {
    const socket = secure ? tls.connect({ host, port }) : tcp.createConnection(port, host)
    return { stream: socket, destroy: () => socket.destroy() }
  },
  {
    name,
    relay,
    // Wake-ups for the phone, to the push server its push app uses.
    post: async (url, init) => {
      const res = await fetch(url, init)
      await res.arrayBuffer()
      return res
    }
  }
)
keeper.on('log', (text: string) => console.log(new Date().toISOString(), text))
// Its history forked or lost its end: new cores made and the phone told.
// They open on starting again, which the service does (Restart= in its
// unit). Close the store first, as stopping unclosed is how data goes missing.
let stopping = false
// Closing the store cancels reads still waiting on the phone: on the way
// out on purpose, that's expected, not a crash.
Bare.on('unhandledRejection', (err: any) => {
  if (stopping && err?.code === 'REQUEST_CANCELLED') return
  console.error('Uncaught (in promise)', err)
  Bare.exit(1)
})
keeper.on('renewed', () => {
  console.error('history: new cores ready; starting again to open them')
  stopping = true
  // Never left stopped with nobody to start it: gone in 10 s whatever.
  setTimeout(() => Bare.exit(1), 10_000).unref()
  setTimeout(async () => {
    await keeper.destroy().catch(() => {})
    Bare.exit(1)
  }, 0)
})

try {
  await keeper.ready(typed === null ? null : parse(typed))
} catch (err) {
  // Starting again on new cores already: that's what goes on.
  if (!stopping) {
    console.error((err as Error).message)
    if (!keeper.linked) {
      console.error(
        'On the phone, under devices, tap link an always-on device, then run: bare keeper.ts <code>'
      )
    }
    Bare.exit(1)
  }
}

Bare.on('exit', () => {
  if (!stopping) keeper.destroy()
})
